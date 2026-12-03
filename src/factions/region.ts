// A faction's region (docs/FACTIONS.md, "The region"): the jump network it grows in, made of balls.
// The first ball lies around its home; when its search reaches a place near the region's edge, a
// new ball is added beyond that place. Each ball adds the places of its stars, and links are
// computed again only around it: the links of the places deep inside (farther than the margin from
// the edge) never change again. So the simulation goes on where it was, and the region takes as
// much memory as the faction's arms need, not a sphere around its home as large as its farthest arm.
import { CLASS_KEYS, classKeyOf, type ClassKey } from '../data/filter';
import type { NodeData } from '../data/format';
import { NODE_KEY_SHIFT } from '../data/octree';
import type { JumpLinks, JumpPlaces } from '../network/jumps';
import { jumpMargin, type PlaceSet, type PlaceSource } from '../network/places';
import type { FactionDef, FactionGraph } from './sim';

export interface Ball {
  x: number;
  y: number;
  z: number;
  r: number;
}

/**
 * Smallest radius of the region's balls (ly); the default jump range takes 104 ly, longer jumps
 * larger ones. Smaller balls follow the faction's arms more closely (fewer places for the same
 * reach), but it grows in more steps.
 */
export const REGION_BALL = 100;
/**
 * Most places in a faction's region: as many as 500 ly around the Sun hold, some 0.45 GB with
 * their stars and the simulation. Along its arms a faction reaches some 700 ly from the Sun with them.
 */
export const REGION_MAX_PLACES = 900_000;

/**
 * Radius of the balls: REGION_BALL, or more for long jumps, so that a new ball, whose centre lies
 * half its radius beyond the place that asked for it, takes that place well inside (deeper than
 * the margin).
 */
export function ballRadius(range: number): number {
  return Math.max(REGION_BALL, 2 * jumpMargin(range) + 50);
}

/** A ball's new places and the part of the network computed again with them. */
export interface RegionPatch {
  ball: Ball;
  /** Number of places before the ball (the new ones follow). */
  from: number;
  /** The places whose links are computed (local index: position here): the new ones and the outer ones near the ball. */
  places: Int32Array;
  /** Their input for computeJumpLinks: with the links they keep (taken) and their components. */
  input: Required<Pick<JumpPlaces, 'count' | 'positions' | 'capacities' | 'keys' | 'taken' | 'component'>>;
  /** Places that the ball takes deeper than the margin: their links stay as they are from now on. */
  inner: Int32Array;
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

/**
 * The places, stars and links of a faction's region, grown ball by ball (addPlaces, then the
 * patch's links computed, then addLinks). Places are only added, so a place keeps its number.
 *
 * Which links change: a place is outer while it lies within the margin (jumpMargin) of the
 * region's edge, measured as its depth in the ball that holds it deepest. A new ball computes the
 * links among its new places and the outer places near it again, given the links these have to the
 * other places (taken) and the components of the rest of the network; every other link stays. A
 * place the search expanded was inner, so its links and the costs found through them stay right.
 */
export class FactionRegion {
  readonly balls: Ball[] = [];
  readonly margin: number;
  readonly radius: number;
  count = 0;
  // (per place some 50 bytes, its stars 12 bytes each: a region of 900,000 places holds 60 MB)
  positions = new Float64Array(0);
  /** Capacity (wanted links) of each place, at most 255. */
  capacities = new Uint8Array(0);
  keys = new Float64Array(0);
  /** Class of the representative star (1 + its index in CLASS_KEYS, 0: none). */
  private classOf = new Uint8Array(0);
  /** 1 for a multiple system (its representative has a system id). */
  private inSystem = new Uint8Array(0);
  /** Depth in the ball that holds the place deepest (ly). */
  depth = new Float32Array(0);
  /** 1 while the place lies within the margin of the edge (its links may still change). */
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
  /** Union-find of the links that never change (those of inner places). */
  private parent = new Int32Array(0);
  private def: Pick<FactionDef, 'targets' | 'singleOnly'>;
  private want: Set<ClassKey>;

