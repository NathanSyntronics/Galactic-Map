import { describe, expect, it } from 'vitest';
import { FactionRegion, ballRadius, type Ball } from '../../src/factions/region';
import { COLONY, FactionSim, FactionsSim, SOLAR_EMPIRE, STATION, colonyIncome, type FactionDef, type FactionGraph } from '../../src/factions/sim';
import { LinkKind, closePairs, computeJumpLinks, type JumpParams } from '../../src/network/jumps';
import { buildPlaces, computeNetwork, jumpMargin, type CapacityRule, type PlaceSource } from '../../src/network/places';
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
const PARAMS: JumpParams = { range: 2.5, hub: 1, kSun: 7, connect: true };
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
function addBall(region: FactionRegion, ball: Ball, sources: PlaceSource[], params = PARAMS) {
  const batch = buildPlaces(sources, { centre: ball, radius: ball.r, include: region.include(ball), capacity: luminosity, nodeKey });
  const patch = region.addPlaces(ball, batch);
  region.addLinks(patch, computeJumpLinks(patch.input, params));
  return patch;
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
    const region = new FactionRegion(9, { targets: ['F', 'G', 'K'], singleOnly: true }, nodeKey);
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
    const region = new FactionRegion(PARAMS.range, def, nodeKey, 20);
    const ball = region.firstBall({ x: 30, y: 30, z: 10 });
    const batch = buildPlaces(nodes, { centre: ball, radius: ball.r, include: region.include(ball), capacity: luminosity, nodeKey });
    const patch = region.addPlaces(ball, batch);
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
    const M = jumpMargin(PARAMS.range);
    for (let p = 0; p < region.count; p++) {
      const d = Math.hypot(region.positions[3 * p] - ball.x, region.positions[3 * p + 1] - ball.y, region.positions[3 * p + 2] - ball.z);
      expect(region.outer[p]).toBe(ball.r - d < M ? 1 : 0);
    }
    expect(ballRadius(9)).toBe(104);
    expect(ballRadius(4)).toBe(100);
    expect(ballRadius(40)).toBe(290);
  });

  it('grows ball by ball: the links of inner places stay, the network connects what the range connects', () => {
    const nodes = field([150, 70, 12], 2);
    // (jumps short enough to leave some stars apart)
    const params = { ...PARAMS, range: 1.9 };
    const make = () => {
      const region = new FactionRegion(params.range, def, nodeKey, 20);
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
    const check = new FactionRegion(params.range, def, nodeKey, 20);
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
      { x: 18, logL: -0.5, system: 3 },
      { x: 21, logL: 0.5, system: 3 },
      { x: 23, logL: -1 },
    ]);
    const region = new FactionRegion(PARAMS.range, { targets: ['G'], singleOnly: false }, nodeKey, 20);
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
      const r = new FactionRegion(params.range, factionDef(i), nodeKey, 16);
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
      all.grown(i, patch.from);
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
});
