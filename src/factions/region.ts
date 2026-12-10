// A faction's region (docs/FACTIONS.md, "The region"): the jump network it grows in, made of balls.
// The first ball lies around its home; when its search reaches a place near the region's edge, a
// new ball is added beyond that place. Each ball adds the places of its stars, and links are
// computed again only around it: the links of the places deep inside (at least the margin from the
// edge) are those of the whole sky (the link rule is local) and never change again. So the
// simulation goes on where it was, the network is the one computed for the whole region at once,
// and the region takes as much memory as the faction's arms need.
import { CLASS_KEYS, classKeyOf, type ClassKey } from '../data/filter';
import type { NodeData } from '../data/format';
import { starCoord, type MovingPoint } from '../data/motion';
import { NODE_KEY_SHIFT } from '../data/octree';
import { capacityFromLogL, capacityFromPosition, closePairs, type JumpLinks, type JumpPlaces } from '../network/jumps';
import { MERGE_DISTANCE, jumpMargin, type CapacityRule, type MarginParams, type PlaceSet, type PlaceSource } from '../network/places';
import { starLogL } from '../render/starfield';
import type { FactionDef, FactionGraph } from './sim';

export interface Ball {
  x: number;
  y: number;
  z: number;
  r: number;
}

/**
 * Smallest radius of the region's balls (ly); the default network settings take 131 ly, longer
 * jumps (or a wider search area of the connect step) larger ones. Smaller balls follow the faction's arms more closely (fewer places for the same
 * reach), but it grows in more steps.
 */
export const REGION_BALL = 100;
/**
 * Most places in a faction's region: as many as 500 ly around the Sun hold, some 0.45 GB with
 * their stars and the simulation. Along its arms a faction reaches some 700 ly from the Sun with them.
 */
export const REGION_MAX_PLACES = 900_000;
/**
 * Date of the stars' positions in a region, in years since their epoch (J2016.0): a fixed one, not
 * the clock's, so that the same parameters always give the same region and history however the
 * clock was run (over the centuries a faction grows, its stars move by hundredths of a light year).
 */
export const REGION_DT = 0;

/**
 * Radius of the balls: REGION_BALL, or more for long jumps, so that a new ball, whose centre lies
 * half its radius beyond the place that asked for it, takes that place well inside (deeper than
 * the margin).
 */
export function ballRadius(net: MarginParams): number {
  return Math.max(REGION_BALL, 2 * jumpMargin(net) + 50);
}

/** A ball's new places and the part of the network computed again with them. */
export interface RegionPatch {
  ball: Ball;
  /** Number of places before the ball (the new ones follow). */
  from: number;
  /**
   * The input's places (local index: position here): first those whose links are computed again
   * (the outer ones near the ball, then the new ones: `own` of them), then every place within the
   * margin of them, whose stars their links depend on (the rule is local, see jumpMargin).
   */
  places: Int32Array;
  /** How many of `places` have their links computed again; the links of the others stay. */
  own: number;
  /** The input for computeJumpLinks. */
  input: Required<Pick<JumpPlaces, 'count' | 'positions' | 'capacities' | 'keys'>>;
  /** Places that the ball takes at least the margin deep: their links stay as they are from now on. */
  inner: Int32Array;
  /** Older places that got stars of the ball (members of their systems, close pairs). */
  joined: Int32Array;
}

interface LinkArrays {
  count: number;
  a: Uint32Array;
  b: Uint32Array;
  length: Float32Array;
  kind: Uint8Array;
}

const NO_LINKS: LinkArrays = { count: 0, a: new Uint32Array(0), b: new Uint32Array(0), length: new Float32Array(0), kind: new Uint8Array(0) };

function grown<T extends Uint8Array | Int32Array | Float32Array | Float64Array>(a: T, size: number, fill = 0): T {
  const b = new (a.constructor as new (n: number) => T)(size);
  b.set(a);
  if (fill !== 0) b.fill(fill, a.length);
  return b;
}

/** A star's class as stored per place: 1 + its index in CLASS_KEYS, 0 for none. */
function classIndex(d: NodeData, i: number): number {
  const cls = classKeyOf(d, i);
  return cls ? CLASS_KEYS.indexOf(cls) + 1 : 0;
}