  constructor(
    range: number,
    def: Pick<FactionDef, 'targets' | 'singleOnly'>,
    private readonly nodeKey: (path: string) => number,
    /** Radius of its balls (smaller ones in tests; at least twice the margin, see ballRadius). */
    radius = ballRadius(range),
  ) {
    this.margin = jumpMargin(range);
    this.radius = Math.max(radius, 2 * this.margin + 1);
    this.def = def;
    this.want = new Set(def.targets);
    this.graph = { count: 0, keys: this.keys, links: this.links, target: this.target, outer: this.outer, placeOf: (key) => this.placeOfKey(key) };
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
    this.sourceOf.set(src.data.path, this.sources.length - 1);
    return this.sources.length - 1;
  }

  /** placeSteps' filter for a ball: its stars that have no place yet. */
  include(ball: Ball): (d: NodeData, i: number) => boolean {
    const r2 = ball.r * ball.r;
    let path = '';
    let own: Int32Array | undefined;
    return (d, i) => {
      const p = d.positions;
      const dx = p[3 * i] - ball.x, dy = p[3 * i + 1] - ball.y, dz = p[3 * i + 2] - ball.z;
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
   * of a system that has a place already joins it), and the part of the network to compute again
   * is returned. Until addLinks the graph does not show them.
   */
  addPlaces(ball: Ball, batch: PlaceSet): RegionPatch {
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
    // the new places (or the place a system has already)
    this.ensure(from + batch.count);
    for (const src of batch.sources) this.addSource(src);
    const placeOfBatch = new Int32Array(batch.count);
    for (let q = 0; q < batch.count; q++) {
      const sid = batch.system[q];
      const have = sid >= 0 ? this.systemPlace.get(sid) : undefined;
      if (have !== undefined) {
        placeOfBatch[q] = have;
        continue;
      }
      const p = this.count++;
      placeOfBatch[q] = p;
      this.positions[3 * p] = batch.positions[3 * q];
      this.positions[3 * p + 1] = batch.positions[3 * q + 1];
      this.positions[3 * p + 2] = batch.positions[3 * q + 2];
      this.capacities[p] = Math.min(255, Math.max(0, batch.capacities[q]));
      this.keys[p] = batch.keys[q];
      const cls = classKeyOf(batch.sources[batch.repSource[q]].data, batch.repIndex[q]);
      this.classOf[p] = cls ? CLASS_KEYS.indexOf(cls) + 1 : 0;
      this.inSystem[p] = sid >= 0 ? 1 : 0;
      this.depth[p] = -Infinity;
      this.outer[p] = 1;
      this.memberHead[p] = -1;
      this.parent[p] = p;
      if (sid >= 0) this.systemPlace.set(sid, p);
    }
    // their stars
    const joined: number[] = [];
    for (const [path, own] of batch.starPlace) {
      const s = this.sourceOf.get(path)!;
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
        if (p < from) joined.push(p);
      }
    }
    for (let p = from; p < this.count; p++) this.target[p] = this.targetOf(p);
    for (const p of joined) this.target[p] = this.targetOf(p);

    // the patch: the outer places near the ball, then the new ones
    const n = near.length + this.count - from;
    const places = new Int32Array(n);
    places.set(near);
    for (let p = from; p < this.count; p++) places[near.length + p - from] = p;
    const local = new Int32Array(this.count).fill(-1);
    for (let k = 0; k < n; k++) local[places[k]] = k;
    // the links they keep (to places outside the patch), and the components without the patch's own
    // links: the union-find of the links that stay, with those between outer places joined on top
    const taken = new Int32Array(n);
    const over = new Int32Array(this.count).fill(-1);
    const findOver = (x: number): number => {
      let r = this.find(x);
      while (over[r] >= 0) {
        const q = over[r];
        if (over[q] >= 0) over[r] = over[q];
        r = over[r];
      }
      return r;
    };
    const L = this.links;
    for (let i = 0; i < L.count; i++) {
      const a = L.a[i], b = L.b[i];
      const ka = local[a], kb = local[b];
      if (ka >= 0 && kb >= 0) continue;
      if (ka >= 0) taken[ka]++;
      if (kb >= 0) taken[kb]++;
      // (links of inner places are in the union-find already)
      if (this.outer[a] && this.outer[b]) {
        const ra = findOver(a), rb = findOver(b);
        if (ra !== rb) over[ra > rb ? ra : rb] = ra > rb ? rb : ra;
      }
    }
    const component = new Float64Array(n);
    for (let k = 0; k < n; k++) component[k] = findOver(places[k]);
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

    // depths: the places in the ball (a new one may lie in older balls too, where its node was not loaded)
    const inner: number[] = [];
    const r2 = ball.r * ball.r;
    const others = this.balls.filter((b) => Math.hypot(b.x - ball.x, b.y - ball.y, b.z - ball.z) < b.r + ball.r);
    for (let p = 0; p < this.count; p++) {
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
      if (depth > this.depth[p]) {
        if (this.depth[p] < M && depth >= M) inner.push(p);
        this.depth[p] = depth;
      }
    }
    this.balls.push(ball);
    return { ball, from, places, input: { count: n, positions, capacities, keys, taken, component }, inner: Int32Array.from(inner) };
  }

