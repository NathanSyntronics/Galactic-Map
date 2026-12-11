/**
 * The Solar System's planets and the Moon (docs/PLANETS.md, "Ephemeris"): JPL's ephemeris DE440 as
 * Chebyshev series (pipeline/galmap/ephemeris.py: 1850–2150, km in the galactic frame; the planets
 * heliocentric, the Earth as the Earth–Moon barycentre, the Moon geocentric), and E. M. Standish's
 * secular elements (3000 BC to AD 3000) where DE440 does not reach or is not loaded yet.
 */

/** Kilometres per light year. */
export const KM_PER_LY = 9.4607304725808e12;

/** The Julian dates (UTC) from which TAI − UTC took the value beside them (the leap seconds, 1972–2017). */
const LEAP_SECONDS: [number, number][] = [
  [2441317.5, 10], [2441499.5, 11], [2441683.5, 12], [2442048.5, 13], [2442413.5, 14], [2442778.5, 15], [2443144.5, 16],
  [2443509.5, 17], [2443874.5, 18], [2444239.5, 19], [2444786.5, 20], [2445151.5, 21], [2445516.5, 22], [2446247.5, 23],
  [2447161.5, 24], [2447892.5, 25], [2448257.5, 26], [2448804.5, 27], [2449169.5, 28], [2449534.5, 29], [2450083.5, 30],
  [2450630.5, 31], [2451179.5, 32], [2453736.5, 33], [2454832.5, 34], [2456109.5, 35], [2457204.5, 36], [2457754.5, 37],
];

/**
 * TT − UT (seconds) before 1972: the polynomials of Espenak & Meeus (NASA, Five Millennium Canon of
 * Solar Eclipses), from 1800; before, their long-term parabola.
 */
function deltaTBefore1972(y: number): number {
  if (y < 1800) {
    const u = (y - 1820) / 100;
    return -20 + 32 * u * u;
  }
  if (y < 1860) {
    const t = y - 1800;
    return 13.72 - 0.332447 * t + 0.0068612 * t ** 2 + 0.0041116 * t ** 3 - 0.00037436 * t ** 4 + 0.0000121272 * t ** 5 - 0.0000001699 * t ** 6 + 0.000000000875 * t ** 7;
  }
  if (y < 1900) {
    const t = y - 1860;
    return 7.62 + 0.5737 * t - 0.251754 * t ** 2 + 0.01680668 * t ** 3 - 0.0004473624 * t ** 4 + t ** 5 / 233174;
  }
  if (y < 1920) {
    const t = y - 1900;
    return -2.79 + 1.494119 * t - 0.0598939 * t ** 2 + 0.0061966 * t ** 3 - 0.000197 * t ** 4;
  }
  if (y < 1941) {
    const t = y - 1920;
    return 21.2 + 0.84493 * t - 0.0761 * t ** 2 + 0.0020936 * t ** 3;
  }
  if (y < 1961) {
    const t = y - 1950;
    return 29.07 + 0.407 * t - t ** 2 / 233 + t ** 3 / 2547;
  }
  const t = y - 1975;
  return 45.45 + 1.067 * t - t ** 2 / 260 - t ** 3 / 718;
}

/**
 * The Terrestrial Time (Julian date) of a clock date in UTC: JPL's ephemerides run on TDB (within
 * 2 ms of TT), the map's clock on UTC, 69.184 s behind since 2017 (32.184 s and the leap seconds;
 * no later ones are known). Before 1972, TT − UT after Espenak & Meeus.
 */
export function ttJd(jdUtc: number): number {
  let dt: number;
  if (jdUtc >= LEAP_SECONDS[0][0]) {
    let tai = LEAP_SECONDS[0][1];
    for (const [from, s] of LEAP_SECONDS) {
      if (jdUtc < from) break;
      tai = s;
    }
    dt = tai + 32.184;
  } else {
    dt = deltaTBefore1972(2000 + (jdUtc - 2451544.5) / 365.25);
  }
  return jdUtc + dt / 86400;
}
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

/** A moon's pieces of precessing ellipses (pipeline/galmap/satellites.py). */
export interface MoonBodyMeta {
  planet: string;
  naif: number;
  /** JPL's ephemeris of the moon (JUP365, SAT441, ...). */
  source: string;
  count: number;
  /** Index of its first piece bound (float64 block) and of its first piece. */
  b: number;
  k: number;
  /** The reference plane's axes, galactic: its node on the ICRF equator, 90 degrees on, its pole. */
  axes: number[];
  /** GM (km³/s²) where known: the planet's centre beside its system's barycentre. */
  gm?: number;
  /** The sidereal period (days; the card's). */
  period?: number;
}

