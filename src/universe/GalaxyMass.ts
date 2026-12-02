/**
 * What a galaxy weighs, for god mode at the galaxies (src/app/GalaxyLive.ts): public/data/galaxy-masses.json
 * (pipeline/build_galaxy_masses.py). The Milky Way, M31 and M33 as van der Marel et al. (2012) modelled
 * them; the others by their stars (z0MGS), their dark halos from Moster et al. (2013).
 */
import { haloOfStars, hernquistOf, type GalaxyMass, type Hernquist, KMS, type Vec } from '../sim/GalaxyDynamics';

/** One galaxy of galaxy-masses.json; or one made in god mode (src/universe/MadeGalaxy.ts), weighed by the stars it was made with. */
export type MassEntry =
  | { name: string; from: 'vdm2012'; mVir: number; cVir: number; disc: number; rd: number; bulge: number; rb: number; vel: Vec; approaching?: number }
  | { name: string; from: 'z0mgs'; mStar: number; pgc: number }
  | { name: string; from: 'made'; mStar: number };

/** A galaxy weighed: its one sphere (for the galaxies' orbits) and its parts (for its stars), its stars' mass, its measured velocity. */
export interface Weighed {
  readonly from: MassEntry['from'];
  /** the whole galaxy as one Hernquist sphere, the centres' orbits (van der Marel et al. 2012 III, II.2) */
  readonly whole: Hernquist;
  /** its dark halo, bulge and disc: what pulls its stars */
  readonly parts: GalaxyMass;
  /** its stars' mass (M☉) */
  readonly stars: number;
  /** its virial mass (M☉): what the card says it weighs */
  readonly mVir: number;
  /** its velocity in the Galactocentric rest frame (kpc/Gyr) where measured; else null */
  readonly vel: Vec | null;
  /** the side of its disc coming towards us (position angle, degrees) where measured; else null */
  readonly approaching: number | null;
}

/** an R^1/4 bulge of effective radius R_e as a Hernquist sphere of the same half light (Hernquist 1990: R_e = 1.8153 a) */
export const RE_PER_A = 1.8153;

/**
 * Weigh a galaxy. `shape`: from its look, for one weighed by its stars only: the share of its light in its
 * spheroid (the rest is its disc), its disc's scale length and its spheroid's effective radius (kpc). The
 * stars' mass is shared between them as the light is (one mass-to-light ratio for both: an assumption).
 */
export function weigh(e: MassEntry, shape: { spheroid: number; rd: number; re: number }): Weighed {
  if (e.from === 'vdm2012') {
    const stars = e.disc + e.bulge;
    return {
      from: e.from, whole: hernquistOf(e.mVir, e.cVir), stars, mVir: e.mVir,
      parts: { halo: hernquistOf(e.mVir - stars, e.cVir), bulge: { mass: e.bulge, a: e.rb / RE_PER_A || 1 }, disc: { mass: e.disc, rd: e.rd } },
      vel: e.vel.map((v) => v * KMS) as Vec, approaching: e.approaching ?? null,
    };
  }
  const h = haloOfStars(e.mStar);
  const sph = Math.min(1, Math.max(0, shape.spheroid));
  return {
    from: e.from, whole: hernquistOf(h.mVir, h.cVir), stars: e.mStar, mVir: h.mVir,
    parts: {
      halo: hernquistOf(h.mVir - e.mStar, h.cVir),
      bulge: { mass: e.mStar * sph, a: Math.max(shape.re, 0.05) / RE_PER_A },
      disc: { mass: e.mStar * (1 - sph), rd: Math.max(shape.rd, 0.1) },
    },
    vel: null, approaching: null,
  };
}

/** The masses as loaded, by galaxy name ("Milky Way" for ours). */
export async function loadGalaxyMasses(base: string): Promise<Map<string, MassEntry>> {
  const res = await fetch(`${base}/galaxy-masses.json`);
  if (!res.ok) throw new Error(`galaxy masses: HTTP ${res.status}`);
  const js = (await res.json()) as { galaxies: MassEntry[] };
  return new Map(js.galaxies.map((g) => [g.name, g]));
}
