/**
 * A star's life, from its zero-age main sequence to what it leaves behind: the analytic formulae of Hurley,
 * Pols & Tout (2000, MNRAS 315, 543; read in the preprint astro-ph/0001295, whose equation numbers are
 * used here), with the zero-age main sequence of Tout, Pols, Eggleton & Han (1996, MNRAS 281, 257). They
 * fit detailed stellar models (Pols et al. 1998) to within about 5 per cent: luminosity L, radius R and
 * core mass Mc as functions of the star's mass M and age t, for every phase (main sequence, Hertzsprung
 * gap, first giant branch, core helium burning, asymptotic giant branch, and the white dwarf, neutron star
 * or black hole left over).
 *
 * At one metallicity, the Sun's (Z = 0.02, so ζ = log(Z/0.02) = 0): each fitted coefficient a_n, b_n is
 * its constant term, after the rules the paper's Appendix prints for it (docs/notes/stars-life.md lists
 * them). Where the preprint misprints a formula, the authors' own code (SSE) settles it, and the place
 * says so: eq. (21) has lost a "+" in its denominator, eq. (22a) has 1.06 for 1.0, and eq. (23)'s last
 * range ends at a75 + 0.1 (as its text says), not a75 + 1.0.
 *
 * Units as the paper's: masses in M☉, luminosities in L☉, radii in R☉, times in Myr.
 */

// ---------------------------------------------------------------------------------------------
// The metallicity, and the coefficients at it
// ---------------------------------------------------------------------------------------------

/** the metallicity of every star here: the Sun's, as the formulae take it */
export const Z = 0.02;
const SIGMA = Math.log10(Z);
const lg = Math.log10;

// Tout et al. (1996), Tables 1 and 2, column a (Z = 0.02): eqs. (1) and (2)
const TL = { alpha: 0.39704170, beta: 8.52762600, gamma: 0.00025546, delta: 5.43288900, epsilon: 5.56357900, zeta: 0.78866060, eta: 0.00586685 };
const TR = { theta: 1.71535900, iota: 6.59778800, kappa: 10.08855000, lambda: 1.01249500, mu: 0.07490166, nu: 0.01077422, xi: 3.08223400, omicron: 17.84778000, pi: 0.00022582 };

// Hurley et al. (2000), Appendix, at ζ = 0 (the α entries, and the printed rules applied)
const a1 = 1593.890, a2 = 2706.708, a3 = 146.6143, a4 = 0.04141960, a5 = 0.3426349;
const a6 = 19.49814, a7 = 4.903830, a8 = 0.05212154, a9 = 1.312179, a10 = 0.8073972;
const a14 = 3858.911, a11 = 1.031538 * a14, a12 = 1.043715 * a14, a13 = 785.9573, a15 = 288.8720, a16 = 7.196580;
const a17 = 10 ** Math.max(0.097 - 0.1072 * (SIGMA + 3), Math.max(0.097, Math.min(0.1461, 0.1461 + 0.1237 * (SIGMA + 2))));
const a20 = 26.52091, a18 = 0.2187715 * a20, a19 = 1.466440 * a20, a21 = 1.472103, a22 = 3.071048;
const a23 = 2.617890, a24 = 0.01075567, a25 = 1.476246, a26 = 5.502535;
const a27 = 95.11033, a28 = 31.13458, a32 = 6.682518, a29 = 1.413057 ** a32, a30 = 39.10862, a31 = 4.597479;
const a33 = 1.4, a34 = 0.1910302, a35 = 0.3931056, a36 = 0.3267776, a37 = 0.5990212;
const a38 = 0.7330122, a39 = 1.172768, a40 = 0.3982622, a41 = 3.571038, a42 = 1.25, a43 = 0.063, a44 = 1.2;
const a45 = 0.2321400, a46 = 0.01163659, a47 = 0.01048020, a48 = 1.555590, a49 = 0.145, a50 = 0.24, a51 = 0.33, a52 = 1.0, a53 = 1.1;
const a54 = 0.3855707, a55 = 0.3579064, a56 = 0.9587587, a57 = 1.4;
const a58 = 0.4907546, a59 = 4.537070, a60 = 1.796220, a61 = 2.256216, a62 = 0.0843, a63 = 0.0736, a65 = 0.001564231, a66 = 0.8, a67 = 5.210157;
// (a64: the Appendix's rule 7, a68 > a66, makes it α_R at M = a66; a68 = min(a68, a66) after it)
const a64 = (a58 * a66 ** a60) / (a59 + a66 ** a61), a68 = 0.8;
const a69 = 1.071489, a70 = 0.7108492, a71 = 3.478514, a72 = 0.95, a73 = 0.003969331, a74 = 1.6;
const a75 = 1.0, a76 = 0.01192334, a77 = -0.1668868, a78 = 0.7615495, a79 = 2.0, a80 = 0.0585542, a81 = 1.5;
const c1MS = -8.672073e-2, c2BGB = 9.301992, c3BGB = 4.637345;

const b1 = 0.397;
const b2 = Math.min(Math.max(10 ** (-4.6739 - 0.9394 * SIGMA), -0.04167 + 55.67 * Z), 0.4771 - 9329.21 * Z ** 2.94);
const b3 = Math.max(10 ** Math.max(-0.1451, -2.2794 - 1.5175 * SIGMA - 0.254 * SIGMA * SIGMA), 0.7307 + 14265.1 * Z ** 3.395);
const b4 = 0.9960283, b5 = 0.2561062, b6 = 1.157338, b7 = 0.4022765;
const b9 = 2751.631, b10 = -0.03820831, b11 = 107.1738 ** 2, b12 = 734.8793, b13 = 9.219293 ** 2;
const b15 = 3.629118, b14 = 2.917412 ** b15, b16 = 4.916389 ** b15, b17 = 1.0 - 0.3880523 * 1.0 ** 2.862149;
const b18 = 54.96045, b19 = 1.832694, b20 = 121.1104, b21 = 221.4088, b22 = 2.063983, b23 = 2.003160;
const b28 = 3.518506, b24 = 16.09901 ** b28, b25 = 0.1747500, b26 = 5.0 - 0.09138012 * Z ** -0.3671407, b27 = 2.752869 ** (2 * b28);
const b33 = 2.474401, b29 = 162.6062, b30 = 0.3336833, b31 = 74.25137 ** b33, b32 = 926.8325, b34 = 11.27018 ** b33;
const b36 = 0.1445216 ** 4, b37 = 4.0 * 1.304129, b38 = 0.5114149 ** 4;
const b39 = 131.4955, b40 = 18.23973, b42 = 1.997378, b41 = 2.327037 ** b42, b43 = 0.1079113, b44 = 2.327409 ** 5;
const b45 = 0.682701, b47 = 0.982802, b48 = 5.072525, b49 = 5.139740;
const b51 = 1.125124, b52 = 0.3349489, b53 = 1.467794, b54 = 0.4658512, b55 = 0.9800795, b56 = 1.110866, b57 = -0.1584333;

// ---------------------------------------------------------------------------------------------
// The critical masses (eqs. 1-3)
// ---------------------------------------------------------------------------------------------

/** above it, the main sequence has a hook */
export const M_HOOK = 1.0185;
/** below it, helium ignites in a flash in a degenerate core */
export const M_HEF = 1.995;
/** below it, helium ignites on the first giant branch (above, in the Hertzsprung gap) */
export const M_FGB = (13.048 * (Z / 0.02) ** 0.06) / (1 + 0.0012 * (0.02 / Z) ** 1.27);
const b46 = -1.0 * 2.214315 * lg(M_HEF / M_FGB);

// ---------------------------------------------------------------------------------------------
// The zero-age main sequence (Tout et al. 1996, eqs. 1 and 2)
// ---------------------------------------------------------------------------------------------

export function lZams(m: number): number {
  const { alpha, beta, gamma, delta, epsilon, zeta, eta } = TL;
  return (alpha * m ** 5.5 + beta * m ** 11) / (gamma + m ** 3 + delta * m ** 5 + epsilon * m ** 7 + zeta * m ** 8 + eta * m ** 9.5);
}

