import { describe, expect, it } from 'vitest';
import { moveTo } from '../../src/data/motion';
import { FactionRegion, REGION_DT, ballRadius, type Ball } from '../../src/factions/region';
import { COLONY, FactionSim, FactionsSim, SOLAR_EMPIRE, STATION, colonyIncome, type FactionDef, type FactionGraph } from '../../src/factions/sim';
import { LinkKind, capacityFromPosition, closePairs, computeJumpLinks, type JumpParams } from '../../src/network/jumps';
import { MERGE_DISTANCE, buildPlaces, computeNetwork, jumpMargin, type CapacityRule, type PlaceSource } from '../../src/network/places';
import { source, type Star } from './fixtures/stars';

/**
 * A grid of w x w places (keys: their numbers), links to the right and down with varied lengths,
 * every seventh place to settle.
 */
function grid(w: number): FactionGraph {
  const a: number[] = [];
  const b: number[] = [];
  const len: number[] = [];
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    if (x + 1 < w) a.push(p), b.push(p + 1), len.push(1 + ((p * 7) % 5) / 4);
    if (y + 1 < w) a.push(p), b.push(p + w), len.push(1 + ((p * 3) % 5) / 4);
  }
  const target = new Uint8Array(w * w);
  for (let p = 3; p < w * w; p += 7) target[p] = 1;
  return { count: w * w, keys: Array.from({ length: w * w }, (_, k) => k), links: { count: a.length, a, b, length: len }, target };
}

/**
 * A region of the grid grown disc by disc, as a faction's region grows ball by ball: places are
 * added after the last one (a place keeps its number), a link shows once both its places are
 * there, and a place is outer while a neighbour of it is missing. add() returns the number of
 * places before the disc.
 */
function growingGrid(w: number, full: FactionGraph) {
  const index = new Map<number, number>();
  const keys: number[] = [];
  const graph: FactionGraph = {
    count: 0,
    keys,
    links: { count: 0, a: [], b: [], length: [] },
    target: new Uint8Array(0),
    outer: new Uint8Array(0),
    placeOf: (key) => index.get(key) ?? -1,
  };
  const L = full.links;
  const add = (cx: number, cy: number, r: number): number => {
    const from = keys.length;
    for (let p = 0; p < w * w; p++) {
      if (index.has(p) || Math.hypot((p % w) - cx, Math.floor(p / w) - cy) > r) continue;
      index.set(p, keys.length);
      keys.push(p);
    }
    const a: number[] = [];
    const b: number[] = [];
    const length: number[] = [];
    const outer = new Uint8Array(keys.length);
    for (let i = 0; i < L.count; i++) {
      const u = index.get(L.a[i]);
      const v = index.get(L.b[i]);
      if (u !== undefined && v !== undefined) a.push(u), b.push(v), length.push(L.length[i]);
      else if (u !== undefined) outer[u] = 1;
      else if (v !== undefined) outer[v] = 1;
    }
    graph.links = { count: a.length, a, b, length };
    graph.target = Uint8Array.from(keys, (k) => full.target[k]);
    graph.outer = outer;
    graph.count = keys.length;
    return from;
  };
  return { graph, add };
}

/** Places 0 (home), 1 (on the way), 2 and 3 (to settle); links 0-1 and 1-2 of 2 ly, 0-3 of 5 ly. */
function graph(): FactionGraph {
  return {
    count: 4,
    keys: [0, 1, 2, 3],
    links: { count: 3, a: [0, 1, 0], b: [1, 2, 3], length: [2, 2, 5] },
    target: Uint8Array.from([0, 0, 1, 1]),
  };
}

const def: FactionDef = { ...SOLAR_EMPIRE, startYear: 2027, incomeStep: 0.2, maxIncome: 100 };
/** Exponential, k = 2 (version 1.19's default). */
const EXP2 = { exp: true, k: 2 };

const luminosity: CapacityRule = { by: 'luminosity', faint: 3, sun: 7, bright: 12 };
/** Short jumps, so that small test regions hold several balls. */
const PARAMS: JumpParams = { range: 2.2, hub: 1, kSun: 7, connect: true };
/** Node keys: 1 for 'r', then the fields' nodes n0, n1, … */
const nodeKey = (path: string) => (path === 'r' ? 1 : 2 + Number(path.slice(1)));

function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Stars on a jittered lattice (1.6 ly apart) filling a box from the origin, of varied luminosity,
 * in nodes n0, n1, … of at most 4,000 stars (a node holds at most 8,192, see NODE_KEY_SHIFT).
 */
function field(size: [number, number, number], seed: number): PlaceSource[] {
  const r = rng(seed);
  const s = 1.6;
  const stars: Star[] = [];
  for (let k = 0; (k + 1) * s <= size[2]; k++)
    for (let j = 0; (j + 1) * s <= size[1]; j++)
      for (let i = 0; (i + 1) * s <= size[0]; i++) stars.push({ x: (i + 0.15 + 0.7 * r()) * s, y: (j + 0.15 + 0.7 * r()) * s, z: (k + 0.15 + 0.7 * r()) * s, logL: -3 + 4 * r() });
  const nodes: PlaceSource[] = [];
  for (let k = 0; k < stars.length; k += 4000) nodes.push(source(`n${nodes.length}`, stars.slice(k, k + 4000)));
  return nodes;
}

/** A ball added to a region as the app adds it: its places, their links, the links joined in. */
function addBall(region: FactionRegion, ball: Ball, sources: PlaceSource[], params = PARAMS, capacity: CapacityRule = luminosity) {
  const batch = buildPlaces(sources, { centre: ball, radius: ball.r, include: region.include(ball), dt: REGION_DT, capacity, nodeKey });
  const patch = region.addPlaces(ball, batch, capacity);
  region.addLinks(patch, computeJumpLinks(patch.input, params));
  return patch;
}

/** The places of the stars of several balls grouped at once, as one ball groups its stars. */
function placesOfAll(sources: PlaceSource[], balls: Ball[], capacity: CapacityRule = luminosity) {
  const within = (d: PlaceSource['data'], i: number) => balls.some((b) => Math.hypot(d.positions[3 * i] - b.x, d.positions[3 * i + 1] - b.y, d.positions[3 * i + 2] - b.z) <= b.r);
  return buildPlaces(sources, { centre: balls[0], radius: 0, include: within, dt: REGION_DT, capacity, nodeKey });
}

/** Stars every 2 ly along x from -10 to `to` ly, but at 22 ly, and the given ones (the last). */
function row(to: number, extra: Star[]): { src: PlaceSource; at: number[] } {
  const stars: Star[] = [];
  for (let x = -10; x <= to; x += 2) if (x !== 22) stars.push({ x, logL: -0.5 });
  const at = extra.map((_, k) => stars.length + k);
  return { src: source('r', [...stars, ...extra]), at };
}

