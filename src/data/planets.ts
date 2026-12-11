/**
 * Planets (docs/PLANETS.md): planets.json, written by pipeline/galmap/planets.py. Every orbit is
 * given by two unit vectors (P towards the periapsis, Q 90 degrees ahead in the orbital plane),
 * converted here to the world frame of the stars, and the mean anomaly at J2000.
 */
import { Vector3 } from 'three';
import {
  Ephemeris,
  KM_PER_LY,
  MoonSeries,
  ttJd,
  loadEphemeris,
  loadMoonSeries,
  orbitPosition,
  osculating,
  secularOrbit,
  type Orbit,
  type SolarSystemMeta,
  type State,
} from './ephemeris';
import { worldVelocity } from './motion';
import type { SourceInfo } from './octree';

export const AU_PER_LY = 63241.077;
/** Earth's equatorial radius in light years. */
export const EARTH_RADIUS_LY = 6378.137 / 9.4607304725808e12;
export const J2000 = 2451545.0;

export const PlanetFlag = {
  RADIUS_ESTIMATED: 1,
  INCLINATION_ASSUMED: 2,
  PHASE_ASSUMED: 4,
  ECCENTRICITY_ASSUMED: 8,
  SOLAR_SYSTEM: 16,
  CIRCUMBINARY: 32,
  /** Semi-major axis within the optimistic habitable zone of the star. */
  HABITABLE_ZONE: 64,
  /** ... within the conservative one. */
  HABITABLE_ZONE_CONSERVATIVE: 128,
  /** Potentially habitable: in the optimistic zone and small (radius up to 2.5 R⊕, or mass up to 10 M⊕). */
  POTENTIALLY_HABITABLE: 256,
  /** A moon (of the planet `parent`). */
  MOON: 512,
} as const;

/** [host, name, German name, a (AU), e, period (d), M0 (rad), P, Q, radius (R⊕), mass (M⊕), Teq (K), method, year, flags, inclination (deg)] */
type PlanetRow = [
  number, string, string | null, number, number, number, number, [number, number, number], [number, number, number],
  number | null, number | null, number | null, number, number | null, number, number | null, (number | null)?,
];

export interface PlanetFile {
  format: string;
  version: number;
  epoch: number;
  methods: string[];
  /**
   * [node path, index in the node, archive name, galactic position (ly), number of planets,
   * habitable zone (AU) or null, galactic velocity as the star tile stores it (km/s × 50) or null]
   */
  hosts: [string, number, string, [number, number, number], number, (HabitableZone | null)?, ([number, number, number] | null)?][];
  planets: PlanetRow[];
  sources: SourceInfo[];
  /** The Solar System's orbits: secular elements and DE440 (docs/PLANETS.md, "Ephemeris"). */
  solarSystem?: SolarSystemMeta;
}

/**
 * Where a Solar System body's orbit comes from at a date (the card names it): DE440, Standish's
 * secular elements, a moon's JPL ephemeris (within its years or continued beyond), mean elements.
 */
export type OrbitSource = 'de440' | 'secular' | 'satellite' | 'satellite-beyond' | 'elements';

/** The orbit model of a Solar System planet or the Moon (shared: the ephemeris joins it once loaded). */
export interface SolarModel {
  body: string;
  /** Standish's secular elements (the planets; the Earth's are the Earth–Moon barycentre's). */
  elements: number[] | null;
  /** A moon with JPL's satellite ephemeris (MoonSeries). */
  satellite: boolean;
  /** A planet's moons of known mass: their share of its system's mass (its centre beside the barycentre). */
  centre: { name: string; share: number }[];
  /** (the centre's offset, galactic AU, at centreJd) */
  centreJd: number;
  centreAu: [number, number, number];
  ctx: SolarContext;
  /** The orbit of the file (the Moon's beyond DE440's years). */
  file: { a: number; e: number; P: Vector3; Q: Vector3; m0: number; period: number };
}

