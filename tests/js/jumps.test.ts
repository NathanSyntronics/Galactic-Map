import { describe, expect, it } from 'vitest';
import {
  CONNECT_AREA,
  LINK_RADIUS,
  closePairs,
  linkRadius,
  LinkKind,
  capacityFromLogL,
  capacityFromPosition,
  computeJumpLinks,
  linkDegrees,
  linksOfPlace,
  type JumpLinks,
  type JumpParams,
  type JumpPlaces,
} from '../../src/network/jumps';

const PARAMS: JumpParams = { range: 10, hub: 1, kSun: 7, connect: true };

function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function places(xyz: number[][], caps: number[], keys?: number[]): JumpPlaces {
  return { count: xyz.length, positions: new Float64Array(xyz.flat()), capacities: caps, keys };
}

/** A box of random stars, a lattice with many equal distances, a remote pair and a lone star. */
function cloud(seed: number, n = 700): JumpPlaces {
  const r = rng(seed);
  const xyz: number[][] = [];
  const caps: number[] = [];
  for (let i = 0; i < n; i++) {
    xyz.push([r() * 60, r() * 60, r() * 60]);
    caps.push(capacityFromLogL(-6 + 9 * r(), 3, 7, 12));
  }
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++)
      for (let k = 0; k < 4; k++) {
        xyz.push([100 + 3 * i, 3 * j, 3 * k]);
        caps.push(1 + ((i + j + k) % 4));
      }
  xyz.push([300, 0, 0], [306, 0, 0], [500, 500, 500]);
  caps.push(3, 0, 5);
  return places(xyz, caps);
}

function pos(p: JumpPlaces, i: number): [number, number, number] {
  return [p.positions[3 * i], p.positions[3 * i + 1], p.positions[3 * i + 2]];
}

/** All pairs within range, by brute force. */
function bruteCandidates(p: JumpPlaces, range: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = pos(p, i);
    for (let j = i + 1; j < p.count; j++) {
      const [u, v, w] = pos(p, j);
      const dx = x - u, dy = y - v, dz = z - w;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 <= range * range) out.push([i, j, Math.sqrt(d2)]);
    }
  }
  return out;
}

class Components {
  parent: number[];
  constructor(n: number) {
    this.parent = Array.from({ length: n }, (_, i) => i);
  }
  find(i: number): number {
    while (this.parent[i] !== i) i = this.parent[i] = this.parent[this.parent[i]];
    return i;
  }
  union(a: number, b: number): boolean {
    const ra = this.find(a), rb = this.find(b);
    if (ra === rb) return false;
    this.parent[rb] = ra;
    return true;
  }
}

/**
 * The specification written out plainly (docs/JUMP_NETWORK.md): preferences, two rounds of mutual
 * choice, then relative-neighbourhood pairs joined unless connected near them (or, without
 * connecting, the nearest candidate of a place without a first-round link).
 */
