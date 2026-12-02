/**
 * Galaxies as gravitating bodies: how whole galaxies pull one another, slow one another down and
 * merge, and how their stars answer.
 *
 * The galaxies' centres move as van der Marel et al. (2012, "The M31 velocity vector. III", ApJ 753, 9;
 * arXiv:1205.6865, section II.2 and appendix A) move them in their semi-analytic orbits of the Milky Way,
 * M31 and M33, which they checked against their N-body simulations:
 *
 * - each galaxy is one Hernquist (1990) sphere of mass M_H and scale length a, fixed in shape; the pull
 *   of galaxy i on galaxy j at distance r is G M_i / (r + a_i)², as though all of j's mass were at its
 *   centre, with a core of constant density 2 kpc across at the centre of each;
 * - these pulls are not equal and opposite, so the system's centre of mass is kept from drifting: at
 *   every step the mass-weighted mean of the accelerations is taken away from each;
 * - dynamical friction by Chandrasekhar's formula, with the density and the velocity dispersion of the
 *   galaxy that drags, where the other is, and the Coulomb logarithm of their appendix A (eq. A1, with
 *   its two sets of constants: one for galaxies of about the same mass, one for a small one in a big
 *   one; a galaxy of a tenth or less of another's mass drags nothing of it).
 *
 * Halos (their appendix A of Paper II, arXiv:1205.6864): a halo of virial mass M_vir and concentration
 * c_vir (Klypin et al. 2011, eq. 10, where none is measured) is the Hernquist sphere with the NFW halo's
 * density at its centre and its mass within r_200. A galaxy weighed only by its stars has its halo from
 * Moster, Naab & White (2013, eq. 2 and table 1, z = 0).
 *
 * The stars of a galaxy are test particles (as in Toomre & Toomre 1972): each feels the pull of every
 * galaxy (halo, bulge and disc: `StarPull`) and pulls nothing. A star of a disc starts on a circular
 * orbit, one of a spheroid with the velocity dispersion the Jeans equation gives where it is.
 *
 * Units: kpc, kpc/Gyr, Gyr, solar masses (G below in those units).
 */
import { GM_SUN, KPC } from '../core/units';

/** a gigayear (s) */
export const GYR = 1e9 * 365.25 * 86_400;
/** G in kpc³ M☉⁻¹ Gyr⁻², from the Sun's GM */
export const G = (GM_SUN * GYR * GYR) / (KPC * KPC * KPC);
/** a km/s in kpc/Gyr */
export const KMS = (1e3 * GYR) / KPC;

export type Vec = [number, number, number];

// ---------------------------------------------------------------------------------------------
// Halos: van der Marel et al. (2012) Paper II, appendix A; Klypin et al. (2011); Moster et al. (2013)
// ---------------------------------------------------------------------------------------------

/** the cosmology of both (Klypin et al. 2011's Bolshoi): h, Ωm, and the virial overdensity Δvir */
export const HUBBLE_H = 0.7, OMEGA_M = 0.27, DELTA_VIR = 360;
/** eq. A5: the mean density within r200 over that within r_vir (2.058) */
export const Q200 = 200 / DELTA_VIR / OMEGA_M;

/** eq. A1: the virial radius (kpc) of a halo of virial mass `mVir` (M☉) */
export function virialRadius(mVir: number): number {
  return (206 / HUBBLE_H) * Math.cbrt(97.2 / (DELTA_VIR * OMEGA_M)) * Math.cbrt((mVir * HUBBLE_H) / 1e12);
}

/** eq. A3: an NFW halo's mass within x scale radii, in units of 4π ρs rs³ */
export function nfwF(x: number): number {
  return Math.log1p(x) - x / (1 + x);
}

/** eq. A6, solved by fixed-point iteration: c200 = r200 / rs of a halo of concentration `cVir` */
export function c200Of(cVir: number): number {
  let c = cVir;
  for (let k = 0; k < 500; k++) {
    const next = cVir * Math.cbrt(nfwF(c) / (Q200 * nfwF(cVir)));
    if (Math.abs(next - c) < 1e-13 * c) return next;
    c = next;
  }
  return c;
}

export interface Hernquist { mass: number; a: number }

