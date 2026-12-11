/**
 * The Solar System's planets and the Moon (docs/PLANETS.md, "Ephemeris"): JPL's ephemeris DE440 as
 * Chebyshev series (pipeline/galmap/ephemeris.py: 1850–2150, km in the galactic frame; the planets
 * heliocentric, the Earth as the Earth–Moon barycentre, the Moon geocentric), and E. M. Standish's
 * secular elements (3000 BC to AD 3000) where DE440 does not reach or is not loaded yet.
 */

/** Kilometres per light year. */
export const KM_PER_LY = 9.4607304725808e12;
const KM_PER_AU = 149_597_870.7;
const DEG = Math.PI / 180;

export interface SeriesMeta {
  days: number;
  degree: number;
  count: number;
  /** Index of the body's first constant term (float64 block) and first other term (float32 block). */
  c0: number;
  rest: number;
  /** GM (km³/s²) of the osculating orbit: the Sun's and the body's (the Moon: the Earth's and its own). */
  gm: number;
}

export interface EphemerisMeta {
  file: string;
  /** The file's content hash (asked for with it: never an older file from a cache). */
  hash?: string;
  source: string;
  start: number;
  end: number;
  c0Count: number;
  earthMoonRatio: number;
  bodies: Record<string, SeriesMeta>;
}

/** planets.json's Solar System block. */
export interface SolarSystemMeta {
  /** Standish table 2a (+ 2b): a, e, I, L, ϖ, Ω and their rates per century, then b, c, s, f. */
  elements: Record<string, number[]>;
  /** The centuries from J2000 the elements are fitted to: beyond, those of the ends. */
  range: [number, number];
  /** Rotation from the ecliptic of J2000 to the galactic frame (rows). */
  eclipticToGalactic: number[][];
  ephemeris?: EphemerisMeta;
}

/** Position and velocity: galactic, km and km/day. */
export interface State {
  pos: [number, number, number];
  vel: [number, number, number];
}

export class Ephemeris {
  private constructor(
    readonly meta: EphemerisMeta,
    private readonly c0: Float64Array,
    private readonly rest: Float32Array,
  ) {}

  static fromBuffer(meta: EphemerisMeta, buf: ArrayBuffer): Ephemeris {
    // (a file of another build would put every body elsewhere)
    let terms = 0;
    for (const b of Object.values(meta.bodies)) terms = Math.max(terms, b.rest + 3 * b.count * b.degree);
    if (buf.byteLength !== 8 * meta.c0Count + 4 * terms) throw new Error(`${meta.file}: ${buf.byteLength} bytes, not those of planets.json`);
    const c0 = new Float64Array(buf, 0, meta.c0Count);
    const rest = new Float32Array(buf, 8 * meta.c0Count, (buf.byteLength - 8 * meta.c0Count) / 4);
    return new Ephemeris(meta, c0, rest);
  }

  /** Whether the series of `name` covers the date. */
  covers(name: string, jd: number): boolean {
    const b = this.meta.bodies[name];
    return !!b && jd >= this.meta.start && jd < this.meta.start + b.count * b.days;
  }

  /** The body's position and velocity at the date from its series (false: outside it). */
  series(name: string, jd: number, out: State): boolean {
    const b = this.meta.bodies[name];
    if (!b || !this.covers(name, jd)) return false;
    const k = Math.min(Math.floor((jd - this.meta.start) / b.days), b.count - 1);
    const x = (2 * (jd - (this.meta.start + k * b.days))) / b.days - 1;
    const n = b.degree;
    for (let a = 0; a < 3; a++) {
      const first = b.rest + (3 * k + a) * n;
      // T_j(x) and T_j'(x) = j U_{j-1}(x) by their recurrences
      let t0 = 1, t1 = x, u0 = 1, u1 = 2 * x;
      let p = this.c0[b.c0 + 3 * k + a] + this.rest[first] * x;
      let v = this.rest[first];
      for (let j = 2; j <= n; j++) {
        const t2 = 2 * x * t1 - t0;
        const c = this.rest[first + j - 1];
        p += c * t2;
        v += c * j * u1;
        t0 = t1;
        t1 = t2;
        const u2 = 2 * x * u1 - u0;
        u0 = u1;
        u1 = u2;
      }
      out.pos[a] = p;
      out.vel[a] = (v * 2) / b.days;
    }
    return true;
  }

  /** A planet's heliocentric state (the Earth's from the barycentre and the Moon), or the Moon's geocentric one. */
  state(name: string, jd: number, out: State): boolean {
    if (!this.series(name, jd, out)) return false;
    if (name === 'Earth' && this.series('Moon', jd, moonTmp)) {
      const f = this.meta.earthMoonRatio;
      for (let a = 0; a < 3; a++) {
        out.pos[a] -= f * moonTmp.pos[a];
        out.vel[a] -= f * moonTmp.vel[a];
      }
    }
    return true;
  }
}
const moonTmp: State = { pos: [0, 0, 0], vel: [0, 0, 0] };

