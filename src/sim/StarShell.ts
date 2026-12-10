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
/** how long a supernova remnant is shown (years), and how much of its light it still has then */
export const REMNANT_YEARS = 30000, REMNANT_LEFT = 0.25;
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
 * A planetary nebula `age` years after its star's outer layers began to lift off, `r0` (m) the star's radius then:
 * spreading at NEBULA_SPEED, glowing within its first half year as it lifts off the star (the showing's: its gas is lit
 * fully only as the core left behind heats up, over some thousands), fading from 3,000 years on (as its light spreads
 * over a shell eight times as wide by the end).
 */
export function planetaryNebula(age: number, r0: number): Shell {
  const a = Math.max(age, 0);
  return { kind: 'planetary', age: a, radius: r0 + NEBULA_SPEED * a * YEAR, glow: smoothLog(0.02, 0.5, a) * (1 - smoothLog(3000, NEBULA_YEARS, a)) };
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
 * A supernova remnant `age` years after the explosion, `mass` (kg) of ejecta: its ejecta glowing from their first
 * weeks round the fireball (`fireball`), fading from 5,000 years on to REMNANT_LEFT of its light by the end of its
 * showing (remnants are seen for some hundred thousand years: the showing lets it fade out after).
 */
export function supernovaRemnant(age: number, mass: number): Shell {
  const a = Math.max(age, 0);
  return { kind: 'remnant', age: a, radius: remnantRadius(a, mass), glow: smoothLog(0.003, 0.05, a) * (1 - (1 - REMNANT_LEFT) * smoothLog(5000, REMNANT_YEARS, a)) };
}

/**
 * How far from its star a shell is drawn to reach (m), for the eye to keep it all in sight: a planetary nebula is drawn as
 * a barrel half as long again along its axis as it is round its waist (the Ring Nebula's shape: src/render/DeepSkyLayer.ts),
 * a remnant with the faint shock running ahead of its shell.
 */
export function shellReach(s: Shell): number {
  return s.radius * (s.kind === 'planetary' ? 1.6 : 1.35);
}

/** a supernova's light at its peak (L☉: a core collapse's, some 10⁹ Suns), and how long its plateau lasts (years: some hundred days) */
export const SUPERNOVA_PEAK = 1e9, PLATEAU = 0.27;

/**
 * A core-collapse supernova's photosphere as it is drawn, `age` years after the explosion: the star that was `r0` (m) across,
 * its ejecta's edge coasting at `v` (m/s). It bursts out of the star in a breakout flash at some 20,000 K, swells with
 * the ejecta (at 60 % of their edge's speed) and cools to the 5,500 K at which its hydrogen recombines, through a plateau
 * of some hundred days falling from 10⁹ L☉ as t^-0.4 (a type II-P's: a few times 10⁸ by its end); then it recedes into the
 * thinning ejecta and fades within months. Its radius (m), temperature (K) and light (L☉); null once it has gone.
 */
export function fireball(age: number, r0: number, v: number): { r: number; teff: number; l: number } | null {
  const a = Math.max(age, 0);
  if (a >= 3 * PLATEAU) return null;
  const grown = r0 + 0.6 * v * Math.min(a, PLATEAU) * YEAR;
  const r = grown * (1 - smooth(PLATEAU, 2.5 * PLATEAU, a));
  const l = SUPERNOVA_PEAK * Math.min(1, (Math.max(a, 0.02) / 0.02) ** -0.4) * (a > PLATEAU ? Math.exp(-(a - PLATEAU) / (0.3 * PLATEAU)) : 1);
  return { r, teff: 5500 + 14500 * Math.exp(-a / 0.01), l };
}