/**
 * The Hernquist sphere for an NFW halo of virial mass `mVir` (M☉) and concentration `cVir`: the same
 * density at the centre (eq. A10) and the same mass within r200 (eq. A11 with x̃ = c200; eq. A12).
 */
export function hernquistOf(mVir: number, cVir: number): Hernquist & { rs: number; c200: number; m200: number } {
  const rs = virialRadius(mVir) / cVir;
  const c200 = c200Of(cVir);
  const aOverRs = 1 / (1 / Math.sqrt(2 * nfwF(c200)) - 1 / c200);
  return { mass: (mVir * aOverRs * aOverRs) / (2 * nfwF(cVir)), a: aOverRs * rs, rs, c200, m200: (mVir * nfwF(c200)) / nfwF(cVir) };
}

/** Klypin et al. (2011) eq. 10: the concentration of a distinct halo of virial mass `mVir` (M☉) today */
export function concentration(mVir: number): number {
  return 9.6 * ((mVir * HUBBLE_H) / 1e12) ** -0.075;
}

/** Moster, Naab & White (2013), table 1 at z = 0: log10 M1 (M☉), N, β, γ */
export const MOSTER = { logM1: 11.59, N: 0.0351, beta: 1.376, gamma: 0.608 } as const;

/** Moster et al. (2013) eq. 2: the stellar mass (M☉) of the central galaxy of a halo of mass `m200` (M☉, 200 times the critical density) */
export function stellarMassOf(m200: number): number {
  const x = m200 / 10 ** MOSTER.logM1;
  return (2 * MOSTER.N * m200) / (x ** -MOSTER.beta + x ** MOSTER.gamma);
}

/** The halo whose central galaxy has `mStar` (M☉) of stars: its M200 by eq. 2 turned round (bisection), and its virial mass and concentration. */
export function haloOfStars(mStar: number): { m200: number; mVir: number; cVir: number } {
  let lo = Math.log(1e7), hi = Math.log(1e17);
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2;
    if (stellarMassOf(Math.exp(mid)) < mStar) lo = mid; else hi = mid;
  }
  const m200 = Math.exp((lo + hi) / 2);
  // (M200 to M_vir: eqs. A6 and A7, with the concentration of the virial mass, Klypin's; a few rounds settle it)
  let mVir = m200 / 0.84;
  for (let k = 0; k < 50; k++) {
    const c = concentration(mVir);
    mVir = (m200 * nfwF(c)) / nfwF(c200Of(c));
  }
  return { m200, mVir, cVir: concentration(mVir) };
}

// ---------------------------------------------------------------------------------------------
// The Hernquist sphere: its pull, density and velocity dispersion
// ---------------------------------------------------------------------------------------------

/** the constant-density core at the centre of each galaxy in the centres' orbits (kpc): van der Marel et al. 2012 III, II.2 */
export const CORE = 2;

/** G M(<r) / r² of a Hernquist sphere, its density constant inside `core` (the same mass within it) */
export function hernquistPull(h: Hernquist, r: number, core = 0): number {
  if (r >= core) return (G * h.mass) / ((r + h.a) * (r + h.a));
  return ((G * h.mass) / ((core + h.a) * (core + h.a))) * (r / core);
}

/** the density of a Hernquist sphere (M☉/kpc³), constant inside `core` */
export function hernquistDensity(h: Hernquist, r: number, core = 0): number {
  if (r < core) {
    const inner = (h.mass * core * core) / ((core + h.a) * (core + h.a));
    return (3 * inner) / (4 * Math.PI * core ** 3);
  }
  return (h.mass * h.a) / (2 * Math.PI * r * (r + h.a) ** 3);
}

/**
 * The isotropic velocity dispersion of a Hernquist sphere in its own pull, as a share of GM/a, at r/a
 * (Hernquist 1990 eq. 10, as van der Marel et al. take it): worked out once here from the Jeans
 * equation, σ² ρ = ∫ ρ G M(<r) / r² dr from r out, on a table in log r/a. The sphere is the same at
 * every scale, so one table serves every galaxy.
 */