export interface SolarContext {
  meta: SolarSystemMeta;
  ephemeris: Ephemeris | null;
  moons: MoonSeries | null;
}

/**
 * The habitable zone of a star (Kopparapu et al. 2013), AU: optimistic inner edge (recent
 * Venus), conservative inner (runaway greenhouse), conservative outer (maximum greenhouse),
 * optimistic outer (early Mars).
 */
export type HabitableZone = [number, number, number, number];

export interface PlanetHost {
  /** Star key in the map ("path:index"). */
  key: string;
  path: string;
  index: number;
  /** Name in the NASA Exoplanet Archive (Sun for the Solar System). */
  name: string;
  /** World position of the star (ly) at the date drawn (see moveHosts), exactly as the star is drawn. */
  pos: Vector3;
  /** Its position at the epoch (J2016.0) and its velocity (ly/yr, as the star's; null: unknown). */
  base: Vector3;
  vel: Vector3 | null;
  /** Indices of its planets, from the innermost. */
  planets: number[];
  /** Largest apoapsis of its planets (ly). */
  reach: number;
  /** Its habitable zone (null: the star's temperature or luminosity is unknown). */
  hz: HabitableZone | null;
  /** It has a potentially habitable planet. */
  habitable: boolean;
}

export interface Planet {
  host: number;
  name: string;
  nameDe: string | null;
  /** Semi-major axis (AU). */
  a: number;
  e: number;
  /** Orbital period (days). */
  period: number;
  /** Mean anomaly at J2000 (rad). */
  m0: number;
  /** World-frame unit vectors of the orbit. */
  P: Vector3;
  Q: Vector3;
  /** Radius (Earth radii; NaN unknown). */
  radius: number;
  mass: number;
  /** Equilibrium temperature (K; NaN unknown). */
  eqt: number;
  method: string;
  year: number | null;
  flags: number;
  /** Inclination (deg): to the sky plane for exoplanets, to the ecliptic for the Solar System. */
  incl: number;
  /** A moon's planet (index; null for a planet): its orbit is around that planet. */
  parent: number | null;
  /** A planet's moons (indices), from the innermost. */
  moons: number[];
  /** A Solar System planet's or the Moon's orbit model: its orbit (a, e, P, Q, m0, period) is then that of the date drawn. */
  model: SolarModel | null;
  /** The orbit's size, shape and period as the file gives them (the card shows these, not those of the date). */
  shown: { a: number; e: number; period: number };
}

export interface PlanetCatalogue {
  hosts: PlanetHost[];
  planets: Planet[];
  /** Host by star key. */
  byStar: Map<string, number>;
  sources: SourceInfo[];
  /** The Solar System's orbit models (null: the file has none). */
  solar: SolarContext | null;
}

const world = (v: [number, number, number]) => new Vector3(v[0], v[2], -v[1]);
const num = (v: number | null) => (v === null ? NaN : v);

