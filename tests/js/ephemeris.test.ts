import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  Ephemeris,
  MoonSeries,
  orbitPosition,
  ttJd,
  osculating,
  secularOrbit,
  type EphemerisMeta,
  type MoonSeriesMeta,
  type Orbit,
  type SolarSystemMeta,
  type State,
} from '../../src/data/ephemeris';
import {
  AU_PER_LY,
  J2000,
  PlanetFlag,
  decodePlanets,
  orbitPoint,
  orbitSource,
  planetAnomaly,
  satelliteSource,
  planetOffset,
  updateSolarOrbits,
  type PlanetFile,
} from '../../src/data/planets';

const KM_PER_AU = 149_597_870.7;
const GM_SUN = 132712440041.279419;

/** An ephemeris file: the float64 constant terms, then the float32 others. */
function buffer(c0: number[], rest: number[]): ArrayBuffer {
  const buf = new ArrayBuffer(8 * c0.length + 4 * rest.length);
  new Float64Array(buf, 0, c0.length).set(c0);
  new Float32Array(buf, 8 * c0.length, rest.length).set(rest);
  return buf;
}

const cheb = (c: number[], x: number) => c[0] + c[1] * x + c[2] * (2 * x * x - 1) + c[3] * (4 * x * x * x - 3 * x);
const chebDx = (c: number[], x: number) => c[1] + c[2] * 4 * x + c[3] * (12 * x * x - 3);

describe('DE440 series', () => {
  // two 10-day intervals of degree 3 for "Mars", one of degree 1 for the Moon
  const start = 2451540.5;
  const coef = (k: number, a: number) => [1000 * (k + 1) + 100 * a, 10 + a, -2 + k, 0.5 * (a - 1)];
  const c0: number[] = [];
  const rest: number[] = [];
  for (let k = 0; k < 2; k++) for (let a = 0; a < 3; a++) c0.push(coef(k, a)[0]);
  for (let k = 0; k < 2; k++) for (let a = 0; a < 3; a++) rest.push(...coef(k, a).slice(1));
  const moonC0 = [384400, 0, 0];
  const moonRest = [0, 1000, 0];
  const meta: EphemerisMeta = {
    file: 'x.bin', source: 'test', start, end: start + 20, c0Count: c0.length + moonC0.length, earthMoonRatio: 0.0123,
    bodies: {
      Mars: { days: 10, degree: 3, count: 2, c0: 0, rest: 0, gm: GM_SUN },
      Earth: { days: 10, degree: 3, count: 2, c0: 0, rest: 0, gm: GM_SUN },
      Moon: { days: 20, degree: 1, count: 1, c0: c0.length, rest: rest.length, gm: 403503 },
    },
  };
  const eph = Ephemeris.fromBuffer(meta, buffer([...c0, ...moonC0], [...rest, ...moonRest]));
  const s: State = { pos: [0, 0, 0], vel: [0, 0, 0] };

  it('evaluates the Chebyshev series and their derivative', () => {
    for (const jd of [start, start + 3.7, start + 10, start + 16.25, start + 19.999]) {
      expect(eph.series('Mars', jd, s)).toBe(true);
      const k = Math.min(Math.floor((jd - start) / 10), 1);
      const x = (2 * (jd - (start + 10 * k))) / 10 - 1;
      for (let a = 0; a < 3; a++) {
        // (the float32 terms as stored)
        const c = coef(k, a).map((v, j) => (j ? Math.fround(v) : v));
        expect(s.pos[a]).toBeCloseTo(cheb(c, x), 9);
        expect(s.vel[a]).toBeCloseTo((chebDx(c, x) * 2) / 10, 9);
      }
    }
  });

  it('refuses a file of another build', () => {
    expect(() => Ephemeris.fromBuffer(meta, buffer([...c0, ...moonC0], rest))).toThrow(/bytes/);
  });

  it('covers its whole intervals only', () => {
    expect(eph.covers('Mars', start - 0.001)).toBe(false);
    expect(eph.covers('Mars', start)).toBe(true);
    expect(eph.covers('Mars', start + 19.99)).toBe(true);
    expect(eph.covers('Mars', start + 20)).toBe(false);
    expect(eph.covers('Pluto', start + 1)).toBe(false);
    expect(eph.series('Mars', start + 25, s)).toBe(false);
  });

  it("takes the Earth from the Earth–Moon barycentre less the Moon's share", () => {
    const bary: State = { pos: [0, 0, 0], vel: [0, 0, 0] };
    const moon: State = { pos: [0, 0, 0], vel: [0, 0, 0] };
    const jd = start + 5;
    eph.series('Earth', jd, bary);
    eph.series('Moon', jd, moon);
    expect(eph.state('Earth', jd, s)).toBe(true);
    for (let a = 0; a < 3; a++) {
      expect(s.pos[a]).toBeCloseTo(bary.pos[a] - 0.0123 * moon.pos[a], 6);
      expect(s.vel[a]).toBeCloseTo(bary.vel[a] - 0.0123 * moon.vel[a], 9);
    }
    // the planets and the Moon as their series give them
    eph.state('Moon', jd, s);
    expect(s.pos).toEqual(moon.pos);
  });
});