export function rZams(m: number): number {
  const { theta, iota, kappa, lambda, mu, nu, xi, omicron, pi } = TR;
  return (theta * m ** 2.5 + iota * m ** 6.5 + kappa * m ** 11 + lambda * m ** 19 + mu * m ** 19.5) / (nu + xi * m ** 2 + omicron * m ** 8.5 + m ** 18.5 + pi * m ** 19.5);
}

// ---------------------------------------------------------------------------------------------
// The main sequence (§5.1.1)
// ---------------------------------------------------------------------------------------------

/** time to the base of the giant branch (or to helium ignition, where there is none), eq. (4) */
export function tBgb(m: number): number {
  return (a1 + a2 * m ** 4 + a3 * m ** 5.5 + m ** 7) / (a4 * m ** 2 + a5 * m ** 7);
}

/** the hook's time as a share of t_BGB, eq. (7) */
function hookShare(m: number): number {
  return Math.max(0.5, 1.0 - 0.01 * Math.max(a6 / m ** a7, a8 + a9 / m ** a10));
}

/** eq. (6), at Z = 0.02 */
const X_MS = Math.max(0.95, Math.min(0.95 - 0.03 * (0 + 0.30103), 0.99));

/** the main sequence's lifetime, eq. (5) */
export function tMs(m: number): number {
  return Math.max(hookShare(m), X_MS) * tBgb(m);
}

/** luminosity at the end of the main sequence, eq. (8) */
export function lTms(m: number): number {
  return (a11 * m ** 3 + a12 * m ** 4 + a13 * m ** (a16 + 1.8)) / (a14 + a15 * m ** 5 + m ** a16);
}

/** radius at the end of the main sequence, eqs. (9) and (9a), joined by a straight line from a17 to a17 + 0.1; never below 1.5 R_ZAMS up to a17 (as SSE has it) */
export function rTms(m: number): number {
  const low = (x: number) => (a18 + a19 * x ** a21) / (a20 + x ** a22);
  const high = (x: number) => (c1MS * x ** 3 + a23 * x ** a26 + a24 * x ** (a26 + 1.5)) / (a25 + x ** 5);
  const mStar = a17 + 0.1;
  if (m <= a17) return Math.max(1.5 * rZams(m), low(m));
  if (m >= mStar) return high(m);
  const lo = Math.max(1.5 * rZams(a17), low(a17)), hi = high(mStar);
  return lo + ((hi - lo) / 0.1) * (m - a17);
}

/** luminosity at the base of the giant branch, eq. (10) */
export function lBgb(m: number): number {
  return (a27 * m ** a31 + a28 * m ** c2BGB) / (a29 + a30 * m ** c3BGB + m ** a32);
}

/** eq. (19) and (19a) */
function alphaL(m: number): number {
  if (m >= 2.0) return (a45 + a46 * m ** a48) / (m ** 0.4 + a47 * m ** 1.9);
  if (m < 0.5) return a49;
  if (m < 0.7) return a49 + 5.0 * (0.3 - a49) * (m - 0.5);
  if (m < a52) return 0.3 + ((a50 - 0.3) * (m - 0.7)) / (a52 - 0.7);
  if (m < a53) return a50 + ((a51 - a50) * (m - a52)) / (a53 - a52);
  const B = (a45 + a46 * 2.0 ** a48) / (2.0 ** 0.4 + a47 * 2.0 ** 1.9);
  return a51 + ((B - a51) * (m - a53)) / (2.0 - a53);
}

/** eq. (20), and the fall to zero above a57 */
function betaL(m: number): number {
  let b = Math.max(0.0, a54 - a55 * m ** a56);
  if (m > a57 && b > 0.0) {
    const B = Math.max(0.0, a54 - a55 * a57 ** a56);
    b = Math.max(0.0, B - 10.0 * (m - a57) * B);
  }
  return b;
}

/** the luminosity hook, eq. (16) */
function deltaL(m: number): number {
  if (m <= M_HOOK) return 0.0;
  if (m >= a33) return Math.min(a34 / m ** a35, a36 / m ** a37);
  const B = Math.min(a34 / a33 ** a35, a36 / a33 ** a37);
  return B * ((m - M_HOOK) / (a33 - M_HOOK)) ** 0.4;
}

/** eq. (21), with the "+" the preprint has lost (SSE's ralphf), and (21a) */
function alphaR(m: number): number {
  const mid = (x: number) => (a58 * x ** a60) / (a59 + x ** a61);
  if (m < 0.5) return a62;
  if (m < 0.65) return a62 + ((a63 - a62) * (m - 0.5)) / 0.15;
  if (m < a68) return a63 + ((a64 - a63) * (m - 0.65)) / (a68 - 0.65);
  if (m < a66) return a64 + ((mid(a66) - a64) * (m - a68)) / (a66 - a68);
  if (m <= a67) return mid(m);
  return mid(a67) + a65 * (m - a67);
}

/** eq. (22) and (22a), with (a74 − 1.0) where the preprint prints (a74 − 1.06) (SSE's rbetaf); β_R = β'_R − 1 */
function betaR(m: number): number {
  const mid = (x: number) => (a69 * x ** 3.5) / (a70 + x ** a71);
  let b: number;
  if (m <= 1.0) b = 1.06;
  else if (m < a74) b = 1.06 + ((a72 - 1.06) * (m - 1.0)) / (a74 - 1.0);
  else if (m < 2.0) b = a72 + ((mid(2.0) - a72) * (m - a74)) / (2.0 - a74);
  else if (m <= 16.0) b = mid(m);
  else b = mid(16.0) + a73 * (m - 16.0);
  return b - 1;
}

/** eq. (23): none above a75 + 0.1 (its text, and SSE's rgammf); never below zero */
function gammaR(m: number): number {
  if (m > a75 + 0.1) return 0.0;
  const B = Math.max(0.0, a76 + a77 * Math.abs(1.0 - a78) ** a79);
  let g: number;
  if (m <= 1.0) g = a76 + a77 * Math.abs(m - a78) ** a79;
  else if (m <= a75) g = B + (a80 - B) * ((m - 1.0) / (a75 - 1.0)) ** a81;
  else g = (a75 > 1.0 ? a80 : B) - 10.0 * (a75 > 1.0 ? a80 : B) * (m - a75);
  return Math.max(g, 0.0);
}

/** the radius hook, eq. (17) */
function deltaR(m: number): number {
  const high = (x: number) => (a38 + a39 * x ** 3.5) / (a40 * x ** 3 + x ** a41) - 1.0;
  if (m <= M_HOOK) return 0.0;
  if (m <= a42) return a43 * ((m - M_HOOK) / (a42 - M_HOOK)) ** 0.5;
  if (m < 2.0) return a43 + (high(2.0) - a43) * ((m - a42) / (2.0 - a42)) ** a44;
  return high(m);
}

/** the hydrogen abundance (Y = 0.24 + 2Z, as Tout et al. 1996 take it) */
const X_H = 0.76 - 3 * Z;

/**
 * Luminosity and radius on the main sequence (eqs. 11-15, 24), at age t (Myr): `m` the mass that sets the
 * clock and the light, `mt` the mass now (it sets the radius only through the degenerate limit).
 */