/** planets.json's moons block: JPL's satellite ephemerides as pieces of precessing ellipses. */
export interface MoonSeriesMeta {
  file: string;
  hash?: string;
  source: string;
  boundCount: number;
  pieceCount: number;
  /** The planets' GM with their moons (km³/s², DE440). */
  systemGm: Record<string, number>;
  bodies: Record<string, MoonBodyMeta>;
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
  moons?: MoonSeriesMeta;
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

/**
 * The moons' orbits from JPL's satellite ephemerides: per moon, pieces of precessing ellipses (a, e,
 * inclination, node, periapsis and mean longitude about the piece's middle, the node and the
 * periapsis turning steadily, the mean longitude with a steady acceleration) relative to the moon's
 * reference plane. Beyond its years a moon goes on along its first or last piece, its mean longitude
 * at the rate of the piece's end.
 */
export class MoonSeries {
  private constructor(
    readonly meta: MoonSeriesMeta,
    private readonly bounds: Float64Array,
    private readonly rates: Float64Array,
    private readonly params: Float32Array,
  ) {}

  static fromBuffer(meta: MoonSeriesMeta, buf: ArrayBuffer): MoonSeries {
    const want = 8 * meta.boundCount + 8 * meta.pieceCount + 36 * meta.pieceCount;
    if (buf.byteLength !== want) throw new Error(`${meta.file}: ${buf.byteLength} bytes, not those of planets.json`);
    const bounds = new Float64Array(buf, 0, meta.boundCount);
    const rates = new Float64Array(buf, 8 * meta.boundCount, meta.pieceCount);
    const params = new Float32Array(buf, 8 * (meta.boundCount + meta.pieceCount), 9 * meta.pieceCount);
    return new MoonSeries(meta, bounds, rates, params);
  }

  /** Whether a moon's pieces cover the date (else it goes on along its first or last one). */
  covers(name: string, jd: number): boolean {
    const m = this.meta.bodies[name];
    return !!m && jd >= this.bounds[m.b] && jd <= this.bounds[m.b + m.count];
  }

  /** A moon's orbit at a date (around its planet's centre; false: not one of these moons). */
  orbit(name: string, jd: number, out: Orbit): boolean {
    const m = this.meta.bodies[name];
    if (!m) return false;
    const B = this.bounds;
    // the piece of the date (the first or the last beyond them)
    let lo = 0;
    let hi = m.count - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (B[m.b + mid] <= jd) lo = mid;
      else hi = mid - 1;
    }
    const t0 = B[m.b + lo];
    const t1 = B[m.b + lo + 1];
    const tm = 0.5 * (t0 + t1);
    const tau = jd - tm;
    // (the acceleration of the mean longitude only within the piece)
    const tc = Math.min(Math.max(tau, t0 - tm), t1 - tm);
    const p = this.params;
    const o = 9 * (m.k + lo);
    const n = this.rates[m.k + lo];
    const nd = p[o + 8];
    const N = p[o + 3] + p[o + 4] * tau;
    const W = p[o + 5] + p[o + 6] * tau;
    const lam = p[o + 7] + n * tau + nd * tc * (tau - 0.5 * tc);
    const inc = p[o + 2];
    const w = W - N;
    const cn = Math.cos(N), sn = Math.sin(N), cw = Math.cos(w), sw = Math.sin(w), ci = Math.cos(inc), si = Math.sin(inc);
    const pa = [cn * cw - sn * sw * ci, sn * cw + cn * sw * ci, sw * si];
    const qa = [-cn * sw - sn * cw * ci, -sn * sw + cn * cw * ci, cw * si];
    const ax = m.axes;
    for (let k = 0; k < 3; k++) {
      out.P[k] = pa[0] * ax[k] + pa[1] * ax[3 + k] + pa[2] * ax[6 + k];
      out.Q[k] = qa[0] * ax[k] + qa[1] * ax[3 + k] + qa[2] * ax[6 + k];
    }
    out.a = p[o] / KM_PER_AU;
    out.e = p[o + 1];
    out.M = lam - W;
    out.n = n + nd * tc - p[o + 6];
    return true;
  }
}

export async function loadMoonSeries(baseUrl: string, meta: MoonSeriesMeta, fetchFn: typeof fetch = fetch): Promise<MoonSeries> {
  const res = await fetchFn(`${baseUrl}${meta.file}${meta.hash ? `?v=${meta.hash}` : ''}`);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${meta.file}`);
  return MoonSeries.fromBuffer(meta, await res.arrayBuffer());
}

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