/** An orbit as the map draws it: a (AU), e, P and Q (galactic unit vectors), the mean anomaly (rad) and its rate (rad/day). */
export interface Orbit {
  a: number;
  e: number;
  P: [number, number, number];
  Q: [number, number, number];
  M: number;
  n: number;
}

const cross = (u: number[], v: number[]): [number, number, number] => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const dot = (u: number[], v: number[]) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const norm = (u: number[]) => Math.hypot(u[0], u[1], u[2]);

/** The osculating orbit of a state (km, km/day) about a mass GM (km³/s²). */
export function osculating(s: State, gm: number, out: Orbit): Orbit {
  const mu = gm * 86400 * 86400; // km³/day²
  const r = s.pos;
  const v = s.vel;
  const rn = norm(r);
  const h = cross(r, v);
  const hn = norm(h) || 1;
  const vxh = cross(v, h);
  const ev = [vxh[0] / mu - r[0] / rn, vxh[1] / mu - r[1] / rn, vxh[2] / mu - r[2] / rn];
  const e = Math.min(norm(ev), 0.999);
  const aKm = 1 / (2 / rn - dot(v, v) / mu);
  // the periapsis direction (a circular orbit: the body's own)
  const P = e > 1e-9 ? [ev[0] / e, ev[1] / e, ev[2] / e] : [r[0] / rn, r[1] / rn, r[2] / rn];
  const hu = [h[0] / hn, h[1] / hn, h[2] / hn];
  const Q = cross(hu, P);
  const cf = dot(P, r) / rn;
  const sf = dot(Q, r) / rn;
  const E = Math.atan2(Math.sqrt(1 - e * e) * sf, e + cf);
  out.a = aKm / KM_PER_AU;
  out.e = e;
  out.P = [P[0], P[1], P[2]];
  out.Q = Q;
  out.M = E - e * Math.sin(E);
  out.n = Math.sqrt(mu / (aKm * aKm * aKm));
  return out;
}

/**
 * A planet's orbit at a date from Standish's secular elements (`el`: table 2a and 2b), turned to
 * the galactic frame (`ecl`: the ecliptic's rotation); beyond the table's centuries (`range`) the
 * elements of its ends, the planet going on along them.
 */
export function secularOrbit(el: number[], ecl: number[][], range: [number, number], jd: number, out: Orbit): Orbit {
  const T = (jd - 2451545.0) / 36525;
  const Tc = Math.min(Math.max(T, range[0]), range[1]);
  const a = el[0] + el[6] * Tc;
  const e = el[1] + el[7] * Tc;
  const I = (el[2] + el[8] * Tc) * DEG;
  const L = el[3] + el[9] * T;
  const peri = el[4] + el[10] * Tc;
  const node = (el[5] + el[11] * Tc) * DEG;
  const [b, c, s, f] = [el[12] ?? 0, el[13] ?? 0, el[14] ?? 0, el[15] ?? 0];
  const M = (L - peri + b * Tc * Tc + c * Math.cos(f * Tc * DEG) + s * Math.sin(f * Tc * DEG)) * DEG;
  const w = peri * DEG - node;
  const cw = Math.cos(w), sw = Math.sin(w), cn = Math.cos(node), sn = Math.sin(node), ci = Math.cos(I), si = Math.sin(I);
  const Pe = [cw * cn - sw * sn * ci, cw * sn + sw * cn * ci, sw * si];
  const Qe = [-sw * cn - cw * sn * ci, -sw * sn + cw * cn * ci, cw * si];
  const rot = (u: number[]): [number, number, number] => [dot(ecl[0], u), dot(ecl[1], u), dot(ecl[2], u)];
  out.a = a;
  out.e = e;
  out.P = rot(Pe);
  out.Q = rot(Qe);
  out.M = M;
  // (the mean anomaly's rate: the mean longitude's less the perihelion's, per day)
  out.n = ((el[9] - (T === Tc ? el[10] : 0)) * DEG) / 36525;
  return out;
}

/** The point of an orbit at its mean anomaly (galactic, AU). */
export function orbitPosition(o: Orbit, out: [number, number, number]): [number, number, number] {
  const m = ((o.M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  let E = o.e < 0.8 ? m : Math.PI;
  for (let k = 0; k < 30; k++) {
    const d = (E - o.e * Math.sin(E) - m) / (1 - o.e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-13) break;
  }
  const x = o.a * (Math.cos(E) - o.e);
  const y = o.a * Math.sqrt(1 - o.e * o.e) * Math.sin(E);
  for (let k = 0; k < 3; k++) out[k] = o.P[k] * x + o.Q[k] * y;
  return out;
}

export async function loadEphemeris(baseUrl: string, meta: EphemerisMeta, fetchFn: typeof fetch = fetch): Promise<Ephemeris> {
  const res = await fetchFn(`${baseUrl}${meta.file}${meta.hash ? `?v=${meta.hash}` : ''}`);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${meta.file}`);
  return Ephemeris.fromBuffer(meta, await res.arrayBuffer());
}
