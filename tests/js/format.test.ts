import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { DesignationMap } from '../../src/data/designation';
import { DESIG_GAIA_DR4, DesigCat, Flag, decodeNode, designationOf, gaiaDr4Of, spectralClassOf } from '../../src/data/format';
import { Octree, selectNodes, selectWithMargin, selectionComplete, type Manifest, type OctreeNode } from '../../src/data/octree';

// Fixture written by pipeline/tests/make_js_fixture.py
const dir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'data');
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Manifest;

function loadRoot() {
  const octree = new Octree(manifest);
  const node = octree.root;
  const pack = readFileSync(join(dir, manifest.packs[node.pack]));
  const ab = pack.buffer.slice(pack.byteOffset + node.offset, pack.byteOffset + node.offset + node.bytes);
  const data = decodeNode(ab, node.path);
  return { octree, node, data };
}

describe('node decoding', () => {
  const { data } = loadRoot();
  const tol = 1e-6;

  it('decodes all stars of the fixture', () => {
    expect(data.count).toBe(4);
  });

  it('puts the Sun first and at the origin', () => {
    expect(data.flags[0] & Flag.SUN).toBeTruthy();
    for (let k = 0; k < 3; k++) expect(Math.abs(data.positions[k])).toBeLessThanOrEqual(tol);
    expect(data.names.get(0)).toEqual({ rank: 0, en: 'Sun', de: 'Sonne', alt: [] });
  });

  it('maps galactic (X, Y, Z) to world (X, Z, -Y)', () => {
    const i = [...Array(data.count).keys()].find((k) => data.names.get(k)?.en === 'Sirius')!;
    const p = new Vector3(data.positions[3 * i], data.positions[3 * i + 1], data.positions[3 * i + 2]);
    expect(p.x).toBeCloseTo(-5.0322, 5);
    expect(p.y).toBeCloseTo(-1.3418, 5);
    expect(p.z).toBeCloseTo(1.8735, 5);
    expect(designationOf(data, i)).toBe('HIP 32349');
    expect(data.names.get(i)?.alt).toEqual(['Alpha Canis Majoris A', 'HD 48915']);
    expect(data.systems.get(i)).toBe(7);
    expect(data.systemInfo.get(7)).toEqual({ nameEn: 'Sirius', nameDe: null, members: 2, primary: 'HIP 32349' });
    expect(data.spectralTypes.get(i)).toBe('A1V');
    expect(spectralClassOf(data.spec[i])).toBe('A1');
    expect(data.absMag[i]).toBe(142);
    expect(data.logL[i]).toBe(1400);
    expect(data.distErr[i]).toBe(1); // 0.4 % * 2, rounded
  });

  it('renders 64-bit Gaia ids and Tycho ids', () => {
    const designations = [...Array(data.count).keys()].map((k) => designationOf(data, k));
    expect(designations).toContain('Gaia DR3 5853498713190525696');
    const host = designations.indexOf('Gaia DR3 5853498713190525696');
    expect(data.planets.get(host)).toBe(2);
    expect(data.planets.size).toBe(1);
    expect(designations).toContain('TYC 9007-5848-1');
    const bd = [...Array(data.count).keys()].find((k) => data.desigCat[k] === DesigCat.TYC)!;
    expect(data.flags[bd] & Flag.BROWN_DWARF).toBeTruthy();
    expect(data.absMag[bd]).toBe(-32768);
    expect(data.distErr[bd]).toBe(255);
    expect(spectralClassOf(data.spec[bd])).toBe('T7');
  });
});