/** Links as sorted pairs of their places' keys, with their kind (independent of place numbers). */
function keyLinks(links: { count: number; a: ArrayLike<number>; b: ArrayLike<number>; kind: ArrayLike<number> }, keys: ArrayLike<number>): string[] {
  const out: string[] = [];
  for (let i = 0; i < links.count; i++) {
    const a = keys[links.a[i]], b = keys[links.b[i]];
    out.push(`${Math.min(a, b)}-${Math.max(a, b)}/${links.kind[i]}`);
  }
  return out.sort();
}

describe('factions', () => {
  it('earns the step in its first year and as much more each year, up to the maximum', () => {
    expect(colonyIncome(SOLAR_EMPIRE, 0)).toBeCloseTo(0.1, 12);
    expect(colonyIncome(SOLAR_EMPIRE, 9)).toBeCloseTo(1, 12);
    expect(colonyIncome(SOLAR_EMPIRE, 99)).toBe(10);
    expect(colonyIncome(SOLAR_EMPIRE, 2000)).toBe(10);
    expect(colonyIncome(SOLAR_EMPIRE, -1)).toBe(0);
  });

  it('pays the jumps of the cheapest route: stations on the way, a colony at the end', () => {
    const sim = new FactionSim(graph(), 0, { ...def, incomeStep: 1 }, EXP2);
    sim.advanceTo(2040);
    // 2027: 1 credit; 2028: 3, the station at 1 (2^1 = 2 credits); 2029: 4, the colony at 2; 2 earns
    // from 2030; 2032: 23, the 5 ly jump to 3 (2^4 = 16 credits)
    expect(sim.events.map((e) => [e.year, e.place, e.kind, e.from])).toEqual([
      [2027, 0, COLONY, -1],
      [2028, 1, STATION, 0],
      [2029, 2, COLONY, 1],
      [2032, 3, COLONY, 0],
    ]);
    expect(sim.creditsAt(2027)).toBeCloseTo(1, 9);
    expect(sim.creditsAt(2029)).toBeCloseTo(2, 9);
    expect(sim.creditsAt(2031)).toBeCloseTo(14, 9);
    expect(sim.creditsAt(2032)).toBeCloseTo(7, 9);
    expect(sim.incomeAt(2030)).toBeCloseTo(4 + 1, 9);
    expect(sim.exhausted).toBe(true);
    expect(sim.countAt(2026)).toBe(0);
    expect(sim.countAt(2028)).toBe(2);
    expect(sim.countAt(2100)).toBe(4);
    expect([...sim.owned]).toEqual([COLONY, STATION, COLONY, COLONY]);
  });

  it('stops simulating year by year once nothing changes but the pool', () => {
    const sim = new FactionSim(graph(), 0, { ...def, incomeStep: 1, maxIncome: 5 }, EXP2);
    const all = new FactionsSim([sim]);
    all.advanceTo(2100);
    // all settled by 2032, every colony at its maximum (5) a few years later: 3 colonies, 15 a year
    expect(sim.steady).not.toBeNull();
    expect(sim.incomeAt(2100)).toBe(15);
    const at2100 = sim.creditsAt(2100);
    all.advanceTo(1_000_000);
    expect(all.year).toBe(1_000_000);
    expect(sim.creditsAt(1_000_000)).toBeCloseTo(at2100 + 15 * (1_000_000 - 2100), 3);
    expect((sim as unknown as { pool: number[] }).pool.length).toBeLessThan(20);
  });

  it('sums the incomes of the colonies like one by one', () => {
    const d = { ...def, incomeStep: 0.7, maxIncome: 9 };
    const sim = new FactionSim(graph(), 0, d);
    // colonies founded in these years earn from the next one
    const founded = [2030, 2030, 2041, 2050];
    for (const y of founded) (sim as unknown as { addColony(y: number): void }).addColony(y + 1);
    for (let y = 2027; y < 2080; y++) {
      const want = colonyIncome(d, y - 2027) + founded.reduce((s, f) => s + colonyIncome(d, y - f - 1), 0);
      expect(sim.income(y)).toBeCloseTo(want, 9);
    }
  });

  it('takes the jump costs it is given (polynomial: d^k)', () => {
    // with d^2 the route through 1 costs 8, the jump to 3 costs 25
    const sim = new FactionSim(graph(), 0, def, { exp: false, k: 2 });
    sim.advanceTo(2100);
    expect(sim.events.map((e) => e.place)).toEqual([0, 1, 2, 3]);
    expect(sim.events[1].cost).toBe(4);
  });

  it('grows several factions together; a system belongs to one of them', () => {
    // a row of five places 1 ly apart: A at 0, B at 4, both want 2
    const row: FactionGraph = {
      count: 5,
      keys: [10, 11, 12, 13, 14],
      links: { count: 4, a: [0, 1, 2, 3], b: [1, 2, 3, 4], length: [1, 1, 1, 1] },
      target: Uint8Array.from([0, 0, 1, 0, 0]),
    };
    const a = new FactionSim(row, 0, { ...def, id: 'a', incomeStep: 1 }, EXP2);
    const b = new FactionSim(row, 4, { ...def, id: 'b', incomeStep: 1 }, EXP2);
    const all = new FactionsSim([a, b]);
    all.advanceTo(2040);
    // 2027: each buys its station (1 credit each, in turn); 2028: A reaches 2 first, B's route is cut
    expect(a.events.map((e) => [e.year, e.place, e.kind])).toEqual([
      [2027, 0, COLONY],
      [2027, 1, STATION],
      [2028, 2, COLONY],
    ]);
    expect(b.events.map((e) => [e.year, e.place, e.kind])).toEqual([
      [2027, 4, COLONY],
      [2027, 3, STATION],
    ]);
    expect(b.blocked[2]).toBe(1);
    expect(b.exhausted).toBe(true);
    // a faction whose home another one holds never starts
    const c = new FactionSim(row, 0, { ...def, id: 'c' }, EXP2);
    const d = new FactionSim(row, 0, { ...def, id: 'd' }, EXP2);
    new FactionsSim([c, d]).advanceTo(2030);
    expect(d.homeTaken).toBe(true);
    expect(d.events).toEqual([]);
    expect(c.events[0].place).toBe(0);
  });

  it('knows a system in another faction by any of its stars', () => {
    // two-place graphs (home, a system to settle); members: the keys of each place's stars
    const graphOf = (members: number[][]): FactionGraph => ({
      count: 2,
      keys: [members[0][0], members[1][0]],
      links: { count: 1, a: [0], b: [1], length: [5] },
      target: Uint8Array.from([0, 1]),
      placeOf: (key) => members.findIndex((m) => m.includes(key)),
      members: (p, fn) => members[p].forEach(fn),
    });
    const pair = (ma: number[][], mb: number[][]) => {
      const a = new FactionSim(graphOf(ma), 0, { ...def, id: 'a', incomeStep: 1 }, EXP2);
      const b = new FactionSim(graphOf(mb), 0, { ...def, id: 'b', incomeStep: 1, startYear: 2100 }, EXP2);
      const all = new FactionsSim([a, b]);
      all.advanceTo(2050);
      expect(a.owned[1]).toBe(COLONY);
      return { b, all };
    };
    // A takes a system that B knows by another star (stars 100 and 101; B has only 101): closed to B
    const first = pair([[1], [100, 101]], [[2], [101]]);
    expect(first.b.blocked[1]).toBe(1);
    // B's place of a system gets the star A holds it by (B's region grew): closed to B from then on
    const mb = [[2], [101]];
    const second = pair([[1], [100]], mb);
    expect(second.b.blocked[1]).toBe(0);
    mb[1].push(100);
    second.all.grown(1, 2, [1]);
    expect(second.b.blocked[1]).toBe(1);
    second.all.advanceTo(2200);
    expect(second.b.owned[1]).toBe(0);
  });
});