export function decodePlanets(file: PlanetFile): PlanetCatalogue {
  const hosts: PlanetHost[] = file.hosts.map(([path, index, name, pos, , hz, vel]) => {
    const base = new Vector3(Math.fround(pos[0]), Math.fround(pos[2]), Math.fround(-pos[1]));
    const v = Array.isArray(vel) && vel.length === 3 ? worldVelocity(vel[0], vel[1], vel[2]) : null;
    return {
      key: `${path}:${index}`,
      path,
      index,
      name,
      pos: base.clone(),
      base,
      vel: v ? new Vector3(v[0], v[1], v[2]) : null,
      planets: [],
      reach: 0,
      hz: Array.isArray(hz) && hz.length === 4 && hz.every(Number.isFinite) ? hz : null,
      habitable: false,
    };
  });
  const planets: Planet[] = file.planets.map((r, i) => {
    const [host, name, nameDe, a, e, period, m0, P, Q, radius, mass, eqt, method, year, flags, incl, parent] = r;
    const h = hosts[host];
    const isMoon = typeof parent === 'number';
    // a moon is not one of its star's planets: it belongs to its planet (below)
    if (!isMoon) {
      h.planets.push(i);
      h.reach = Math.max(h.reach, (a * (1 + e)) / AU_PER_LY);
    }
    if (flags & PlanetFlag.POTENTIALLY_HABITABLE) h.habitable = true;
    return {
      host, name, nameDe, a, e, period, m0, P: world(P), Q: world(Q), radius: num(radius), mass: num(mass), eqt: num(eqt),
      method: file.methods[method] ?? '', year, flags, incl: num(incl), parent: isMoon ? parent : null, moons: [],
      model: null, shown: { a, e, period },
    };
  });
  // the Solar System's planets (their secular elements) and the Moon (DE440 only); a block of
  // another form is left aside (the orbits of the file then serve)
  const solar: SolarContext | null = solarSystemBlock(file.solarSystem) ? { meta: file.solarSystem, ephemeris: null, moons: null } : null;
  if (solar) {
    const sat = solar.meta.moons;
    for (const p of planets) {
      if (!(p.flags & PlanetFlag.SOLAR_SYSTEM)) continue;
      const own = p.parent === null ? solar.meta.elements[p.name] : undefined;
      const elements = Array.isArray(own) && own.length >= 12 ? own : null;
      const satellite = p.parent !== null && !!sat?.bodies?.[p.name];
      if (elements || satellite || solar.meta.ephemeris?.bodies?.[p.name]) {
        const file = { a: p.a, e: p.e, P: p.P.clone(), Q: p.Q.clone(), m0: p.m0, period: p.period };
        // a planet's centre lies beside its system's barycentre (DE440's) by its moons' pull
        const sys = p.parent === null ? sat?.systemGm?.[p.name] : undefined;
        const centre = sys
          ? Object.entries(sat!.bodies)
              .filter(([, b]) => b.planet === p.name && b.gm)
              .map(([name, b]) => ({ name, share: b.gm! / sys }))
          : [];
        p.model = { body: p.name, elements, satellite, centre, centreJd: Number.NaN, centreAu: [0, 0, 0], ctx: solar, file };
        // (a moon's card: its sidereal period, from JPL's ephemeris; the mean elements' may be the anomalistic one)
        const sidereal = satellite ? sat!.bodies[p.name].period : undefined;
        if (sidereal && sidereal > 0) p.shown = { ...p.shown, period: sidereal };
      }
    }
  }
  planets.forEach((p, i) => {
    if (p.parent !== null && planets[p.parent]) planets[p.parent].moons.push(i);
  });
  for (const p of planets) p.moons.sort((x, y) => planets[x].a - planets[y].a);
  return { hosts, planets, byStar: new Map(hosts.map((h, i) => [h.key, i])), sources: file.sources ?? [], solar };
}

/** Whether planets.json's `solarSystem` is the block this app reads. */
function solarSystemBlock(b: unknown): b is SolarSystemMeta {
  const m = b as SolarSystemMeta | null | undefined;
  return (
    !!m && typeof m === 'object' && !!m.elements && typeof m.elements === 'object' && Array.isArray(m.range) && m.range.length === 2 &&
    Array.isArray(m.eclipticToGalactic) && m.eclipticToGalactic.length === 3 && (m.ephemeris === undefined || (typeof m.ephemeris === 'object' && !!m.ephemeris?.bodies)) &&
    (m.moons === undefined || (typeof m.moons === 'object' && !!m.moons?.bodies))
  );
}

const stateTmp: State = { pos: [0, 0, 0], vel: [0, 0, 0] };
const orbitTmp: Orbit = { a: 0, e: 0, P: [0, 0, 0], Q: [0, 0, 0], M: 0, n: 0 };
const posTmp: [number, number, number] = [0, 0, 0];

