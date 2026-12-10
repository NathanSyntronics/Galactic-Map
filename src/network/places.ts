/**
 * Places of the jump network (docs/JUMP_NETWORK.md): the shown stars around the view centre,
 * grouped by multiple system, each represented by its most luminous shown member. No three.js
 * objects or DOM; the star sources are plain arrays (Starfield's rendered nodes fit).
 */
import type { NodeData } from '../data/format';
import { starCoord } from '../data/motion';
import { NODE_KEY_SHIFT } from '../data/octree';
import { starLogL } from '../render/starfield';
import { scalePosition } from '../render/style';
import { segmentDistance2 } from './capsule';
import { capacityFromLogL, capacityFromPosition, closePairs, computeJumpLinks, linkRadius, linksOfPlace, type JumpLinks, type JumpParams, type JumpPlaces, type PlaceLink } from './jumps';

/** Stars of one loaded octree node. */
export interface PlaceSource {
  data: NodeData;
  /** Symbol size per star; 0 means hidden. */
  sizes: Float32Array;
  /** Current colour per star (RGB 0..255). */
  colors: Uint8Array;
}

/** How many links a place wants. */
export type CapacityRule =
  | { by: 'luminosity'; faint: number; sun: number; bright: number }
  | {
      by: 'position';
      /** Position 0..1 of the star's value on the attribute's scale; undefined without a value. */
      position: (data: NodeData, i: number) => number | undefined;
      faint: number;
      bright: number;
    };

/**
 * Capacity by a numeric attribute: the value's position on the scale's range (and log setting).
 * The colour scale's reverse flag is ignored, so a higher value always gives more links.
 */
export function attributeCapacity(
  value: (data: NodeData, i: number) => unknown,
  scale: { min: number; max: number; log?: boolean },
  faint: number,
  bright: number,
): CapacityRule {
  const sc = { min: scale.min, max: scale.max, log: scale.log };
  return {
    by: 'position',
    position: (d, i) => {
      const v = value(d, i);
      return typeof v === 'number' ? scalePosition(v, sc) : undefined;
    },
    faint,
    bright,
  };
}

export interface PlaceOptions {
  centre: { x: number; y: number; z: number };
  /** Only stars within this distance of the centre take part. */
  radius: number;
  /** Other end of a segment from the centre: then the stars within `radius` of the segment take part (a route corridor). */
  to?: { x: number; y: number; z: number };
  /** Instead of the sphere (or corridor): the shown stars this accepts take part (a faction's region, see factions/region.ts). */
  include?: (data: NodeData, i: number) => boolean;
  /**
   * Years since the positions' epoch at which the places' positions are taken (a faction's region:
   * a fixed date, see REGION_DT); by default where their nodes are drawn (movedTo). The sphere and
   * corridor tests always use the drawn positions; `include` decides by its own.
   */
  dt?: number;
  capacity: CapacityRule;
  /** Stable number per node path, for the tie-break key of a star. */
  nodeKey: (path: string) => number;
  /** Stop when there are more places than this. */
  maxPlaces?: number;
}

export interface PlaceSet {
  count: number;
  /** World position of each place's representative (x, y, z). */
  positions: Float64Array;
  capacities: Int32Array;
  /** Stable key of the representative star (node key * 2^24 + index). */
  keys: Float64Array;
  /** Representative star: index into `sources` and the star's index in its node. */
  repSource: Int32Array;
  repIndex: Int32Array;
  /** System id of each place's representative, -1 for a star without one. */
  system: Float64Array;
  sources: PlaceSource[];
  /** Place of every star by node path (-1: not part of the network). */
  starPlace: Map<string, Int32Array>;
  /** More than maxPlaces places: the set is incomplete. */
  overflow: boolean;
}

/** Keys of stars: nodeKey * KEY_SHIFT + index (see nodeKeyOf in data/octree.ts). */
const KEY_SHIFT = NODE_KEY_SHIFT;

/** More places than this are not computed (keeps a computation well below 0.5 s). */
export const MAX_PLACES = 150_000;
/** More candidate pairs than this are not computed (about 0.2 µs each). */
export const MAX_PAIRS = 1_500_000;
/** Places closer than this (light years, about 6,300 AU) are one place: binaries without a system id, duplicates. */
export const MERGE_DISTANCE = 0.1;

