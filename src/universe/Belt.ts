/**
 * The belt's numbered asteroids as worlds of their own, one at a time: the 75,000 brighter than H 15
 * are drawn as points moved on the graphics chip (src/render/SmallBodies.ts), and the one tapped (or
 * found by name) becomes a body of the Solar System like Vesta or Eros (`beltBody`), with its card,
 * its orbit line and the powers a world without a measured mass has. Its point is hidden while it is
 * a world, so that it is not drawn twice.
 *
 * Data (pipeline/build_asteroids.py, one JPL SBDB query): public/data/solar/asteroids.bin, eight
 * numbers of orbit per asteroid, and asteroid-names.json in the same order: number, name, provisional
 * designation, and diameter and albedo where measured (most by NEOWISE). The names are loaded only
 * when first needed: a tap on the belt, or a search.
 */
import { AU } from '../core/units';
import type { BodyJson } from './SolarSystem';

/** a numbered asteroid's body number: JPL's SPK-ID, 20,000,000 + its number (Ceres, 1, is 20000001) */
export const BELT_ID_BASE = 20_000_000;
/** the orbit classes of asteroids.json, in its order */
export const BELT_CLASSES = ['MBA', 'IMB', 'OMB', 'MCA', 'APO', 'ATE', 'AMO', 'IEO', 'TJN', 'CEN', 'TNO', 'HYA', 'PAA', 'AST'] as const;
/** the floats per asteroid in asteroids.bin: a (AU), e, i, node, peri (deg), M at the reference epoch (deg), H, class */
export const BELT_STRIDE = 8;
/** the most belt asteroids that are worlds at once (each is drawn and simulated like the others): the earliest is let go first */
export const BELT_WORLDS_MOST = 24;

/** One asteroid's row of asteroid-names.json: number, name (null: none yet), designation, diameter (km) and albedo where measured. */
export type BeltNameRow = [number, string | null, string | null, number | null, number | null];

/**
 * What an orbit class is (JPL's classes, by their definitions in the SBDB), in a few words for the line under a name, and in a
 * sentence for its card. (HYA and PAA are JPL's hyperbolic and parabolic paths: none of those is in the belt's data, which
 * keeps closed orbits only.)
 */
export const ORBIT_CLASS_WORDS: Record<string, readonly [string, string]> = {
  MBA: ['Main-belt asteroid', 'in the main belt, between Mars and Jupiter'],
  IMB: ['Inner main-belt asteroid', 'on the inner edge of the main belt, nearest Mars'],
  OMB: ['Outer main-belt asteroid', 'in the outer main belt, nearer Jupiter'],
  MCA: ['Mars-crossing asteroid', 'crosses the orbit of Mars'],
  APO: ['Near-Earth asteroid', 'crosses Earth\'s orbit, mostly from outside it (an Apollo)'],
  ATE: ['Near-Earth asteroid', 'crosses Earth\'s orbit, mostly from inside it (an Aten)'],
  AMO: ['Near-Earth asteroid', 'comes near Earth\'s orbit from outside, without crossing it (an Amor)'],
  IEO: ['Near-Earth asteroid', 'always inside Earth\'s orbit (an Atira)'],
  TJN: ['Jupiter Trojan', 'shares Jupiter\'s orbit, 60° ahead of it or behind'],
  CEN: ['Centaur', 'between Jupiter and Neptune'],
  TNO: ['Icy world beyond Neptune', 'beyond Neptune'],
  HYA: ['Asteroid', 'on an open path that does not come back'],
  PAA: ['Asteroid', 'on an open path that does not come back'],
  AST: ['Asteroid', 'round the Sun'],
};

/** The name a list and a card give it: its name ("Eros"), else its designation ("1993 FX3"), else its number. */
export function beltName(row: BeltNameRow): string {
  return row[1] ?? row[2] ?? `(${row[0]})`;
}

/** Its full name as the catalogue writes it: "433 Eros (A898 PA)", "(12345) 1993 FX3". */
export function beltFullName(row: BeltNameRow): string {
  return row[1] ? `${row[0]} ${row[1]}${row[2] ? ` (${row[2]})` : ''}` : `(${row[0]})${row[2] ? ` ${row[2]}` : ''}`;
}

/** The names file as loaded: its rows, and each orbit class's median measured albedo (pipeline/build_asteroids.py). */
export interface BeltNames { readonly rows: readonly BeltNameRow[]; readonly albedoMedian: Readonly<Record<string, number>> }

/**
 * Its diameter (km) from its brightness and albedo: D = 1329 km / √p · 10^(−H/5), the relation asteroid surveys use
 * (Fowler & Chillemi 1992). For one never measured, `p` is the median measured albedo of its orbit class: an estimate, said so.
 */
export function diameterFromH(h: number, albedo: number): number {
  return (1329 / Math.sqrt(albedo)) * 10 ** (-h / 5);
}

/**
 * The body asteroid `i` becomes (as the catalogue describes one: src/universe/SolarSystem.ts BodyJson): its orbit round the
 * Sun from asteroids.bin, at its reference epoch; its size measured, else worked out from its brightness (`estimated`).
 */
export function beltBody(i: number, orbits: Float32Array, refJd: number, names: BeltNames): { json: BodyJson; estimated: boolean } {
  const o = i * BELT_STRIDE, row = names.rows[i];
  const [a, e, inc, node, peri, m, h, cls] = Array.from(orbits.subarray(o, o + BELT_STRIDE));
  const measured = row[3] !== null && row[3] > 0;
  const kind = BELT_CLASSES[cls] ?? 'AST';
  const d = measured ? row[3]! : diameterFromH(h, row[4] ?? names.albedoMedian[kind] ?? names.albedoMedian.AST);
  const json: BodyJson = {
    id: BELT_ID_BASE + row[0], name: beltName(row), fullName: beltFullName(row), type: 'asteroid', parent: 10,
    orbitClass: kind,
    ephem: { kind: 'kepler', frame: 'ecliptic', center: 10, epochJd: refJd, a: (a * AU) / 1e3, e, i: inc, node, w: peri, M: m },
    radii: [d / 2, d / 2, d / 2], radiusSource: measured ? 'sbdb' : 'estimated', H: h,
    ...(row[4] !== null ? { albedo: row[4] } : {}),
  };
  return { json, estimated: !measured };
}