describe('orbits', () => {
  it('recovers an orbit from its state', () => {
    // an orbit of 1.5 AU, e = 0.2, tilted, at mean anomaly 1.1
    const a = 1.5;
    const e = 0.2;
    const P = [0.6, 0.8, 0];
    const Q = [-0.8 * Math.cos(0.3), 0.6 * Math.cos(0.3), Math.sin(0.3)];
    const M = 1.1;
    let E = M;
    for (let k = 0; k < 50; k++) E = M + e * Math.sin(E);
    const mu = GM_SUN * 86400 * 86400;
    const aKm = a * KM_PER_AU;
    const n = Math.sqrt(mu / aKm ** 3);
    const Edot = n / (1 - e * Math.cos(E));
    const x = aKm * (Math.cos(E) - e);
    const y = aKm * Math.sqrt(1 - e * e) * Math.sin(E);
    const vx = -aKm * Math.sin(E) * Edot;
    const vy = aKm * Math.sqrt(1 - e * e) * Math.cos(E) * Edot;
    const st: State = {
      pos: [0, 1, 2].map((k) => P[k] * x + Q[k] * y) as [number, number, number],
      vel: [0, 1, 2].map((k) => P[k] * vx + Q[k] * vy) as [number, number, number],
    };
    const o = osculating(st, GM_SUN, { a: 0, e: 0, P: [0, 0, 0], Q: [0, 0, 0], M: 0, n: 0 });
    expect(o.a).toBeCloseTo(a, 9);
    expect(o.e).toBeCloseTo(e, 9);
    expect(o.M).toBeCloseTo(M, 9);
    expect(o.n).toBeCloseTo(n, 12);
    for (let k = 0; k < 3; k++) {
      expect(o.P[k]).toBeCloseTo(P[k], 9);
      expect(o.Q[k]).toBeCloseTo(Q[k], 9);
    }
    const r = orbitPosition(o, [0, 0, 0]);
    for (let k = 0; k < 3; k++) expect(r[k] * KM_PER_AU).toBeCloseTo(st.pos[k], 0);
  });

  // Standish table 2a, the Earth–Moon barycentre
  const EARTH = [1.00000018, 0.01673163, -0.00054346, 100.46691572, 102.93005885, -5.11260389,
    -0.00000003, -0.00003661, -0.01337178, 35999.37306329, 0.31795260, -0.24123856];
  const ECLIPTIC = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const o: Orbit = { a: 0, e: 0, P: [0, 0, 0], Q: [0, 0, 0], M: 0, n: 0 };

  it("gives a planet's orbit at a date from the secular elements", () => {
    secularOrbit(EARTH, ECLIPTIC, [-50, 10], J2000, o);
    expect(o.a).toBeCloseTo(1.00000018, 9);
    expect(o.e).toBeCloseTo(0.01673163, 9);
    // the mean anomaly: L - ϖ; its rate about 2π per year
    expect(o.M).toBeCloseTo(((100.46691572 - 102.93005885) * Math.PI) / 180, 9);
    expect((2 * Math.PI) / o.n).toBeCloseTo(365.26, 1);
    const r = orbitPosition(o, [0, 0, 0]);
    expect(Math.hypot(...r)).toBeGreaterThan(0.983);
    expect(Math.hypot(...r)).toBeLessThan(0.984);
    // (near perihelion in early January: the ecliptic longitude of the Earth about 100 deg)
    expect((Math.atan2(r[1], r[0]) * 180) / Math.PI).toBeCloseTo(100.4, 0);
  });

  it('keeps the orbit of the end of its centuries beyond them, the planet going on along it', () => {
    const end = J2000 + 10 * 36525;
    secularOrbit(EARTH, ECLIPTIC, [-50, 10], end, o);
    const at = { ...o, P: [...o.P], Q: [...o.Q] };
    secularOrbit(EARTH, ECLIPTIC, [-50, 10], end + 36525, o);
    expect(o.a).toBe(at.a);
    expect(o.e).toBe(at.e);
    expect(o.P).toEqual(at.P);
    // the mean longitude goes on: a century later 35999.37 deg further (the perihelion now fixed)
    expect(((o.M - at.M) * 180) / Math.PI).toBeCloseTo(35999.37306329, 6);
    expect(o.n).toBeCloseTo((35999.37306329 * Math.PI) / 180 / 36525, 15);
  });
});