describe('growing regions', () => {
  it('grows its region where its search reaches the edge, with the history of the whole network', () => {
    const w = 61;
    const full = grid(w);
    const homes = [30 * w + 15, 30 * w + 45];
    const history = (sims: FactionSim[]) => sims.map((s) => s.events.map((e) => `${e.year}:${s.graph.keys[e.place]}:${e.kind}`).join(' '));
    const faction = (g: FactionGraph, home: number, i: number) => new FactionSim(g, home, { ...def, id: `f${i}`, incomeStep: 0.5 }, { exp: false, k: 1 });
    const whole = homes.map((h, i) => faction(full, h, i));
    new FactionsSim(whole).advanceTo(2300);

    const run = (chunked: boolean) => {
      const regions = homes.map((h) => {
        const r = growingGrid(w, full);
        r.add(h % w, Math.floor(h / w), 3);
        return r;
      });
      const sims = regions.map((r, i) => faction(r.graph, r.graph.placeOf!(homes[i]), i));
      const all = new FactionsSim(sims);
      let growths = 0;
      for (let k = 0; k < 100_000 && all.year < 2300; k++) {
        all.advanceTo(2300, chunked && k % 3 === 0 ? -1 : Infinity);
        const i = all.growing;
        if (i === null) continue;
        growths++;
        const s = sims[i];
        const before = history(sims);
        // a disc around the place its search reached: that place is inner then
        const key = s.graph.keys[s.edge] as number;
        const from = regions[i].add(key % w, Math.floor(key / w), 3);
        expect(regions[i].graph.outer![s.edge]).toBe(0);
        s.extend();
        all.grown(i, from);
        // the history so far stays
        expect(history(sims)).toEqual(before);
      }
      return { history: history(sims), growths, sizes: regions.map((r) => r.graph.count) };
    };
    const grown = run(false);
    expect(grown.growths).toBeGreaterThan(20);
    expect(grown.history).toEqual(history(whole));
    // (each region holds what its faction reached, not the whole grid)
    expect(Math.max(...grown.sizes)).toBeLessThan(0.8 * w * w);
    expect(run(true).history).toEqual(history(whole));
  });

  it('stops at its most colonies', () => {
    const full = grid(30);
    const sim = new FactionSim(full, 15 * 30 + 15, { ...def, incomeStep: 1, maxColonies: 12 }, { exp: false, k: 1 });
    sim.advanceTo(2300);
    expect(sim.colonies).toBe(12);
    expect(sim.capped).toBe(true);
    expect(sim.events.filter((e) => e.kind === COLONY)).toHaveLength(12);
  });
});

describe('faction world', () => {
  it('finds places by key', async () => {
    const { KeyIndex } = await import('../../src/factions/sim');
    const idx = new KeyIndex([30, 10, 20, 10.5], 4);
    expect([30, 10, 20, 10.5, 11].map((k) => idx.get(k))).toEqual([0, 1, 2, 3, -1]);
  });

  it('settles single stars of the chosen classes', async () => {
    const { readDef } = await import('../../src/factions/world');
    // stars: a G dwarf, a K dwarf in a system with an M dwarf, an F star, an M dwarf
    const src = source('r', [
      { x: 0, logL: 0 },
      { x: 10, logL: -0.5, system: 7 },
      { x: 10.05, logL: -1.5, system: 7 },
      { x: 20, logL: 0.3 },
      { x: 30, logL: -1.5 },
    ]);
    src.data.spec.set([42, 51, 63, 35, 64]);
    const region = new FactionRegion({ range: 9 }, { targets: ['F', 'G', 'K'], singleOnly: true }, nodeKey);
    const ball = region.firstBall({ x: 15, y: 0, z: 0 });
    addBall(region, ball, [src], { ...PARAMS, range: 9 });
    const settles = () => [0, 1, 2, 3, 4].map((i) => region.target[region.placeOfStar('r', i)]);
    expect(region.placeOfStar('r', 1)).toBe(region.placeOfStar('r', 2));
    expect(settles()).toEqual([1, 0, 0, 1, 0]);
    region.retarget({ targets: ['F', 'G', 'K'], singleOnly: false });
    expect(settles()).toEqual([1, 1, 1, 1, 0]);
    region.retarget({ targets: ['M'], singleOnly: true });
    expect(settles()).toEqual([0, 0, 0, 0, 1]);
    // a year typed with a thousands separator is still the year (shown without one)
    const { ungroup } = await import('../../src/ui/faction-box');
    expect(['2.027', '2,027', '2 027', '2027', '-1.000', '2.5', '12.34'].map(ungroup)).toEqual(['2027', '2027', '2027', '2027', '-1000', '2.5', '12.34']);
    // stored parameters are checked
    const d = readDef({ startYear: 2100.4, incomeStep: -3, maxColonies: 1e9, targets: ['G', 'X'], color: 'red' });
    expect(d.startYear).toBe(2100);
    expect(d.incomeStep).toBe(0.001);
    expect(d.maxColonies).toBe(1_000_000);
    expect(readDef({ region: 250 }).maxColonies).toBe(SOLAR_EMPIRE.maxColonies);
    expect(d.targets).toEqual(['G']);
    expect(d.color).toBe(SOLAR_EMPIRE.color);
  });

  it('grows a large network quickly (incremental costs)', () => {
    // a grid of 120 x 120 places, 1 ly apart, every tenth one to settle
    const w = 120;
    const n = w * w;
    const a: number[] = [];
    const b: number[] = [];
    const len: number[] = [];
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (x + 1 < w) a.push(p), b.push(p + 1), len.push(1 + ((p * 7) % 5) / 4);
      if (y + 1 < w) a.push(p), b.push(p + w), len.push(1 + ((p * 3) % 5) / 4);
    }
    const target = new Uint8Array(n);
    for (let p = 0; p < n; p += 10) target[p] = 1;
    const g: FactionGraph = { count: n, keys: Array.from({ length: n }, (_, k) => k), links: { count: a.length, a, b, length: len }, target };
    const t0 = performance.now();
    const sim = new FactionSim(g, (w / 2) * w + w / 2, { ...def, incomeStep: 1 }, EXP2);
    sim.advanceTo(2400);
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(sim.exhausted).toBe(true);
    // every place to settle became a colony (the home is one of them); stations only on the way
    expect(sim.events.filter((e) => e.kind === COLONY).length).toBe(n / 10);
    for (let p = 0; p < n; p += 10) expect(sim.owned[p]).toBe(COLONY);
    const stations = sim.events.filter((e) => e.kind === STATION);
    expect(stations.every((e) => !target[e.place])).toBe(true);
  });
});

