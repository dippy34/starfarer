import { G } from './physics';

/**
 * What two worlds that meet become: the outcome regimes and scaling laws of Leinhardt & Stewart
 * (2012), "Collisions between gravity-dominated bodies. I. Outcome regimes and scaling laws",
 * ApJ 745:79 (arXiv:1106.6084), with its constants for planets (strengthless, hydrodynamic bodies:
 * c* = 1.9, μ̄ = 0.36). The equations are the paper's, by number:
 *
 * - the specific impact energy in the centre of mass, Q_R = ½ μ V² / M_tot (1), μ = M_p M_t / M_tot;
 * - the catastrophic disruption criterion of equal masses, Q*_RD,γ=1 = c* (4/5) π ρ₁ G R_C1² (28), R_C1
 *   the radius of the two masses together at ρ₁ = 1000 kg/m³; of a mass ratio γ = M_p / M_t,
 *   Q*_RD = Q*_RD,γ=1 [¼ (γ+1)²/γ]^(2/(3μ̄) − 1) (23);
 * - of an oblique impact (b = sin θ): the interacting length l = (R + r)(1 − b) (7), the interacting
 *   share of the projectile α = (3 r l² − l³) / (4 r³) (11; all of it once l ≥ 2r), its reduced mass
 *   μ_α = α M_p M_t / (α M_p + M_t) (12), and Q'*_RD = (μ/μ_α)^(2 − 3μ̄/2) Q*_RD (15);
 * - the largest remnant, the "universal law" M_lr / M_tot = −0.5 (Q_R/Q'*_RD − 1) + 0.5 (5), up to
 *   Q_R/Q'*_RD = 1.8; beyond it, super-catastrophic, M_lr/M_tot = (0.1 / 1.8^η)(Q_R/Q'*_RD)^η, η ≈ −1.5 (44);
 * - the second largest, of a power law of the pieces' sizes with β = 2.85 and two of them
 *   (N_lr = 1, N_slr = 2): M_slr / M_tot = (3 − β)(1 − M_lr/M_tot) / (N_slr β) (37);
 * - perfect merging below the mutual escape velocity V'_esc = √(2 G M' / R'), M' = M_t + α M_p and R'
 *   its radius at the two bodies' density (53); a grazing impact is one with b > b_crit = R / (R + r) (6),
 *   a hit and run while the target is not eroded (the largest remnant at least the target's mass);
 * - in a hit and run, what the projectile keeps, by the paper's "reverse impact" (46-52): the part of
 *   the target that interacts with it, A = r² (π − (φ − sin φ)/2) with φ = 2 acos((l − r)/r), along
 *   L = 2 √(R² − (R − l/2)²), striking it at the same speed; the projectile's remnant is the largest of
 *   that impact, never more than it had.
 *
 * What the paper itself calls approximate is so here: the universal law to about 10 % for impacts
 * near head-on, more for very oblique ones; the oblique correction to about a factor of two in
 * energy; the grazing boundary abrupt ("certainly artificial"); graze-and-merge not defined (here it
 * comes of itself: two worlds that part slowly fall together again in the simulation).
 */

/** ρ₁ (kg/m³): the density at which R_C1 is reckoned (1 g/cm³) */
const RHO1 = 1000;
/** c* and μ̄ of planets (strengthless, hydrodynamic bodies: §3.1.4) */
export const C_STAR = 1.9, MU_BAR = 0.36;
/** the super-catastrophic exponent (44), and where that regime begins */
export const ETA = -1.5, SUPER = 1.8;
/** the slope of the pieces' sizes, and how many second largest there are (37, §3.2) */
export const BETA = 2.85, N_SLR = 2;

/** One of two worlds that meet: its mass (kg) and radius (m). */
export interface Collider { m: number; r: number }

export type Regime =
  /** below the mutual escape velocity: one body */
  | 'merge'
  /** the remnant is heavier than the target was: some of the projectile stays, the rest is thrown off */
  | 'partial'
  /** the remnant is lighter than the target was, but more than half of the two */
  | 'erosion'
  /** half of the two or less is left in one piece */
  | 'disruption'
  /** a tenth or less: shattered */
  | 'super'
  /** a grazing hit: both fly on, the target about whole, the projectile perhaps the less */
  | 'hit-and-run';

export interface CollisionOutcome {
  regime: Regime;
  /** the two masses together (kg) */
  mTot: number;
  /** the largest remnant (kg): in a hit and run, the target as it flies on */
  mLr: number;
  /** each of the next largest (kg), `nSlr` of them; in a hit and run, the projectile as it flies on (one) */
  mSlr: number;
  nSlr: number;
  /** what is left: a cloud of small pieces (kg) */
  mDebris: number;
  /** Q_R and Q'*_RD (J/kg), and their ratio */
  qR: number;
  qStar: number;
  q: number;
  /** the mutual escape velocity (m/s) and the grazing boundary b_crit */
  vEsc: number;
  bCrit: number;
}