/**
 * The places, stars and links of a faction's region, grown ball by ball (addPlaces, then the
 * patch's links computed, then addLinks). Places are only added, so a place keeps its number.
 *
 * Which links change: a place is outer until a ball holds it at least the margin (jumpMargin) deep
 * inside its edge. A new ball computes the links of its new places and of the outer places near it
 * again, with all places within the margin of them (the rule is local: a place's links depend only
 * on the places within linkRadius ranges), so they come out as for the whole region at once; every
 * other link stays. An inner place's links are those of the whole sky, so they never change: a place
 * the search expanded was inner, and the costs found through its links stay right.
 *
 * A star of a ball that belongs to an older place joins it, as placeSteps groups one ball's stars: a
 * member of a multiple system one of whose stars the place has, or a star closer than MERGE_DISTANCE
 * to one of its stars (a pair or chain that the edge of an older ball parted; see joinsOf). An outer
 * place takes its class and capacity from all its stars then (by the capacity rule, as placeSteps);
 * its key and position stay those of its first star (its links to inner places keep their lengths).
 * An inner place keeps them, as it keeps its links.
 */
export class FactionRegion {
  readonly balls: Ball[] = [];
  readonly margin: number;
  readonly radius: number;
  count = 0;
  // (per place some 45 bytes, its stars 12 bytes each: a region of 900,000 places holds 55 MB)
  positions = new Float64Array(0);
  /** Capacity (wanted links) of each place, at most 255. */
  capacities = new Uint8Array(0);
  /** Key of the place's first star (nodeKey * NODE_KEY_SHIFT + index): ties, and the place's star (starMotion). */
  keys = new Float64Array(0);
  /** Class of its most luminous star (1 + its index in CLASS_KEYS, 0: none). */
  private classOf = new Uint8Array(0);
  /** 1 for a multiple system (one of its stars has a system id). */
  private inSystem = new Uint8Array(0);
  /** 1 until a ball holds the place at least the margin deep (its links may still change). */
  outer = new Uint8Array(0);
  target = new Uint8Array(0);
  /** Stars of each place: a list through `memberNext` from `memberHead` (-1: end). */
  private memberHead = new Int32Array(0);
  private memberNext = new Int32Array(0);
  private memberSource = new Int32Array(0);
  private memberIndex = new Int32Array(0);
  private members = 0;
  /** The loaded nodes the places' stars are in, with the stars shown (sizes > 0). */
  readonly sources: PlaceSource[] = [];
  /** The key of each source's first star (nodeKey * NODE_KEY_SHIFT). */
  private readonly sourceKeys: number[] = [];
  private readonly sourceOf = new Map<string, number>();
  /** Place of every star by node path (-1: none). */
  readonly starPlace = new Map<string, Int32Array>();
  private readonly byNode = new Map<number, Int32Array>();
  private readonly systemPlace = new Map<number, number>();
  links: LinkArrays = NO_LINKS;
  /** The graph the simulation runs on (it shows the places once their links are there). */
  readonly graph: FactionGraph;
  /** It grows no more (largest, or the faction is done): its outer places are searched like the others. */
  final = false;
  private def: Pick<FactionDef, 'targets' | 'singleOnly'>;
  private want: Set<ClassKey>;

  constructor(
    /** The network's range and connect step, which its margin depends on. */
    net: MarginParams,
    def: Pick<FactionDef, 'targets' | 'singleOnly'>,
    private readonly nodeKey: (path: string) => number,
    /** Radius of its balls (smaller ones in tests; at least twice the margin, see ballRadius). */
    radius = ballRadius(net),
  ) {
    this.margin = jumpMargin(net);
    this.radius = Math.max(radius, 2 * this.margin + 1);
    this.def = def;
    this.want = new Set(def.targets);
    this.graph = {
      count: 0,
      keys: this.keys,
      links: this.links,
      target: this.target,
      outer: this.outer,
      placeOf: (key) => this.placeOfKey(key),
      members: (place, fn) => this.memberKeys(place, fn),
    };
  }

  /** The first ball, around the home. */
  firstBall(centre: { x: number; y: number; z: number }): Ball {
    return { x: centre.x, y: centre.y, z: centre.z, r: this.radius };
  }