describe('factions in steps', () => {
  it('gives the same history when simulated in small steps (pausing mid-year)', () => {
    // a grid of 60 x 60 places with two factions in opposite corners, every seventh place to settle
    const w = 60;
    const n = w * w;
    const a: number[] = [];
    const b: number[] = [];
    const len: number[] = [];
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (x + 1 < w) a.push(p), b.push(p + 1), len.push(1 + ((p * 7) % 5) / 4);
      if (y + 1 < w) a.push(p), b.push(p + w), len.push(1 + ((p * 3) % 5) / 4);
    }
    const target = new Uint8Array(n);
    for (let p = 3; p < n; p += 7) target[p] = 1;
    const g: FactionGraph = { count: n, keys: Array.from({ length: n }, (_, k) => k), links: { count: a.length, a, b, length: len }, target };
    const run = (chunked: boolean) => {
      const sims = [
        new FactionSim(g, 0, { ...def, id: 'a', incomeStep: 0.5 }, { exp: false, k: 1 }),
        new FactionSim(g, n - 1, { ...def, id: 'b', incomeStep: 0.5 }, { exp: false, k: 1 }),
      ];
      const all = new FactionsSim(sims);
      if (!chunked) all.advanceTo(2400);
      else for (let k = 0; k < 1e6 && all.year < 2400; k++) all.advanceTo(2400, performance.now() + 0.05);
      return sims.map((s) => s.events.map((e) => `${e.year}:${e.place}:${e.kind}`).join(' '));
    };
    const whole = run(false);
    expect(run(true)).toEqual(whole);
    // also when every search pauses after one place (the deadline long past)
    const batch = FactionSim.SEARCH_BATCH;
    FactionSim.SEARCH_BATCH = 1;
    try {
      const sims = [
        new FactionSim(g, 0, { ...def, id: 'a', incomeStep: 0.5 }, { exp: false, k: 1 }),
        new FactionSim(g, n - 1, { ...def, id: 'b', incomeStep: 0.5 }, { exp: false, k: 1 }),
      ];
      const all = new FactionsSim(sims);
      let calls = 0;
      for (; calls < 1e7 && all.year < 2400; calls++) all.advanceTo(2400, -1);
      expect(calls).toBeGreaterThan(1000);
      expect(sims.map((s) => s.events.map((e) => `${e.year}:${e.place}:${e.kind}`).join(' '))).toEqual(whole);
    } finally {
      FactionSim.SEARCH_BATCH = batch;
    }
    // both grew, and no place belongs to both
    const [pa, pb] = whole.map((h) => new Set(h.split(' ').map((e) => e.split(':')[1])));
    expect(pa.size).toBeGreaterThan(100);
    expect(pb.size).toBeGreaterThan(100);
    expect([...pa].filter((p) => pb.has(p))).toEqual([]);
  });
});

