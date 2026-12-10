/**
 * Jump network: links between places (single stars or multiple systems) that are at most a jump
 * range apart. Pure computation as specified in docs/JUMP_NETWORK.md; no three.js, no DOM.
 */

/** Why a link exists. */
export const LinkKind = {
  /** Step 1: both places chose each other (rounds of mutual choice within their capacities). */
  CAPACITY: 0,
  /** Without connect: a place without a first-round capacity link gets one to its nearest candidate. */
  ALONE: 1,
  /** Step 2 (connect): a relative-neighbourhood pair whose places are not connected near it. */
  CONNECT: 2,
} as const;
export type LinkKind = (typeof LinkKind)[keyof typeof LinkKind];

/** log10 L/Lsun at and below which a place gets the faint capacity. */
export const FAINT_LOGL = -4.5;
/** log10 L/Lsun at and above which a place gets the bright capacity. */
export const BRIGHT_LOGL = 1.5;

/** Capacity by luminosity: faint at log L <= -4.5, sun at 0, bright at >= 1.5, linear between. */
export function capacityFromLogL(logL: number, faint: number, sun: number, bright: number): number {
  let k: number;
  if (!(logL > FAINT_LOGL)) k = faint;
  else if (logL < 0) k = faint + ((sun - faint) * (logL - FAINT_LOGL)) / -FAINT_LOGL;
  else if (logL < BRIGHT_LOGL) k = sun + ((bright - sun) * logL) / BRIGHT_LOGL;
  else k = bright;
  return Math.max(0, Math.round(k));
}

/** Capacity by attribute: t (0..1) is the value's position on the attribute's scale. */
export function capacityFromPosition(t: number, faint: number, bright: number): number {
  const u = Number.isFinite(t) ? Math.min(Math.max(t, 0), 1) : 0;
  return Math.max(0, Math.round(faint + u * (bright - faint)));
}

export interface JumpPlaces {
  count: number;
  /** x, y, z per place in light years; places with a non-finite coordinate take no part. */
  positions: ArrayLike<number>;
  /** Wanted number of capacity links per place (integers >= 0). */
  capacities: ArrayLike<number>;
  /** Optional tie-break key per place, compared after the coordinates (for coincident places). */
  keys?: ArrayLike<number>;
}

export interface JumpParams {
  /** Jump range in light years; pairs at most this far apart are candidates. */
  range: number;
  /** Hub preference h (0 = pure distance). */
  hub: number;
  /** Capacity of the Sun (jumpSun); at least 1 is used. */
  kSun: number;
  /** Step 3: connect everything the range connects. */
  connect: boolean;
  /**
   * Step 3 looks for a detour within this many jump ranges of a pair's midpoint (jumpConnectArea,
   * default CONNECT_AREA); the larger, the fewer links it adds and the farther the links reach.
   */
  connectArea?: number;
  /** Give up (overflow) when there are more candidate pairs than this. */
  maxCandidates?: number;
}

export interface JumpLinks {
  count: number;
  /** Place indices of the two ends, a < b. */
  a: Uint32Array;
  b: Uint32Array;
  length: Float32Array;
  kind: Uint8Array;
  /** Number of candidate pairs. */
  candidates: number;
  /** True when maxCandidates was exceeded; there are no links then. */
  overflow: boolean;
}

function emptyLinks(candidates: number, overflow: boolean): JumpLinks {
  return {
    count: 0,
    a: new Uint32Array(0),
    b: new Uint32Array(0),
    length: new Float32Array(0),
    kind: new Uint8Array(0),
    candidates,
    overflow,
  };
}

// ------------------------------------------------------------------ candidates

/** Places ordered by grid cell; internal index u is the position in this order. */
interface Grid {
  /** Place index of u. */
  place: Uint32Array;
  x: Float64Array;
  y: Float64Array;
  z: Float64Array;
}