  /**
   * The ball to add where the search reached an outer place: its centre half a radius beyond
   * the place, away from the centre of the ball that holds the place deepest.
   */
  growthBall(place: number): Ball {
    const pos = this.positions;
    const x = pos[3 * place], y = pos[3 * place + 1], z = pos[3 * place + 2];
    let best = -Infinity;
    let cx = x, cy = y, cz = z;
    for (const b of this.balls) {
      const depth = b.r - Math.hypot(x - b.x, y - b.y, z - b.z);
      if (depth > best) {
        best = depth;
        cx = b.x;
        cy = b.y;
        cz = b.z;
      }
    }
    let dx = x - cx, dy = y - cy, dz = z - cz;
    const len = Math.hypot(dx, dy, dz);
    if (len > 1e-9) {
      dx /= len;
      dy /= len;
      dz /= len;
    } else {
      dx = 1;
      dy = dz = 0;
    }
    const s = this.radius / 2;
    return { x: x + s * dx, y: y + s * dy, z: z + s * dz, r: this.radius };
  }

  /** Index of a node among the sources (-1: not there). */
  sourceIndex(path: string): number {
    return this.sourceOf.get(path) ?? -1;
  }

  /** A node with its shown stars (sizes) as a source of the region. */
  addSource(src: PlaceSource): number {
    const have = this.sourceOf.get(src.data.path);
    if (have !== undefined) return have;
    this.sources.push(src);
    this.sourceKeys.push(this.nodeKey(src.data.path) * NODE_KEY_SHIFT);
    this.sourceOf.set(src.data.path, this.sources.length - 1);
    return this.sources.length - 1;
  }

  /** placeSteps' filter for a ball: its stars that have no place yet (where they are at REGION_DT). */
  include(ball: Ball): (d: NodeData, i: number) => boolean {
    const r2 = ball.r * ball.r;
    let path = '';
    let own: Int32Array | undefined;
    return (d, i) => {
      const dx = starCoord(d, 3 * i, REGION_DT) - ball.x;
      const dy = starCoord(d, 3 * i + 1, REGION_DT) - ball.y;
      const dz = starCoord(d, 3 * i + 2, REGION_DT) - ball.z;
      if (dx * dx + dy * dy + dz * dz > r2) return false;
      if (d.path !== path) {
        path = d.path;
        own = this.starPlace.get(path);
      }
      return !(own && own[i] >= 0);
    };
  }