export function mainSequence(m: number, t: number): { l: number; r: number } {
  const tbgb = tBgb(m), tms = tMs(m), thook = hookShare(m) * tbgb;
  const tau = t / tms, eps = 0.01;
  const tau1 = Math.min(1.0, t / thook);
  const tau2 = Math.max(0.0, Math.min(1.0, (t - (1.0 - eps) * thook) / (eps * thook)));
  const lz = lZams(m), rz = rZams(m);
  const aL = alphaL(m), bL = betaL(m), eta = 10;
  const lx = lg(lTms(m) / lz);
  const logL = aL * tau + bL * tau ** eta + (lx - aL - bL) * tau ** 2 - deltaL(m) * (tau1 ** 2 - tau2 ** 2);
  const aR = alphaR(m), bR = betaR(m), g = gammaR(m);
  const rx = lg(rTms(m) / rz);
  const logR = aR * tau + bR * tau ** 10 + g * tau ** 40 + (rx - aR - bR - g) * tau ** 3 - deltaR(m) * (tau1 ** 3 - tau2 ** 3);
  let r = rz * 10 ** logR;
  // (low-mass stars, substantially degenerate below about 0.1 M☉: eq. 24, X as Tout et al. 1996 take it)
  if (m < M_HOOK - 0.3) r = Math.max(r, 0.0258 * (1.0 + X_H) ** (5 / 3) * m ** (-1 / 3));
  return { l: lz * 10 ** logL, r };
}

// ---------------------------------------------------------------------------------------------
// The giant branch's core mass-luminosity relation (§5.2, eqs. 31-43)
// ---------------------------------------------------------------------------------------------

/** the parameters of a star's giant-branch relation L = min(B Mc^q, D Mc^p), and its hydrogen rate A'_H */
export interface GiantParams { A: number; B: number; D: number; p: number; q: number; mx: number; lx: number }

/** log D at the low-mass end (log D = 5.37 + 0.135ζ) */
const D0 = 5.37;

export function giantParams(m: number): GiantParams {
  const A = 10 ** Math.max(-4.8, Math.min(-5.7 + 0.8 * m, -4.1 + 0.14 * m));
  const B = Math.max(3e4, 500 + 1.75e4 * m ** 0.6);
  const hi = (x: number) => Math.max(-1.0, 0.975 * D0 - 0.18 * x, 0.5 * D0 - 0.06 * x);
  let logD: number, p: number, q: number;
  if (m <= M_HEF) { logD = D0; p = 6; q = 3; }
  else if (m >= 2.5) { logD = hi(m); p = 5; q = 2; }
  else {
    // (linear over the transition, M_HeF to 2.5, to keep them continuous in mass)
    const f = (m - M_HEF) / (2.5 - M_HEF);
    logD = D0 + (hi(2.5) - D0) * f;
    p = 6 - f;
    q = 3 - f;
  }
  const D = 10 ** logD;
  const mx = (B / D) ** (1 / (p - q));
  return { A, B, D, p, q, mx, lx: D * mx ** p };
}

/** L from Mc, eq. (37) */
export function lOfMc(g: GiantParams, mc: number): number {
  return mc <= g.mx ? g.D * mc ** g.p : g.B * mc ** g.q;
}

/** Mc from L (eq. 37 inverted) */
export function mcOfL(g: GiantParams, l: number): number {
  return l <= g.lx ? (l / g.D) ** (1 / g.p) : (l / g.B) ** (1 / g.q);
}

/** the clock of a branch following the relation from `t0` at luminosity `l0`, burning at rate `A` (eqs. 40-42) */
export interface BranchClock { t0: number; tinf1: number; tx: number; tinf2: number; A: number }

export function branchClock(g: GiantParams, A: number, t0: number, l0: number): BranchClock {
  const { B, D, p, q, lx } = g;
  if (l0 <= lx) {
    const tinf1 = t0 + (1 / ((p - 1) * A * D)) * (D / l0) ** ((p - 1) / p);
    const tx = tinf1 - (tinf1 - t0) * (l0 / lx) ** ((p - 1) / p);
    const tinf2 = tx + (1 / ((q - 1) * A * B)) * (B / lx) ** ((q - 1) / q);
    return { t0, tinf1, tx, tinf2, A };
  }
  // (already past the crossing: eq. 72's form)
  const tinf2 = t0 + (1 / ((q - 1) * A * B)) * (B / l0) ** ((q - 1) / q);
  return { t0, tinf1: t0, tx: t0, tinf2, A };
}

/** Mc along a branch at time t (eq. 39; strictly before t_x, since a branch begun past the crossing has t_x = t_inf,1 = its start) */
export function mcOnBranch(g: GiantParams, c: BranchClock, t: number): number {
  if (t < c.tx) return ((g.p - 1) * c.A * g.D * (c.tinf1 - t)) ** (1 / (1 - g.p));
  return ((g.q - 1) * c.A * g.B * (c.tinf2 - t)) ** (1 / (1 - g.q));
}

/** the time at which a branch reaches luminosity l (eqs. 43, 70) */
export function timeOnBranch(g: GiantParams, c: BranchClock, l: number): number {
  if (l <= g.lx) return c.tinf1 - (1 / ((g.p - 1) * c.A * g.D)) * (g.D / l) ** ((g.p - 1) / g.p);
  return c.tinf2 - (1 / ((g.q - 1) * c.A * g.B)) * (g.B / l) ** ((g.q - 1) / g.q);
}

/** the radius of a giant of mass mt and luminosity l, eq. (46) */
export function rGiant(mt: number, l: number): number {
  const A = Math.min(b4 * mt ** -b5, b6 * mt ** -b7);
  return A * (l ** b1 + b2 * l ** b3);
}

/** the radius of an AGB star, eq. (74) (for M < M_HeF the different b50 and A, joined linearly over M_HeF − 0.2 to M_HeF) */
export function rAgb(mt: number, l: number): number {
  const hiA = Math.min(b51 * mt ** -b52, b53 * mt ** -b54), hiB = b55 * b3;
  const loA = b56 + b57 * mt, loB = b3;
  let A: number, b50: number;
  if (mt >= M_HEF) { A = hiA; b50 = hiB; }
  else if (mt <= M_HEF - 0.2) { A = loA; b50 = loB; }
  else {
    const f = (mt - (M_HEF - 0.2)) / 0.2;
    A = loA + (hiA - loA) * f;
    b50 = loB + (hiB - loB) * f;
  }
  return A * (l ** b1 + b2 * l ** b50);
}

// ---------------------------------------------------------------------------------------------
// Helium ignition, burning and the base of the AGB (§5.3)
// ---------------------------------------------------------------------------------------------

/** the luminosity at helium ignition, eq. (49) */
export function lHeI(m: number): number {
  const hi = (x: number) => (b11 + b12 * x ** 3.8) / (b13 + x ** 2);
  if (m >= M_HEF) return hi(m);
  const alpha1 = (b9 * M_HEF ** b10 - hi(M_HEF)) / hi(M_HEF);
  return (b9 * m ** b10) / (1 + alpha1 * Math.exp(15 * (m - M_HEF)));
}

/** the core mass at the base of the AGB, eq. (66) */
export function mcBagb(m: number): number {
  return (b36 * m ** b37 + b38) ** 0.25;
}

/** Mc for IM and HM stars at the BGB (`at` its luminosity there at M_HeF) or at He ignition, eq. (44) and its use in §5.3 */
function mcIM(m: number, lAtHeF: number): number {
  const c1 = 9.20925e-5, c2 = 5.402216;
  const mcHeF = mcOfL(giantParams(M_HEF), lAtHeF);
  const C = mcHeF ** 4 - c1 * M_HEF ** c2;
  return Math.min(0.95 * mcBagb(m), (C + c1 * m ** c2) ** 0.25);
}

/** the core mass at the base of the giant branch, for M ≥ M_HeF (eq. 44) */
export function mcBgb(m: number): number {
  return mcIM(m, lBgb(M_HEF));
}

/** the core mass at helium ignition (§5.3: LM from the Mc-L relation; IM and HM as eq. 44 with L_HeI at M_HeF) */
export function mcHeI(m: number): number {
  if (m < M_HEF) return mcOfL(giantParams(m), lHeI(m));
  return mcIM(m, lHeI(M_HEF));
}

/** the core mass at the end of the Hertzsprung gap, eq. (28) */
export function mcEhg(m: number): number {
  if (m < M_HEF) return mcOfL(giantParams(m), lBgb(m));
  if (m < M_FGB) return mcBgb(m);
  return mcHeI(m);
}