const SIGMA_X0 = 1e-4, SIGMA_X1 = 1e4, SIGMA_N = 1600;
const SIGMA_TABLE = (() => {
  const t = new Float64Array(SIGMA_N + 1);
  const lx0 = Math.log(SIGMA_X0), dl = (Math.log(SIGMA_X1) - lx0) / SIGMA_N;
  // (from far out inward: beyond the table, ρ ∝ x⁻⁴ and M is whole, so the integral there is 1/(10π x⁵)... times the tail's share)
  const rho = (x: number) => 1 / (2 * Math.PI * x * (1 + x) ** 3);
  const g = (x: number) => 1 / ((1 + x) * (1 + x));
  const f = (x: number) => rho(x) * g(x);
  // the tail beyond x1, ∫ f dx, by its expansion in 1/x (f = x⁻⁶ (1 - 5/x + ...) / 2π)
  const x1 = SIGMA_X1;
  let integral = (1 / (2 * Math.PI)) * (1 / (5 * x1 ** 5) - 5 / (6 * x1 ** 6) + 15 / (7 * x1 ** 7));
  t[SIGMA_N] = integral / rho(x1);
  for (let k = SIGMA_N - 1; k >= 0; k--) {
    const a = Math.exp(lx0 + k * dl), b = Math.exp(lx0 + (k + 1) * dl);
    // (Simpson's rule in log x over the step)
    const m = Math.sqrt(a * b);
    integral += (dl / 6) * (f(a) * a + 4 * f(m) * m + f(b) * b);
    t[k] = integral / rho(a);
  }
  return t;
})();

/** σ² of a Hernquist sphere at radius r (kpc²/Gyr²), isotropic, from its own mass alone */
export function hernquistSigma2(h: Hernquist, r: number): number {
  const x = Math.max(r / h.a, SIGMA_X0);
  const scale = (G * h.mass) / h.a;
  if (x >= SIGMA_X1) return (scale / (5 * x)) * (1 - 5 / (6 * x));
  const u = ((Math.log(x) - Math.log(SIGMA_X0)) / (Math.log(SIGMA_X1) - Math.log(SIGMA_X0))) * SIGMA_N;
  const k = Math.min(SIGMA_N - 1, Math.floor(u)), w = u - k;
  return scale * (SIGMA_TABLE[k] * (1 - w) + SIGMA_TABLE[k + 1] * w);
}

/** Hernquist (1990) eq. 10, the closed form (for the checks: it loses its digits far out, where the table does not) */
export function hernquistSigma2Closed(h: Hernquist, r: number): number {
  const x = r / h.a;
  return ((G * h.mass) / (12 * h.a)) * (12 * x * (1 + x) ** 3 * Math.log((1 + x) / x) - (x / (1 + x)) * (25 + 52 * x + 42 * x * x + 12 * x ** 3));
}

// ---------------------------------------------------------------------------------------------
// Dynamical friction
// ---------------------------------------------------------------------------------------------

/** erf (Abramowitz & Stegun 7.1.26; within 1.5e-7) */
export function erf(x: number): number {
  const s = x < 0 ? -1 : 1, a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}

/**
 * The Coulomb logarithm, van der Marel et al. 2012 III eq. A1: max[L, α ln(r / (C a_s))], with r the
 * distance between the two and a_s the Hernquist scale of the one dragged. Two sets of constants
 * (fitted to their N-body runs): galaxies of about the same mass (the Milky Way and M31), and a small
 * one in a big one (M33 in either).
 */
export const COULOMB_EQUAL = { alpha: 0.15, C: 0.17, L: 0.02 } as const;
export const COULOMB_UNEQUAL = { alpha: 1.0, C: 1.22, L: 0 } as const;
/**
 * Which set: a galaxy of more than a third of another's mass is "of about the same mass" (the Milky Way
 * and M31, 1:1; M33 is a tenth of either), and one of more than three times another's mass is not dragged
 * by it at all (M33 drags neither: theirs). The thirds are this app's line between their two cases.
 */
export const EQUAL_FROM = 1 / 3;

export function coulombLog(r: number, aSecondary: number, equal: boolean): number {
  const k = equal ? COULOMB_EQUAL : COULOMB_UNEQUAL;
  return Math.max(k.L, k.alpha * Math.log(r / (k.C * aSecondary)));
}

/**
 * Chandrasekhar's dynamical friction on a body of mass `m` moving at `dv` (kpc/Gyr) through a medium
 * of density `rho` (M☉/kpc³) whose stars and dark matter have a Maxwellian velocity distribution of
 * dispersion σ (sigma2 = σ²): the acceleration, added to `out`.
 */