function reference(p: JumpPlaces, prm: JumpParams): string[] {
  const cand = bruteCandidates(p, prm.range);
  const n = p.count;
  const cap = Array.from(p.capacities, (c) => Math.max(0, Math.round(c) || 0));
  const kSun = Math.max(1, prm.kSun);
  const w = (i: number) => (cap[i] > 0 ? Math.pow(kSun / cap[i], prm.hub) : 0);
  const placeCmp = (i: number, j: number): number => {
    const a = [...pos(p, i), p.keys?.[i] ?? 0], b = [...pos(p, j), p.keys?.[j] ?? 0];
    for (let c = 0; c < 4; c++) if (a[c] !== b[c]) return a[c] < b[c] ? -1 : 1;
    return 0;
  };
  const ordered = (i: number, j: number) => (placeCmp(i, j) <= 0 ? [i, j] : [j, i]);
  const before = (i: number, j: number, d: number, k: number, l: number, e: number): boolean => {
    if (d !== e) return d < e;
    const [a, b] = ordered(i, j), [c, f] = ordered(k, l);
    return (placeCmp(a, c) || placeCmp(b, f)) < 0;
  };
  const key = (i: number, j: number) => `${Math.min(i, j)}-${Math.max(i, j)}`;
  const nb: { q: number; d: number }[][] = Array.from({ length: n }, () => []);
  const dist = new Map<string, number>();
  for (const [i, j, d] of cand) {
    nb[i].push({ q: j, d });
    nb[j].push({ q: i, d });
    dist.set(key(i, j), d);
  }
  const pref = nb.map((list) => list.slice().sort((x, y) => x.d * w(x.q) - y.d * w(y.q) || x.d - y.d || placeCmp(x.q, y.q)));
  const links = new Map<string, number>();
  const round = new Map<string, number>();
  const deg = new Array(n).fill(0);
  for (let t = 1; t <= 2; t++) {
    const spare = cap.map((c, i) => c - deg[i]);
    const chose = new Set<string>();
    for (let i = 0; i < n; i++) {
      let k = spare[i];
      for (const { q } of pref[i]) {
        if (k <= 0) break;
        if (links.has(key(i, q)) || spare[q] <= 0) continue;
        chose.add(`${i}>${q}`);
        k--;
      }
    }
    for (const [i, j] of cand) {
      if (chose.has(`${i}>${j}`) && chose.has(`${j}>${i}`)) {
        links.set(key(i, j), LinkKind.CAPACITY);
        round.set(key(i, j), t);
        deg[i]++;
        deg[j]++;
      }
    }
  }
  if (prm.connect) {
    const added: string[] = [];
    for (const [i, j, d] of cand) {
      if (links.has(key(i, j))) continue;
      // no place with pairs before this one to both its places
      let rng = true;
      for (const { q: x, d: dx } of nb[i]) {
        const dy = dist.get(key(j, x));
        if (x !== j && dy !== undefined && before(i, x, dx, i, j, d) && before(j, x, dy, i, j, d)) rng = false;
      }
      if (!rng) continue;
      // a path within the search area (ranges) of the midpoint through first-round links and pairs before this one
      const [a, b, c] = pos(p, i), [e, f, g] = pos(p, j);
      const mid = [(a + e) / 2, (b + f) / 2, (c + g) / 2];
      const r2 = ((prm.connectArea ?? CONNECT_AREA) * prm.range) ** 2;
      const inside = (x: number) => {
        const [u, v, z] = pos(p, x);
        return (u - mid[0]) ** 2 + (v - mid[1]) ** 2 + (z - mid[2]) ** 2 <= r2;
      };
      const seen = new Set([i]);
      const queue = [i];
      let found = false;
      while (queue.length && !found) {
        const x = queue.shift()!;
        for (const { q: y, d: dy } of nb[x]) {
          if (round.get(key(x, y)) !== 1 && !before(x, y, dy, i, j, d)) continue;
          if (seen.has(y) || !inside(y)) continue;
          if (y === j) found = true;
          seen.add(y);
          queue.push(y);
        }
      }
      if (!found) added.push(key(i, j));
    }
    for (const k of added) links.set(k, LinkKind.CONNECT);
  } else {
    for (let i = 0; i < n; i++) {
      if (!nb[i].length || nb[i].some(({ q }) => round.get(key(i, q)) === 1)) continue;
      const near = nb[i].slice().sort((x, y) => x.d - y.d || placeCmp(x.q, y.q))[0].q;
      if (!links.has(key(i, near))) links.set(key(i, near), LinkKind.ALONE);
    }
  }
  return [...links].map(([k, kind]) => `${k}:${kind}`).sort();
}

function linkList(l: JumpLinks): [number, number, number][] {
  return Array.from({ length: l.count }, (_, i) => [l.a[i], l.b[i], l.kind[i]] as [number, number, number]);
}

/** Link set as sorted strings "a-b:kind", with place indices mapped through `id`. */
function linkSet(l: JumpLinks, id: (i: number) => number = (i) => i): string[] {
  return linkList(l)
    .map(([a, b, k]) => {
      const [p, q] = [id(a), id(b)].sort((x, y) => x - y);
      return `${p}-${q}:${k}`;
    })
    .sort();
}

/** Each place's links as a sorted string of partner (mapped through `id`) and kind. */
function linksByPlace(l: JumpLinks, n: number, id: (i: number) => number = (i) => i): string[] {
  const own: string[][] = Array.from({ length: n }, () => []);
  for (const [a, b, k] of linkList(l)) {
    own[a].push(`${id(b)}:${k}`);
    own[b].push(`${id(a)}:${k}`);
  }
  return own.map((x) => x.sort().join(' '));
}