/** the core mass at the end of the main sequence as a share of mcEhg, eq. (29) */
export function mcTmsShare(m: number): number {
  return (1.586 + m ** 5.25) / (2.434 + 1.02 * m ** 5.25);
}

// ---------------------------------------------------------------------------------------------
// Burning rates on the AGB (eqs. 68, 71)
// ---------------------------------------------------------------------------------------------

/** helium shell burning (eq. 68: 7.66e-5; SSE has 8.0e-5) */
const A_HE = 7.66e-5;
/** hydrogen and helium shells together on the TPAGB (eq. 71) */
const A_HHE = 1.27e-5;
/** the Chandrasekhar mass the paper uses */
export const M_CH = 1.44;

// ---------------------------------------------------------------------------------------------
// Naked helium stars (§6.1, eqs. 77-89)
// ---------------------------------------------------------------------------------------------

export function lZHe(m: number): number {
  return (15262 * m ** 10.25) / (m ** 9 + 29.54 * m ** 7.5 + 31.18 * m ** 6 + 0.0469);
}
export function rZHe(m: number): number {
  return (0.2391 * m ** 4.6) / (m ** 4 + 0.162 * m ** 3 + 0.0065);
}
export function tHeMS(m: number): number {
  return (0.4129 + 18.81 * m ** 4 + 1.853 * m ** 6) / m ** 6.5;
}
/** an evolved helium main-sequence star's luminosity and radius (eqs. 80-83), at τ of its main sequence */
function heMS(m: number, mt: number, tau: number): { l: number; r: number } {
  const alpha = Math.max(0, 0.85 - 0.08 * m), beta = Math.max(0, 0.4 - 0.22 * lg(mt));
  return { l: lZHe(m) * (1 + 0.45 * tau + alpha * tau * tau), r: rZHe(mt) * (1 + beta * tau - beta * tau ** 6) };
}
/** the helium giants' core mass-luminosity relation (eq. 84) */
function heGiantParams(m: number): GiantParams {
  const B = 4.1e4, D = 5.5e4 / (1 + 0.4 * m ** 4), p = 5, q = 3;
  const mx = (B / D) ** (1 / (p - q));
  return { A: A_HE, B, D, p, q, mx, lx: D * mx ** p };
}
/** radius of a helium Hertzsprung-gap star (eqs. 86, 87): λ = 500 (2 + M^5)/M^2.5 */
function rHeHG(mt: number, l: number, lTHe: number): number {
  const lambda = (500 * (2 + mt ** 5)) / mt ** 2.5;
  return rZHe(mt) * (l / lTHe) ** 0.2 + 0.02 * (Math.exp(l / lambda) - Math.exp(lTHe / lambda));
}
/** radius of a helium giant (eq. 88) */
function rHeGB(l: number): number {
  return 0.08 * l ** 0.75;
}

// ---------------------------------------------------------------------------------------------
// Core helium burning (§5.3, eqs. 49-67)
// ---------------------------------------------------------------------------------------------

/** L_min,He / L_HeI for IM stars, eq. (51) */
function lMinHeShare(m: number): number {
  const c = b17 / M_FGB ** 0.1 + (b16 * b17 - b14) / M_FGB ** (b15 + 0.1);
  return (b14 + c * m ** (b15 + 0.1)) / (b16 + m ** b15);
}
/** the minimum luminosity of CHeB at M_HeF, where the ZAHB of LM stars meets it */
const L_MIN_HEF = lHeI(M_HEF) * lMinHeShare(M_HEF);

/** the zero-age horizontal branch (LM stars): luminosity, eq. (53) */
function lZahb(m: number, mc: number): number {
  const mu = Math.max((m - mc) / (M_HEF - mc), 1e-12);
  const lz = lZHe(mc);
  const alpha2 = (b18 + lz - L_MIN_HEF) / (L_MIN_HEF - lz);
  return lz + ((1 + b20) / (1 + b20 * mu ** 1.6479)) * ((b18 * mu ** b19) / (1 + alpha2 * Math.exp(15 * (m - M_HEF))));
}
/** ... and radius, eq. (54) */
function rZahb(mt: number, mc: number): number {
  const mu = Math.max((mt - mc) / (M_HEF - mc), 1e-12);
  const f = ((1 + b21) * mu ** b22) / (1 + b21 * mu ** b23);
  return (1 - f) * rZHe(mc) + f * rGiant(mt, lZahb(mt, mc));
}
/** the minimum radius in the blue loop, eq. (55), for M ≥ M_HeF */
function rMinHe(m: number): number {
  return (b24 * m + (b25 * m) ** b26 * m ** b28) / (b27 + m ** b28);
}
/** ... below M_HeF, R_GB(L_ZAHB) times this to the power µ (eq. 55's continuation) */
const R_MIN_SHARE = rMinHe(M_HEF) / rGiant(M_HEF, L_MIN_HEF);

/** the luminosity at the base of the AGB, eq. (56) */
export function lBagb(m: number): number {
  const hi = (x: number) => (b31 + b32 * x ** (b33 + 1.8)) / (b34 + x ** b33);
  if (m >= M_HEF) return hi(m);
  const alpha3 = (b29 * M_HEF ** b30 - hi(M_HEF)) / hi(M_HEF);
  return (b29 * m ** b30) / (1 + alpha3 * Math.exp(15 * (m - M_HEF)));
}

/** the core helium burning lifetime, eq. (57) */
export function tHe(m: number, mc: number): number {
  const hi = (x: number) => (tBgb(x) * (b41 * x ** b42 + b43 * x ** 5)) / (b44 + x ** 5);
  if (m >= M_HEF) return hi(m);
  const alpha4 = (hi(M_HEF) - b39) / b39;
  const oneMinusMu = Math.max((M_HEF - m) / (M_HEF - mc), 1e-12);
  return (b39 + (tHeMS(mc) - b39) * oneMinusMu ** b40) * (1 + alpha4 * Math.exp(15 * (m - M_HEF)));
}

/** the blue phase's share of CHeB, eq. (58), kept within 0 and 1 */
function tauBl(m: number): number {
  let t: number;
  if (m < M_HEF) t = 1;
  else if (m <= M_FGB) {
    // (the negative logs taken as their ratio, which is what α_bl's definition makes of them: as SSE's tblf)
    const share = Math.max(lg(m / M_FGB) / lg(M_HEF / M_FGB), 1e-12);
    t = b45 * (m / M_FGB) ** 0.414 + (1 - b45 * (M_HEF / M_FGB) ** 0.414) * share ** b46;
  } else {
    const fbl = (x: number) => x ** b48 * Math.max(1 - rMinHe(x) / rAgb(x, lHeI(x)), 1e-12) ** b49;
    t = ((1 - b47) * fbl(m)) / fbl(M_FGB);
  }
  t = Math.min(1, Math.max(0, t));
  return t < 1e-10 ? 0 : t;
}

// ---------------------------------------------------------------------------------------------
// White dwarfs, neutron stars and black holes (§6.2)
// ---------------------------------------------------------------------------------------------

/** a white dwarf's luminosity, eq. (90): A 4 for helium, 15 for carbon/oxygen, 17 for oxygen/neon */
export function lWd(m: number, t: number, A: number): number {
  return (635 * m * Z ** 0.4) / (A * (t + 0.1)) ** 1.4;
}
/** a neutron star's radius (10 km) */
export const R_NS = 1.4e-5;
/** a white dwarf's radius, eq. (91) (never more than 0.1 R☉: SSE) */
export function rWd(m: number): number {
  return Math.min(0.1, Math.max(R_NS, 0.0115 * Math.sqrt(Math.max(0, (M_CH / m) ** (2 / 3) - (m / M_CH) ** (2 / 3)))));
}
/**
 * The mass of a neutron star or black hole left by a supernova of CO core `mc` in a star of mass `mt`: as SSE
 * applies Belczynski, Kalogera & Bulik (2002, ApJ 572, 407), its later choice over eq. (92) (which leaves no
 * black hole heavier than 1.8 M☉): a fraction of the core up to 5 M☉, the whole star from 7.6 M☉, between them
 * a straight line.
 */