export function chandrasekhar(m: number, rho: number, sigma2: number, lnL: number, dv: Vec, out: Vec): void {
  const v2 = dv[0] * dv[0] + dv[1] * dv[1] + dv[2] * dv[2];
  if (v2 <= 0 || rho <= 0 || lnL <= 0) return;
  const v = Math.sqrt(v2), X = v / Math.sqrt(2 * sigma2);
  // erf(X) - 2X/√π exp(-X²), over v³; for small X its series (4X³ / 3√π), so that it stays finite as v goes to 0
  const k = X < 1e-3 ? (4 / (3 * Math.sqrt(Math.PI))) / (2 * Math.SQRT2 * sigma2 * Math.sqrt(sigma2)) : (erf(X) - ((2 * X) / Math.sqrt(Math.PI)) * Math.exp(-X * X)) / (v2 * v);
  const f = -4 * Math.PI * G * G * m * rho * lnL * k;
  out[0] += f * dv[0];
  out[1] += f * dv[1];
  out[2] += f * dv[2];
}

// ---------------------------------------------------------------------------------------------
// The galaxies' centres
// ---------------------------------------------------------------------------------------------

/** A galaxy as a whole, in the centres' orbits: its one Hernquist sphere, where it is and how it moves. */
export interface Centre {
  readonly halo: Hernquist;
  pos: Vec;
  vel: Vec;
  /** false: it neither pulls nor is pulled (taken away) */
  on: boolean;
}

/**
 * The acceleration of each centre (kpc/Gyr²): the others' pulls, dynamical friction, and the
 * correction that keeps the centre of mass from drifting (van der Marel et al. 2012 III, II.2).
 */
export function centreAccelerations(cs: readonly Centre[], pos: readonly Vec[], vel: readonly Vec[], out: Vec[]): void {
  const n = cs.length;
  for (let j = 0; j < n; j++) out[j][0] = out[j][1] = out[j][2] = 0;
  const dv: Vec = [0, 0, 0];
  for (let j = 0; j < n; j++) {
    if (!cs[j].on) continue;
    for (let i = 0; i < n; i++) {
      if (i === j || !cs[i].on) continue;
      const dx = pos[i][0] - pos[j][0], dy = pos[i][1] - pos[j][1], dz = pos[i][2] - pos[j][2];
      const r = Math.hypot(dx, dy, dz);
      if (r <= 0) continue;
      const g = hernquistPull(cs[i].halo, r, CORE) / r;
      out[j][0] += g * dx;
      out[j][1] += g * dy;
      out[j][2] += g * dz;
      // (friction on j from i: not by one of a third or less of j's mass)
      const ratio = cs[j].halo.mass / cs[i].halo.mass;
      if (ratio > 1 / EQUAL_FROM) continue;
      dv[0] = vel[j][0] - vel[i][0];
      dv[1] = vel[j][1] - vel[i][1];
      dv[2] = vel[j][2] - vel[i][2];
      const lnL = coulombLog(r, cs[j].halo.a, ratio > EQUAL_FROM);
      chandrasekhar(cs[j].halo.mass, hernquistDensity(cs[i].halo, r, CORE), hernquistSigma2(cs[i].halo, Math.max(r, CORE)), lnL, dv, out[j]);
    }
  }
  // (the centre of mass kept still: the mass-weighted mean acceleration taken from each)
  let mt = 0;
  const ma: Vec = [0, 0, 0];
  for (let j = 0; j < n; j++) {
    if (!cs[j].on) continue;
    const m = cs[j].halo.mass;
    mt += m;
    ma[0] += m * out[j][0];
    ma[1] += m * out[j][1];
    ma[2] += m * out[j][2];
  }
  if (mt <= 0) return;
  for (let j = 0; j < n; j++) {
    if (!cs[j].on) continue;
    out[j][0] -= ma[0] / mt;
    out[j][1] -= ma[1] / mt;
    out[j][2] -= ma[2] / mt;
  }
}