/** The catastrophic disruption criterion of `mTot` (kg) at the mass ratio `gamma` (J/kg), head on (23, 28). */
export function qStarRD(mTot: number, gamma: number): number {
  const rC1 = Math.cbrt((3 * mTot) / (4 * Math.PI * RHO1));
  const equal = C_STAR * 0.8 * Math.PI * RHO1 * G * rC1 * rC1;
  const g = Math.max(gamma, 1e-12);
  return equal * Math.pow((0.25 * (g + 1) * (g + 1)) / g, 2 / (3 * MU_BAR) - 1);
}

/** The largest remnant's share of the two at Q_R / Q'*_RD = `q` (5, 44). */
export function largestShare(q: number): number {
  if (!(q > 0)) return 1;
  return q < SUPER ? Math.min(1, Math.max(0, 1 - 0.5 * q)) : (0.1 / Math.pow(SUPER, ETA)) * Math.pow(q, ETA);
}

/** The share of a projectile of radius `r` that strikes a target of radius `R` at impact parameter `b` (7, 11). */
export function interactingShare(R: number, r: number, b: number): number {
  const l = (R + r) * (1 - Math.min(1, Math.max(0, b)));
  if (l >= 2 * r) return 1;
  return Math.max(0, (3 * r * l * l - l * l * l) / (4 * r * r * r));
}

/**
 * The outcome of `projectile` striking `target` at `v` (m/s, their speed against each other as they
 * touch) with impact parameter `b` (sin of the angle from head on: 0 head on, 1 grazing). Which is
 * the target does not matter: the heavier is taken as it.
 */
export function collisionOutcome(a: Collider, c: Collider, v: number, b: number): CollisionOutcome {
  const [t, p] = a.m >= c.m ? [a, c] : [c, a];
  const mT = t.m, mP = p.m, mTot = mT + mP, R = t.r, r = p.r;
  const mu = (mP * mT) / mTot, gamma = mP / mT;
  const qR = (0.5 * mu * v * v) / mTot;
  const alpha = interactingShare(R, r, b);
  const muA = (alpha * mP * mT) / (alpha * mP + mT);
  const qStar = Math.pow(mu / Math.max(muA, 1e-30), 2 - 1.5 * MU_BAR) * qStarRD(mTot, gamma);
  const q = qR / qStar;
  const bCrit = R / (R + r);
  // the mutual escape velocity: the target and the interacting part of the projectile, at the two bodies' own density
  const rho = mTot / ((4 / 3) * Math.PI * (R * R * R + r * r * r));
  const mPrime = mT + alpha * mP, rPrime = Math.cbrt((3 * mPrime) / (4 * Math.PI * rho));
  const vEsc = Math.sqrt((2 * G * mPrime) / rPrime);
  const base = { mTot, qR, qStar, q, vEsc, bCrit };
  if (!(v >= vEsc)) return { ...base, regime: 'merge', mLr: mTot, mSlr: 0, nSlr: 0, mDebris: 0 };
  const lr = largestShare(q);
  if (b > bCrit && lr * mTot >= mT) {
    // a hit and run: the target flies on about whole, the projectile struck by the part of the target that met it
    const kept = reverseImpact(R, r, b, mT, mP, v);
    return { ...base, regime: 'hit-and-run', mLr: mT, mSlr: kept, nSlr: 1, mDebris: mP - kept };
  }
  const mLr = lr * mTot;
  const regime: Regime = q >= SUPER ? 'super' : lr <= 0.5 ? 'disruption' : mLr > mT ? 'partial' : 'erosion';
  const mSlr = (mTot * (3 - BETA) * (1 - lr)) / (N_SLR * BETA);
  return { ...base, regime, mLr, mSlr, nSlr: N_SLR, mDebris: Math.max(0, mTot - mLr - N_SLR * mSlr) };
}

/**
 * What the projectile keeps in a hit and run (kg): the impact turned round (46-52), the part of the
 * target that met it striking it at the same speed. Never more than it had.
 */
function reverseImpact(R: number, r: number, b: number, mT: number, mP: number, v: number): number {
  const l = (R + r) * (1 - Math.min(1, Math.max(0, b)));
  if (!(l > 0)) return mP;
  const phi = 2 * Math.acos(Math.min(1, Math.max(-1, (l - r) / r)));
  const area = r * r * (Math.PI - (phi - Math.sin(phi)) / 2);
  const chord = 2 * Math.sqrt(Math.max(0, R * R - (R - l / 2) * (R - l / 2)));
  const rhoT = mT / ((4 / 3) * Math.PI * R * R * R);
  const mHit = Math.min(mT, rhoT * area * chord);
  if (!(mHit > 0)) return mP;
  const mTot = mHit + mP, mu = (mHit * mP) / mTot;
  const q = (0.5 * mu * v * v) / mTot / qStarRD(mTot, mHit / mP);
  return Math.min(mP, largestShare(q) * mTot);
}