export function remnantMass(mc: number, mt: number): number {
  const fromCore = mc < 2.5 ? 0.161767 * mc + 1.067055 : 0.314154 * mc + 0.686088;
  if (mc <= 5) return fromCore;
  if (mc < 7.6) return fromCore + ((mc - 5) * (mt - fromCore)) / 2.6;
  return mt;
}
/** the heaviest neutron star (SSE with that choice): heavier is a black hole */
export const M_NS_MOST = 3.0;

// ---------------------------------------------------------------------------------------------
// The kinds of star (the paper's stellar types k)
// ---------------------------------------------------------------------------------------------

/** 0 a main-sequence star below 0.7 M☉ (deeply convective), 1 above it */
export const MS_LOW = 0, MS = 1;
/** 2 Hertzsprung gap, 3 first giant branch, 4 core helium burning, 5 early AGB, 6 thermally pulsing AGB */
export const GAP = 2, GIANT = 3, HE_BURNING = 4, EARLY_AGB = 5, LATE_AGB = 6;
/** 7 naked helium main sequence, 8 its Hertzsprung gap, 9 its giant branch */
export const HE_MS = 7, HE_GAP = 8, HE_GIANT = 9;
/** 10 helium, 11 carbon/oxygen, 12 oxygen/neon white dwarf; 13 neutron star; 14 black hole; 15 nothing left */
export const HE_WD = 10, CO_WD = 11, ONE_WD = 12, NEUTRON_STAR = 13, BLACK_HOLE = 14, NOTHING = 15;

/** the heaviest mass the fits are made for: heavier stars follow its formulae, with their own mass for winds (as SSE) */
const M_FIT_MOST = 100;
/** the lightest */
export const M_FIT_LEAST = 0.1;

/** the core mass at helium ignition at M_HeF: no lighter helium star burns helium (SSE's zpars(10)) */
const MC_HE_LEAST = mcOfL(giantParams(M_HEF), lHeI(M_HEF));

/** a white dwarf's effective baryon number A in eq. (90) */
function wdA(kind: number): number {
  return kind === HE_WD ? 4 : kind === CO_WD ? 15 : 17;
}

// ---------------------------------------------------------------------------------------------
// A star's timetable (what SSE's STAR collects): its phases' times and landmark luminosities
// ---------------------------------------------------------------------------------------------

export interface Track {
  /** the mass in the formulae: M0, at most 100 M☉ */
  m: number;
  /** a helium star's timetable (kinds 7-9), not a normal star's */
  helium: boolean;
  tMs: number;
  /** the end of the gap: the base of the giant branch (above M_FGB, helium ignition) */
  tBgb: number;
  tHeI: number;
  tHe: number;
  tBagb: number;
  /** the second dredge-up: the end of the early AGB */
  tDu: number;
  lZams: number;
  lTms: number;
  /** luminosity at the end of the gap */
  lEhg: number;
  lHeI: number;
  /** the start of the blue phase: L_ZAHB (LM), L_min,He (IM) */
  lX: number;
  lBagb: number;
  g: GiantParams;
  /** the giant branch's clock (A'_H), the early AGB's (A_He) and the thermally pulsing AGB's (A_H,He); a helium star's in `gb` */
  gb: BranchClock;
  agb: BranchClock;
  tp: BranchClock;
  /** core masses: at the end of the gap, at helium ignition, at the base of the AGB, after the second dredge-up, and at the supernova */
  mcEhg: number;
  mcHeI: number;
  mcBagb: number;
  mcDu: number;
  mcSn: number;
}

/** the third dredge-up's efficiency, eq. (73) */
function dredgeUp(m: number): number {
  return Math.min(0.9, 0.3 + 0.001 * m ** 5);
}

/** a normal star's timetable (kinds 0-6), for M0 = `m0` */
export function track(m0: number): Track {
  const m = Math.min(m0, M_FIT_MOST);
  const tbgb = tBgb(m), tms = tMs(m);
  const g = giantParams(m);
  const lheI = lHeI(m), lbagb = lBagb(m);
  let thei: number, the: number, lehg: number, lx: number, gb: BranchClock;
  if (m <= M_FGB) {
    lehg = lBgb(m);
    gb = branchClock(g, g.A, tbgb, lehg);
    thei = timeOnBranch(g, gb, lheI);
    if (m <= M_HEF) {
      const mc1 = mcOfL(g, lheI);
      lx = lZahb(m, mc1);
      the = tHe(m, mc1);
    } else {
      lx = lMinHeShare(m) * lheI;
      the = tHe(m, 1);
    }
  } else {
    // (no giant branch: helium ignites at the end of the gap, and burning ends at the base of the AGB)
    lehg = lheI;
    gb = { t0: tbgb, tinf1: tbgb, tx: tbgb, tinf2: tbgb, A: g.A };
    thei = tbgb;
    the = tHe(m, 1);
    lx = lheI;
  }
  const tbagb = thei + the;
  const agb = branchClock(g, A_HE, tbagb, lbagb);
  const mcbagb = mcBagb(m);
  // the second dredge-up (eq. 69) for 0.8 ≤ Mc,BAGB < 2.25; without it the early AGB ends when the CO core meets the helium core
  const mcDu = mcbagb >= 0.8 && mcbagb < 2.25 ? 0.44 * mcbagb + 0.448 : mcbagb;
  const lDu = lOfMc(g, mcDu);
  const tDu = timeOnBranch(g, agb, lDu);
  const tp = branchClock(g, A_HHE, tDu, lDu);
  // eq. (75), never below the CO core at the start of the AGB with 5 per cent to spare (as SSE): the AGB has a length
  const mcSn = Math.max(M_CH, 0.773 * mcbagb - 0.35, 1.05 * mcOnBranch(g, agb, tbagb));
  return {
    m, helium: false, tMs: tms, tBgb: tbgb, tHeI: thei, tHe: the, tBagb: tbagb, tDu,
    lZams: lZams(m), lTms: lTms(m), lEhg: lehg, lHeI: lheI, lX: lx, lBagb: lbagb,
    g, gb, agb, tp,
    mcEhg: mcEhg(m), mcHeI: mcHeI(m), mcBagb: mcbagb, mcDu, mcSn,
  };
}

/** a helium star's timetable (kinds 7-9): its main sequence and shell burning (eqs. 77-89) */
export function heTrack(m0: number): Track {
  const m = Math.min(m0, M_FIT_MOST);
  const tms = tHeMS(m), lz = lZHe(m);
  const lt = lz * (1 + 0.45 + Math.max(0, 0.85 - 0.08 * m));
  const g = heGiantParams(m);
  const gb = branchClock(g, A_HE, tms, lt);
  const mcSn = Math.max(M_CH, 0.773 * m - 0.35);
  return {
    m, helium: true, tMs: tms, tBgb: tms, tHeI: tms, tHe: 0, tBagb: tms, tDu: tms,
    lZams: lz, lTms: lt, lEhg: lt, lHeI: lt, lX: lt, lBagb: lt,
    g, gb, agb: gb, tp: gb,
    mcEhg: 0, mcHeI: 0, mcBagb: m, mcDu: 0, mcSn,
  };
}

/** the time a branch's core reaches mass `mc` */
function timeAtCore(g: GiantParams, c: BranchClock, mc: number): number {
  return timeOnBranch(g, c, lOfMc(g, mc));
}

/** eq. (89)'s limit for a helium star of mass mt (SSE's guard for the lightest) */
function heCoreMost(mt: number): number {
  const most = Math.min(mt, 1.45 * mt - 0.31);
  return most > 0 ? most : mt;
}

// ---------------------------------------------------------------------------------------------
// A star at a given age (what SSE's HRDIAG does): its kind, luminosity, radius and core
// ---------------------------------------------------------------------------------------------