/** One step of the centres (fourth-order Runge–Kutta: friction depends on the velocities), of `dt` Gyr. */
export function stepCentres(cs: Centre[], dt: number): void {
  const n = cs.length;
  const p0 = cs.map((c) => [...c.pos] as Vec), v0 = cs.map((c) => [...c.vel] as Vec);
  const k = [0, 1, 2, 3].map(() => ({ x: cs.map(() => [0, 0, 0] as Vec), v: cs.map(() => [0, 0, 0] as Vec) }));
  const p = cs.map(() => [0, 0, 0] as Vec), v = cs.map(() => [0, 0, 0] as Vec);
  const weights = [0, 0.5, 0.5, 1];
  for (let s = 0; s < 4; s++) {
    for (let j = 0; j < n; j++) {
      for (let d = 0; d < 3; d++) {
        p[j][d] = p0[j][d] + (s ? weights[s] * dt * k[s - 1].x[j][d] : 0);
        v[j][d] = v0[j][d] + (s ? weights[s] * dt * k[s - 1].v[j][d] : 0);
      }
      k[s].x[j][0] = v[j][0]; k[s].x[j][1] = v[j][1]; k[s].x[j][2] = v[j][2];
    }
    centreAccelerations(cs, p, v, k[s].v);
  }
  for (let j = 0; j < n; j++) {
    if (!cs[j].on) continue;
    for (let d = 0; d < 3; d++) {
      cs[j].pos[d] = p0[j][d] + (dt / 6) * (k[0].x[j][d] + 2 * k[1].x[j][d] + 2 * k[2].x[j][d] + k[3].x[j][d]);
      cs[j].vel[d] = v0[j][d] + (dt / 6) * (k[0].v[j][d] + 2 * k[1].v[j][d] + 2 * k[2].v[j][d] + k[3].v[j][d]);
    }
  }
}

/**
 * The step for the centres now (Gyr): `share` (a two-hundredth unless said) of the time the closest two
 * take to cross the distance between them, at most `most`, at least a tenth of a million years.
 */
export function centreStep(cs: readonly Centre[], most = 0.002, share = 0.005): number {
  let dt = most;
  for (let i = 0; i < cs.length; i++) {
    if (!cs[i].on) continue;
    for (let j = i + 1; j < cs.length; j++) {
      if (!cs[j].on) continue;
      const r = Math.hypot(cs[i].pos[0] - cs[j].pos[0], cs[i].pos[1] - cs[j].pos[1], cs[i].pos[2] - cs[j].pos[2]);
      const v = Math.hypot(cs[i].vel[0] - cs[j].vel[0], cs[i].vel[1] - cs[j].vel[1], cs[i].vel[2] - cs[j].vel[2]);
      dt = Math.min(dt, (share * Math.max(r, CORE)) / Math.max(v, 1));
    }
  }
  return Math.max(dt, 1e-4);
}

/**
 * Two galaxies have merged, as van der Marel et al. say it (2012 III, footnote 3), once the distance
 * between their centres has stayed within 5 kpc for a whole Gyr; the time of the merger is the last
 * time it was more. `Merging` keeps that count for one pair.
 */
export const MERGED_WITHIN = 5, MERGED_FOR = 1;
export class Merging {
  /** the last time they were more than MERGED_WITHIN apart (Gyr) */
  lastApart = 0;
  merged = false;
  see(t: number, r: number): void {
    if (this.merged) return;
    if (r > MERGED_WITHIN) this.lastApart = t;
    else if (t - this.lastApart >= MERGED_FOR) this.merged = true;
  }
}

// ---------------------------------------------------------------------------------------------
// The stars
// ---------------------------------------------------------------------------------------------

/**
 * Bessel functions of integer order by their integral forms (computed once, for the disc's table):
 * I_n(x) = (1/π) ∫₀^π e^{x cos θ} cos nθ dθ, K_n(x) = ∫₀^∞ e^{-x cosh t} cosh nt dt. Both integrands are
 * smooth and the trapezoid rule converges on them as fast as it can.
 */
export function besselI(n: number, x: number): number {
  const N = 400;
  let s = 0;
  for (let k = 0; k <= N; k++) {
    const th = (Math.PI * k) / N;
    s += (k === 0 || k === N ? 0.5 : 1) * Math.exp(x * Math.cos(th)) * Math.cos(n * th);
  }
  return s / N;
}
export function besselK(n: number, x: number): number {
  // (to where e^{-x cosh t} is below 1e-17 of its start)
  const T = Math.acosh(Math.max(1, 40 / x + 1)) + 1;
  const N = 800, h = T / N;
  let s = 0;
  for (let k = 0; k <= N; k++) {
    const t = k * h;
    s += (k === 0 || k === N ? 0.5 : 1) * Math.exp(-x * Math.cosh(t)) * Math.cosh(n * t);
  }
  return s * h;
}