  /**
   * A ball's places (placeSteps with `include`, its sources the region's): they are added (a star
   * that belongs to an older place joins it, see the class), and the part of the network to compute
   * again is returned. Until addLinks the graph does not show them.
   */
  addPlaces(ball: Ball, batch: PlaceSet, rule: CapacityRule): RegionPatch {
    const from = this.count;
    const M = this.margin;
    const pos = this.positions;
    // the outer places within reach of the ball (before it): their links may change
    const near: number[] = [];
    const reach2 = (ball.r + M) ** 2;
    for (let p = 0; p < from; p++) {
      if (!this.outer[p]) continue;
      const dx = pos[3 * p] - ball.x, dy = pos[3 * p + 1] - ball.y, dz = pos[3 * p + 2] - ball.z;
      if (dx * dx + dy * dy + dz * dz < reach2) near.push(p);
    }
    const inPatch = new Uint8Array(from);
    for (const p of near) inPatch[p] = 1;
    for (const src of batch.sources) this.addSource(src);
    // the ball's places that join an older one
    const joinTo = this.joinsOf(near, inPatch, batch);
    // the new places
    this.ensure(from + batch.count);
    const placeOfBatch = new Int32Array(batch.count);
    const joined: number[] = [];
    const isJoined = new Set<number>();
    for (let q = 0; q < batch.count; q++) {
      const old = joinTo[q];
      if (old >= 0) {
        placeOfBatch[q] = old;
        if (!isJoined.has(old)) {
          isJoined.add(old);
          joined.push(old);
        }
        continue;
      }
      const d = batch.sources[batch.repSource[q]].data;
      const i = batch.repIndex[q];
      const p = this.count++;
      placeOfBatch[q] = p;
      this.positions[3 * p] = batch.positions[3 * q];
      this.positions[3 * p + 1] = batch.positions[3 * q + 1];
      this.positions[3 * p + 2] = batch.positions[3 * q + 2];
      this.capacities[p] = Math.min(255, Math.max(0, batch.capacities[q]));
      this.keys[p] = batch.keys[q];
      this.classOf[p] = classIndex(d, i);
      this.inSystem[p] = 0;
      this.outer[p] = 1;
      this.memberHead[p] = -1;
    }
    // their stars; every system among them has its place now (also one whose star is not the
    // place's: a member that a later ball brings joins it)
    for (const [path, own] of batch.starPlace) {
      const s = this.sourceOf.get(path)!;
      const d = this.sources[s].data;
      const hasSystems = d.systems.size > 0;
      let mine = this.starPlace.get(path);
      if (!mine) {
        mine = new Int32Array(own.length).fill(-1);
        this.starPlace.set(path, mine);
        this.byNode.set(this.nodeKey(path), mine);
      }
      for (let i = 0; i < own.length; i++) {
        if (own[i] < 0) continue;
        const p = placeOfBatch[own[i]];
        mine[i] = p;
        this.addMember(p, s, i);
        const sid = hasSystems ? d.systems.get(i) : undefined;
        if (sid === undefined) continue;
        if (!this.systemPlace.has(sid)) this.systemPlace.set(sid, p);
        if (p >= from || inPatch[p]) this.inSystem[p] = 1;
      }
    }
    // a joined place near the edge (outer, so linked again with this ball) gets its class and
    // capacity from all its stars, as one ball's places do; an inner one keeps them, as its links
    for (const p of joined) {
      if (!inPatch[p]) continue;
      const b = this.brightestMember(p);
      this.classOf[p] = classIndex(this.sources[b.source].data, b.index);
      this.capacities[p] = Math.min(255, Math.max(0, this.capacityOf(p, rule)));
      this.target[p] = this.targetOf(p);
    }
    for (let p = from; p < this.count; p++) this.target[p] = this.targetOf(p);

    // the patch: the outer places near the ball and the new ones, whose links are computed again (a
    // place's links depend on the stars within the margin of it; the new stars lie within the ball,
    // beyond the margin of every inner place), then the places within the margin of those, which
    // their links depend on: all within ball.r + 2M of the ball's centre
    const list: number[] = near.slice();
    for (let p = from; p < this.count; p++) list.push(p);
    const own = list.length;
    const around2 = (ball.r + 2 * M) ** 2;
    for (let p = 0; p < from; p++) {
      if (inPatch[p]) continue;
      const dx = pos[3 * p] - ball.x, dy = pos[3 * p + 1] - ball.y, dz = pos[3 * p + 2] - ball.z;
      if (dx * dx + dy * dy + dz * dz <= around2) list.push(p);
    }
    const n = list.length;
    const places = Int32Array.from(list);
    const positions = new Float64Array(3 * n);
    const capacities = new Int32Array(n);
    const keys = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const p = places[k];
      positions[3 * k] = this.positions[3 * p];
      positions[3 * k + 1] = this.positions[3 * p + 1];
      positions[3 * k + 2] = this.positions[3 * p + 2];
      capacities[k] = this.capacities[p];
      keys[k] = this.keys[p];
    }