export interface Star {
  kind: number;
  /** M0: the mass that sets the clock and the light (reset on the main sequence, in the gap, at the helium flash, for a new helium star or remnant) */
  m0: number;
  /** the mass now */
  mt: number;
  /** the age on this star's clock, Myr (a remnant's from its birth) */
  age: number;
  /** the core mass (a helium star's or a giant's CO core in `mcCo`) */
  mc: number;
  mcCo: number;
  l: number;
  r: number;
}

/** a giant's helium or CO core exhausting the envelope: what it becomes, at zero age */
function stripped(m0: number, mt: number): Star {
  // (above M_HeF a zero-age helium star; below it the degenerate core is a helium white dwarf)
  if (m0 > M_HEF) return { kind: HE_MS, m0: mt, mt, age: 0, mc: 0, mcCo: 0, l: 0, r: 0 };
  return { kind: HE_WD, m0: mt, mt, age: 0, mc: mt, mcCo: 0, l: 0, r: 0 };
}

/** the end of nuclear burning with a CO (or ONe) core `mc`: a white dwarf, a neutron star or black hole, or nothing */
function ending(mc: number, mt: number, light: boolean, wdMass: number): Star {
  if (mc < M_CH) return { kind: light ? CO_WD : ONE_WD, m0: wdMass, mt: wdMass, age: 0, mc: wdMass, mcCo: 0, l: 0, r: 0 };
  // (carbon ignites in the degenerate core and the star blows itself apart: 'type IIa', no remnant)
  if (light) return { kind: NOTHING, m0: 0, mt: 0, age: 0, mc: 0, mcCo: 0, l: 1e-10, r: 1e-10 };
  const left = remnantMass(mc, mt);
  return { kind: left <= M_NS_MOST ? NEUTRON_STAR : BLACK_HOLE, m0: left, mt: left, age: 0, mc: left, mcCo: 0, l: 0, r: 0 };
}

/** radius at helium ignition for M > M_FGB (eq. 50 above max(M_FGB, 12), as SSE: never beyond the AGB's at L_HeI, and that if the blue phase vanishes) */
function rHeIgnition(t: Track, mt: number): number {
  const ry = rAgb(mt, t.lHeI);
  return tauBl(t.m) > 0 ? Math.min(rMinHe(mt), ry) : ry;
}

/** the small-envelope exponents, eqs. (101)-(105) (the radius one with SSE's floor against underflow) */
function lPert(m: number, mu: number): number {
  const b = 0.002 * Math.max(1, 2.5 / m), x = (mu / b) ** 3;
  return ((1 + b ** 3) * x) / (1 + x);
}
function rPert(m: number, mu: number, r: number, rc: number): number {
  if (mu <= 0) return 0;
  const c = 0.006 * Math.max(1, 2.5 / m), x = (mu / c) ** 3;
  const fac = Math.min(0.1 / Math.log(r / rc), -14 / lg(mu));
  return ((1 + c ** 3) * x * mu ** fac) / (1 + x);
}

/** eq. (97): how little envelope a giant has left (below 1, its light and size lean toward the core's) */
function envelopeShare(mt: number, mc: number, l: number): number {
  return ((mt - mc) / mt) * Math.min(5, Math.max(1.2, (l / 7e4) ** -0.5));
}

/**
 * The star `s` (its kind, masses and core as they were) at its age `s.age`: its kind now, luminosity, radius
 * and core, through every change of kind the age brings (a helium flash, a stripped core, a supernova).
 * `t` is the star's timetable if already known for this M0 and kind.
 */