function shuffled(p: JumpPlaces, seed: number): { places: JumpPlaces; orig: number[] } {
  const r = rng(seed);
  const orig = Array.from({ length: p.count }, (_, i) => i);
  for (let i = orig.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [orig[i], orig[j]] = [orig[j], orig[i]];
  }
  return {
    places: {
      count: p.count,
      positions: new Float64Array(orig.flatMap((i) => pos(p, i))),
      capacities: orig.map((i) => p.capacities[i]),
      keys: p.keys ? orig.map((i) => p.keys![i]) : undefined,
    },
    orig,
  };
}

describe('capacity', () => {
  it('is piecewise linear in log L with the anchors of the specification', () => {
    expect(capacityFromLogL(-5, 3, 7, 12)).toBe(3);
    expect(capacityFromLogL(-4.5, 3, 7, 12)).toBe(3);
    expect(capacityFromLogL(-2, 3, 7, 12)).toBe(5);
    expect(capacityFromLogL(0, 3, 7, 12)).toBe(7);
    expect(capacityFromLogL(1.4, 3, 7, 12)).toBe(12);
    expect(capacityFromLogL(1.5, 3, 7, 12)).toBe(12);
    expect(capacityFromLogL(4, 3, 7, 12)).toBe(12);
    expect(capacityFromLogL(0.75, 3, 7, 12)).toBe(10);
    expect(capacityFromLogL(Number.NaN, 3, 7, 12)).toBe(3);
    expect(capacityFromLogL(-1, 0, 0, 0)).toBe(0);
  });

  it('follows the position on an attribute scale', () => {
    expect(capacityFromPosition(0, 3, 12)).toBe(3);
    expect(capacityFromPosition(1, 3, 12)).toBe(12);
    expect(capacityFromPosition(0.5, 3, 12)).toBe(8);
    expect(capacityFromPosition(2, 3, 12)).toBe(12);
    expect(capacityFromPosition(Number.NaN, 3, 12)).toBe(3);
    expect(capacityFromPosition(1, 12, 3)).toBe(3);
  });
});

