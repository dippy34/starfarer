/**
 * A galaxy of your own (god mode at the galaxies: Add on a galaxy's card, src/app/GalaxyGod.ts): a spiral,
 * an elliptical or a dwarf, made where you choose. What it is made of is a choice (its kind, its stars'
 * mass); how big a galaxy of those stars is follows the sizes of real galaxies of that mass (Shen et al.
 * 2003); its dark halo is weighed from its stars as any galaxy weighed by its stars is (Moster et al. 2013,
 * src/universe/GalaxyMass.ts). It is drawn by the same procedural look as the catalogue's galaxies, from the
 * type it is given.
 */
import { Vector3 } from 'three';
import { vectorToRaDec } from '../core/frames';
import { PC } from '../core/units';
import type { GalaxyData } from './Galaxies';
import type { MassEntry } from './GalaxyMass';

export type MadeKind = 'spiral' | 'elliptical' | 'dwarf';
export const MADE_KINDS: readonly MadeKind[] = ['spiral', 'elliptical', 'dwarf'];

/** the type each kind is drawn as (the notation of the catalogue's galaxies): a barred spiral, an elliptical, an irregular dwarf */
const MORPH: Record<MadeKind, string> = { spiral: 'SBbc', elliptical: 'E3', dwarf: 'IBm' };

/**
 * The stars' mass a galaxy of each kind is made with (M☉), as galaxies in our data (public/data/galaxy-
 * masses.json, z0MGS) hold: a spiral as the Whirlpool, Bode's Galaxy or M100 (4.5e10 to 4.7e10), an
 * elliptical as Centaurus A (9.1e10), a dwarf as NGC 300 or NGC 55 (1.8e9, 2.2e9). Its Mass then goes from
 * a tenth of it to ten times it, as any galaxy's.
 */
export const MADE_STARS: Record<MadeKind, number> = { spiral: 5e10, elliptical: 1e11, dwarf: 2e9 };

/**
 * The median half-light radius (kpc) of galaxies of `mStar` stars (M☉): Shen et al. (2003, MNRAS 343, 978),
 * their SDSS z-band Sérsic sizes against stellar mass. Late types, their eq. 18 (table 1): γ M^α (1 +
 * M/M0)^(β-α), α 0.14, β 0.39, γ 0.10 kpc, M0 3.98e10. Early types, their eq. 17: b M^a, a 0.56, with b
 * as their eq. 33 gives it, 10^-5.54 = 2.88e-6 kpc (the same relation, for bulges; their table 1 prints
 * 3.47e-5, which makes them ten times larger than their own figure 11 shows).
 */
export function halfLightRadius(early: boolean, mStar: number): number {
  if (early) return 10 ** -5.54 * mStar ** 0.56;
  return 0.1 * mStar ** 0.14 * (1 + mStar / 3.98e10) ** (0.39 - 0.14);
}

/**
 * A galaxy's drawn radius (the catalogue's, half its major axis) for a half-light radius: its look sets its
 * light's scale as a share of that radius (src/render/GalaxiesLayer.ts, lookFor): an exponential disc of
 * scale length `hr` of it holds half its light within 1.678 scale lengths (a spiral of type c, hr 0.26; an
 * irregular, hr 0.3); an elliptical's half-light radius is `bulgeRe` of it (0.3).
 */
const DRAWN_PER_HALF: Record<MadeKind, number> = { spiral: 1 / (1.678 * 0.26), elliptical: 1 / 0.3, dwarf: 1 / (1.678 * 0.3) };

/** how each kind is turned to us: a disc tilted 55° from face-on (its arms seen, and its thickness); an E3 and the dwarf as they are typed */
const RATIO: Record<MadeKind, number> = { spiral: Math.sqrt(Math.cos((55 * Math.PI) / 180) ** 2 * (1 - 0.12 ** 2) + 0.12 ** 2), elliptical: 0.7, dwarf: 0.6 };