export function place(s: Star, t?: Track): Star {
  let { kind, m0, mt, age, mc } = s;
  let mcCo = 0, l = 0, r = 0;
  let tr = t;

  if (kind <= LATE_AGB) {
    if (!tr || tr.helium || tr.m !== Math.min(m0, M_FIT_MOST)) tr = track(m0);
    const m = tr.m;
    let next: Star | null = null;
    if (age < tr.tBgb) {
      if (age < tr.tMs) {
        ({ l, r } = mainSequence(m, age));
        mc = 0;
        kind = m < M_HOOK - 0.3 ? MS_LOW : MS;
      } else {
        // the gap: the core grows from ρ Mc,EHG (eqs. 25-30), never shrinking when the star loses mass
        const tau = (age - tr.tMs) / (tr.tBgb - tr.tMs);
        mc = Math.max(((1 - tau) * mcTmsShare(m) + tau) * tr.mcEhg, mc);
        if (mc >= mt) next = stripped(m0, mt);
        else {
          kind = GAP;
          l = tr.lTms * (tr.lEhg / tr.lTms) ** tau;
          const rt = rTms(m);
          const re = m <= M_FGB ? rGiant(mt, tr.lEhg) : rHeIgnition(tr, mt);
          r = rt * (re / rt) ** tau;
        }
      }
    } else if (age < tr.tHeI) {
      // the giant branch (eqs. 37-46): a degenerate core follows the core mass-luminosity relation; a heavier one grows linearly
      kind = GIANT;
      const mcL = mcOnBranch(tr.g, tr.gb, age);
      l = lOfMc(tr.g, mcL);
      mc = m <= M_HEF ? mcL : tr.mcEhg + ((tr.mcHeI - tr.mcEhg) * (age - tr.tBgb)) / (tr.tHeI - tr.tBgb);
      r = rGiant(mt, l);
      if (mc >= mt) next = stripped(m0, mt);
    } else if (age < tr.tBagb) {
      if (s.kind === GIANT && m0 <= M_HEF) {
        // the helium flash: M0 is reset to the mass now, and the star starts helium burning on its new clock
        m0 = mt;
        tr = track(m0);
        age = tr.tHeI;
      }
      const m2 = tr.m;
      kind = HE_BURNING;
      const tau = (age - tr.tHeI) / tr.tHe;
      mc = tr.mcHeI + (tr.mcBagb - tr.mcHeI) * tau;
      if (m2 <= M_HEF) {
        // from the zero-age horizontal branch to the base of the AGB (eqs. 52-65 with τx = 0, τy = 1)
        const lx = tr.lX, ly = tr.lBagb;
        const rx = rZahb(mt, mc);
        const mu = Math.max((mt - mc) / (M_HEF - mc), 1e-12);
        const rmHe = rGiant(mt, lx) * R_MIN_SHARE ** mu;
        ({ l, r } = blueLoop(lx, ly, rx, rmHe, rAgb(mt, ly), tau));
      } else if (m2 <= M_FGB) {
        // a red phase down to L_min,He, then the blue loop up to the base of the AGB
        const taux = 1 - tauBl(m2);
        if (tau < taux) {
          l = tr.lX * (tr.lHeI / tr.lX) ** (((taux - tau) / taux) ** 3);
          r = rGiant(mt, l);
        } else {
          const ly = tr.lBagb;
          ({ l, r } = blueLoop(tr.lX, ly, rGiant(mt, tr.lX), rMinHe(mt), rAgb(mt, ly), (tau - taux) / (1 - taux)));
        }
      } else {
        // blue first (from R_HeI at the gap's end), then red, with ξ = 1 since R_x = R_mHe
        const tbl = tauBl(m2);
        l = tr.lHeI * (tr.lBagb / tr.lHeI) ** tau;
        const rmin = rHeIgnition(tr, mt);
        if (tau < tbl) {
          const ry = rAgb(mt, tr.lHeI * (tr.lBagb / tr.lHeI) ** tbl);
          const tauh = ry > rmin ? Math.cbrt(Math.log(ry / rmin)) : 0;
          r = rmin * Math.exp(Math.abs(tauh * (tau / tbl)) ** 3);
        } else r = rAgb(mt, l);
      }
      // the envelope gone: an evolved helium main-sequence star, as far through as the core's burning (eq. 76)
      if (mc >= mt) next = { kind: HE_MS, m0: mt, mt, age: tau * tHeMS(Math.min(mt, M_FIT_MOST)), mc: 0, mcCo: 0, l: 0, r: 0 };
    } else {
      // the AGB (§5.4): the helium core stays put while the CO core catches it up, then they grow together
      let mcMost = tr.mcSn;
      if (age < tr.tDu) {
        kind = EARLY_AGB;
        mcCo = mcOnBranch(tr.g, tr.agb, age);
        mc = tr.mcBagb;
        l = lOfMc(tr.g, mcCo);
        if (mt <= mc) {
          // the envelope gone: a helium giant of the helium core's mass, as far on as its CO core
          const ht = heTrack(mc);
          next = { kind: HE_GIANT, m0: mc, mt: mc, age: Math.max(timeAtCore(ht.g, ht.gb, mcCo), ht.tMs), mc: mcCo, mcCo, l: 0, r: 0 };
        }
      } else {
        kind = LATE_AGB;
        const mcL = mcOnBranch(tr.g, tr.tp, age);
        l = lOfMc(tr.g, mcL);
        // the third dredge-up: the light follows the relation as if the core were not reduced
        mc = tr.mcDu + (1 - dredgeUp(tr.m)) * (mcL - tr.mcDu);
        mcCo = mc;
        mcMost = Math.min(mt, mcMost);
      }
      if (!next) {
        r = rAgb(mt, l);
        if (mcMost - mcCo < 1e-14) next = ending(mcMost, mt, tr.mcBagb < 1.6, mcMost);
      }
    }
    if (next) return place(next);
    return perturbed({ kind, m0, mt, age, mc, mcCo, l, r }, tr);
  }

  if (kind <= HE_GIANT) {
    if (!tr || !tr.helium || tr.m !== Math.min(m0, M_FIT_MOST)) tr = heTrack(m0);
    const m = tr.m;
    if (age < tr.tMs) {
      const tau = age / tr.tMs;
      if (mt < MC_HE_LEAST) return place({ kind: HE_WD, m0: mt, mt, age: 0, mc: mt, mcCo: 0, l: 0, r: 0 });
      // (the helium main sequence: no core, and M0 kept equal to the mass now)
      ({ l, r } = heMS(m, mt, tau));
      return { kind: HE_MS, m0, mt, age, mc: 0, mcCo: 0, l, r };
    }
    mc = mcOnBranch(tr.g, tr.gb, age);
    l = lOfMc(tr.g, mc);
    const r1 = rHeHG(mt, l, tr.lTms), r2 = rHeGB(l);
    kind = r1 >= r2 ? HE_GIANT : HE_GAP;
    r = Math.min(r1, r2);
    const most = Math.min(heCoreMost(mt), tr.mcSn);
    if (most - mc < 1e-14) {
      // a light helium star keeps its unburnt helium layer: its white dwarf is the whole star (SSE)
      return place(ending(most, mt, m < 1.6, m < 1.6 ? Math.max(most, (most + 0.31) / 1.45) : most));
    }
    return perturbed({ kind, m0, mt, age, mc, mcCo: mc, l, r }, tr);
  }

  if (kind <= ONE_WD) {
    if (mt >= M_CH) {
      // grown past the Chandrasekhar mass: an oxygen/neon dwarf collapses to a neutron star (eq. 92's mass), a carbon one explodes
      if (kind === ONE_WD) return place({ kind: NEUTRON_STAR, m0: 0, mt: 1.17 + 0.09 * mt, age: 0, mc: 0, mcCo: 0, l: 0, r: 0 });
      return { kind: NOTHING, m0: 0, mt: 0, age: 0, mc: 0, mcCo: 0, l: 1e-10, r: 1e-10 };
    }
    return { kind, m0: mt, mt, age, mc: mt, mcCo: 0, l: lWd(mt, age, wdA(kind)), r: rWd(mt) };
  }
  if (kind === NEUTRON_STAR && mt <= M_NS_MOST) {
    // eq. (93), and the radius of 10 km
    return { kind, m0: mt, mt, age, mc: mt, mcCo: 0, l: (0.02 * mt ** (2 / 3)) / Math.max(age, 0.1) ** 2, r: R_NS };
  }
  if (kind <= BLACK_HOLE) {
    // eqs. (94) and (96)
    return { kind: BLACK_HOLE, m0: mt, mt, age: kind === BLACK_HOLE ? age : 0, mc: mt, mcCo: 0, l: 1e-10, r: 4.24e-6 * mt };
  }
  return { kind: NOTHING, m0: 0, mt: 0, age, mc: 0, mcCo: 0, l: 1e-10, r: 1e-10 };
}

/**
 * Core helium burning's blue loop, eqs. (61), (62), (64) and (65), from (L_x, R_x) at u = 0 to (L_y, R_y) at u = 1,
 * down to R_min = min(R_mHe, R_x) between (ξ taken with R_mHe itself, as the paper notes).
 */
function blueLoop(lx: number, ly: number, rx: number, rmHe: number, ry: number, u: number): { l: number; r: number } {
  const xi = Math.min(2.5, Math.max(0.4, rmHe / rx));
  const rmin = Math.min(rmHe, rx);
  const taul = rmin < rx ? Math.cbrt(Math.log(rx / rmin)) : 0;
  const tauh = ry > rmin ? Math.cbrt(Math.log(ry / rmin)) : 0;
  const rho = taul * (u - 1) + tauh * u;
  return { l: lx * (ly / lx) ** (u ** xi), r: rmin * Math.exp(Math.abs(rho) ** 3) };
}

/**
 * §6.3: a giant with little envelope left leans toward the remnant it would be without it (L_c, R_c), eqs. (97)-(105).
 * (§6.3 pairs a gap or giant-branch star's remnant with the heavier and lighter masses the other way round from §6 and
 * SSE; here as §6 and SSE: a helium star above M_HeF, a helium white dwarf below.)
 */
function perturbed(s: Star, t: Track): Star {
  const { kind, mt, mc } = s;
  if (kind < GAP || kind === HE_MS || kind > HE_GIANT) return s;
  let mu: number;
  if (kind >= HE_GAP) {
    const most = heCoreMost(mt);
    mu = (5 * (most - mc)) / most;
  } else mu = envelopeShare(mt, mc, s.l);
  if (mu >= 1) return s;
  let lc: number, rc: number;
  if (kind <= GIANT) {
    if (t.m > M_HEF) { lc = lZHe(mc); rc = rZHe(mc); }
    else { lc = lWd(mc, 0, 4); rc = rWd(mc); }
  } else if (kind === HE_BURNING) {
    ({ l: lc, r: rc } = heMS(mc, mc, (s.age - t.tHeI) / t.tHe));
  } else if (kind === EARLY_AGB) {
    // a helium giant of the helium core's mass with this CO core (at least as bright as its main sequence's end)
    const ht = heTrack(mc);
    lc = Math.max(lOfMc(ht.g, s.mcCo), ht.lTms);
    rc = Math.min(rHeHG(mc, lc, ht.lTms), rHeGB(lc));
  } else {
    lc = lWd(mc, 0, 15);
    rc = rWd(mc);
  }
  const l = lc * (s.l / lc) ** lPert(mt, mu);
  const r = s.r <= rc ? rc : rc * (s.r / rc) ** rPert(mt, mu, s.r, rc);
  return { ...s, l, r };
}

// ---------------------------------------------------------------------------------------------
// Winds (§7.1)
// ---------------------------------------------------------------------------------------------

/**
 * The star's wind, M☉ per year: the strongest of Kudritzki & Reimers (η = 0.5, from the giant branch on),
 * Vassiliadis & Wood (on the AGB), Nieuwenhuijzen & de Jager (above 4000 L☉, turned on over 500 L☉ as SSE does
 * rather than at once; (Z/Z☉)^½ = 1) and the Wolf-Rayet-like one (little envelope left), plus the LBV-like one
 * beyond the Humphreys-Davidson limit (after the main sequence, and from nothing at the limit, as SSE has it). A
 * naked helium star: Reimers or the Wolf-Rayet-like one.
 */