describe('Gaia DR4 bit of the designation byte', () => {
  it('marks Gaia DR4 values and leaves the designation as it is', () => {
    const { data } = loadRoot();
    const keys = [...Array(data.count).keys()];
    const i = keys.find((k) => designationOf(data, k) === 'Gaia DR3 5853498713190525696')!;
    const sun = keys.find((k) => data.flags[k] & Flag.SUN)!;
    expect(keys.some((k) => gaiaDr4Of(data, k))).toBe(false);
    const map = new DesignationMap<number>();
    map.set('Gaia DR3 5853498713190525696', 1);
    map.set('Sun', 2);
    data.desigCat[i] |= DESIG_GAIA_DR4;
    data.desigCat[sun] |= DESIG_GAIA_DR4; // (a string designation)
    expect(gaiaDr4Of(data, i)).toBe(true);
    expect(designationOf(data, i)).toBe('Gaia DR3 5853498713190525696');
    expect(designationOf(data, sun)).toBe('Sun');
    expect(map.get(data, i)).toBe(1);
    expect(map.get(data, sun)).toBe(2);
  });
});

describe('node selection', () => {
  it('selects the root when the visibility sphere intersects it', () => {
    const octree = new Octree(manifest);
    const sel = selectNodes(octree, {
      cameraPos: new Vector3(0, 10, 50),
      target: new Vector3(0, 0, 0),
      radius: 50,
      budget: 1000,
      pixelsPerUnitAtUnitDistance: 1000,
    });
    expect(sel.map((n) => n.path)).toEqual(['r']);
  });

  it('tells whether a selection holds every node the sphere touches', () => {
    // a root of 100 stars with eight children of 1000 stars each, cube half size 100 around 0
    const nodes: Manifest['nodes'] = [['r', 100, 0, 0xff, 0, 0]];
    for (let i = 0; i < 8; i++) nodes.push([`r${i}`, 1000, 0, 0, 0, 0]);
    const tree = new Octree({ ...manifest, root: { center: [0, 0, 0], halfSize: 100 }, nodes });
    const select = (radius: number, budget: number) =>
      selectNodes(tree, { cameraPos: new Vector3(0, 0, 300), target: new Vector3(0, 0, 0), radius, budget, pixelsPerUnitAtUnitDistance: 1000 });
    const all = select(50, 10_000);
    expect(all.length).toBe(9);
    expect(selectionComplete(all, new Vector3(0, 0, 0), 50)).toBe(true);
    // the budget cuts some children
    const cut = select(50, 3000);
    expect(cut.length).toBeLessThan(9);
    expect(selectionComplete(cut, new Vector3(0, 0, 0), 50)).toBe(false);
    // a small sphere inside one child cube needs only that child
    const p = new Vector3(50, 50, 50);
    const one = selectNodes(tree, { cameraPos: new Vector3(50, 50, 300), target: p, radius: 10, budget: 1200, pixelsPerUnitAtUnitDistance: 1000 });
    expect(one.length).toBe(2);
    expect(selectionComplete(one, p, 10)).toBe(true);
    expect(selectionComplete([tree.root], p, 10)).toBe(false);
  });

  it('takes a margin only when all of it fits the budget, never at the cost of the sphere', () => {
    // three levels: root, 8 children, 64 grandchildren, cube half size 100 around 0
    let seed = 11;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const nodes: Manifest['nodes'] = [['r', 500, 0, 0xff, 0, 0]];
    for (let i = 0; i < 8; i++) {
      nodes.push([`r${i}`, 200 + Math.floor(rnd() * 800), 0, 0xff, 0, 0]);
      for (let j = 0; j < 8; j++) nodes.push([`r${i}${j}`, 100 + Math.floor(rnd() * 900), 0, 0, 0, 0]);
    }
    const tree = new Octree({ ...manifest, root: { center: [0, 0, 0], halfSize: 100 }, nodes });
    const touching = (sel: OctreeNode[], c: Vector3, r: number) =>
      sel.filter((n) => n.box.distanceToPoint(c) <= r).map((n) => n.path).sort();
    let wideCount = 0;
    let narrowCount = 0;
    for (let k = 0; k < 300; k++) {
      const target = new Vector3(rnd() * 160 - 80, rnd() * 160 - 80, rnd() * 160 - 80);
      const radius = 5 + rnd() * 40;
      const margin = rnd() * 40;
      const params = {
        cameraPos: target.clone().add(new Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).setLength(radius * (1 + 3 * rnd()))),
        target,
        radius,
        budget: 500 + Math.floor(rnd() * 20_000),
        pixelsPerUnitAtUnitDistance: 800,
      };
      const plain = selectNodes(tree, params);
      const { nodes: sel, wide } = selectWithMargin(tree, params, margin);
      // the nodes that hold stars inside the sphere are the same as without the margin
      expect(touching(sel, target, radius)).toEqual(touching(plain, target, radius));
      if (wide) {
        wideCount++;
        expect(selectionComplete(sel, target, radius + margin)).toBe(true);
        expect(selectionComplete(plain, target, radius)).toBe(true);
      } else {
        narrowCount++;
        expect(sel).toEqual(plain);
      }
    }
    expect(wideCount).toBeGreaterThan(30);
    expect(narrowCount).toBeGreaterThan(30);
    // no margin: the plain selection
    const params = { cameraPos: new Vector3(0, 0, 100), target: new Vector3(), radius: 20, budget: 5000, pixelsPerUnitAtUnitDistance: 800 };
    expect(selectWithMargin(tree, params, 0)).toEqual({ nodes: selectNodes(tree, params), wide: false });
  });

  it('selects nothing when the sphere is outside the data cube', () => {
    const octree = new Octree(manifest);
    const far = new Vector3(1e7, 0, 0);
    const sel = selectNodes(octree, {
      cameraPos: far,
      target: far,
      radius: 10,
      budget: 1000,
      pixelsPerUnitAtUnitDistance: 1000,
    });
    expect(sel).toEqual([]);
  });
});