/** Where a Solar System body's orbit comes from at a date (null: not one of them). */
export function orbitSource(p: Planet, jd: number): OrbitSource | null {
  const m = p.model;
  if (!m) return null;
  if (m.satellite && m.ctx.moons) return m.ctx.moons.covers(m.body, jd) ? 'satellite' : 'satellite-beyond';
  if (m.ctx.ephemeris?.covers(m.body, jd)) return 'de440';
  return m.elements ? 'secular' : 'elements';
}

/** The JPL ephemeris a moon's position comes from (JUP365, SAT441, ...; null: none). */
export function satelliteSource(p: Planet): string | null {
  return (p.model?.satellite && p.model.ctx.meta.moons?.bodies[p.model.body]?.source) || null;
}

/**
 * A model body's offset from its star (its planet: the Moon) at a date, world frame, ly: DE440's
 * where it reaches, else the secular elements' (false: neither, the orbit of the file).
 */
function modelOffset(m: SolarModel, jdUtc: number, out: Vector3): boolean {
  // (JPL's ephemerides run on TDB, the clock on UTC)
  const jd = ttJd(jdUtc);
  if (m.satellite) {
    // a moon: JPL's ephemeris, around its planet's centre (the file's mean elements until it is loaded)
    if (!m.ctx.moons?.orbit(m.body, jd, orbitTmp)) return false;
    orbitPosition(orbitTmp, posTmp);
    out.set(posTmp[0] / AU_PER_LY, posTmp[2] / AU_PER_LY, -posTmp[1] / AU_PER_LY);
    return true;
  }
  const eph = m.ctx.ephemeris;
  if (eph?.state(m.body, jd, stateTmp)) {
    const r = stateTmp.pos;
    out.set(r[0] / KM_PER_LY, r[2] / KM_PER_LY, -r[1] / KM_PER_LY);
  } else if (m.elements) {
    orbitPosition(secularOrbit(m.elements, m.ctx.meta.eclipticToGalactic, m.ctx.meta.range, jd, orbitTmp), posTmp);
    out.set(posTmp[0] / AU_PER_LY, posTmp[2] / AU_PER_LY, -posTmp[1] / AU_PER_LY);
  } else {
    return false;
  }
  // the planet's centre, beside its system's barycentre: minus its moons' share of their offsets
  const c = planetCentre(m, jd);
  if (c) out.add(tmpCentre.set(c[0] / AU_PER_LY, c[2] / AU_PER_LY, -c[1] / AU_PER_LY));
  return true;
}
const tmpCentre = new Vector3();
const centreOrbit: Orbit = { a: 0, e: 0, P: [0, 0, 0], Q: [0, 0, 0], M: 0, n: 0 };
const centrePos: [number, number, number] = [0, 0, 0];

/** A planet's centre relative to its system's barycentre at a date (galactic AU; null: no moons of known mass). */
function planetCentre(m: SolarModel, jd: number): [number, number, number] | null {
  const moons = m.ctx.moons;
  if (!moons || !m.centre.length) return null;
  if (m.centreJd !== jd) {
    const c = m.centreAu;
    c[0] = c[1] = c[2] = 0;
    for (const k of m.centre) {
      if (!moons.orbit(k.name, jd, centreOrbit)) continue;
      orbitPosition(centreOrbit, centrePos);
      for (let i = 0; i < 3; i++) c[i] -= k.share * centrePos[i];
    }
    m.centreJd = jd;
  }
  return m.centreAu;
}

/**
 * The orbits of the Solar System's model bodies at a date (their osculating orbit from DE440, else
 * their secular elements): what the map draws, the body exactly on it. Their a, e, P, Q, period and
 * m0 change; `shown` keeps the file's.
 */