/**
 * The circular velocity² (kpc²/Gyr²) of a thin exponential disc of mass `m` and scale length `rd` in its
 * plane at radius R (Freeman 1970): 4πGΣ₀ R_d y² [I₀K₀ − I₁K₁](y), y = R / 2R_d, Σ₀ = M / 2πR_d².
 */
export function freemanV2(m: number, rd: number, R: number): number {
  if (R <= 0) return 0;
  const y = R / (2 * rd);
  return ((2 * G * m) / rd) * y * y * (besselI(0, y) * besselK(0, y) - besselI(1, y) * besselK(1, y));
}

/** What makes one galaxy's pull on stars: its dark halo, its bulge (a Hernquist sphere) and its disc (exponential). */
export interface GalaxyMass {
  halo: Hernquist;
  bulge: Hernquist;
  disc: { mass: number; rd: number };
}

/**
 * Stars are softened this much (kpc) at a galaxy's centre, where the pull of a bulge's cusp would make
 * their steps too coarse, and stepped at most `STAR_STEP` (Gyr) at a time: with these a bulge of stars in
 * equilibrium stays so (tests/galaxydyn.test.ts; with a 0.1 kpc softening it needed 0.2 Myr steps).
 */
export const STAR_SOFT = 0.25, STAR_STEP = 0.001;

/**
 * One galaxy's pull on a star, by distance from its centre: the halo and the bulge exactly, the disc by
 * its circular velocity in its plane (Freeman) taken all round, a sphere's pull with the disc's rotation
 * curve (an approximation off the plane; the disc's own flattening is not in it). The disc's part is a
 * table out to 40 scale lengths; beyond, all its mass is at the centre.
 */
export class StarPull {
  private readonly disc: Float64Array;
  private readonly dr: number;
  private readonly rMax: number;
  /** its mass, all its parts, as a multiple of `mass` (the Mass power) */
  scale = 1;
  constructor(readonly mass: GalaxyMass, readonly n = 2000) {
    this.rMax = 40 * mass.disc.rd;
    this.dr = this.rMax / n;
    this.disc = new Float64Array(n + 1);
    for (let k = 1; k <= n; k++) {
      const r = k * this.dr;
      // g = v²/r, kept as g·r² (smooth at both ends: ~ r³ near the centre, GM far out)
      this.disc[k] = mass.disc.mass > 0 ? freemanV2(mass.disc.mass, mass.disc.rd, r) * r : 0;
    }
  }

  /** |g| at distance r (kpc/Gyr²), softened */
  pull(r: number): number {
    const rs = Math.sqrt(r * r + STAR_SOFT * STAR_SOFT);
    const { halo, bulge, disc } = this.mass;
    let g = (G * halo.mass) / ((rs + halo.a) * (rs + halo.a)) + (bulge.mass > 0 ? (G * bulge.mass) / ((rs + bulge.a) * (rs + bulge.a)) : 0);
    if (disc.mass > 0) {
      if (rs >= this.rMax) g += (G * disc.mass) / (rs * rs);
      else {
        const u = rs / this.dr, k = Math.floor(u), w = u - k;
        g += (this.disc[k] * (1 - w) + this.disc[k + 1] * w) / (rs * rs);
      }
    }
    return g * (r / rs) * this.scale;
  }

  /** the circular velocity (kpc/Gyr) at r */
  vc(r: number): number {
    return Math.sqrt(this.pull(r) * r);
  }
}

/**
 * The velocity dispersion² (isotropic) of stars spread as a Hernquist sphere `tracer` in a galaxy's
 * whole pull (Jeans: σ²ρ = ∫ ρ g dr from r out), as a table in log r. For the spheroids: a bulge, or an
 * elliptical galaxy's stars.
 */