describe('Solar System models in the planet catalogue', () => {
  const solarSystem: SolarSystemMeta = {
    elements: {
      Earth: [1.00000018, 0.01673163, -0.00054346, 100.46691572, 102.93005885, -5.11260389,
        -0.00000003, -0.00003661, -0.01337178, 35999.37306329, 0.31795260, -0.24123856, 0, 0, 0, 0],
    },
    range: [-50, 10],
    eclipticToGalactic: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  };
  const FILE: PlanetFile = {
    format: 'galmap-planets',
    version: 1,
    epoch: J2000,
    methods: ['Solar System'],
    hosts: [['r', 0, 'Sun', [0, 0, 0], 2]],
    planets: [
      [0, 'Earth', 'Erde', 1.00000261, 0.01671123, 365.256, 0, [1, 0, 0], [0, 1, 0], 1, 1, null, 0, null, PlanetFlag.SOLAR_SYSTEM, 0],
      [0, 'Moon', 'Mond', 0.00257, 0.0554, 27.32, 0, [1, 0, 0], [0, 1, 0], 0.27, null, null, 0, null, PlanetFlag.SOLAR_SYSTEM | PlanetFlag.MOON, 5.16, 0],
    ],
    sources: [],
    solarSystem,
  };

  it('leaves a block of another form aside, the planets on the orbits of the file', () => {
    // (2.07 published the planets' indices under this key: the planets must stay)
    const cat = decodePlanets({ ...FILE, solarSystem: { Earth: 0, Moon: 1 } as unknown as SolarSystemMeta });
    expect(cat.solar).toBeNull();
    expect(cat.planets.map((p) => p.model)).toEqual([null, null]);
    expect(planetOffset(cat.planets[0], J2000).length()).toBeGreaterThan(0);
    updateSolarOrbits(cat, J2000);
    expect(cat.planets[0].a).toBe(1.00000261);
  });

  it('draws a planet on its orbit of the date, the card keeping the mean one', () => {
    const cat = decodePlanets(FILE);
    const earth = cat.planets[0];
    // the Moon has no model before DE440 is loaded: the orbit of the file
    expect(cat.planets[1].model).toBeNull();
    expect(orbitSource(earth, J2000)).toBe('secular');
    for (const jd of [J2000 - 100000, J2000, J2000 + 12345.6, J2000 + 500000]) {
      updateSolarOrbits(cat, jd);
      const pos = planetOffset(earth, jd);
      const onOrbit = orbitPoint(earth, planetAnomaly(earth, jd));
      expect(pos.distanceTo(onOrbit) * AU_PER_LY).toBeLessThan(1e-9);
      expect(Math.abs(pos.length() * AU_PER_LY - 1)).toBeLessThan(0.02);
    }
    expect(earth.shown).toEqual({ a: 1.00000261, e: 0.01671123, period: 365.256 });
  });

  it('takes DE440 where its series reach, the orbit through the body', () => {
    const cat = decodePlanets({
      ...FILE,
      solarSystem: {
        ...solarSystem,
        ephemeris: {
          file: 'x.bin', source: 'test', start: J2000 - 50, end: J2000 + 50, c0Count: 6, earthMoonRatio: 0.0123,
          bodies: {
            Earth: { days: 100, degree: 1, count: 1, c0: 0, rest: 0, gm: GM_SUN },
            Moon: { days: 100, degree: 1, count: 1, c0: 3, rest: 3, gm: 403503 },
          },
        },
      },
    });
    const meta = cat.solar!.meta.ephemeris!;
    // the barycentre at 1 AU along x moving along y (30 km/s); the Moon 384,400 km along y, moving along -x
    const v = 29.78 * 86400 * 50;
    cat.solar!.ephemeris = Ephemeris.fromBuffer(meta, buffer([KM_PER_AU, 0, 0, 0, 384400, 0], [0, v, 0, -1.02 * 86400 * 50, 0, 0]));
    const [earth, moon] = cat.planets;
    expect(moon.model).not.toBeNull();
    expect(orbitSource(earth, J2000)).toBe('de440');
    expect(orbitSource(earth, J2000 + 60)).toBe('secular');
    // the Moon beyond DE440's years: the orbit of the file
    expect(orbitSource(moon, J2000 + 60)).toBe('elements');
    // (the series move in straight lines: a few days, the orbits still bound)
    for (const jd of [J2000 - 1.5, J2000, J2000 + 0.7]) {
      updateSolarOrbits(cat, jd);
      for (const p of [earth, moon]) {
        const pos = planetOffset(p, jd);
        expect(pos.distanceTo(orbitPoint(p, planetAnomaly(p, jd))) * AU_PER_LY * KM_PER_AU).toBeLessThan(1);
      }
    }
    // (the clock's UTC date whose TT is J2000: 64.184 s earlier)
    const utc = J2000 - 64.184 / 86400;
    updateSolarOrbits(cat, utc);
    // the Earth: the barycentre less 1.23 % of the Moon's offset (world frame: galactic y is -z)
    const pos = planetOffset(earth, utc).multiplyScalar(AU_PER_LY * KM_PER_AU);
    expect(pos.x).toBeCloseTo(KM_PER_AU, -1);
    expect(pos.z).toBeCloseTo(0.0123 * 384400, -1);
    // beyond the series: the Moon back on the orbit of the file
    updateSolarOrbits(cat, J2000 + 60);
    expect(moon.a).toBe(0.00257);
    expect(moon.period).toBe(27.32);
  });
});