export function wind(s: Star): number {
  const { kind, l, r, mt, mc } = s;
  if (kind >= HE_WD || mt <= 0) return 0;
  const reimers = kind >= GIANT ? (0.5 * 4e-13 * r * l) / mt : 0;
  if (kind >= HE_MS) return Math.max(reimers, 1e-13 * l ** 1.5);
  let rate = l > 4000 ? 9.6e-15 * Math.min(1, (l - 4000) / 500) * r ** 0.81 * l ** 1.24 * mt ** 0.16 : 0;
  rate = Math.max(rate, reimers);
  if (kind === EARLY_AGB || kind === LATE_AGB) {
    const p0 = 10 ** Math.min(3.3, -2.07 - 0.9 * lg(mt) + 1.94 * lg(r));
    rate = Math.max(rate, Math.min(10 ** (-11.4 + 0.0125 * (p0 - 100 * Math.max(mt - 2.5, 0))), 1.36e-9 * l));
  }
  if (kind >= GAP) {
    const mu = envelopeShare(mt, mc, l);
    if (mu < 1) rate = Math.max(rate, 1e-13 * l ** 1.5 * (1 - mu));
    const x = 1e-5 * r * Math.sqrt(l);
    if (l > 6e5 && x > 1) rate += 0.1 * (x - 1) ** 3 * (l / 6e5 - 1);
  }
  return rate;
}

// ---------------------------------------------------------------------------------------------
// A life, step by step (as SSE's EVOLV1 and DELTAT)
// ---------------------------------------------------------------------------------------------

/** the right timetable for the star now (the one given, if it still fits) */
function trackFor(s: Star, t: Track): Track {
  if (s.kind >= HE_WD) return t;
  const helium = s.kind >= HE_MS;
  if (t.helium === helium && t.m === Math.min(s.m0, M_FIT_MOST)) return t;
  return helium ? heTrack(s.m0) : track(s.m0);
}

/** when the late AGB's or a helium giant's core reaches min(M, Mc,SN), the mass now held (third dredge-up allowed for) */
function coreEnd(s: Star, t: Track): number {
  if (t.helium) return Math.max(timeAtCore(t.g, t.gb, Math.min(heCoreMost(s.mt), t.mcSn)), t.tMs);
  const lam = dredgeUp(t.m);
  return Math.max(timeAtCore(t.g, t.tp, (Math.min(s.mt, t.mcSn) - lam * t.mcDu) / (1 - lam)), t.tDu);
}

/** a step's natural length, and the time left in the phase (SSE's DELTAT, with its shares 0.05, 0.01 and 0.02) */
function stepFor(s: Star, t: Track, last: number): { dt: number; left: number } {
  const age = s.age;
  const toward = (c: BranchClock) => (age < c.tx ? c.tinf1 : c.tinf2) - age;
  switch (s.kind) {
    case MS_LOW:
    case MS:
    case HE_MS:
      return { dt: 0.05 * t.tMs, left: t.tMs - age };
    case GAP:
      return { dt: 0.05 * (t.tBgb - t.tMs), left: t.tBgb - age };
    case GIANT:
      return { dt: 0.01 * toward(t.gb), left: t.tHeI - age };
    case HE_BURNING:
      return { dt: 0.01 * t.tHe, left: t.tBagb - age };
    case EARLY_AGB: {
      const sn = t.mcSn <= t.mcDu ? timeAtCore(t.g, t.agb, t.mcSn) : Infinity;
      return { dt: 0.02 * toward(t.agb), left: Math.min(t.tDu, sn) - age };
    }
    case LATE_AGB:
      return { dt: Math.min(0.02 * toward(t.tp), 0.005), left: coreEnd(s, t) - age };
    case HE_GAP:
    case HE_GIANT:
      return { dt: 0.01 * toward(t.gb), left: coreEnd(s, t) - age };
    default: {
      const dt = Math.min(Math.max(0.1, last * 10), 500);
      return { dt, left: dt };
    }
  }
}

/**
 * The next step: its natural length, landing just past the phase's end if that comes first (a hair past, so that
 * rounding cannot leave the star short of its change), with the radius changing by at most 10 per cent.
 */
function nextStep(s: Star, t: Track, last: number): number {
  const { dt: natural, left } = stepFor(s, t, last);
  if (s.kind >= HE_WD) return natural;
  const radiusAt = (d: number) => place({ ...s, age: s.age + d }, t).r;
  let dt = natural;
  if (left <= natural) {
    const end = Math.max(left, 0);
    const r1 = radiusAt(end * (1 - 1e-9)), dr = Math.abs(r1 - s.r);
    if (dr <= 0.1 * s.r) return end + 1e-9 * Math.max(s.age, 1);
    dt = (0.09 * Math.max(r1, s.r) * end) / dr;
  }
  for (let i = 0; i < 20; i++) {
    const r1 = radiusAt(dt), dr = Math.abs(r1 - s.r);
    if (dr <= 0.1 * s.r) break;
    dt = (0.09 * Math.max(r1, s.r) * dt) / dr;
  }
  return Math.max(dt, 1e-7 * s.age, 1e-9);
}

/** a moment of a life: time since the zero-age main sequence (Myr), the star's kind, mass, core, luminosity and radius */
export interface LifePoint {
  t: number;
  kind: number;
  mt: number;
  mc: number;
  l: number;
  r: number;
}

/** a newborn star of mass m on the zero-age main sequence */
export function zams(m: number): Star {
  return place({ kind: MS, m0: m, mt: m, age: 0, mc: 0, mcCo: 0, l: 0, r: 0 });
}

/**
 * A star's life from the zero-age main sequence, for `tEnd` Myr (or until nothing is left): its winds taken
 * from it as it goes (at most 1 per cent of its mass, and never more than its envelope, in a step), and a star
 * on the main sequence or in the gap re-aged as it loses mass (§7.1).
 */
export function lifeOf(m: number, tEnd = 20000): LifePoint[] {
  let s = zams(m);
  let tr = trackFor(s, track(m));
  let t = 0;
  const out: LifePoint[] = [{ t, kind: s.kind, mt: s.mt, mc: s.mc, l: s.l, r: s.r }];
  let dt = nextStep(s, tr, 0);
  while (t < tEnd && s.kind !== NOTHING && out.length < 100000) {
    dt = Math.min(dt, tEnd - t);
    let dm = wind(s) * dt * 1e6;
    if (s.kind < HE_WD && dm > s.mt - s.mc) {
      dt *= (s.mt - s.mc) / dm;
      dm = s.mt - s.mc;
    }
    if (dm > 0.01 * s.mt) {
      dt *= (0.01 * s.mt) / dm;
      dm = 0.01 * s.mt;
    }
    let { m0, age } = s;
    const mt = s.mt - dm;
    if (dm > 0 && (s.kind <= GAP || s.kind === HE_MS)) {
      const now = s.kind === HE_MS ? heTrack(mt) : track(mt);
      if (s.kind !== GAP) {
        age = (age * now.tMs) / tr.tMs;
        m0 = mt;
        tr = now;
      } else if (now.mcEhg >= s.mc && m0 <= M_FGB) {
        // (the core depends on M0: it is not reduced below the mass whose core is already this big; nor for a star above M_FGB)
        age = now.tMs + ((now.tBgb - now.tMs) * (age - tr.tMs)) / (tr.tBgb - tr.tMs);
        m0 = mt;
        tr = now;
      }
    }
    t += dt;
    s = place({ ...s, m0, mt, age: age + dt }, tr);
    tr = trackFor(s, tr);
    out.push({ t, kind: s.kind, mt: s.mt, mc: s.mc, l: s.l, r: s.r });
    dt = nextStep(s, tr, dt);
  }
  return out;
}

/** effective temperature, K, from L and R (T☉ = 5772 K, the IAU's nominal value) */
export function teff(l: number, r: number): number {
  return 5772 * (l / (r * r)) ** 0.25;
}