export class SpheroidSigma {
  private readonly t: Float64Array;
  private readonly l0: number;
  private readonly dl: number;
  constructor(tracer: Hernquist, pull: StarPull, r0 = 1e-3, r1 = 3000, n = 600) {
    this.l0 = Math.log(r0);
    this.dl = (Math.log(r1) - this.l0) / n;
    this.t = new Float64Array(n + 1);
    const rho = (r: number) => hernquistDensity(tracer, r);
    let integral = 0;
    // (beyond r1 the tracer's ρ ∝ r⁻⁴ and the pull ∝ r⁻²: ∫ = ρ(r1) g(r1) r1 / 5)
    integral = (rho(r1) * pull.pull(r1) * r1) / 5;
    this.t[n] = integral / rho(r1);
    for (let k = n - 1; k >= 0; k--) {
      const a = Math.exp(this.l0 + k * this.dl), b = Math.exp(this.l0 + (k + 1) * this.dl), m = Math.sqrt(a * b);
      const f = (r: number) => rho(r) * pull.pull(r) * r;
      integral += (this.dl / 6) * (f(a) + 4 * f(m) + f(b));
      this.t[k] = integral / rho(a);
    }
  }

  sigma2(r: number): number {
    const u = (Math.log(Math.max(r, 1e-3)) - this.l0) / this.dl;
    const k = Math.max(0, Math.min(this.t.length - 2, Math.floor(u))), w = Math.min(1, Math.max(0, u - k));
    return this.t[k] * (1 - w) + this.t[k + 1] * w;
  }
}

/** a deterministic random number source (mulberry32) */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(r: () => number): number {
  return Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
}

/**
 * The share of a disc star's circular speed it has in random motion, in its plane and across it: a
 * cool disc (the young stars' few per cent to the old stars' tens of per cent in the Milky Way; one
 * value for all here, an assumption of this app's).
 */
export const DISC_WARMTH = 0.08, DISC_WARMTH_Z = 0.04;

/**
 * Velocities for stars at `rel` (kpc from their galaxy's centre, 3 per star) in its pull: a disc star
 * (kind 0) on a circular orbit about `spin` (a unit vector: the way the disc turns, by the right hand)
 * with a little random motion; a spheroid star (kind 1) with the Jeans dispersion of `sigma`, its mean
 * motion nil. Written to `vel` (kpc/Gyr).
 */
export function settle(pull: StarPull, sigma: SpheroidSigma | null, spin: Vec, rel: Float64Array, kind: Uint8Array, vel: Float64Array, seed: number): void {
  const r = rng(seed);
  const n = kind.length;
  for (let i = 0; i < n; i++) {
    const x = rel[3 * i], y = rel[3 * i + 1], z = rel[3 * i + 2];
    const d = Math.hypot(x, y, z);
    if (kind[i] === 0 || !sigma) {
      // (along spin × r: the way round; across the plane, a little up and down)
      let ex = spin[1] * z - spin[2] * y, ey = spin[2] * x - spin[0] * z, ez = spin[0] * y - spin[1] * x;
      const el = Math.hypot(ex, ey, ez);
      const v = pull.vc(d);
      if (el > 1e-9) { ex /= el; ey /= el; ez /= el; } else { ex = ey = ez = 0; }
      const s = DISC_WARMTH * v, sz = DISC_WARMTH_Z * v;
      vel[3 * i] = v * ex + s * gauss(r) + spin[0] * sz * gauss(r);
      vel[3 * i + 1] = v * ey + s * gauss(r) + spin[1] * sz * gauss(r);
      vel[3 * i + 2] = v * ez + s * gauss(r) + spin[2] * sz * gauss(r);
    } else {
      const s = Math.sqrt(sigma.sigma2(d));
      vel[3 * i] = s * gauss(r);
      vel[3 * i + 1] = s * gauss(r);
      vel[3 * i + 2] = s * gauss(r);
    }
  }
}

/**
 * The stars of the galaxies in a collision, as test particles: each star feels every galaxy's pull
 * (`pulls[g]`, centred where `centres[g]` is) and is moved by leapfrog (kick, drift, kick) with the
 * same step for all. `pos` and `vel` are in the frame of the centres (kpc, kpc/Gyr).
 */