    // the outer places the ball takes at least the margin deep (a new one may lie in older balls too,
    // where its node was not loaded; an older one lies less deep than the margin in every older ball)
    const inner: number[] = [];
    const r2 = ball.r * ball.r;
    const others = this.balls.filter((b) => Math.hypot(b.x - ball.x, b.y - ball.y, b.z - ball.z) < b.r + ball.r);
    for (let p = 0; p < this.count; p++) {
      if (!this.outer[p]) continue;
      const dx = this.positions[3 * p] - ball.x, dy = this.positions[3 * p + 1] - ball.y, dz = this.positions[3 * p + 2] - ball.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > r2 && p < from) continue;
      let depth = ball.r - Math.sqrt(d2);
      if (p >= from) {
        for (const b of others) {
          const x = this.positions[3 * p] - b.x, y = this.positions[3 * p + 1] - b.y, z = this.positions[3 * p + 2] - b.z;
          depth = Math.max(depth, b.r - Math.sqrt(x * x + y * y + z * z));
        }
      }
      if (depth >= M) inner.push(p);
    }
    this.balls.push(ball);
    return { ball, from, places, own, input: { count: n, positions, capacities, keys }, inner: Int32Array.from(inner), joined: Int32Array.from(joined) };
  }

  /**
   * The older place each of a ball's places joins (-1: none), as placeSteps would group them with
   * the region's stars: the place of a system one of its stars belongs to, or else the nearest outer
   * place near the ball (`inPatch`) with a point closer than MERGE_DISTANCE to one of its points.
   * The points are those placeSteps pairs, each system's most luminous star (of the region's and
   * the ball's) and each star without a system, so that a pair, a chain of close stars or a system
   * that the edge of an older ball parted is one place again. (Two older places that the ball's
   * stars would merge stay two, as places are only added; so does a place whose system's most
   * luminous star comes later and lies farther than MERGE_DISTANCE from the star it was merged by.)
   */
  private joinsOf(near: number[], inPatch: Uint8Array, batch: PlaceSet): Int32Array {
    const out = new Int32Array(batch.count).fill(-1);
    if (!batch.count) return out;
    type Point = { owner: number; d: NodeData; i: number; logL: number; key: number };
    const point = (owner: number, s: number, i: number, inSystem: boolean): Point => {
      const d = this.sources[s].data;
      return { owner, d, i, logL: inSystem ? starLogL(d, i) : 0, key: this.sourceKeys[s] + i };
    };
    const brighter = (map: Map<number, Point>, sid: number, t: Point): void => {
      const b = map.get(sid);
      if (!b || t.logL > b.logL || (t.logL === b.logL && t.key < b.key)) map.set(sid, t);
    };
    // the points of the outer places near the ball, and of the ball's places
    const older: Point[] = [];
    const olderSystems = new Map<number, Point>();
    for (const p of near) {
      for (let m = this.memberHead[p]; m >= 0; m = this.memberNext[m]) {
        const s = this.memberSource[m];
        const i = this.memberIndex[m];
        const d = this.sources[s].data;
        const sid = d.systems.size > 0 ? d.systems.get(i) : undefined;
        if (sid === undefined) older.push(point(p, s, i, false));
        else brighter(olderSystems, sid, point(p, s, i, true));
      }
    }
    const newer: Point[] = [];
    const newerSystems = new Map<number, Point>();
    for (const [path, own] of batch.starPlace) {
      const s = this.sourceOf.get(path)!;
      const d = this.sources[s].data;
      const hasSystems = d.systems.size > 0;
      for (let i = 0; i < own.length; i++) {
        const q = own[i];
        if (q < 0) continue;
        const sid = hasSystems ? d.systems.get(i) : undefined;
        if (sid === undefined) {
          newer.push(point(q, s, i, false));
          continue;
        }
        const have = this.systemPlace.get(sid);
        if (have === undefined) {
          brighter(newerSystems, sid, point(q, s, i, true));
          continue;
        }
        // a system with an older place: the ball's place joins it (two such systems: the older
        // place), and its star may be the system's most luminous
        if (out[q] < 0 || have < out[q]) out[q] = have;
        if (inPatch[have]) brighter(olderSystems, sid, point(have, s, i, true));
      }
    }
    const pts = older.concat([...olderSystems.values()]);
    const n0 = pts.length;
    if (!n0) return out;
    for (const t of newer) pts.push(t);
    for (const t of newerSystems.values()) pts.push(t);
    if (pts.length === n0) return out;
    const xyz = new Float64Array(3 * pts.length);
    pts.forEach((t, k) => {
      xyz[3 * k] = starCoord(t.d, 3 * t.i, REGION_DT);
      xyz[3 * k + 1] = starCoord(t.d, 3 * t.i + 1, REGION_DT);
      xyz[3 * k + 2] = starCoord(t.d, 3 * t.i + 2, REGION_DT);
    });
    const close = closePairs(xyz, pts.length, MERGE_DISTANCE);
    const system = Int32Array.from(out);
    const best = new Float64Array(batch.count).fill(Infinity);
    for (let j = 0; j < close.count; j++) {
      // (pairs a < b: a point of an older place and one of the ball's)
      const a = close.a[j], b = close.b[j];
      if (a >= n0 || b < n0) continue;
      const q = pts[b].owner;
      const p = pts[a].owner;
      if (system[q] >= 0) continue;
      const d2 = (xyz[3 * a] - xyz[3 * b]) ** 2 + (xyz[3 * a + 1] - xyz[3 * b + 1]) ** 2 + (xyz[3 * a + 2] - xyz[3 * b + 2]) ** 2;
      if (d2 < best[q] || (d2 === best[q] && p < out[q])) {
        best[q] = d2;
        out[q] = p;
      }
    }
    return out;
  }

  /** The most luminous star of a place (ties: the smaller key), as placeSteps chooses a place's star. */
  private brightestMember(place: number): { source: number; index: number } {
    let logL = -Infinity;
    let key = Infinity;
    const b = { source: -1, index: -1 };
    for (let m = this.memberHead[place]; m >= 0; m = this.memberNext[m]) {
      const s = this.memberSource[m];
      const i = this.memberIndex[m];
      const l = starLogL(this.sources[s].data, i);
      const k = this.sourceKeys[s] + i;
      if (l > logL || (l === logL && k < key)) {
        logL = l;
        key = k;
        b.source = s;
        b.index = i;
      }
    }
    return b;
  }

  /**
   * A place's capacity from all its stars, as placeSteps sets it: by the luminosity of the most
   * luminous one, or by the value of the most luminous one that has a value (none: faint).
   */
  private capacityOf(place: number, rule: CapacityRule): number {
    let logL = -Infinity;
    let valueL = -Infinity;
    let valueKey = Infinity;
    let value: number | undefined;
    for (let m = this.memberHead[place]; m >= 0; m = this.memberNext[m]) {
      const s = this.memberSource[m];
      const i = this.memberIndex[m];
      const d = this.sources[s].data;
      const l = starLogL(d, i);
      logL = Math.max(logL, l);
      if (rule.by !== 'position') continue;
      const v = rule.position(d, i);
      const k = this.sourceKeys[s] + i;
      if (v !== undefined && (l > valueL || (l === valueL && k < valueKey))) {
        valueL = l;
        valueKey = k;
        value = v;
      }
    }
    if (rule.by === 'luminosity') return capacityFromLogL(logL, rule.faint, rule.sun, rule.bright);
    return value === undefined ? Math.max(0, Math.round(rule.faint)) : capacityFromPosition(value, rule.faint, rule.bright);
  }

  /** The patch's links (computeJumpLinks of its input): the network and the graph complete again. */
  addLinks(patch: RegionPatch, links: Pick<JumpLinks, 'count' | 'a' | 'b' | 'length' | 'kind'>): void {
    // the links of the patch's own places are replaced by the computed ones; every other link stays
    // (a computed link between two other places is of no use: their surroundings were not all there)
    const own = new Uint8Array(this.count);
    for (let k = 0; k < patch.own; k++) own[patch.places[k]] = 1;
    const L = this.links;
    let keep = 0;
    for (let i = 0; i < L.count; i++) if (!own[L.a[i]] && !own[L.b[i]]) keep++;
    let add = 0;
    for (let i = 0; i < links.count; i++) if (links.a[i] < patch.own || links.b[i] < patch.own) add++;
    const total = keep + add;
    const a = new Uint32Array(total);
    const b = new Uint32Array(total);
    const length = new Float32Array(total);
    const kind = new Uint8Array(total);
    let m = 0;
    for (let i = 0; i < L.count; i++) {
      if (own[L.a[i]] || own[L.b[i]]) continue;
      a[m] = L.a[i];
      b[m] = L.b[i];
      length[m] = L.length[i];
      kind[m++] = L.kind[i];
    }
    const P = patch.places;
    for (let i = 0; i < links.count; i++) {
      if (links.a[i] >= patch.own && links.b[i] >= patch.own) continue;
      const p = P[links.a[i]], q = P[links.b[i]];
      a[m] = p < q ? p : q;
      b[m] = p < q ? q : p;
      length[m] = links.length[i];
      kind[m++] = links.kind[i];
    }
    this.links = { count: total, a, b, length, kind };
    // the places taken deep inside: their links stay from now on
    for (const p of patch.inner) this.outer[p] = 0;
    this.publish();
  }


  /** It grows no more: the simulation searches its outer places like the others. */
  finish(): void {
    this.final = true;
    const g = this.graph;
    g.outer = undefined;
    // (a ball that failed after its places were added may have grown the arrays, and its stars
    // joined older places: the simulation reads their targets from the new ones; the count stays,
    // so the new places, which have no links, stay out of the graph)
    g.keys = this.keys;
    g.target = this.target;
  }

  /** The places a faction settles, for new parameters (targets, single stars only). */
  retarget(def: Pick<FactionDef, 'targets' | 'singleOnly'>): void {
    this.def = def;
    this.want = new Set(def.targets);
    for (let p = 0; p < this.count; p++) this.target[p] = this.targetOf(p);
  }

  /** The place of a star (-1: none, or not linked yet). */
  placeOfStar(path: string, i: number): number {
    const own = this.starPlace.get(path);
    const p = own && i >= 0 && i < own.length ? own[i] : -1;
    return p < this.graph.count ? p : -1;
  }

  /** The stars of a place: its source (node) and index there. */
  forEachMember(place: number, fn: (source: PlaceSource, index: number) => void): void {
    for (let m = this.memberHead[place]; m >= 0; m = this.memberNext[m]) fn(this.sources[this.memberSource[m]], this.memberIndex[m]);
  }

  /** The keys of a place's stars (FactionGraph.members). */
  memberKeys(place: number, fn: (key: number) => void): void {
    for (let m = this.memberHead[place]; m >= 0; m = this.memberNext[m]) fn(this.sourceKeys[this.memberSource[m]] + this.memberIndex[m]);
  }

  /**
   * Where a place's star (that of its key) is at the positions' epoch and how it moves, as the map
   * draws it at any date; the place's own position, at rest, if the star is not found.
   */
  starMotion(place: number, out: MovingPoint): MovingPoint {
    const key = this.keys[place];
    for (let m = this.memberHead[place]; m >= 0; m = this.memberNext[m]) {
      const s = this.memberSource[m];
      const i = this.memberIndex[m];
      if (this.sourceKeys[s] + i !== key) continue;
      const d = this.sources[s].data;
      const v = d.vel;
      out.x = d.base[3 * i];
      out.y = d.base[3 * i + 1];
      out.z = d.base[3 * i + 2];
      out.vx = v ? v[3 * i] : 0;
      out.vy = v ? v[3 * i + 1] : 0;
      out.vz = v ? v[3 * i + 2] : 0;
      return out;
    }
    out.x = this.positions[3 * place];
    out.y = this.positions[3 * place + 1];
    out.z = this.positions[3 * place + 2];
    out.vx = out.vy = out.vz = 0;
    return out;
  }

  /** The place that holds the star of a key (nodeKey * NODE_KEY_SHIFT + index), -1: none. */
  private placeOfKey(key: number): number {
    const node = Math.floor(key / NODE_KEY_SHIFT);
    const own = this.byNode.get(node);
    const p = own ? own[key - node * NODE_KEY_SHIFT] : -1;
    return p !== undefined && p >= 0 && p < this.graph.count ? p : -1;
  }

  private targetOf(p: number): number {
    if (this.def.singleOnly && (this.memberCount(p) !== 1 || this.inSystem[p])) return 0;
    const k = this.classOf[p];
    return k && this.want.has(CLASS_KEYS[k - 1]) ? 1 : 0;
  }

  /** Number of stars of a place. */
  memberCount(place: number): number {
    let n = 0;
    for (let m = this.memberHead[place]; m >= 0; m = this.memberNext[m]) n++;
    return n;
  }

  private addMember(place: number, source: number, index: number): void {
    const m = this.members++;
    if (m >= this.memberNext.length) {
      const size = Math.max(1024, Math.ceil(1.25 * this.memberNext.length));
      this.memberNext = grown(this.memberNext, size);
      this.memberSource = grown(this.memberSource, size);
      this.memberIndex = grown(this.memberIndex, size);
    }
    this.memberSource[m] = source;
    this.memberIndex[m] = index;
    this.memberNext[m] = this.memberHead[place];
    this.memberHead[place] = m;
  }

  /** Room for n places (a quarter more each time, at most a little beyond the most places). */
  private ensure(n: number): void {
    if (n <= this.keys.length) return;
    const size = Math.max(n, 1024, Math.min(Math.ceil(1.25 * this.keys.length), REGION_MAX_PLACES + 50_000));
    this.positions = grown(this.positions, 3 * size);
    this.capacities = grown(this.capacities, size);
    this.keys = grown(this.keys, size);
    this.classOf = grown(this.classOf, size);
    this.inSystem = grown(this.inSystem, size);
    this.outer = grown(this.outer, size);
    this.target = grown(this.target, size);
    this.memberHead = grown(this.memberHead, size);
  }

  /** The graph shows the places and links as they are now. */
  private publish(): void {
    const g = this.graph;
    g.keys = this.keys;
    g.target = this.target;
    g.links = this.links;
    g.outer = this.final ? undefined : this.outer;
    g.count = this.count;
  }


}
