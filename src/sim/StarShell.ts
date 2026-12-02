/**
 * What a dying star throws off, as its life is shown ending (src/app/LifeShow.ts): the shell of gas a star that leaves
 * a white dwarf sheds at the end of its AGB, lit by the white dwarf left at its heart (a planetary nebula), or the blast
 * of a supernova sweeping up the gas round it (a supernova remnant). How big each is with time, and how much of its
 * light is shown.
 *
 * A planetary nebula spreads at a steady speed: planetary nebulae are seen expanding at a few tens of km/s, and fading
 * within a few tens of thousands of years as they thin out and their star cools (25 km/s and 25,000 years here).
 *
 * A supernova remnant: the star's ejecta coast at first (free expansion: the edge of a uniform sphere of ejecta of mass M
 * and kinetic energy E, moving as r/t, at v = (10E/3M)^½), then, once they have swept up about their own mass of the gas
 * round them, slow as a blast wave does (Sedov 1959, Taylor 1950: R = 1.15 (E t²/ρ)^⅕ for a gas of γ = 5/3). The two are
 * joined smoothly (the smaller, softened: see `remnantRadius`). E = 10⁵¹ erg, the gas round it one hydrogen atom per cm³
 * (with helium, 1.4 times its mass): the usual round numbers. Seen 30,000 years here (the Veil, some tens of thousands of
 * years old, still glows).
 *
 * How bright each is drawn over its life (`glow`) is the showing's: a slow rise, then a fade to nothing at its end.
 */

/** a planetary nebula's speed (m/s) */
export const NEBULA_SPEED = 25e3;
/** how long a planetary nebula is shown (years) */
export const NEBULA_YEARS = 25000;
/** a supernova's kinetic energy (J: 10⁵¹ erg) */
export const SUPERNOVA_ENERGY = 1e44;
/** the gas round a star (kg/m³): one hydrogen atom per cm³, with helium */
export const GAS_DENSITY = 1.4 * 1.6726e-27 * 1e6;
/** how long a supernova remnant is shown (years) */
export const REMNANT_YEARS = 30000;
/** seconds in a year */
const YEAR = 3.15576e7;

/** what a star throws off, at an age: `radius` (m) where its shell is, and how much of its light is shown (0 to 1) */
export interface Shell {
  kind: 'planetary' | 'remnant';
  /** years since it was thrown off */
  age: number;
  radius: number;
  glow: number;
}

/** 0 to 1 from a to b, smoothly */
function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** the same in the logarithm of x (a, b > 0): a fade as even over each decade as the showing's time is (LifeTimeline.withShell) */
function smoothLog(a: number, b: number, x: number): number {
  return smooth(Math.log(a), Math.log(b), Math.log(Math.max(x, 1e-12)));
}

/**
 * A planetary nebula `age` years after its star left the AGB, `r0` (m) the star's radius then: spreading at
 * NEBULA_SPEED, lit over its first few centuries, fading from 3,000 years on (as its light spreads over a shell eight
 * times as wide by the end).
 */
export function planetaryNebula(age: number, r0: number): Shell {
  const a = Math.max(age, 0);
  return { kind: 'planetary', age: a, radius: r0 + NEBULA_SPEED * a * YEAR, glow: smooth(0, 300, a) * (1 - smoothLog(3000, NEBULA_YEARS, a)) };
}

/** the speed of the edge of a supernova's ejecta of `mass` (kg), coasting (m/s) */
export function ejectaSpeed(mass: number): number {
  return Math.sqrt((10 * SUPERNOVA_ENERGY) / (3 * mass));
}

/** a blast wave's radius (m) `t` seconds after it, in gas of GAS_DENSITY (Sedov-Taylor) */
export function blastRadius(t: number): number {
  return 1.15 * ((SUPERNOVA_ENERGY * t * t) / GAS_DENSITY) ** 0.2;
}

/**
 * A supernova remnant's radius (m) `age` years after the explosion, `mass` (kg) of ejecta: coasting at first, a
 * blast wave later, joined as (R_free⁻³ + R_blast⁻³)^-⅓ (within a quarter of either where they cross, and the one
 * that holds away from it).
 */
export function remnantRadius(age: number, mass: number): number {
  const t = Math.max(age, 1e-6) * YEAR;
  const free = ejectaSpeed(mass) * t, blast = blastRadius(t);
  return (free ** -3 + blast ** -3) ** (-1 / 3);
}

/**
 * A supernova remnant `age` years after the explosion, `mass` (kg) of ejecta: shown as its ejecta light up over its
 * first decades (the flash of the explosion fades first), fading from 5,000 years on.
 */
export function supernovaRemnant(age: number, mass: number): Shell {
  const a = Math.max(age, 0);
  return { kind: 'remnant', age: a, radius: remnantRadius(a, mass), glow: smooth(2, 40, a) * (1 - smoothLog(5000, REMNANT_YEARS, a)) };
}

/**
 * How far from its star a shell is drawn to reach (m), for the eye to keep it all in sight: a planetary nebula is drawn as
 * a barrel half as long again along its axis as it is round its waist (the Ring Nebula's shape: src/render/DeepSkyLayer.ts),
 * a remnant with the faint shock running ahead of its shell.
 */
export function shellReach(s: Shell): number {
  return s.radius * (s.kind === 'planetary' ? 1.6 : 1.35);
}