describe('faction regions', () => {
  it('links its first ball like the jump network around its home', () => {
    const nodes = field([60, 60, 20], 1);
    const region = new FactionRegion(PARAMS, def, nodeKey, 20);
    const ball = region.firstBall({ x: 30, y: 30, z: 10 });
    const batch = buildPlaces(nodes, { centre: ball, radius: ball.r, include: region.include(ball), capacity: luminosity, nodeKey });
    const patch = region.addPlaces(ball, batch, luminosity);
    // (not shown before its links are there)
    const [path, own] = [...batch.starPlace][0];
    const star = own.findIndex((p) => p >= 0);
    expect(region.placeOfStar(path, star)).toBe(-1);
    expect(region.graph.count).toBe(0);
    region.addLinks(patch, computeJumpLinks(patch.input, PARAMS));
    expect(region.placeOfStar(path, star)).toBeGreaterThanOrEqual(0);
    const net = computeNetwork(nodes, { centre: ball, radius: ball.r, capacity: luminosity, nodeKey, ...PARAMS });
    expect(region.count).toBe(net.places.count);
    expect(region.count).toBeGreaterThan(1000);
    expect(keyLinks(region.links, region.keys)).toEqual(keyLinks(net.links, net.places.keys));
    // the places within the margin of its edge are outer
    const M = jumpMargin(PARAMS);
    for (let p = 0; p < region.count; p++) {
      const d = Math.hypot(region.positions[3 * p] - ball.x, region.positions[3 * p + 1] - ball.y, region.positions[3 * p + 2] - ball.z);
      expect(region.outer[p]).toBe(ball.r - d < M ? 1 : 0);
    }
    expect(ballRadius({ range: 9 })).toBe(131);
    expect(ballRadius({ range: 4 })).toBe(100);
    expect(ballRadius({ range: 40 })).toBe(410);
    // without connecting, or with a search area of 2.5 ranges or less, the links reach four ranges
    expect(ballRadius({ range: 9, connect: false })).toBe(122);
    expect(ballRadius({ range: 9, connectArea: 2.5 })).toBe(122);
    expect(ballRadius({ range: 9, connectArea: 5 })).toBe(167);
  });

  it('grows ball by ball: the links of inner places stay, the network connects what the range connects', () => {
    const nodes = field([150, 70, 12], 2);
    // (jumps short enough to leave some stars apart)
    const params = { ...PARAMS, range: 1.9 };
    const make = () => {
      const region = new FactionRegion(params, def, nodeKey, 21);
      let ball = region.firstBall({ x: 20, y: 35, z: 6 });
      const seen: string[][] = [];
      for (let k = 0; k < 8; k++) {
        addBall(region, ball, nodes, params);
        seen.push(keyLinks(region.links, region.keys));
        // the next ball beyond the outer place farthest along x (and a little y), as a search reaching there would ask
        let edge = -1;
        let far = -Infinity;
        for (let p = 0; p < region.count; p++) {
          const f = region.positions[3 * p] + 0.4 * (k % 2 ? 1 : -1) * region.positions[3 * p + 1];
          if (region.outer[p] && f > far) (far = f), (edge = p);
        }
        ball = region.growthBall(edge);
        // (the place it was grown from lies deep inside the new ball)
        const d = Math.hypot(region.positions[3 * edge] - ball.x, region.positions[3 * edge + 1] - ball.y, region.positions[3 * edge + 2] - ball.z);
        expect(ball.r - d).toBeGreaterThan(region.margin);
      }
      return { region, seen };
    };
    const { region, seen } = make();
    expect(region.balls).toHaveLength(8);
    // the same balls give the same network
    expect(make().seen).toEqual(seen);

    // check each step again with the links of inner places noted
    const check = new FactionRegion(params, def, nodeKey, 21);
    const stay = new Map<number, string>();
    const linksOf = (r: FactionRegion) => {
      const own: string[][] = Array.from({ length: r.count }, () => []);
      for (let i = 0; i < r.links.count; i++) {
        const a = r.links.a[i], b = r.links.b[i];
        const s = `${r.keys[a]}-${r.keys[b]}/${r.links.kind[i]}`;
        own[a].push(s);
        own[b].push(s);
      }
      return own.map((l) => l.sort().join(' '));
    };
    for (const ball of region.balls) {
      addBall(check, ball, nodes, params);
      const own = linksOf(check);
      for (const [p, s] of stay) expect(own[p]).toBe(s);
      for (let p = 0; p < check.count; p++) if (!check.outer[p] && !stay.has(p)) stay.set(p, own[p]);
    }
    expect(stay.size).toBeGreaterThan(region.count / 3);
    expect(keyLinks(check.links, check.keys)).toEqual(seen[seen.length - 1]);
    // and after every ball, the network is exactly the one computed for the region's places at once
    // (the links do not depend on the order in which the balls came)
    const atOnce = new FactionRegion(params, def, nodeKey, 21);
    for (const ball of region.balls) {
      addBall(atOnce, ball, nodes, params);
      const n = atOnce.count;
      const whole = computeJumpLinks({ count: n, positions: atOnce.positions.subarray(0, 3 * n), capacities: atOnce.capacities.subarray(0, n), keys: atOnce.keys.subarray(0, n) }, params);
      expect(keyLinks(atOnce.links, atOnce.keys)).toEqual(keyLinks(whole, atOnce.keys));
    }

    // links: a < b, each pair once, within range, capacity links within each place's capacity
    const n = region.count;
    const L = region.links;
    const pairs = new Set<number>();
    const capLinks = new Int32Array(n);
    for (let i = 0; i < L.count; i++) {
      expect(L.a[i]).toBeLessThan(L.b[i]);
      expect(L.b[i]).toBeLessThan(n);
      pairs.add(L.a[i] * n + L.b[i]);
      expect(L.length[i]).toBeLessThanOrEqual(params.range + 1e-4);
      if (L.kind[i] === LinkKind.CAPACITY) capLinks[L.a[i]]++, capLinks[L.b[i]]++;
    }
    expect(pairs.size).toBe(L.count);
    for (let p = 0; p < n; p++) expect(capLinks[p]).toBeLessThanOrEqual(region.capacities[p]);
    // its components are those of the pairs within range (no part left unconnected, none joined by a longer jump)
    const components = (count: number, a: ArrayLike<number>, b: ArrayLike<number>) => {
      const parent = Int32Array.from({ length: n }, (_, p) => p);
      const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
      for (let i = 0; i < count; i++) {
        const ra = find(a[i]), rb = find(b[i]);
        if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
      }
      return Array.from({ length: n }, (_, p) => find(p));
    };
    const close = closePairs(region.positions.subarray(0, 3 * n), n, params.range);
    const want = components(close.count, close.a, close.b);
    expect(components(L.count, L.a, L.b)).toEqual(want);
    expect(new Set(want).size).toBeGreaterThan(1);
  });

  it('joins a system that reaches into a new ball to its place', () => {
    const src = source('r', [
      { x: 0, logL: 0 },
      { x: 19, logL: -0.5, system: 3 },
      { x: 22, logL: 0.5, system: 3 },
      { x: 24, logL: -1 },
    ]);
    const region = new FactionRegion(PARAMS, { targets: ['G'], singleOnly: false }, nodeKey, 21);
    addBall(region, region.firstBall({ x: 0, y: 0, z: 0 }), [src]);
    const p = region.placeOfStar('r', 1);
    expect(p).toBeGreaterThanOrEqual(0);
    expect(region.placeOfStar('r', 2)).toBe(-1);
    const patch = addBall(region, { x: 20, y: 0, z: 0, r: 20 }, [src]);
    // the far member joins the system's place; only star 3 is a new place
    expect(region.placeOfStar('r', 2)).toBe(p);
    expect(region.count).toBe(3);
    expect(patch.from).toBe(2);
    const members: number[] = [];
    region.forEachMember(p, (_, i) => members.push(i));
    expect(members.sort()).toEqual([1, 2]);
    expect(region.memberCount(p)).toBe(2);
  });

  it('grows with its factions as the app grows it: the history of the network it ends with', () => {
    const nodes = field([110, 110, 5], 3);
    const centres = [
      { x: 30, y: 55, z: 2.5 },
      { x: 80, y: 55, z: 2.5 },
    ];
    const params = { ...PARAMS, range: 2.5 };
    const factionDef = (i: number): FactionDef => ({ ...def, id: `f${i}`, incomeStep: 0.4, targets: ['O', 'B', 'A', 'F', 'G', 'K', 'M', 'BD', 'WD'] });
    // every star settles (no classes in the fixture): mark them all
    for (const n of nodes) n.data.spec.fill(42);
    const regions = centres.map((c, i) => {
      const r = new FactionRegion(params, factionDef(i), nodeKey, 16);
      addBall(r, r.firstBall(c), nodes, params);
      return r;
    });
    const home = (r: FactionRegion, c: { x: number; y: number }) => {
      let best = -1;
      let bd = Infinity;
      for (let p = 0; p < r.count; p++) {
        const d = Math.hypot(r.positions[3 * p] - c.x, r.positions[3 * p + 1] - c.y);
        if (d < bd) (bd = d), (best = p);
      }
      return best;
    };
    const sims = regions.map((r, i) => new FactionSim(r.graph, home(r, centres[i]), factionDef(i), { exp: false, k: 1 }));
    const all = new FactionsSim(sims);
    let growths = 0;
    for (let k = 0; k < 10_000 && all.year < 2200; k++) {
      all.advanceTo(2200, Infinity);
      const i = all.growing;
      if (i === null) continue;
      growths++;
      const s = sims[i];
      const r = regions[i];
      const patch = addBall(r, r.growthBall(s.edge), nodes, params);
      expect(r.outer[s.edge]).toBe(0);
      s.extend();
      all.grown(i, patch.from, patch.joined);
    }
    expect(growths).toBeGreaterThan(6);
    // the same history on the regions it ended with, simulated from the start
    const history = (list: FactionSim[]) => list.map((s) => s.events.map((e) => `${e.year}:${s.graph.keys[e.place]}:${e.kind}`).join(' '));
    const again = regions.map((r, i) => new FactionSim({ ...r.graph, outer: undefined }, home(r, centres[i]), factionDef(i), { exp: false, k: 1 }));
    new FactionsSim(again).advanceTo(2200);
    expect(history(sims)).toEqual(history(again));
    // both grew beyond their first balls; no system belongs to both
    for (const r of regions) expect(r.balls.length).toBeGreaterThan(2);
    const [a, b] = history(sims).map((h) => new Set(h.split(' ').map((e) => e.split(':')[1])));
    expect(a.size).toBeGreaterThan(200);
    expect(b.size).toBeGreaterThan(200);
    expect([...a].filter((key) => b.has(key))).toEqual([]);
  });

  it('takes a place a hair less deep than the margin inside with the next ball', () => {
    // range 9: margin 40.5, balls of 131 ly. Stars along x every 4.5 ly, and one at x = 90.5,
    // y = 0.01 (as float32): 40.4999994 ly deep in the first ball, outer (a depth kept as float32
    // reads 40.5)
    const stars: Star[] = [];
    for (let x = 0; x <= 270; x += 4.5) stars.push({ x, logL: 0 });
    stars.push({ x: ballRadius({ range: 9 }) - jumpMargin({ range: 9 }), y: Math.fround(0.01), logL: 0 });
    const src = source('r', stars);
    // only the stars beyond 100 ly are settled, so the search goes out along the row
    src.data.spec.set(stars.map((s) => (s.x > 100 ? 42 : 255)));
    const params = { ...PARAMS, range: 9 };
    const factionDef: FactionDef = { ...def, targets: ['G'], incomeStep: 1 };
    const region = new FactionRegion(params, factionDef, nodeKey);
    addBall(region, region.firstBall({ x: 0, y: 0, z: 0 }), [src], params);
    const odd = region.placeOfStar('r', stars.length - 1);
    expect(region.outer[odd]).toBe(1);
    const sim = new FactionSim(region.graph, region.placeOfStar('r', 0), factionDef, EXP2);
    const all = new FactionsSim([sim]);
    const edges: number[] = [];
    for (let k = 0; k < 20 && all.year < 2300; k++) {
      all.advanceTo(2300);
      if (all.growing === null) continue;
      edges.push(sim.edge);
      const patch = addBall(region, region.growthBall(sim.edge), [src], params);
      expect(region.outer[sim.edge]).toBe(0);
      sim.extend();
      all.grown(0, patch.from, patch.joined);
    }
    // it grew there first, then on: every growth at another place, and the faction reached its stars
    expect(edges[0]).toBe(odd);
    expect(new Set(edges).size).toBe(edges.length);
    expect(all.year).toBe(2300);
    expect(sim.colonies).toBeGreaterThan(20);
  });

  it('closes a system to a faction whose region gets the member another faction holds it by', () => {
    // K stars every 2 ly (M stars from 34 ly on); a system at 11 ly: a G star at 10.95 ly, an M
    // star at 11.05 ly. A (home at 0) holds it all and settles it; B (home at 32, from 2040) has
    // only the M star at first, at the edge of its first ball (21 ly): its growth adds the G star to
    // that place
    const stars: Star[] = [];
    for (let x = -30; x <= 60; x += 2) stars.push({ x, logL: -0.5 });
    stars.push({ x: 10.95, logL: 0.5, system: 7 }, { x: 11.05, logL: -1.5, system: 7 });
    const src = source('r', stars);
    src.data.spec.set([...stars.slice(0, -2).map((s) => (s.x >= 34 ? 63 : 51)), 42, 63]);
    const g = stars.length - 2;
    const m = stars.length - 1;
    const defs: FactionDef[] = [
      { ...def, id: 'a', targets: ['G'], singleOnly: false, incomeStep: 1, maxColonies: 2 },
      { ...def, id: 'b', targets: ['G', 'M'], singleOnly: false, incomeStep: 1, startYear: 2040 },
    ];
    const homes = [0, 32];
    const regions = defs.map((d, i) => {
      const r = new FactionRegion(PARAMS, d, nodeKey, 21);
      addBall(r, r.firstBall({ x: homes[i], y: 0, z: 0 }), [src]);
      return r;
    });
    expect(regions[1].placeOfStar('r', g)).toBe(-1);
    expect(regions[1].outer[regions[1].placeOfStar('r', m)]).toBe(1);
    const sims = regions.map((r, i) => new FactionSim(r.graph, r.placeOfStar('r', stars.findIndex((s) => s.x === homes[i])), defs[i], EXP2));
    const all = new FactionsSim(sims);
    let grew = 0;
    for (let k = 0; k < 100 && all.year < 2200; k++) {
      all.advanceTo(2200);
      const i = all.growing;
      if (i === null) continue;
      if (i === 1) grew++;
      const patch = addBall(regions[i], regions[i].growthBall(sims[i].edge), [src]);
      sims[i].extend();
      all.grown(i, patch.from, patch.joined);
    }
    // B's region holds the whole system now, as one place; A holds it, B never does
    const [pa, pb] = regions.map((r) => r.placeOfStar('r', g));
    expect(grew).toBeGreaterThan(0);
    expect(regions[1].placeOfStar('r', m)).toBe(pb);
    expect(sims[0].owned[pa]).toBe(COLONY);
    expect(sims[1].owned[pb]).toBe(0);
    expect(sims[1].blocked[pb]).toBe(1);
    // and no star belongs to both factions
    const held = (r: FactionRegion, s: FactionSim) => new Set(stars.map((_, i) => i).filter((i) => r.placeOfStar('r', i) >= 0 && s.owned[r.placeOfStar('r', i)]));
    const [ha, hb] = regions.map((r, i) => held(r, sims[i]));
    expect(hb.size).toBeGreaterThan(5);
    expect([...ha].filter((i) => hb.has(i))).toEqual([]);
  });

  it('joins a close pair that the edge of an older ball parted, as one ball groups it', () => {
    // stars every 2 ly but at 20 and 22; a pair at 20.98 (an M star, in the first ball) and 21.03 ly
    // (a brighter G star, beyond it), 0.05 ly apart
    const stars: Star[] = [];
    for (let x = -10; x <= 50; x += 2) if (x !== 20 && x !== 22) stars.push({ x, logL: -0.5 });
    stars.push({ x: 20.98, logL: -1.5 }, { x: 21.03, logL: 0.5 });
    const src = source('r', stars);
    src.data.spec.set([...stars.slice(0, -2).map(() => 51), 63, 42]);
    const [dim, bright] = [stars.length - 2, stars.length - 1];
    const region = new FactionRegion(PARAMS, { targets: ['G'], singleOnly: false }, nodeKey, 21);
    const balls: Ball[] = [region.firstBall({ x: 0, y: 0, z: 0 }), { x: 30, y: 0, z: 0, r: 20 }];
    addBall(region, balls[0], [src]);
    const p = region.placeOfStar('r', dim);
    expect(region.placeOfStar('r', bright)).toBe(-1);
    const patch = addBall(region, balls[1], [src]);
    expect(region.placeOfStar('r', bright)).toBe(p);
    expect(Array.from(patch.joined)).toEqual([p]);
    expect(region.memberCount(p)).toBe(2);
    // the brighter star gives the place its class (a G star to settle) and capacity; with single
    // stars only it is no place to settle
    const once = placesOfAll([src], balls);
    expect(region.count).toBe(once.count);
    const q = once.starPlace.get('r')![bright];
    expect(once.starPlace.get('r')![dim]).toBe(q);
    expect(region.capacities[p]).toBe(once.capacities[q]);
    expect(region.target[p]).toBe(1);
    region.retarget({ targets: ['G'], singleOnly: true });
    expect(region.target[p]).toBe(0);
    // no link shorter than the pair's distance
    for (let i = 0; i < region.links.count; i++) expect(region.links.length[i]).toBeGreaterThan(MERGE_DISTANCE);
  });

  it('joins a chain of close stars that the edge of an older ball parted', () => {
    // A at 20.97 and the brighter B at 20.92 ly, one place in the first ball (21 ly); C at 21.05 ly
    // beyond its edge, 0.08 ly from A and 0.13 from B
    const { src, at } = row(50, [{ x: 20.97, logL: -1 }, { x: 20.92, logL: 0.5 }, { x: 21.05, logL: 0 }]);
    const [a, b, c] = at;
    const region = new FactionRegion(PARAMS, { targets: ['G'], singleOnly: false }, nodeKey, 21);
    const balls: Ball[] = [region.firstBall({ x: 0, y: 0, z: 0 }), { x: 30, y: 0, z: 0, r: 20 }];
    addBall(region, balls[0], [src]);
    const p = region.placeOfStar('r', b);
    expect(region.placeOfStar('r', a)).toBe(p);
    const patch = addBall(region, balls[1], [src]);
    expect(region.placeOfStar('r', c)).toBe(p);
    expect(Array.from(patch.joined)).toEqual([p]);
    expect(region.memberCount(p)).toBe(3);
    // as the stars of both balls are grouped at once
    const once = placesOfAll([src], balls);
    expect(region.count).toBe(once.count);
    expect(once.starPlace.get('r')![c]).toBe(once.starPlace.get('r')![b]);
  });

  it('joins a system to the place that a brighter close star took it into', () => {
    // a system of an M star at 20.9 ly (first ball, 21 ly) and a fainter one at 22 ly (beyond it); a
    // G star without a system at 20.95 ly, brighter: in the first ball the G star's place takes it
    const { src, at } = row(50, [{ x: 20.9, logL: 0, system: 5 }, { x: 20.95, logL: 0.5 }, { x: 22, logL: -1, system: 5 }]);
    const [s1, g, s2] = at;
    src.data.spec[g] = 42;
    const region = new FactionRegion(PARAMS, { targets: ['G'], singleOnly: false }, nodeKey, 21);
    const balls: Ball[] = [region.firstBall({ x: 0, y: 0, z: 0 }), { x: 30, y: 0, z: 0, r: 20 }];
    addBall(region, balls[0], [src]);
    const p = region.placeOfStar('r', g);
    expect(region.placeOfStar('r', s1)).toBe(p);
    expect(region.placeOfStar('r', s2)).toBe(-1);
    const patch = addBall(region, balls[1], [src]);
    // the system's far star joins it there, though the place's own star has no system
    expect(region.placeOfStar('r', s2)).toBe(p);
    expect(Array.from(patch.joined)).toEqual([p]);
    const once = placesOfAll([src], balls);
    expect(region.count).toBe(once.count);
    expect(once.starPlace.get('r')![s2]).toBe(once.starPlace.get('r')![g]);
    // a G star's place, but a multiple system's: with single stars only it is no place to settle
    expect(region.target[p]).toBe(1);
    region.retarget({ targets: ['G'], singleOnly: true });
    expect(region.target[p]).toBe(0);
  });

  it('gives a joined place the capacity of all its stars by the capacity rule', () => {
    // an M star at 20.98 ly (first ball, 21 ly) and a brighter G star at 21.03 ly (beyond it);
    // capacity by an attribute only one of them has: the brighter star's value, else the other's
    const { src, at } = row(50, [{ x: 20.98, logL: -1.5 }, { x: 21.03, logL: 0.5 }]);
    const [dim, bright] = at;
    for (const [star, value] of [[bright, 0.9], [dim, 0.2]]) {
      const rule: CapacityRule = { by: 'position', position: (_, i) => (i === star ? value : undefined), faint: 3, bright: 12 };
      const region = new FactionRegion(PARAMS, def, nodeKey, 21);
      const balls: Ball[] = [region.firstBall({ x: 0, y: 0, z: 0 }), { x: 30, y: 0, z: 0, r: 20 }];
      for (const ball of balls) addBall(region, ball, [src], PARAMS, rule);
      const p = region.placeOfStar('r', dim);
      expect(region.placeOfStar('r', bright)).toBe(p);
      const once = placesOfAll([src], balls, rule);
      expect(region.capacities[p]).toBe(capacityFromPosition(value, 3, 12));
      expect(region.capacities[p]).toBe(once.capacities[once.starPlace.get('r')![dim]]);
    }
  });

  it('checks every place for the other factions once a ball fails after its places were added', () => {
    // a G star at 20.98 ly and an M star at 21.03 ly: A's region (a ball of 21 ly at 0, final) holds
    // the G star and settles it; B's (a ball at 42) holds the M star, and a ball whose links never
    // come (an error, too many pairs) brings the G star to that place
    const { src, at } = row(60, [{ x: 20.98, logL: 0.5 }, { x: 21.03, logL: -1.5 }]);
    const [g, m] = at;
    src.data.spec.fill(51);
    src.data.spec[g] = 42;
    src.data.spec[m] = 63;
    const defs: FactionDef[] = [
      { ...def, id: 'a', targets: ['G'], singleOnly: false, incomeStep: 1, maxColonies: 2 },
      { ...def, id: 'b', targets: ['K'], singleOnly: false, incomeStep: 1, startYear: 2100 },
    ];
    const homes = [0, 42];
    const regions = defs.map((d, i) => {
      const r = new FactionRegion(PARAMS, d, nodeKey, 21);
      addBall(r, r.firstBall({ x: homes[i], y: 0, z: 0 }), [src]);
      return r;
    });
    regions[0].finish();
    const home = (i: number) => regions[i].placeOfStar('r', Array.from({ length: src.data.count }, (_, k) => k).find((k) => src.data.positions[3 * k] === homes[i])!);
    const sims = regions.map((r, i) => new FactionSim(r.graph, home(i), defs[i], EXP2));
    const all = new FactionsSim(sims);
    all.advanceTo(2060);
    expect(sims[0].owned[regions[0].placeOfStar('r', g)]).toBe(COLONY);
    const pb = regions[1].placeOfStar('r', m);
    const ball: Ball = { x: 15, y: 0, z: 0, r: 10 };
    const batch = buildPlaces([src], { centre: ball, radius: ball.r, include: regions[1].include(ball), dt: REGION_DT, capacity: luminosity, nodeKey });
    const patch = regions[1].addPlaces(ball, batch, luminosity);
    expect(Array.from(patch.joined)).toEqual([pb]);
    // the region grows no more, as it is (the app's stopGrowing): only a check of every place
    // finds the G star in B's place
    regions[1].finish();
    all.stopGrowing(1);
    expect(sims[1].blocked[pb]).toBe(0);
    all.stopGrowing(1, true);
    expect(sims[1].blocked[pb]).toBe(1);
  });

  it('closes a system to the others once a colony gets another of its stars with a later ball', () => {
    // a system of a G star at (5, 0.5) in node r and a K star at (5.3, 0.5) in node n1, a row of K
    // stars every 2 ly. A (home at 0) settles the G star with a first ball that lacks n1 (a node
    // that could not be loaded then); B's final region (home at 40, starting in 2100) has the K
    // star but not the G star. A's next ball brings the K star to its colony
    const row = source('r', [...Array.from({ length: 36 }, (_, k) => ({ x: -10 + 2 * k, logL: -0.5 })), { x: 5, y: 0.5, logL: 0.5, system: 7 }]);
    const extra = source('n1', [{ x: 5.3, y: 0.5, logL: -1, system: 7 }]);
    row.data.spec.fill(51);
    row.data.spec[36] = 42;
    extra.data.spec[0] = 51;
    const defs: FactionDef[] = [
      { ...def, id: 'a', targets: ['G'], singleOnly: false, incomeStep: 1, maxColonies: 5 },
      { ...def, id: 'b', targets: ['K'], singleOnly: false, incomeStep: 1, startYear: 2100 },
    ];
    const a = new FactionRegion(PARAMS, defs[0], nodeKey, 21);
    addBall(a, a.firstBall({ x: 0, y: 0, z: 0 }), [row]);
    const b = new FactionRegion(PARAMS, defs[1], nodeKey, 21);
    addBall(b, b.firstBall({ x: 26.2, y: 0, z: 0 }), [row, extra]);
    b.finish();
    const homeA = a.placeOfStar('r', 5);
    const homeB = b.placeOfStar('r', 25);
    const sims = [new FactionSim(a.graph, homeA, defs[0], EXP2), new FactionSim(b.graph, homeB, defs[1], EXP2)];
    const all = new FactionsSim(sims);
    all.advanceTo(2090);
    const pA = a.placeOfStar('r', 36);
    const qB = b.placeOfStar('n1', 0);
    expect(sims[0].owned[pA]).toBe(COLONY);
    expect(b.placeOfStar('r', 36)).toBe(-1);
    expect(sims[1].blocked[qB]).toBe(0);
    const patch = addBall(a, { x: 15, y: 0, z: 0, r: 20 }, [row, extra]);
    expect(a.placeOfStar('n1', 0)).toBe(pA);
    expect(Array.from(patch.joined)).toContain(pA);
    sims[0].extend();
    all.grown(0, patch.from, patch.joined);
    // B's place of the K star is closed: the system is A's colony now
    expect(sims[1].blocked[qB]).toBe(1);
    a.finish();
    all.stopGrowing(0);
    all.advanceTo(2400);
    expect(sims[1].owned[qB]).toBe(0);
  });

  it('settles by the targets a failed ball left, also when it grew the region\'s arrays', () => {
    // a single G star at 20.98 ly at the edge of the first ball (21 ly); an M dwarf at 21.03 ly
    // beyond it makes it a pair (no place to settle with single stars only) with a second ball whose
    // links never come; that ball also brings 1,300 more stars, so the region's arrays grow
    const stars: Star[] = [];
    for (let x = -10; x <= 18; x += 2) stars.push({ x, logL: -0.5 });
    stars.push({ x: 20.98, logL: 0.5 }, { x: 21.03, logL: -1.5 });
    for (let i = 0; i < 13; i++) for (let j = 0; j < 13; j++) for (let k = 0; k < 8; k++) stars.push({ x: 26 + 1.5 * i, y: -9 + 1.5 * j, z: -5 + 1.5 * k, logL: -0.5 });
    const src = source('r', stars);
    src.data.spec.fill(51);
    const g = 15;
    src.data.spec[g] = 42;
    src.data.spec[g + 1] = 63;
    const fdef: FactionDef = { ...def, targets: ['G'], singleOnly: true, incomeStep: 1 };
    const region = new FactionRegion(PARAMS, fdef, nodeKey, 21);
    addBall(region, region.firstBall({ x: 0, y: 0, z: 0 }), [src]);
    const p = region.placeOfStar('r', g);
    expect(region.target[p]).toBe(1);
    const sim = new FactionSim(region.graph, region.placeOfStar('r', 5), fdef, EXP2);
    const all = new FactionsSim([sim]);
    const before = region.target;
    const ball: Ball = { x: 30, y: 0, z: 0, r: 20 };
    const batch = buildPlaces([src], { centre: ball, radius: ball.r, include: region.include(ball), dt: REGION_DT, capacity: luminosity, nodeKey });
    const patch = region.addPlaces(ball, batch, luminosity);
    expect(Array.from(patch.joined)).toEqual([p]);
    expect(region.target).not.toBe(before);
    expect(region.target[p]).toBe(0);
    // the region grows no more (as the app's stopGrowing after a failed ball)
    region.finish();
    all.stopGrowing(0, true);
    all.advanceTo(2400);
    expect(sim.owned[p]).toBe(0);
    expect(sim.colonies).toBe(1);
  });

  it('takes its stars where they are at its own date, however the clock has moved them', () => {
    const make = (dt: number) => {
      const nodes = field([60, 60, 20], 4);
      const r = rng(9);
      for (const n of nodes) {
        const d = n.data;
        d.base = d.positions.slice();
        d.vel = Float32Array.from({ length: 3 * d.count }, () => (r() - 0.5) * 2e-3);
        moveTo(d, dt);
      }
      const region = new FactionRegion(PARAMS, def, nodeKey, 20);
      addBall(region, region.firstBall({ x: 30, y: 30, z: 10 }), nodes);
      addBall(region, { x: 45, y: 30, z: 10, r: 20 }, nodes);
      return region;
    };
    const now = make(0);
    const later = make(300);
    expect(later.count).toBe(now.count);
    expect(later.positions.subarray(0, 3 * later.count)).toEqual(now.positions.subarray(0, 3 * now.count));
    expect(keyLinks(later.links, later.keys)).toEqual(keyLinks(now.links, now.keys));
    // a jump drawn from a place starts at its star where it is at the epoch and moves with it, as
    // the star is drawn at any date
    const at = () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });
    for (const p of [0, later.count - 1]) {
      const m = later.starMotion(p, at());
      expect(m).toEqual(now.starMotion(p, at()));
      expect(Math.hypot(m.vx, m.vy, m.vz)).toBeGreaterThan(0);
      let found = 0;
      later.forEachMember(p, (s, i) => {
        const d = s.data;
        if (d.base[3 * i] !== m.x || d.base[3 * i + 1] !== m.y || d.base[3 * i + 2] !== m.z) return;
        found++;
        for (let c = 0; c < 3; c++) expect(d.positions[3 * i + c]).toBeCloseTo([m.x, m.y, m.z][c] + 300 * [m.vx, m.vy, m.vz][c], 3);
      });
      expect(found).toBe(1);
    }
  });
});