export function updateSolarOrbits(cat: PlanetCatalogue, jdUtc: number): void {
  if (!cat.solar) return;
  // (JPL's ephemerides run on TDB, the clock on UTC: the orbits are those of the TT date, the mean
  // anomaly's epoch is the clock's, so that the body lies on its line at the clock's date)
  const jd = ttJd(jdUtc);
  for (const p of cat.planets) {
    const m = p.model;
    if (!m) continue;
    const eph = m.ctx.ephemeris;
    let o: Orbit;
    if (m.satellite && m.ctx.moons?.orbit(m.body, jd, orbitTmp)) o = orbitTmp;
    else if (!m.satellite && eph?.state(m.body, jd, stateTmp)) o = osculating(stateTmp, eph.meta.bodies[m.body].gm, orbitTmp);
    else if (m.elements) o = secularOrbit(m.elements, m.ctx.meta.eclipticToGalactic, m.ctx.meta.range, jd, orbitTmp);
    else {
      const f = m.file;
      p.a = f.a;
      p.e = f.e;
      p.P.copy(f.P);
      p.Q.copy(f.Q);
      p.m0 = f.m0;
      p.period = f.period;
      continue;
    }
    p.a = o.a;
    p.e = o.e;
    p.P.set(o.P[0], o.P[2], -o.P[1]);
    p.Q.set(o.Q[0], o.Q[2], -o.Q[1]);
    p.period = (2 * Math.PI) / o.n;
    p.m0 = o.M - o.n * (jdUtc - J2000);
  }
}

/** Loads DE440's series for a catalogue's Solar System (the secular elements serve until then). */
/**
 * Loads DE440's series and the moons' pieces for a catalogue's Solar System (the secular and the
 * mean elements serve until they are there); each on its own, a failure of one is reported.
 */
export async function loadSolarEphemeris(cat: PlanetCatalogue, baseUrl: string, fetchFn: typeof fetch = fetch): Promise<void> {
  const solar = cat.solar;
  if (!solar) return;
  const eph = solar.meta.ephemeris;
  const sat = solar.meta.moons;
  const errors: unknown[] = [];
  await Promise.all([
    eph ? loadEphemeris(baseUrl, eph, fetchFn).then((e) => { solar.ephemeris = e; }, (err: unknown) => errors.push(err)) : null,
    sat ? loadMoonSeries(baseUrl, sat, fetchFn).then((m) => { solar.moons = m; }, (err: unknown) => errors.push(err)) : null,
  ]);
  if (errors.length) throw errors[0];
}

/** Moves the planet hosts to `dt` years after the epoch (in place: everything keeps the same vectors). */
export function moveHosts(cat: PlanetCatalogue, dt: number): void {
  for (const h of cat.hosts) {
    if (h.vel) h.pos.copy(h.base).addScaledVector(h.vel, dt);
  }
}