export function stepStars(pos: Float64Array, vel: Float64Array, from: number, to: number, pulls: readonly StarPull[], centres: readonly Vec[], centresAfter: readonly Vec[], dt: number, acc?: Float64Array, fresh = false): void {
  const kick = (cs: readonly Vec[], h: number, keep: boolean) => {
    for (let i = from; i < to; i++) {
      const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
      let ax = 0, ay = 0, az = 0;
      for (let g = 0; g < pulls.length; g++) {
        const dx = cs[g][0] - x, dy = cs[g][1] - y, dz = cs[g][2] - z;
        const r = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (r <= 0) continue;
        const k = pulls[g].pull(r) / r;
        ax += k * dx; ay += k * dy; az += k * dz;
      }
      vel[3 * i] += h * ax; vel[3 * i + 1] += h * ay; vel[3 * i + 2] += h * az;
      if (keep) { acc![3 * i] = ax; acc![3 * i + 1] = ay; acc![3 * i + 2] = az; }
    }
  };
  // (the step before ended with the very pulls this one begins with, the stars and the centres where they were: its
  // accelerations, kept, are these to the last bit, and the most of the work is not done twice)
  if (acc && fresh) for (let i = 3 * from; i < 3 * to; i++) vel[i] += (dt / 2) * acc[i];
  else kick(centres, dt / 2, false);
  for (let i = 3 * from; i < 3 * to; i++) pos[i] += dt * vel[i];
  kick(centresAfter, dt / 2, !!acc);
}

/**
 * Stars spread as a thin exponential disc (scale length `rd`, scale height `hz`: radius from a gamma(2)
 * distribution, height from a Laplace one) about a disc whose axes are `major`, `minor` and `normal`:
 * `n` stars, 3 numbers each, written to `out` from star `from` on (for the checks, and the galaxies that
 * have no look to be sampled from).
 */
export function sampleDisc(n: number, rd: number, hz: number, axes: { major: Vec; minor: Vec; normal: Vec }, r: () => number, out: Float64Array, from = 0): void {
  for (let i = 0; i < n; i++) {
    const R = -rd * Math.log(r() * r() + 1e-12), ph = 2 * Math.PI * r();
    const z = (r() < 0.5 ? 1 : -1) * hz * Math.log(r() + 1e-12);
    const a = R * Math.cos(ph), b = R * Math.sin(ph);
    for (let d = 0; d < 3; d++) out[3 * (from + i) + d] = a * axes.major[d] + b * axes.minor[d] + z * axes.normal[d];
  }
}

/** Stars spread as a Hernquist sphere of scale `a` (its mass within r is r²/(r+a)²: r = a √u / (1 − √u)), out to `rMax`. */
export function sampleHernquist(n: number, a: number, r: () => number, out: Float64Array, from = 0, rMax = 40 * a): void {
  for (let i = 0; i < n; i++) {
    let d: number;
    do { const s = Math.sqrt(r()); d = (a * s) / (1 - s); } while (d > rMax);
    const z = 2 * r() - 1, ph = 2 * Math.PI * r(), q = Math.sqrt(1 - z * z);
    out[3 * (from + i)] = d * q * Math.cos(ph);
    out[3 * (from + i) + 1] = d * q * Math.sin(ph);
    out[3 * (from + i) + 2] = d * z;
  }
}

/**
 * Which way a disc turns, as a unit vector by the right hand: ± its `normal`, the sign that makes the end
 * of its major axis on the side `approachingPA` (the position angle on the sky of the side whose stars come
 * towards us, degrees from north through east; ±`major` is the major axis, its position angle `majorPA`)
 * move towards us. `los` is the unit vector from us to the galaxy.
 */
export function spinOf(axes: { major: Vec; normal: Vec }, majorPA: number, approachingPA: number, los: Vec): Vec {
  const end = Math.cos(((approachingPA - majorPA) * Math.PI) / 180) >= 0 ? 1 : -1;
  const p: Vec = [end * axes.major[0], end * axes.major[1], end * axes.major[2]];
  const n = axes.normal;
  // (n × p) · los: the line-of-sight velocity of that end if the disc turned about +normal
  const v = (n[1] * p[2] - n[2] * p[1]) * los[0] + (n[2] * p[0] - n[0] * p[2]) * los[1] + (n[0] * p[1] - n[1] * p[0]) * los[2];
  return v < 0 ? [n[0], n[1], n[2]] : [-n[0], -n[1], -n[2]];
}