describe('star velocities', () => {
  const { data } = loadRoot();
  const idx = (name: string) => [...Array(data.count).keys()].find((k) => data.names.get(k)?.en === name)!;

  it('decodes them into the world frame (ly per year), unknown ones as 0', async () => {
    const { LY_PER_YR_PER_KMS } = await import('../../src/data/motion');
    const i = idx('Sirius');
    // galactic (-12.3, -2.5, -8.4) km/s -> world (X, Z, -Y)
    expect(data.vel![3 * i] / LY_PER_YR_PER_KMS).toBeCloseTo(-12.3, 2);
    expect(data.vel![3 * i + 1] / LY_PER_YR_PER_KMS).toBeCloseTo(-8.4, 2);
    expect(data.vel![3 * i + 2] / LY_PER_YR_PER_KMS).toBeCloseTo(2.5, 2);
    const sun = idx('Sun');
    expect([...data.vel!.slice(3 * sun, 3 * sun + 3)]).toEqual([0, 0, 0]);
    const gaia = [...Array(data.count).keys()].find((k) => data.desigCat[k] === DesigCat.GAIA_DR3)!;
    expect([...data.vel!.slice(3 * gaia, 3 * gaia + 3)]).toEqual([0, 0, 0]);
    expect(data.vmax).toBeCloseTo(Math.hypot(12.3, 2.5, 8.4) * LY_PER_YR_PER_KMS, 9);
  });

  it('moves the stars from the epoch, in float32 and in double precision', async () => {
    const { moveTo, starPosition } = await import('../../src/data/motion');
    const i = idx('Sirius');
    const x0 = data.base[3 * i];
    moveTo(data, 10_000);
    expect(data.positions[3 * i]).toBeCloseTo(x0 + data.vel![3 * i] * 10_000, 4);
    const p = starPosition(data, i, 10_000, new Vector3());
    expect(p.x).toBeCloseTo(x0 + data.vel![3 * i] * 10_000, 9);
    // coordinate by coordinate, as the shader draws them (not rounded to float32)
    const { starCoord } = await import('../../src/data/motion');
    expect(starCoord(data, 3 * i, 10_000)).toBe(p.x);
    expect(starCoord(data, 3 * i + 2, 10_000)).toBe(p.z);
    moveTo(data, 0);
    expect(data.positions[3 * i]).toBe(x0);
  });
});