/** Eccentric anomaly of a mean anomaly (Newton's method). */
export function eccentricAnomaly(m: number, e: number): number {
  const mm = ((m % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  let E = e < 0.8 ? mm : Math.PI;
  for (let k = 0; k < 30; k++) {
    const d = (E - e * Math.sin(E) - mm) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-12) break;
  }
  return E;
}

/** Position of a planet relative to its star (world frame, ly) at a Julian date. */
/** A planet's (or moon's) offset from its star at a date (a moon: its planet's plus its own). */
export function bodyOffset(cat: PlanetCatalogue, i: number, jd: number, out = new Vector3()): Vector3 {
  const p = cat.planets[i];
  planetOffset(p, jd, out);
  if (p.parent !== null) out.add(planetOffset(cat.planets[p.parent], jd, tmpOffset));
  return out;
}
const tmpOffset = new Vector3();

/** A planet's (or moon's) eccentric anomaly at a date. */
export function planetAnomaly(p: Planet, jd: number): number {
  return eccentricAnomaly(p.m0 + (2 * Math.PI * (jd - J2000)) / p.period, p.e);
}

/** A planet's (a moon's: around its planet) offset at a date, world frame, ly. */
export function planetOffset(p: Planet, jd: number, out = new Vector3()): Vector3 {
  if (p.model && modelOffset(p.model, jd, out)) return out;
  return orbitPoint(p, planetAnomaly(p, jd), out);
}

/** How much denser than even the points of a drawn orbit lie at the planet (see orbitSamples). */
export const ORBIT_CROWDING = 0.95;

/**
 * Points of a planet's orbit for a line through them (3 per point, relative to the star), the
 * first one exactly at eccentric anomaly E0 (the planet) and the others crowded around it: the
 * line is a polygon, and close up its corners would lie up to a/40,000 off the ellipse (17,000 km
 * for Mars), the planet moving off its line and back. Eccentric anomaly E0 + u − c·sin u for even
 * steps of u: the steps at the planet (1 − c) times, on the far side (1 + c) times the even step.
 */
export function orbitSamples(p: Planet, E0: number, out: Float32Array, v = new Vector3()): Float32Array {
  const n = out.length / 3;
  for (let k = 0; k < n; k++) {
    const u = (2 * Math.PI * k) / n;
    orbitPoint(p, E0 + u - ORBIT_CROWDING * Math.sin(u), v);
    out[3 * k] = v.x;
    out[3 * k + 1] = v.y;
    out[3 * k + 2] = v.z;
  }
  return out;
}

/**
 * Whether an orbit drawn by orbitSamples around E0 must be drawn again for a planet at E: when the
 * planet would lie more than about half a pixel (`pixel`: ly per pixel at the planet) off its line.
 */
export function orbitStale(p: Planet, E0: number, E: number, points: number, pixel: number): boolean {
  let dE = Math.abs(E - E0) % (2 * Math.PI);
  if (dE > Math.PI) dE = 2 * Math.PI - dE;
  const step = ((1 - ORBIT_CROWDING) * 2 * Math.PI) / points;
  return (p.a / AU_PER_LY) * dE * step > 0.5 * pixel;
}

/** The point of a planet's orbit at eccentric anomaly E (world frame, ly, relative to the star). */
export function orbitPoint(p: Planet, E: number, out = new Vector3()): Vector3 {
  const a = p.a / AU_PER_LY;
  const x = a * (Math.cos(E) - p.e);
  const y = a * Math.sqrt(1 - p.e * p.e) * Math.sin(E);
  return out.copy(p.P).multiplyScalar(x).addScaledVector(p.Q, y);
}

/** Julian date of a time (ms since 1970). */
export function julianDate(ms: number): number {
  return ms / 86_400_000 + 2440587.5;
}

/** The planet's kind, by its radius: rocky, mini-Neptune, ice giant, gas giant (unknown: by mass). */
export function planetKind(p: Planet): 'rocky' | 'subNeptune' | 'iceGiant' | 'gasGiant' {
  const r = Number.isFinite(p.radius) ? p.radius : Number.isFinite(p.mass) ? (p.mass < 2 ? 1 : p.mass < 10 ? 2.5 : p.mass < 50 ? 4.5 : 11) : 4.5;
  if (r < 1.6) return 'rocky';
  if (r < 4) return 'subNeptune';
  if (r < 8) return 'iceGiant';
  return 'gasGiant';
}

/** Display name in a language. */
export function planetName(p: Planet, lang: 'en' | 'de'): string {
  return (lang === 'de' && p.nameDe) || p.name;
}

export async function loadPlanets(baseUrl: string, fetchFn: typeof fetch = fetch): Promise<PlanetCatalogue> {
  const res = await fetchFn(`${baseUrl}planets.json`);
  if (!res.ok) throw new Error(`HTTP ${res.status} for planets.json`);
  const file = (await res.json()) as PlanetFile;
  if (file.format !== 'galmap-planets') throw new Error('not a planet file');
  return decodePlanets(file);
}