/** The settings a network's reach depends on: its range and connect step (unset: on, the default area). */
export interface MarginParams {
  range: number;
  connect?: boolean;
  connectArea?: number;
}

/**
 * Margin around the visible sphere whose stars take part: the links of every place inside it are
 * then those of the whole sky (the rule is local, linkRadius), whatever the view.
 */
export function jumpMargin(p: MarginParams): number {
  return linkRadius(p) * p.range;
}

/**
 * Groups the shown stars within `radius` of the centre (or of the segment centre–to) into places:
 * by system, then places closer than MERGE_DISTANCE are merged.
 */
export function buildPlaces(sources: PlaceSource[], opt: PlaceOptions): PlaceSet {
  const steps = placeSteps(sources, opt);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

/**
 * buildPlaces in steps: it pauses (yields) after each source and between its phases, so that a
 * caller can spread a large set (900,000 places) over several frames.
 */
export function* placeSteps(sources: PlaceSource[], opt: PlaceOptions): Generator<void, PlaceSet, void> {
  const { x: cx, y: cy, z: cz } = opt.centre;
  const r2 = opt.radius * opt.radius;
  const to = opt.to;
  const include = opt.include;
  const max = opt.maxPlaces ?? Infinity;
  const nodeKeys = sources.map((s) => opt.nodeKey(s.data.path) * KEY_SHIFT);
  const byPosition = opt.capacity.by === 'position';

  let size = 1024;
  let repSource = new Int32Array(size);
  let repIndex = new Int32Array(size);
  let repLogL = new Float64Array(size);
  let system = new Float64Array(size);
  let n = 0;
  const grow = (): void => {
    size *= 2;
    const g = <T extends Int32Array | Float64Array>(a: T): T => {
      const b = new (a.constructor as new (n: number) => T)(size);
      b.set(a);
      return b;
    };
    repSource = g(repSource);
    repIndex = g(repIndex);
    repLogL = g(repLogL);
    system = g(system);
  };
  const add = (s: number, i: number, logL: number, sid: number): number => {
    if (n === size) grow();
    repSource[n] = s;
    repIndex[n] = i;
    repLogL[n] = logL;
    system[n] = sid;
    return n++;
  };

  const sysPlace = new Map<number, number>();
  /** Members (source, index pairs) of system places, only needed for attribute fallbacks. */
  let members = new Map<number, number[]>();
  const starPlace = new Map<string, Int32Array>();
  let overflow = false;

  outer: for (let s = 0; s < sources.length; s++) {
    const { data: d, sizes } = sources[s];
    const p = d.positions;
    const hasSystems = d.systems.size > 0;
    let own: Int32Array | null = null;
    for (let i = 0; i < d.count; i++) {
      if (!(sizes[i] > 0)) continue;
      if (include) {
        if (!include(d, i)) continue;
      } else if (to) {
        if (!(segmentDistance2(p[3 * i], p[3 * i + 1], p[3 * i + 2], opt.centre, to) <= r2)) continue;
      } else {
        const dx = p[3 * i] - cx;
        const dy = p[3 * i + 1] - cy;
        const dz = p[3 * i + 2] - cz;
        if (dx * dx + dy * dy + dz * dz > r2) continue;
      }
      if (!own) {
        own = new Int32Array(d.count).fill(-1);
        starPlace.set(d.path, own);
      }
      const logL = starLogL(d, i);
      const sid = hasSystems ? d.systems.get(i) : undefined;
      let place: number;
      if (sid === undefined) {
        place = add(s, i, logL, -1);
      } else {
        const q = sysPlace.get(sid);
        if (q === undefined) {
          place = add(s, i, logL, sid);
          sysPlace.set(sid, place);
        } else {
          place = q;
          const better =
            logL > repLogL[q] || (logL === repLogL[q] && nodeKeys[s] + i < nodeKeys[repSource[q]] + repIndex[q]);
          if (better) {
            repSource[q] = s;
            repIndex[q] = i;
            repLogL[q] = logL;
          }
        }
        if (byPosition) {
          const m = members.get(place);
          if (m) m.push(s, i);
          else members.set(place, [s, i]);
        }
      }
      own[i] = place;
      if (n > max) {
        overflow = true;
        break outer;
      }
    }
    yield;
  }

  const repPositions = (): Float64Array => {
    const out = new Float64Array(3 * n);
    for (let k = 0; k < n; k++) {
      // in double precision (the float32 positions are off by more than a close view far out)
      const d = sources[repSource[k]].data;
      const i = repIndex[k];
      const dt = opt.dt ?? d.movedTo;
      out[3 * k] = starCoord(d, 3 * i, dt);
      out[3 * k + 1] = starCoord(d, 3 * i + 1, dt);
      out[3 * k + 2] = starCoord(d, 3 * i + 2, dt);
    }
    return out;
  };
  let positions = repPositions();
  yield;

  // places closer than MERGE_DISTANCE become one, represented by the most luminous member
  const close = overflow || n < 2 ? null : closePairs(positions, n, MERGE_DISTANCE);
  yield;
  if (close && close.count > 0) {
    const parent = new Int32Array(n);
    for (let k = 0; k < n; k++) parent[k] = k;
    const root = (k: number): number => {
      while (parent[k] !== k) k = parent[k] = parent[parent[k]];
      return k;
    };
    for (let j = 0; j < close.count; j++) {
      const a = root(close.a[j]), b = root(close.b[j]);
      if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
    }
    // new place numbers in the order of the old ones
    const newOf = new Int32Array(n);
    const rootNew = new Int32Array(n).fill(-1);
    const groupSize = new Int32Array(n);
    let m = 0;
    for (let k = 0; k < n; k++) {
      const r = root(k);
      if (rootNew[r] < 0) rootNew[r] = m++;
      newOf[k] = rootNew[r];
      groupSize[newOf[k]]++;
    }
    const nSource = new Int32Array(m);
    const nIndex = new Int32Array(m);
    const nLogL = new Float64Array(m).fill(-Infinity);
    const nKey = new Float64Array(m).fill(Infinity);
    const nSystem = new Float64Array(m);
    const nMembers = new Map<number, number[]>();
    for (let k = 0; k < n; k++) {
      const j = newOf[k];
      const key = nodeKeys[repSource[k]] + repIndex[k];
      if (nKey[j] === Infinity || repLogL[k] > nLogL[j] || (repLogL[k] === nLogL[j] && key < nKey[j])) {
        nSource[j] = repSource[k];
        nIndex[j] = repIndex[k];
        nLogL[j] = repLogL[k];
        nKey[j] = key;
        nSystem[j] = system[k];
      }
      // all stars of a merged place, for attribute fallbacks
      if (byPosition && (groupSize[j] > 1 || members.has(k))) {
        const own = members.get(k) ?? [repSource[k], repIndex[k]];
        const list = nMembers.get(j);
        if (list) list.push(...own);
        else nMembers.set(j, [...own]);
      }
    }
    for (const own of starPlace.values()) for (let i = 0; i < own.length; i++) if (own[i] >= 0) own[i] = newOf[own[i]];
    repSource = nSource;
    repIndex = nIndex;
    repLogL = nLogL;
    system = nSystem;
    members = nMembers;
    n = m;
    yield;
    positions = repPositions();
    yield;
  }

  const capacities = new Int32Array(n);
  const keys = new Float64Array(n);
  const rule = opt.capacity;
  for (let k = 0; k < n; k++) {
    const d = sources[repSource[k]].data;
    const i = repIndex[k];
    keys[k] = nodeKeys[repSource[k]] + i;
    if (rule.by === 'luminosity') {
      capacities[k] = capacityFromLogL(repLogL[k], rule.faint, rule.sun, rule.bright);
      continue;
    }
    let t = rule.position(d, i);
    if (t === undefined && members.has(k)) {
      // another member's value: the most luminous member that has one
      const m = members.get(k) ?? [];
      let bestL = -Infinity;
      let bestKey = Infinity;
      for (let j = 0; j < m.length; j += 2) {
        const md = sources[m[j]].data;
        const mi = m[j + 1];
        const v = rule.position(md, mi);
        if (v === undefined) continue;
        const l = starLogL(md, mi);
        const key = nodeKeys[m[j]] + mi;
        if (l > bestL || (l === bestL && key < bestKey)) {
          bestL = l;
          bestKey = key;
          t = v;
        }
      }
    }
    capacities[k] = t === undefined ? Math.max(0, Math.round(rule.faint)) : capacityFromPosition(t, rule.faint, rule.bright);
  }

  return {
    count: n,
    positions,
    capacities,
    keys,
    repSource: repSource.slice(0, n),
    repIndex: repIndex.slice(0, n),
    system: system.slice(0, n),
    sources,
    starPlace,
    overflow,
  };
}

/** Place of star `i` of the node at `path`, or -1. */
export function placeOfStar(places: PlaceSet, path: string, i: number): number {
  const own = places.starPlace.get(path);
  return own && i >= 0 && i < own.length ? own[i] : -1;
}

// ------------------------------------------------------------------ network

export interface NetworkOptions extends PlaceOptions {
  range: number;
  hub: number;
  /** Capacity of the Sun (jumpSun). */
  kSun: number;
  connect: boolean;
  /** Search area of the connect step in jump ranges (jumpConnectArea; default CONNECT_AREA). */
  connectArea?: number;
  maxCandidates?: number;
}

export interface JumpNetwork {
  places: PlaceSet;
  links: JumpLinks;
  /**
   * Why there are no links: too many places or candidate pairs, or the region's stars are not all
   * loaded at this quality ('detail', set by the app).
   */
  overflow: 'places' | 'pairs' | 'detail' | null;
  /** View centre and region radius of the computation. */
  centre: { x: number; y: number; z: number };
  region: number;
  range: number;
  /** The margin its links depend on (jumpMargin of its settings). */
  margin: number;
}

function noLinks(): JumpLinks {
  const a = new Uint32Array(0);
  return { count: 0, a, b: a, length: new Float32Array(0), kind: new Uint8Array(0), candidates: 0, overflow: false };
}

/** Places and links around the centre (docs/JUMP_NETWORK.md). */
export function computeNetwork(sources: PlaceSource[], opt: NetworkOptions): JumpNetwork {
  const places = buildPlaces(sources, opt);
  return networkFrom(places, opt, places.overflow ? null : computeJumpLinks(...linkInput(places, opt)));
}

/** The input of computeJumpLinks for grouped places (computeNetwork, or the same in a worker). */
export function linkInput(places: PlaceSet, opt: NetworkOptions): [JumpPlaces, JumpParams] {
  return [
    { count: places.count, positions: places.positions, capacities: places.capacities, keys: places.keys },
    { range: opt.range, hub: opt.hub, kSun: opt.kSun, connect: opt.connect, connectArea: opt.connectArea, maxCandidates: opt.maxCandidates },
  ];
}

/** The network of grouped places and their links (none when the places overflowed). */
export function networkFrom(places: PlaceSet, opt: NetworkOptions, links: JumpLinks | null): JumpNetwork {
  const base = { places, centre: { ...opt.centre }, region: opt.radius, range: opt.range, margin: jumpMargin(opt) };
  if (places.overflow || !links) return { ...base, links: noLinks(), overflow: 'places' };
  return { ...base, links, overflow: links.overflow ? 'pairs' : null };
}

/** A computed network is replaced when its region is more than this many times the needed one. */
export const REGION_SLACK = 1.5;

/**
 * Whether a network still serves a view after a zoom (or a selection that only dropped nodes):
 * it is complete and its region holds the region the view needs (sphere plus margin), without
 * being much larger. Zooming in thus needs no computation until the region is 1.5 times too large.
 */
export function networkServes(net: JumpNetwork | null, centre: { x: number; y: number; z: number }, radius: number): boolean {
  if (!net || net.overflow) return false;
  const need = radius + net.margin;
  const moved = Math.hypot(centre.x - net.centre.x, centre.y - net.centre.y, centre.z - net.centre.z);
  return moved + need <= net.region * (1 + 1e-9) && net.region <= REGION_SLACK * need;
}

/** Links of a star's place, nearest first, or null when the star is not part of the network. */
export function linksOfStar(net: JumpNetwork, path: string, i: number): { place: number; links: PlaceLink[] } | null {
  const place = placeOfStar(net.places, path, i);
  if (place < 0) return null;
  return { place, links: linksOfPlace(net.links, place) };
}