  /** The patch's links (computeJumpLinks of its input): the network and the graph complete again. */
  addLinks(patch: RegionPatch, links: Pick<JumpLinks, 'count' | 'a' | 'b' | 'length' | 'kind'>): void {
    const inPatch = new Uint8Array(this.count);
    for (const p of patch.places) inPatch[p] = 1;
    const L = this.links;
    let keep = 0;
    for (let i = 0; i < L.count; i++) if (!(inPatch[L.a[i]] && inPatch[L.b[i]])) keep++;
    const total = keep + links.count;
    const a = new Uint32Array(total);
    const b = new Uint32Array(total);
    const length = new Float32Array(total);
    const kind = new Uint8Array(total);
    let m = 0;
    for (let i = 0; i < L.count; i++) {
      if (inPatch[L.a[i]] && inPatch[L.b[i]]) continue;
      a[m] = L.a[i];
      b[m] = L.b[i];
      length[m] = L.length[i];
      kind[m++] = L.kind[i];
    }
    const P = patch.places;
    for (let i = 0; i < links.count; i++) {
      const p = P[links.a[i]], q = P[links.b[i]];
      a[m] = p < q ? p : q;
      b[m] = p < q ? q : p;
      length[m] = links.length[i];
      kind[m++] = links.kind[i];
    }
    this.links = { count: total, a, b, length, kind };
    // the places taken deep inside: their links stay from now on (into the union-find)
    const fresh = new Uint8Array(this.count);
    for (const p of patch.inner) {
      fresh[p] = 1;
      this.outer[p] = 0;
    }
    for (let i = 0; i < total; i++) if (fresh[a[i]] || fresh[b[i]]) this.union(a[i], b[i]);
    this.publish();
  }

  /** It grows no more: the simulation searches its outer places like the others. */
  finish(): void {
    this.final = true;
    this.graph.outer = undefined;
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
    this.depth = grown(this.depth, size);
    this.outer = grown(this.outer, size);
    this.target = grown(this.target, size);
    this.memberHead = grown(this.memberHead, size);
    this.parent = grown(this.parent, size);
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

  private find(x: number): number {
    const par = this.parent;
    while (par[x] !== x) {
      par[x] = par[par[x]];
      x = par[x];
    }
    return x;
  }

  private union(a: number, b: number): void {
    const ra = this.find(a), rb = this.find(b);
    if (ra === rb) return;
    if (ra < rb) this.parent[rb] = ra;
    else this.parent[ra] = rb;
  }
}