/**
 * A disc's position angle (degrees) and axis ratio, as seen from the Sun, that turn its normal to `normal`
 * (the app's axes) for a galaxy at `at` (from the Sun): the inverse of discFrame (src/universe/Galaxies.ts),
 * with the axis ratio of a disc of thickness 0.12 (as inclinationFromRatio there takes it).
 */
export function facing(at: Vector3, normal: Vector3): { paDeg: number; ratio: number } {
  const DEG = Math.PI / 180;
  const L = at.clone().normalize();
  const n = normal.clone().normalize();
  if (n.dot(L) < 0) n.negate();
  const cosI = Math.min(1, n.dot(L));
  const { ra, dec } = vectorToRaDec(at);
  const a = ra * DEG, d = dec * DEG;
  const E = new Vector3(-Math.sin(a), Math.cos(a), 0);
  const N = new Vector3(-Math.sin(d) * Math.cos(a), -Math.sin(d) * Math.sin(a), Math.cos(d));
  // (discFrame: normal = cos i L + sin i B, with B = -N sin pa + E cos pa)
  const B = n.addScaledVector(L, -cosI);
  const pa = B.lengthSq() > 1e-12 ? Math.atan2(-B.dot(N), B.dot(E)) : 0;
  const q = 0.12;
  return { paDeg: (((pa / DEG) % 360) + 360) % 360, ratio: Math.sqrt(cosI * cosI * (1 - q * q) + q * q) };
}

/** the name of the `n`th galaxy made (1: "New galaxy") */
export function madeName(n: number): string {
  return n <= 1 ? 'New galaxy' : `New galaxy ${n}`;
}

/** Its drawn radius (kpc) for its kind and stars. */
export function madeRadius(kind: MadeKind, mStar: number): number {
  return halfLightRadius(kind === 'elliptical', mStar) * DRAWN_PER_HALF[kind];
}

/**
 * The catalogue entry of the `n`th galaxy made: its kind, its stars, where it is (`at`: from the Sun, the
 * app's axes, metres), and, for a disc (a spiral, a dwarf), the way its disc faces (`normal`, the app's
 * axes: turned to the one who made it, it shows its arms). Without one, or for an elliptical, its
 * orientation turns with `n`, so two made one after the other differ.
 */
export function madeGalaxyData(kind: MadeKind, n: number, at: Vector3, mStar = MADE_STARS[kind], normal?: Vector3): GalaxyData {
  const distPc = at.length() / PC;
  const { ra, dec } = vectorToRaDec(at);
  const R = madeRadius(kind, mStar) * 1000;
  const majArcmin = ((2 * Math.atan(R / distPc)) * 180 * 60) / Math.PI;
  const face = normal && kind !== 'elliptical' ? facing(at, normal) : { paDeg: (35 + 47 * n) % 180, ratio: RATIO[kind] };
  return madeEntry(kind, n, { ra, dec, distPc, majArcmin, minArcmin: majArcmin * face.ratio, paDeg: face.paDeg });
}

/** The catalogue entry of the `n`th galaxy made, of `kind`, where and as big and as turned as `sky` says (as a link keeps it: src/app/GalaxyScene.ts). */
export function madeEntry(kind: MadeKind, n: number, sky: { ra: number; dec: number; distPc: number; majArcmin: number; minArcmin: number; paDeg: number }): GalaxyData {
  const { ra, dec, distPc, majArcmin, minArcmin, paDeg } = sky;
  return { name: madeName(n), simbad: '', ra, dec, distPc, majArcmin, minArcmin, paDeg, nDist: 0, morph: MORPH[kind], otype: 'G', vmag: null, made: kind };
}

/** Its weight: its stars, its dark halo from them (as a galaxy weighed by its stars: src/universe/GalaxyMass.ts). */
export function madeMass(name: string, mStar: number): MassEntry {
  return { name, from: 'made', mStar };
}