/** Candidate pairs u < v (grid order). */
interface Candidates {
  count: number;
  u: Uint32Array;
  v: Uint32Array;
}

/** Cell budget of the grid; a larger box gets bigger cells. */
const CELLS_PER_PLACE = 4;
const MIN_CELLS = 1 << 16;

/**
 * All pairs at most `range` apart via a uniform grid (cell size = range, larger only for very
 * sparse boxes). Places are sorted by cell, so the 3 neighbour cells of a row are one contiguous
 * run and every pair of cells is visited once (half stencil). Null when more than `max` pairs.
 */
function findCandidates(
  pos: ArrayLike<number>,
  n: number,
  range: number,
  max: number,
  perPlace = 12,
): { grid: Grid; cand: Candidates } | null {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let valid = 0;
  for (let i = 0; i < n; i++) {
    const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    valid++;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  const grid: Grid = {
    place: new Uint32Array(valid),
    x: new Float64Array(valid),
    y: new Float64Array(valid),
    z: new Float64Array(valid),
  };
  const empty: Candidates = { count: 0, u: new Uint32Array(0), v: new Uint32Array(0) };
  if (valid < 2 || !(range > 0) || !Number.isFinite(range)) return { grid, cand: empty };

  // slightly larger than the range, so rounding never puts a pair two cells apart
  let s = range * (1 + 1e-9);
  const limit = Math.max(MIN_CELLS, CELLS_PER_PLACE * valid);
  let nx: number, ny: number, nz: number;
  for (;;) {
    nx = Math.floor((maxX - minX) / s) + 1;
    ny = Math.floor((maxY - minY) / s) + 1;
    nz = Math.floor((maxZ - minZ) / s) + 1;
    if (nx * ny * nz <= limit) break;
    s *= 1.25;
  }
  const cells = nx * ny * nz;

  // counting sort of the places by cell
  const cellOf = new Int32Array(n).fill(-1);
  const start = new Int32Array(cells + 1);
  for (let i = 0; i < n; i++) {
    const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    const ix = Math.min(nx - 1, Math.floor((x - minX) / s));
    const iy = Math.min(ny - 1, Math.floor((y - minY) / s));
    const iz = Math.min(nz - 1, Math.floor((z - minZ) / s));
    const c = ix + nx * (iy + ny * iz);
    cellOf[i] = c;
    start[c + 1]++;
  }
  for (let c = 0; c < cells; c++) start[c + 1] += start[c];
  const fill = start.slice(0, cells);
  const { place, x: sx, y: sy, z: sz } = grid;
  for (let i = 0; i < n; i++) {
    const c = cellOf[i];
    if (c < 0) continue;
    const u = fill[c]++;
    place[u] = i;
    sx[u] = pos[3 * i];
    sy[u] = pos[3 * i + 1];
    sz[u] = pos[3 * i + 2];
  }

  let size = Math.min(Math.max(valid * perPlace, 1024), max + 1);
  let cu = new Uint32Array(size);
  let cv = new Uint32Array(size);
  let m = 0;
  const r2 = range * range;
  // runs of partner places: [0] the own row from u + 1, then up to 4 rows ahead
  const lo = new Int32Array(5);
  const hi = new Int32Array(5);
  for (let iz = 0; iz < nz; iz++) {
    for (let iy = 0; iy < ny; iy++) {
      const row = nx * (iy + ny * iz);
      for (let ix = 0; ix < nx; ix++) {
        const c = row + ix;
        const s0 = start[c], e0 = start[c + 1];
        if (s0 === e0) continue;
        const xlo = ix > 0 ? ix - 1 : 0;
        const xhi = ix + 1 < nx ? ix + 2 : ix + 1;
        hi[0] = start[row + xhi];
        let runs = 1;
        if (iy + 1 < ny) {
          const r = row + nx;
          lo[runs] = start[r + xlo];
          hi[runs++] = start[r + xhi];
        }
        if (iz + 1 < nz) {
          for (let jy = iy > 0 ? iy - 1 : 0, ey = iy + 1 < ny ? iy + 1 : iy; jy <= ey; jy++) {
            const r = nx * (jy + ny * (iz + 1));
            lo[runs] = start[r + xlo];
            hi[runs++] = start[r + xhi];
          }
        }
        for (let u = s0; u < e0; u++) {
          const x = sx[u], y = sy[u], z = sz[u];
          lo[0] = u + 1;
          for (let k = 0; k < runs; k++) {
            for (let v = lo[k], e = hi[k]; v < e; v++) {
              const dx = x - sx[v], dy = y - sy[v], dz = z - sz[v];
              const d2 = dx * dx + dy * dy + dz * dz;
              if (d2 > r2) continue;
              if (m === size) {
                if (m > max) return null;
                size = Math.min(size * 2, max + 1);
                const nu = new Uint32Array(size), nv = new Uint32Array(size);
                nu.set(cu);
                nv.set(cv);
                cu = nu;
                cv = nv;
              }
              cu[m] = u;
              cv[m] = v;
              m++;
            }
          }
        }
      }
    }
  }
  if (m > max) return null;
  return { grid, cand: { count: m, u: cu, v: cv } };
}

/** Pairs of points (indices a < b) at most `distance` apart, e.g. places to merge. */
export function closePairs(pos: ArrayLike<number>, n: number, distance: number): { count: number; a: Uint32Array; b: Uint32Array } {
  const found = findCandidates(pos, n, distance, Infinity, 0)!;
  const { grid, cand } = found;
  const a = new Uint32Array(cand.count);
  const b = new Uint32Array(cand.count);
  for (let j = 0; j < cand.count; j++) {
    const p = grid.place[cand.u[j]], q = grid.place[cand.v[j]];
    a[j] = p < q ? p : q;
    b[j] = p < q ? q : p;
  }
  return { count: cand.count, a, b };
}

// ------------------------------------------------------------------ sorting


// ------------------------------------------------------------------ network

/** Rounds of mutual choice of the capacity links (each adds two jump ranges to LINK_RADIUS). */
const CHOICE_ROUNDS = 2;
/**
 * Default search area of the connect step (jumpConnectArea): it looks for a path between a
 * pair's places within this many jump ranges of its midpoint, and adds the pair where there is
 * none. The larger, the fewer links it adds beside a detour that exists anyway, and beyond 2.5
 * the larger the link radius.
 */
export const CONNECT_AREA = 3;

/** The connect step's search area of these parameters (CONNECT_AREA unless a positive one is set). */
function connectAreaOf(p: { connectArea?: number }): number {
  const a = p.connectArea;
  return a !== undefined && Number.isFinite(a) && a > 0 ? a : CONNECT_AREA;
}

/**
 * The rule is local: every link of a place depends only on the places within this many jump
 * ranges of it, so a network computed for a part of space has the links of the whole sky for the
 * places at least this far inside it, whatever was computed before or around it. A place's
 * preferences depend on its candidates (1 range); a first-round link on both places' preferences
 * (2); a place's capacity left after it on its links (2); a second-round choice on the capacity
 * left of the candidates (3), a second-round link on both places' choices (4). The connect step:
 * the RNG test looks within the pair (1); the path search stays within the search area A of the
 * midpoint (A + 0.5 from either place) and uses the first-round links between places there, which
 * depend on the places within one range of them: A + 1.5. Nobody alone (without connect): a
 * place's first-round links (2), from its nearest candidate's side 3. `connect` unset counts as on.
 */
export function linkRadius(p: { connect?: boolean; connectArea?: number }): number {
  return Math.max(2 * CHOICE_ROUNDS, p.connect === false ? 3 : connectAreaOf(p) + 1.5);
}

/** The link radius of the default settings (connect on, CONNECT_AREA). */
export const LINK_RADIUS = linkRadius({ connect: true });

/**
 * Links of the jump network (docs/JUMP_NETWORK.md, "Which links"). The time grows with the
 * number of candidate pairs, about 0.2 µs each (150k places at 10 ly: 1.2M pairs, ~0.25 s).
 */
export function computeJumpLinks(places: JumpPlaces, params: JumpParams): JumpLinks {
  const found = findCandidates(places.positions, places.count, params.range, params.maxCandidates ?? Infinity);
  if (!found) return emptyLinks(0, true);
  const { grid, cand } = found;
  const m = cand.count;
  if (m === 0) return emptyLinks(0, false);
  const { place, x: px, y: py, z: pz } = grid;
  const n = place.length;
  const cu = cand.u, cv = cand.v;
  const keys = places.keys;

  // same arithmetic as the candidate search, so equal pairs give equal distances
  const dist = (u: number, v: number): number => {
    const dx = px[u] - px[v], dy = py[u] - py[v], dz = pz[u] - pz[v];
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  };
  // stable order of places (coordinates, then key), for ties
  const placeCmp = (p: number, q: number): number => {
    if (p === q) return 0;
    if (px[p] !== px[q]) return px[p] < px[q] ? -1 : 1;
    if (py[p] !== py[q]) return py[p] < py[q] ? -1 : 1;
    if (pz[p] !== pz[q]) return pz[p] < pz[q] ? -1 : 1;
    if (keys) {
      const u = keys[place[p]], v = keys[place[q]];
      if (u !== v) return u < v ? -1 : 1;
    }
    return 0;
  };
  // the order of pairs: by length, then by their places in the stable order (a total order, also
  // for equal lengths)
  const before = (u1: number, v1: number, d1: number, u2: number, v2: number, d2: number): boolean => {
    if (d1 !== d2) return d1 < d2;
    if (placeCmp(u1, v1) > 0) [u1, v1] = [v1, u1];
    if (placeCmp(u2, v2) > 0) [u2, v2] = [v2, u2];
    return (placeCmp(u1, u2) || placeCmp(v1, v2)) < 0;
  };

  // capacity (wanted links) and hub weight w = (kSun / capacity)^h of each place
  const kSun = Number.isFinite(params.kSun) ? Math.max(1, params.kSun) : 1;
  const h = Number.isFinite(params.hub) ? Math.max(0, params.hub) : 0;
  const cap = new Int32Array(n);
  const w = new Float64Array(n);
  for (let u = 0; u < n; u++) {
    const k = Math.max(0, Math.round(places.capacities[place[u]]) || 0);
    cap[u] = k;
    w[u] = k > 0 ? Math.pow(kSun / k, h) : 0;
  }
  const d = new Float64Array(m);
  for (let j = 0; j < m; j++) d[j] = dist(cu[j], cv[j]);
  const partner = (j: number, u: number): number => (cu[j] === u ? cv[j] : cu[j]);

  // each place's candidate pairs, in its order of preference: the pair's cost d * w_u * w_v
  // (w_u is the place's own, so: d * w of the partner), then the distance, then the partner's
  // stable order
  const start = new Int32Array(n + 1);
  for (let j = 0; j < m; j++) {
    start[cu[j] + 1]++;
    start[cv[j] + 1]++;
  }
  for (let u = 0; u < n; u++) start[u + 1] += start[u];
  const adj = new Int32Array(2 * m);
  const next = start.slice(0, n);
  for (let j = 0; j < m; j++) {
    adj[next[cu[j]]++] = j;
    adj[next[cv[j]]++] = j;
  }
  for (let u = 0; u < n; u++) {
    for (let i = start[u] + 1, e = start[u + 1]; i < e; i++) {
      const j = adj[i];
      const pj = partner(j, u);
      const cj = d[j] * w[pj];
      let k = i - 1;
      for (; k >= start[u]; k--) {
        const q = adj[k];
        const pq = partner(q, u);
        const cq = d[q] * w[pq];
        if (cq < cj || (cq === cj && (d[q] < d[j] || (d[q] === d[j] && placeCmp(pq, pj) < 0)))) break;
        adj[k + 1] = q;
      }
      adj[k + 1] = j;
    }
  }

  // links (each a candidate pair, at most once)
  const la = new Uint32Array(m);
  const lb = new Uint32Array(m);
  const lk = new Uint8Array(m);
  const linked = new Uint8Array(m);
  let count = 0;
  const link = (j: number, kind: LinkKind): void => {
    linked[j] = 1;
    la[count] = cu[j];
    lb[count] = cv[j];
    lk[count++] = kind;
  };

  // 1. capacity links: rounds of mutual choice. Each place with capacity left chooses that many of
  // the candidates it likes best among those with capacity left (and not linked to it yet); a pair
  // both choose becomes a link. So no place gets more than its capacity.
  const round = new Uint8Array(m);
  const linkDeg = new Int32Array(n);
  const spare = new Int32Array(n);
  const choseU = new Uint8Array(m);
  const choseV = new Uint8Array(m);
  for (let t = 1; t <= CHOICE_ROUNDS; t++) {
    for (let u = 0; u < n; u++) spare[u] = cap[u] - linkDeg[u];
    choseU.fill(0);
    choseV.fill(0);
    for (let u = 0; u < n; u++) {
      let k = spare[u];
      for (let i = start[u], e = start[u + 1]; i < e && k > 0; i++) {
        const j = adj[i];
        if (round[j] || spare[partner(j, u)] <= 0) continue;
        if (cu[j] === u) choseU[j] = 1;
        else choseV[j] = 1;
        k--;
      }
    }
    for (let j = 0; j < m; j++) {
      if (!choseU[j] || !choseV[j]) continue;
      round[j] = t;
      linkDeg[cu[j]]++;
      linkDeg[cv[j]]++;
      link(j, LinkKind.CAPACITY);
    }
  }

  if (params.connect) {
    // 2. connect: every relative-neighbourhood pair (no place with two pairs before it, one to
    // each of its places, in the order of pairs) that is no link yet is added unless its places
    // are connected near it: by a path within the search area (ranges) of its midpoint through
    // first-round capacity links and candidate pairs before it. By induction over the pairs in
    // their order every candidate pair's places end up connected (a pair that is no RNG pair has
    // two pairs before it that join its places), so the network connects what the range connects;
    // a place without links gets its nearest neighbour.
    const r2 = (connectAreaOf(params) * params.range) ** 2;
    // (marks of the path search: 2j on u's side, 2j + 1 on v's)
    const stamp = new Int32Array(n).fill(-1);
    const qa = new Int32Array(n), qb = new Int32Array(n);
    for (let j = 0; j < m; j++) {
      if (linked[j]) continue;
      const u = cu[j], v = cv[j], dj = d[j];
      // (the place with fewer candidates is searched for one closer to both)
      const a = start[u + 1] - start[u] <= start[v + 1] - start[v] ? u : v;
      const b = a === u ? v : u;
      let rng = true;
      const near2 = dj * dj * (1 + 1e-9);
      for (let i = start[a], e = start[a + 1]; i < e && rng; i++) {
        const q = adj[i];
        const dq = d[q];
        if (dq > dj) continue;
        const x = partner(q, a);
        if (x === b || (dq === dj && !before(a, x, dq, u, v, dj))) continue;
        // (the pair b-x: rejected by its squared length first, which is safe with the margin)
        const ex = px[b] - px[x], ey = py[b] - py[x], ez = pz[b] - pz[x];
        const s2 = ex * ex + ey * ey + ez * ez;
        if (s2 > near2) continue;
        const dbx = Math.sqrt(s2);
        if (dbx < dj || (dbx === dj && before(b, x, dbx, u, v, dj))) rng = false;
      }
      if (!rng) continue;
      const mx = (px[u] + px[v]) / 2, my = (py[u] + py[v]) / 2, mz = (pz[u] + pz[v]) / 2;
      // the path search goes out from both places at once, always on the side with fewer places
      // waiting: they are connected once one side reaches a place of the other, and not if a side
      // runs out of places first (the same answer as a search from one side, with fewer places)
      const ownU = 2 * j, ownV = ownU + 1;
      let ha = 0, ta = 0, hb = 0, tb = 0;
      qa[ta++] = u;
      stamp[u] = ownU;
      qb[tb++] = v;
      stamp[v] = ownV;
      let found = false;
      while (!found && ha < ta && hb < tb) {
        const fromU = ta - ha <= tb - hb;
        const x = fromU ? qa[ha++] : qb[hb++];
        const own = fromU ? ownU : ownV, other = fromU ? ownV : ownU;
        for (let i = start[x], e = start[x + 1]; i < e; i++) {
          const q = adj[i];
          if (round[q] !== 1 && !(d[q] < dj || (d[q] === dj && before(cu[q], cv[q], d[q], u, v, dj)))) continue;
          const y = partner(q, x);
          const sy = stamp[y];
          if (sy === own) continue;
          if (sy === other) {
            found = true;
            break;
          }
          const dx = px[y] - mx, dy = py[y] - my, dz = pz[y] - mz;
          if (dx * dx + dy * dy + dz * dz > r2) continue;
          stamp[y] = own;
          if (fromU) qa[ta++] = y;
          else qb[tb++] = y;
        }
      }
      if (!found) link(j, LinkKind.CONNECT);
    }
  } else {
    // 2'. nobody alone: a place without a first-round capacity link takes its nearest candidate
    const firstRound = new Uint8Array(n);
    for (let j = 0; j < m; j++) if (round[j] === 1) firstRound[cu[j]] = firstRound[cv[j]] = 1;
    for (let u = 0; u < n; u++) {
      if (firstRound[u] || start[u] === start[u + 1]) continue;
      let best = -1;
      for (let i = start[u], e = start[u + 1]; i < e; i++) {
        const q = adj[i];
        if (best < 0 || d[q] < d[best] || (d[q] === d[best] && placeCmp(partner(q, u), partner(best, u)) < 0)) best = q;
      }
      if (!linked[best]) link(best, LinkKind.ALONE);
    }
  }

  // back to place indices, a < b
  const a = new Uint32Array(count);
  const b = new Uint32Array(count);
  const length = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const p = place[la[i]], q = place[lb[i]];
    a[i] = p < q ? p : q;
    b[i] = p < q ? q : p;
    length[i] = dist(la[i], lb[i]);
  }
  return { count, a, b, length, kind: lk.slice(0, count), candidates: m, overflow: false };
}

// ------------------------------------------------------------------ queries

/** Number of links per place; only links of `kind` if given. */
export function linkDegrees(links: JumpLinks, placeCount: number, kind?: LinkKind): Uint32Array {
  const deg = new Uint32Array(placeCount);
  for (let i = 0; i < links.count; i++) {
    if (kind !== undefined && links.kind[i] !== kind) continue;
    deg[links.a[i]]++;
    deg[links.b[i]]++;
  }
  return deg;
}

export interface PlaceLink {
  /** Index into the link arrays. */
  link: number;
  partner: number;
  length: number;
  kind: LinkKind;
}

/** Links of one place, nearest partner first. */
export function linksOfPlace(links: JumpLinks, place: number): PlaceLink[] {
  const out: PlaceLink[] = [];
  for (let i = 0; i < links.count; i++) {
    const a = links.a[i], b = links.b[i];
    if (a !== place && b !== place) continue;
    out.push({ link: i, partner: a === place ? b : a, length: links.length[i], kind: links.kind[i] as LinkKind });
  }
  return out.sort((p, q) => p.length - q.length || p.partner - q.partner);
}