describe('jump links', () => {
  it('links only candidates, respects capacities, leaves nobody alone and connects what the range connects', () => {
    const p = cloud(1);
    const l = computeJumpLinks(p, PARAMS);
    const cand = bruteCandidates(p, PARAMS.range);
    expect(l.overflow).toBe(false);
    expect(l.candidates).toBe(cand.length);
    const dist = new Map(cand.map(([i, j, d]) => [`${i}-${j}`, d]));

    const seen = new Set<string>();
    for (let i = 0; i < l.count; i++) {
      const key = `${l.a[i]}-${l.b[i]}`;
      expect(l.a[i]).toBeLessThan(l.b[i]);
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      expect(dist.has(key)).toBe(true);
      expect(l.length[i]).toBeCloseTo(dist.get(key)!, 4);
      expect(l.length[i]).toBeLessThanOrEqual(PARAMS.range + 1e-6);
    }

    const deg0 = linkDegrees(l, p.count, LinkKind.CAPACITY);
    const deg = linkDegrees(l, p.count);
    for (let i = 0; i < p.count; i++) expect(deg0[i]).toBeLessThanOrEqual(p.capacities[i]);
    for (let i = 0; i < l.count; i++) {
      if (l.kind[i] === LinkKind.ALONE) expect(Math.min(deg0[l.a[i]], deg0[l.b[i]])).toBe(0);
    }
    const hasCandidate = new Set(cand.flatMap(([i, j]) => [i, j]));
    for (let i = 0; i < p.count; i++) expect(deg[i] > 0).toBe(hasCandidate.has(i));
    // the zero-capacity star of the remote pair is linked anyway
    expect(deg[p.count - 2]).toBe(1);
    expect(deg[p.count - 1]).toBe(0);

    // same components as the range graph; at least as many connection links as the capacity links
    // leave groups apart (more where groups are joined only far away)
    const range = new Components(p.count);
    for (const [i, j] of cand) range.union(i, j);
    const net = new Components(p.count);
    const capacityOnly = new Components(p.count);
    let parts = p.count;
    for (const [a, b, k] of linkList(l)) {
      net.union(a, b);
      if (k !== LinkKind.CONNECT && capacityOnly.union(a, b)) parts--;
    }
    let rangeParts = p.count;
    const r2 = new Components(p.count);
    for (const [i, j] of cand) if (r2.union(i, j)) rangeParts--;
    for (const [i, j] of cand) expect(net.find(i)).toBe(net.find(j));
    for (let i = 0; i < p.count; i++)
      for (const j of [0, 300, p.count - 3]) expect(net.find(i) === net.find(j)).toBe(range.find(i) === range.find(j));
    expect(linkList(l).filter(([, , k]) => k === LinkKind.CONNECT).length).toBeGreaterThanOrEqual(parts - rangeParts);
    expect(parts - rangeParts).toBeGreaterThan(0);
  });

  it('gives exactly the links of a plain implementation of the specification', () => {
    for (const seed of [21, 22, 23]) {
      const p = cloud(seed, 400);
      for (const params of [PARAMS, { ...PARAMS, hub: 0 }, { ...PARAMS, hub: 2, kSun: 5 }, { ...PARAMS, range: 4.5, connect: false }, { ...PARAMS, connectArea: 1 }, { ...PARAMS, connectArea: 5.5 }]) {
        expect(linkSet(computeJumpLinks(p, params))).toEqual(reference(p, params));
      }
    }
    // a lattice: almost every distance and cost is tied
    const xyz: number[][] = [];
    const caps: number[] = [];
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < 6; j++)
        for (let k = 0; k < 6; k++) {
          xyz.push([2 * i, 2 * j, 2 * k]);
          caps.push([0, 1, 2, 3, 7][(i * 7 + j * 3 + k) % 5]);
        }
    const lattice = places(xyz, caps);
    for (const params of [PARAMS, { ...PARAMS, hub: 0, range: 2 }, { ...PARAMS, range: 3 }]) {
      expect(linkSet(computeJumpLinks(lattice, params))).toEqual(reference(lattice, params));
    }
  });

  it('adds no connection links when connecting is off, keeps the capacity links and leaves nobody alone', () => {
    const p = cloud(2);
    const on = computeJumpLinks(p, PARAMS);
    const off = computeJumpLinks(p, { ...PARAMS, connect: false });
    expect(linkList(off).some(([, , k]) => k === LinkKind.CONNECT)).toBe(false);
    expect(linkList(on).some(([, , k]) => k === LinkKind.ALONE)).toBe(false);
    const capacity = (l: JumpLinks) => linkSet(l).filter((x) => x.endsWith(`:${LinkKind.CAPACITY}`));
    expect(capacity(off)).toEqual(capacity(on));
    const deg = linkDegrees(off, p.count);
    const hasCandidate = new Set(bruteCandidates(p, PARAMS.range).flatMap(([i, j]) => [i, j]));
    for (let i = 0; i < p.count; i++) expect(deg[i] > 0).toBe(hasCandidate.has(i));
  });

  it('follows the steps on a small example', () => {
    // A - C - B on a line, capacity 1 each: C prefers A (the tie goes to the stable order), so A and C
    // choose each other; B is left without a capacity link and joins C (connect, or nobody alone)
    const p = places([[0, 0, 0], [2, 0, 0], [1, 0, 0]], [1, 1, 1]);
    const l = computeJumpLinks(p, { range: 1.5, hub: 0, kSun: 7, connect: true });
    expect(linkSet(l)).toEqual([`0-2:${LinkKind.CAPACITY}`, `1-2:${LinkKind.CONNECT}`]);
    const alone = computeJumpLinks(p, { range: 1.5, hub: 0, kSun: 7, connect: false });
    expect(linkSet(alone)).toEqual([`0-2:${LinkKind.CAPACITY}`, `1-2:${LinkKind.ALONE}`]);
    // a chain of four: 0-1 choose each other in the first round, 2-3 in the second; the pair 1-2
    // joins them (its places are connected near it by no first-round link)
    const chain = places([[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0]], [1, 1, 1, 1]);
    const c = computeJumpLinks(chain, { range: 1.5, hub: 0, kSun: 7, connect: true });
    expect(linkSet(c)).toEqual([`0-1:${LinkKind.CAPACITY}`, `1-2:${LinkKind.CONNECT}`, `2-3:${LinkKind.CAPACITY}`]);
    // without connecting, 2 (no first-round link) takes its nearest candidate, 1 by the stable order
    const off = computeJumpLinks(chain, { range: 1.5, hub: 0, kSun: 7, connect: false });
    expect(linkSet(off)).toEqual([`0-1:${LinkKind.CAPACITY}`, `1-2:${LinkKind.ALONE}`, `2-3:${LinkKind.CAPACITY}`]);
  });

  it('serves big places first with the hub preference', () => {
    // ten faint stars on a ring, a bright star above its centre, a bit farther than second neighbours
    const xyz: number[][] = [];
    for (let i = 0; i < 10; i++) xyz.push([5 * Math.cos((i * Math.PI) / 5), 5 * Math.sin((i * Math.PI) / 5), 0]);
    xyz.push([0, 0, 4]);
    const p = places(xyz, [...Array(10).fill(3), 12]);
    const hubDegree = (hub: number) => linkDegrees(computeJumpLinks(p, { ...PARAMS, hub }), p.count)[10];
    expect(hubDegree(1)).toBe(10);
    expect(hubDegree(2)).toBe(10);
    expect(hubDegree(0)).toBeLessThanOrEqual(4);
  });

  it('does not depend on the input order', () => {
    const p = cloud(3);
    for (const params of [PARAMS, { ...PARAMS, hub: 0 }, { ...PARAMS, hub: 2, connect: false }, { ...PARAMS, range: 4 }]) {
      const l = computeJumpLinks(p, params);
      for (const seed of [11, 12]) {
        const s = shuffled(p, seed);
        expect(linkSet(computeJumpLinks(s.places, params), (i) => s.orig[i])).toEqual(linkSet(l));
      }
    }
  });

  it('gives every place at least its link radius inside a part of space the links of the whole', () => {
    // (what the map, routes and faction regions rely on: the links never depend on what was computed)
    const r = rng(17);
    const xyz: number[][] = [];
    const caps: number[] = [];
    for (let i = 0; i < 6000; i++) {
      xyz.push([r() * 70, r() * 70, r() * 70]);
      caps.push(capacityFromLogL(-6 + 9 * r(), 2, 5, 9));
    }
    const all = places(xyz, caps);
    for (const params of [
      { ...PARAMS, range: 4 },
      { ...PARAMS, range: 4, connect: false },
      { ...PARAMS, range: 3, hub: 2 },
      { ...PARAMS, range: 4, connectArea: 1.5 },
      { ...PARAMS, range: 3, connectArea: 5 },
    ]) {
      const whole = linksByPlace(computeJumpLinks(all, params), all.count);
      for (const c of [[35, 35, 35], [22, 40, 31], [45, 28, 50]]) {
        const radius = Math.max(24, linkRadius(params) * params.range + 8);
        const idx = xyz.map((p, i) => [i, Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2])]).filter(([, d]) => d <= radius);
        const part = places(idx.map(([i]) => xyz[i]), idx.map(([i]) => caps[i]));
        const own = linksByPlace(computeJumpLinks(part, params), part.count, (k) => idx[k][0]);
        let deep = 0;
        idx.forEach(([i, d], k) => {
          if (radius - d < linkRadius(params) * params.range) return;
          deep++;
          expect(own[k]).toBe(whole[i]);
        });
        expect(deep).toBeGreaterThan(5);
      }
    }
  });

  it('adds fewer connection links the wider it looks for a detour, and still connects what the range connects', () => {
    const p = cloud(5, 900);
    const components = (pairs: [number, number][]) => {
      const parent = Array.from({ length: p.count }, (_, i) => i);
      const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
      for (const [a, b] of pairs) parent[find(a)] = find(b);
      return new Set(parent.map((_, i) => find(i))).size;
    };
    const close = closePairs(p.positions, p.count, PARAMS.range);
    const want = components(Array.from({ length: close.count }, (_, i) => [close.a[i], close.b[i]]));
    let last: string[] | null = null;
    for (const connectArea of [1, 2, 3, 4.5, 6]) {
      const l = computeJumpLinks(p, { ...PARAMS, connectArea });
      const connect = linkSet(l).filter((x) => x.endsWith(`:${LinkKind.CONNECT}`));
      // a wider area finds every detour a narrower one does: its connection links are some of those
      if (last) {
        expect(connect.every((x) => last!.includes(x))).toBe(true);
        expect(connect.length).toBeLessThanOrEqual(last.length);
      }
      expect(components(linkList(l).map(([a, b]) => [a, b] as [number, number]))).toBe(want);
      last = connect;
    }
    expect(linkRadius({ connect: true })).toBe(LINK_RADIUS);
    expect(LINK_RADIUS).toBe(4.5);
    expect([1, 2, 2.5, 3, 6].map((connectArea) => linkRadius({ connect: true, connectArea }))).toEqual([4, 4, 4, 4.5, 7.5]);
    expect(linkRadius({ connect: false, connectArea: 6 })).toBe(4);
  });

  it('breaks ties between coincident places by their keys', () => {
    const p = places([[1, 2, 3], [1, 2, 3], [1, 2, 3], [1, 2, 3]], [1, 1, 1, 1], [40, 10, 30, 20]);
    const l = computeJumpLinks(p, { range: 1, hub: 0, kSun: 7, connect: true });
    // keys 10-20 choose each other first, 30-40 in the second round; the relative-neighbourhood
    // pairs 10-30 and 10-40 join them (only first-round links count as connected near them)
    expect(linkSet(l)).toEqual([`0-1:${LinkKind.CONNECT}`, `0-2:${LinkKind.CAPACITY}`, `1-2:${LinkKind.CONNECT}`, `1-3:${LinkKind.CAPACITY}`]);
    expect(Array.from(l.length)).toEqual([0, 0, 0, 0]);
    for (const seed of [1, 2, 3]) {
      const s = shuffled(p, seed);
      expect(linkSet(computeJumpLinks(s.places, { range: 1, hub: 0, kSun: 7, connect: true }), (i) => s.orig[i])).toEqual(linkSet(l));
    }
  });

  it('handles empty input, a single place, no range and invalid positions', () => {
    const none = computeJumpLinks(places([], []), PARAMS);
    expect(none.count).toBe(0);
    expect(none.overflow).toBe(false);
    expect(computeJumpLinks(places([[0, 0, 0]], [7]), PARAMS).count).toBe(0);
    expect(computeJumpLinks(places([[0, 0, 0], [1, 0, 0]], [7, 7]), { ...PARAMS, range: 0 }).count).toBe(0);
    const l = computeJumpLinks(places([[0, 0, 0], [Number.NaN, 0, 0], [1, 0, 0]], [7, 7, 7]), PARAMS);
    expect(linkSet(l)).toEqual([`0-2:${LinkKind.CAPACITY}`]);
  });

  it('finds all candidates when far apart groups force bigger grid cells', () => {
    const r = rng(9);
    const xyz: number[][] = [];
    for (let g = 0; g < 3; g++) for (let i = 0; i < 40; i++) xyz.push([g * 1e6 + r() * 8, r() * 8, g * -3e5 + r() * 8]);
    const p = places(xyz, xyz.map(() => 4));
    const l = computeJumpLinks(p, { ...PARAMS, range: 2 });
    expect(l.candidates).toBe(bruteCandidates(p, 2).length);
  });

  it('gives up beyond the candidate limit', () => {
    const p = cloud(4);
    const l = computeJumpLinks(p, { ...PARAMS, maxCandidates: 100 });
    expect(l.overflow).toBe(true);
    expect(l.count).toBe(0);
    const all = computeJumpLinks(p, PARAMS);
    expect(computeJumpLinks(p, { ...PARAMS, maxCandidates: all.candidates }).overflow).toBe(false);
  });

  it('lists the links of one place, nearest first', () => {
    const p = places([[0, 0, 0], [3, 0, 0], [0, 1, 0], [0, 0, 2]], [3, 3, 3, 3]);
    const l = computeJumpLinks(p, PARAMS);
    expect(linksOfPlace(l, 0).map((x) => [x.partner, x.length])).toEqual([
      [2, 1],
      [3, 2],
      [1, 3],
    ]);
    expect(linkDegrees(l, 4)[0]).toBe(3);
    expect(linksOfPlace(l, 1).every((x) => x.kind === LinkKind.CAPACITY)).toBe(true);
  });

  it('computes 150 000 places quickly', () => {
    const n = 150_000;
    const r = rng(5);
    const radius = Math.cbrt(n / (0.004 * (4 / 3) * Math.PI));
    const xyz = new Float32Array(3 * n);
    const caps = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      let x, y, z;
      do {
        x = 2 * r() - 1;
        y = 2 * r() - 1;
        z = 2 * r() - 1;
      } while (x * x + y * y + z * z > 1);
      xyz.set([x * radius - 3000, y * radius, z * radius + 50], 3 * i);
      caps[i] = capacityFromLogL(-4 + 4 * r(), 3, 7, 12);
    }
    const t0 = performance.now();
    const l = computeJumpLinks({ count: n, positions: xyz, capacities: caps }, PARAMS);
    const ms = performance.now() - t0;
    expect(l.candidates).toBeGreaterThan(1_000_000);
    expect(l.count).toBeGreaterThan(n);
    expect(ms).toBeLessThan(2500);
  }, 20_000);
});
