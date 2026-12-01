import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { elementsFromMeanAnomaly, keplerState } from '../src/astro/kepler';
import { eclToEqu } from '../src/core/frames';
import { AU, GM_SUN } from '../src/core/units';
import { SmallBodiesLayer } from '../src/render/SmallBodies';
import { BELT_CLASSES, BELT_ID_BASE, BELT_STRIDE, beltBody, beltFullName, beltName, diameterFromH, ORBIT_CLASS_WORDS, type BeltNames } from '../src/universe/Belt';
import type { SolarSystem } from '../src/universe/SolarSystem';

const dir = join(__dirname, '..', 'public', 'data', 'solar');
const meta = JSON.parse(readFileSync(join(dir, 'asteroids.json'), 'utf8')) as { count: number; refEpochJd: number; classes: string[] };
const bin = readFileSync(join(dir, 'asteroids.bin'));
const orbits = new Float32Array(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
const file = JSON.parse(readFileSync(join(dir, 'asteroid-names.json'), 'utf8')) as BeltNames & { count: number };
const names: BeltNames = { rows: file.rows, albedoMedian: file.albedoMedian };
const at = (number: number) => names.rows.findIndex((r) => r[0] === number);
/** the most the world of an asteroid and its point part by, of their distance from the Sun (measured: 9.9e-8, Eros) */
const WORST = 2e-7;

describe("the belt's data", () => {
  it('has a name for every asteroid it draws, in the same order, and the classes the app knows', () => {
    expect(orbits.length / BELT_STRIDE).toBe(meta.count);
    expect(names.rows.length).toBe(meta.count);
    expect(file.count).toBe(meta.count);
    expect(meta.classes).toEqual([...BELT_CLASSES]);
    // (more than 75,000 numbered asteroids brighter than H 15; none twice)
    expect(meta.count).toBeGreaterThan(75_000);
    expect(new Set(names.rows.map((r) => r[0])).size).toBe(meta.count);
    for (const c of BELT_CLASSES) expect(ORBIT_CLASS_WORDS[c]).toBeDefined();
  });

  it('names an asteroid as the catalogue does', () => {
    const eros = names.rows[at(433)];
    expect(beltName(eros)).toBe('Eros');
    expect(beltFullName(eros)).toBe('433 Eros (A898 PA)');
    // (one with no name yet goes by its designation)
    const unnamed = names.rows.find((r) => r[1] === null && r[2] !== null)!;
    expect(beltName(unnamed)).toBe(unnamed[2]);
    expect(beltFullName(unnamed)).toBe(`(${unnamed[0]}) ${unnamed[2]}`);
  });
});

describe('an asteroid of the belt as a world', () => {
  it('Eros: its number, name, measured size, albedo and orbit class (a near-Earth Amor)', () => {
    const { json, estimated } = beltBody(at(433), orbits, meta.refEpochJd, names);
    expect(json.id).toBe(BELT_ID_BASE + 433);
    expect(json.name).toBe('Eros');
    expect(json.type).toBe('asteroid');
    expect(json.parent).toBe(10);
    expect(estimated).toBe(false);
    expect(json.radiusSource).toBe('sbdb');
    expect(json.radii![0] * 2).toBeCloseTo(16.84, 2);
    expect(json.albedo).toBe(0.25);
    expect(json.orbitClass).toBe('AMO');
    expect(ORBIT_CLASS_WORDS.AMO[0]).toBe('Near-Earth asteroid');
    // (its orbit, as the belt has it: Eros goes round the Sun at 1.46 AU, its eccentricity 0.22)
    const e = json.ephem as { a: number; e: number };
    expect(e.a * 1e3 / AU).toBeCloseTo(1.458, 2);
    expect(e.e).toBeCloseTo(0.223, 2);
  });

  it('one never measured: its size from its brightness, with the median albedo of its orbit class, said to be estimated', () => {
    const i = names.rows.findIndex((r) => r[3] === null && r[4] === null);
    const { json, estimated } = beltBody(i, orbits, meta.refEpochJd, names);
    const h = orbits[i * BELT_STRIDE + 6], cls = BELT_CLASSES[orbits[i * BELT_STRIDE + 7]];
    expect(estimated).toBe(true);
    expect(json.radiusSource).toBe('estimated');
    expect(json.radii![0] * 2).toBeCloseTo(diameterFromH(h, names.albedoMedian[cls]), 6);
    // (D = 1329 km / √p · 10^(−H/5): H 15 and albedo 0.25 is 2.658 km)
    expect(diameterFromH(15, 0.25)).toBeCloseTo(2.658, 3);
  });

  it('is where its point was drawn: the world on its catalogued orbit and the point the graphics chip moves agree to a ten-millionth of their distance, two years on', () => {
    const layer = new SmallBodiesLayer({} as SolarSystem, {});
    layer.orbits = orbits;
    layer.refEpoch = meta.refEpochJd;
    // (Eros, Ganymed, and one in every 1,500 of the belt, of every kind of orbit)
    const sample = [at(433), at(1036), ...Array.from({ length: Math.floor(meta.count / 1500) }, (_, n) => n * 1500)];
    let worst = 0;
    for (const i of sample) {
      const { json } = beltBody(i, orbits, meta.refEpochJd, names);
      const k = json.ephem as { a: number; e: number; i: number; node: number; w: number; M: number; epochJd: number };
      const el = elementsFromMeanAnomaly(k.a * 1e3, k.e, k.i, k.node, k.w, k.M, k.epochJd, GM_SUN);
      const jd = meta.refEpochJd + 730;
      const world = eclToEqu(keplerState(el, jd, new Vector3()));
      const point = layer.asteroidAt(i, jd, new Vector3()).multiplyScalar(AU);
      worst = Math.max(worst, world.distanceTo(point) / world.length());
    }
    // (the point's mean motion is the Gaussian constant's to eight figures, 0.98560766°/day at 1 AU, the world's from the Sun's
    // G × mass: two years on they part by a few parts in a hundred million of the distance, some kilometres; the tap finds
    // the world where the point was, to far less than a pixel)
    expect(worst).toBeGreaterThan(0);
    expect(worst).toBeLessThan(WORST);
  });
});