describe("the moons' JPL ephemerides", () => {
  // written by pipeline/tests/make_moon_fixture.py: positions as galmap.satellites computes them
  const fx = JSON.parse(readFileSync(new URL('./fixtures/moon-series.json', import.meta.url), 'utf-8')) as {
    meta: MoonSeriesMeta;
    data: string;
    checks: { name: string; jd: number; pos: [number, number, number]; inside: boolean }[];
  };
  const bytes = Uint8Array.from(Buffer.from(fx.data, 'base64'));
  const series = MoonSeries.fromBuffer(fx.meta, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const o: Orbit = { a: 0, e: 0, P: [0, 0, 0], Q: [0, 0, 0], M: 0, n: 0 };

  it('puts each moon where the pipeline does, inside its pieces and beyond them', () => {
    for (const c of fx.checks) {
      expect(series.orbit(c.name, c.jd, o)).toBe(true);
      const r = orbitPosition(o, [0, 0, 0]);
      const d = Math.hypot(r[0] - c.pos[0], r[1] - c.pos[1], r[2] - c.pos[2]);
      expect(d * 149_597_870.7).toBeLessThan(0.01);
      expect(series.covers(c.name, c.jd)).toBe(c.inside);
    }
    expect(series.orbit('Nobody', 2451545, o)).toBe(false);
  });

  it('refuses a file of another build', () => {
    expect(() => MoonSeries.fromBuffer(fx.meta, new ArrayBuffer(8))).toThrow(/bytes/);
  });

  it('draws a moon on its piece and its planet beside the barycentre', () => {
    const meta: MoonSeriesMeta = { ...fx.meta, bodies: { ...fx.meta.bodies, Europa: { ...fx.meta.bodies.Europa, gm: 3202.7 } } };
    const file: PlanetFile = {
      format: 'galmap-planets',
      version: 1,
      epoch: J2000,
      methods: ['Solar System'],
      hosts: [['r', 0, 'Sun', [0, 0, 0], 1]],
      planets: [
        [0, 'Jupiter', null, 5.2, 0.048, 4332.6, 0, [1, 0, 0], [0, 1, 0], 11.2, 317.8, null, 0, null, PlanetFlag.SOLAR_SYSTEM, 1.3],
        [0, 'Europa', null, 0.0045, 0.009, 3.55, 0, [1, 0, 0], [0, 1, 0], 0.245, null, null, 0, null, PlanetFlag.SOLAR_SYSTEM | PlanetFlag.MOON, 0.47, 0],
      ],
      sources: [],
      solarSystem: {
        elements: {
          Jupiter: [5.20248019, 0.0485359, 1.29861416, 34.33479152, 14.27495244, 100.29282654,
            -0.00002864, 0.00018026, -0.00322699, 3034.90371757, 0.18199196, 0.13024619, -0.00012452, 0.0606406, -0.35635438, 38.35125],
        },
        range: [-50, 10],
        eclipticToGalactic: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
        moons: meta,
      },
    };
    const cat = decodePlanets(file);
    const [jupiter, europa] = cat.planets;
    expect(europa.model?.satellite).toBe(true);
    // until the pieces are loaded: the mean elements of the file, Jupiter at its barycentre
    expect(orbitSource(europa, 2451200)).toBe('elements');
    const bary = planetOffset(jupiter, 2451200).clone();
    cat.solar!.moons = MoonSeries.fromBuffer(meta, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    expect(orbitSource(europa, 2451200)).toBe('satellite');
    expect(orbitSource(europa, 2460000)).toBe('satellite-beyond');
    expect(satelliteSource(europa)).toBe('TEST');
    for (const jd of [2451100.25, 2451600.5]) {
      updateSolarOrbits(cat, jd);
      const pos = planetOffset(europa, jd);
      expect(pos.distanceTo(orbitPoint(europa, planetAnomaly(europa, jd))) * AU_PER_LY * 149_597_870.7).toBeLessThan(0.01);
    }
    // Jupiter's centre: its barycentre less Europa's share (GM 3202.7 of 126712764.1) of Europa's offset
    const jd = 2451200;
    const centre = planetOffset(jupiter, jd);
    const moon = planetOffset(europa, jd);
    const share = 3202.7 / 126712764.1;
    expect(centre.clone().sub(bary).add(moon.clone().multiplyScalar(share)).length() * AU_PER_LY * 149_597_870.7).toBeLessThan(0.01);
    expect(centre.distanceTo(bary) * AU_PER_LY * 149_597_870.7).toBeGreaterThan(10);
  });
});

describe('the clock and the ephemerides', () => {
  const seconds = (jd: number) => (ttJd(jd) - jd) * 86400;

  it('turns the UTC of the clock into TT: 32.184 s and the leap seconds', () => {
    // (a Julian date resolves about 40 µs) since 2017: 37 leap seconds
    expect(seconds(2461386.5)).toBeCloseTo(69.184, 3);
    expect(seconds(2457754.5)).toBeCloseTo(69.184, 3);
    // 2016: 36; mid-1990: 25; 1972-01-01: 10
    expect(seconds(2457753.5)).toBeCloseTo(68.184, 3);
    expect(seconds(2448050.5)).toBeCloseTo(57.184, 3);
    expect(seconds(2441317.5)).toBeCloseTo(42.184, 3);
  });

  it('takes TT − UT of Espenak and Meeus before 1972, continuous into the leap seconds', () => {
    expect(seconds(2441317.5 - 1)).toBeCloseTo(42.184, 0);
    // 1900: −2.8 s; 1850: about 7 s
    expect(seconds(2415020.5)).toBeCloseTo(-2.79, 1);
    expect(seconds(2396758.5)).toBeGreaterThan(5);
    expect(seconds(2396758.5)).toBeLessThan(9);
  });
});
