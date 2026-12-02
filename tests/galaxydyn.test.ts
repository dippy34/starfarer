import { describe, expect, it } from 'vitest';
import {
  c200Of, type Centre, concentration, freemanV2, G, haloOfStars, hernquistOf, hernquistSigma2, hernquistSigma2Closed, KMS, Merging,
  nfwF, centreStep, stellarMassOf, StarPull, stepCentres, type Vec,
} from '../src/sim/GalaxyDynamics';

const km = (v: number) => v / KMS;

describe('halos as van der Marel et al. (2012) make them', () => {
  it("Paper II's worked example: a halo of concentration 10", () => {
    // (their appendix A: c_vir = 10 gives c200 = 7.4, M200/M_vir = 0.84, a200/rs = 2.01, M_H/M_vir = 1.36)
    const c200 = c200Of(10);
    expect(c200).toBeCloseTo(7.4, 1);
    expect(nfwF(c200) / nfwF(10)).toBeCloseTo(0.84, 2);
    const h = hernquistOf(1e12, 10);
    expect(h.a / h.rs).toBeCloseTo(2.01, 2);
    // (1.354: what their own c200 = 7.4 and a/rs = 2.01 give, (a/rs)² / 2f(c_vir); they print 1.36)
    expect(Math.abs(h.mass / 1e12 - 1.36)).toBeLessThan(0.01);
  });

  it("Paper III's canonical galaxies: Klypin's concentrations and the Hernquist scale lengths they quote", () => {
    // (their table 2: c_vir 9.56 for 1.5e12, 11.37 for 0.15e12; section III.1: a = 62.5 kpc and 24.9 kpc)
    expect(concentration(1.5e12)).toBeCloseTo(9.56, 2);
    expect(concentration(0.15e12)).toBeCloseTo(11.37, 2);
    expect(hernquistOf(1.5e12, 9.56).a).toBeCloseTo(62.5, 0);
    expect(hernquistOf(0.15e12, 11.37).a).toBeCloseTo(24.9, 0);
  });

  it("Moster et al. (2013): a halo's stars, and the halo found again from them", () => {
    for (const m of [1e8, 1e9, 3e10, 1e11, 5e11]) {
      const h = haloOfStars(m);
      expect(stellarMassOf(h.m200) / m).toBeCloseTo(1, 6);
      expect(h.mVir).toBeGreaterThan(h.m200);
    }
    // (the most efficient halos, ~1e12 M☉, hold a few per cent of their mass in stars)
    expect(stellarMassOf(1e12) / 1e12).toBeGreaterThan(0.02);
    expect(stellarMassOf(1e12) / 1e12).toBeLessThan(0.05);
  });

  it("the velocity dispersion from the Jeans equation is Hernquist's own closed form (eq. 10)", () => {
    const h = { mass: 2e12, a: 60 };
    for (const r of [0.6, 6, 30, 60, 200, 600, 3000]) {
      expect(hernquistSigma2(h, r) / hernquistSigma2Closed(h, r)).toBeCloseTo(1, 4);
    }
  });
});

describe("an exponential disc's rotation (Freeman 1970)", () => {
  it('peaks at 2.2 scale lengths, and far out goes as all its mass at the centre', () => {
    const m = 5e10, rd = 3;
    let best = 0, at = 0;
    for (let R = 0.5; R < 20; R += 0.05) {
      const v2 = freemanV2(m, rd, R);
      if (v2 > best) { best = v2; at = R; }
    }
    expect(at / rd).toBeCloseTo(2.15, 1);
    expect(freemanV2(m, rd, 40 * rd) / ((G * m) / (40 * rd))).toBeCloseTo(1, 2);
  });

  it("with Paper III's disc and bulge masses (table 1, 2) the galaxies turn as fast as they chose them to: the Milky Way 239 km/s at the Sun, M31 at most 250, M33 at most 120", () => {
    const galaxy = (mVir: number, c: number, disc: number, rd: number, bulge: number, rb: number) => {
      const halo = hernquistOf(mVir - disc - bulge, c);
      // (an R^1/4 bulge of effective radius R_b as a Hernquist sphere of the same half light: a = R_b / 1.8153)
      return new StarPull({ halo, bulge: { mass: bulge, a: rb / 1.8153 }, disc: { mass: disc, rd } });
    };
    const mw = galaxy(1.5e12, 9.56, 0.75e11, 3.0, 1.0e10, 0.6);
    const m31 = galaxy(1.5e12, 9.56, 1.2e11, 5.0, 1.9e10, 1.0);
    const m33 = galaxy(0.15e12, 11.37, 0.09e11, 1.3, 0, 0);
    expect(km(mw.vc(8.29)) / 239).toBeCloseTo(1, 1);
    const peak = (p: StarPull) => Math.max(...Array.from({ length: 300 }, (_, k) => p.vc(0.2 + k * 0.1)));
    expect(km(peak(m31)) / 250).toBeCloseTo(1, 1);
    expect(km(peak(m33)) / 120).toBeCloseTo(1, 1);
  });
});

/**
 * Paper III's canonical model (table 2, sections III.1 and II.2): the Milky Way at rest at the centre of the
 * Galactocentric frame, M31 and M33 where Paper II puts them, with the canonical velocities.
 */
function canonical(): Centre[] {
  return [
    { halo: hernquistOf(1.5e12, 9.56), pos: [0, 0, 0], vel: [0, 0, 0], on: true },
    { halo: hernquistOf(1.5e12, 9.56), pos: [-378.9, 612.7, -283.1], vel: [72.6, -69.7, 50.9].map((v) => v * KMS) as Vec, on: true },
    { halo: hernquistOf(0.15e12, 11.37), pos: [-476.1, 491.1, -412.9], vel: [43.1, 101.3, 138.8].map((v) => v * KMS) as Vec, on: true },
  ];
}

const dist = (a: Centre, b: Centre) => Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]);

describe("the Milky Way, M31 and M33 as van der Marel et al. (2012) foresee them", () => {
  it('M31 comes by first 3.97 Gyr from now, 35 kpc off; swings out to 172 kpc; and they merge 6.29 Gyr from now (their canonical N-body run)', () => {
    const cs = canonical();
    let t = 0;
    const mw31: { t: number; r: number }[] = [], m3331: { t: number; r: number }[] = [];
    const merging = new Merging();
    while (t < 10) {
      const dt = centreStep(cs);
      stepCentres(cs, dt);
      t += dt;
      mw31.push({ t, r: dist(cs[0], cs[1]) });
      m3331.push({ t, r: dist(cs[2], cs[1]) });
      merging.see(t, dist(cs[0], cs[1]));
    }
    const turns = (s: { t: number; r: number }[], kind: 'min' | 'max') => s.filter((p, i) => i > 0 && i < s.length - 1 && (kind === 'min' ? p.r < s[i - 1].r && p.r <= s[i + 1].r : p.r > s[i - 1].r && p.r >= s[i + 1].r));
    const peri = turns(mw31, 'min')[0], apo = turns(mw31, 'max')[0];
    // (their semi-analytic orbits follow the N-body ones "adequately": these are its tolerances here)
    expect(Math.abs(peri.t - 3.97)).toBeLessThan(0.3);
    expect(Math.abs(peri.r - 35.0)).toBeLessThan(12);
    expect(Math.abs(apo.t - 4.79)).toBeLessThan(0.45);
    expect(Math.abs(apo.r - 171.9)).toBeLessThan(45);
    expect(merging.merged).toBe(true);
    expect(Math.abs(merging.lastApart - 6.29)).toBeLessThan(0.8);
    // (M33 about M31: first pericentre 0.92 Gyr from now, 79.6 kpc)
    const p33 = turns(m3331, 'min')[0];
    expect(Math.abs(p33.t - 0.92)).toBeLessThan(0.25);
    expect(Math.abs(p33.r - 79.6)).toBeLessThan(25);
    console.log('MW-M31 pericentre', peri, 'apocentre', apo, 'merged', merging.lastApart, 'M33-M31 pericentre', p33);
  });
});

describe('the way the galaxies turn', () => {
  it("Paper III's spin angles to the orbit (table 2): the Milky Way 32.6°, M31 76.2°", async () => {
    const { Vector3 } = await import('three');
    const { discFrame } = await import('../src/universe/Galaxies');
    const { GALAXY } = await import('../src/universe/Galaxy');
    const { raDecToVector } = await import('../src/core/frames');
    const { spinOf } = await import('../src/sim/GalaxyDynamics');
    const r: Vec = [-378.9, 612.7, -283.1], v: Vec = [72.6, -69.7, 50.9];
    const L = new Vector3(r[1] * v[2] - r[2] * v[1], r[2] * v[0] - r[0] * v[2], r[0] * v[1] - r[1] * v[0]).normalize();
    const angle = (s: InstanceType<typeof Vector3>) => (Math.acos(s.dot(L)) * 180) / Math.PI;
    // (the Milky Way turns towards +Y at the Sun, which is at -X: its spin is -Z)
    expect(angle(new Vector3(0, 0, -1))).toBeCloseTo(32.6, 0);
    // (M31, table 1: inclined 77.5°, line of nodes at 37.5°, its north-west side nearer, its south-west side coming towards us)
    const ra = 10.684708333333333, dec = 41.26875;
    const f = discFrame(ra, dec, 37.5, -77.5);
    const los = raDecToVector(ra, dec);
    const s = spinOf({ major: f.major.toArray() as Vec, normal: f.normal.toArray() as Vec }, 37.5, 225, los.toArray() as Vec);
    const sg = new Vector3(...s).applyMatrix3(GALAXY.toGalM).normalize();
    expect(Math.abs(angle(sg) - 76.2)).toBeLessThan(2);
  });
});

describe('a galaxy of stars alone', () => {
  it('keeps its shape: the Milky Way of Paper III, its disc and bulge stars settled in its pull, a billion years on', async () => {
    const { rng, sampleDisc, sampleHernquist, settle, SpheroidSigma, stepStars } = await import('../src/sim/GalaxyDynamics');
    const mass = { halo: hernquistOf(1.5e12 - 0.75e11 - 1e10, 9.56), bulge: { mass: 1e10, a: 0.6 / 1.8153 }, disc: { mass: 0.75e11, rd: 3 } };
    const pull = new StarPull(mass);
    const sigma = new SpheroidSigma(mass.bulge, pull);
    const nd = 3000, nb = 600, n = nd + nb;
    const pos = new Float64Array(3 * n), vel = new Float64Array(3 * n), kind = new Uint8Array(n);
    const r = rng(7);
    sampleDisc(nd, 3, 0.3, { major: [1, 0, 0], minor: [0, 1, 0], normal: [0, 0, 1] }, r, pos);
    sampleHernquist(nb, mass.bulge.a, r, pos, nd, 20);
    kind.fill(1, nd);
    settle(pull, sigma, [0, 0, -1], pos, kind, vel, 11);
    const radii = (from: number, to: number) => Array.from({ length: to - from }, (_, k) => Math.hypot(pos[3 * (from + k)], pos[3 * (from + k) + 1], pos[3 * (from + k) + 2])).sort((a, b) => a - b);
    const half = (from: number, to: number) => radii(from, to)[Math.floor((to - from) / 2)];
    const thick = () => Math.sqrt(Array.from({ length: nd }, (_, k) => pos[3 * k + 2] ** 2).reduce((a, b) => a + b) / nd);
    const disc0 = half(0, nd), bulge0 = half(nd, n), z0 = thick();
    const c: Vec[] = [[0, 0, 0]];
    for (let k = 0; k < 1000; k++) stepStars(pos, vel, 0, n, [pull], c, c, 0.001);
    expect(half(0, nd) / disc0).toBeCloseTo(1, 1);
    expect(half(nd, n) / bulge0).toBeCloseTo(1, 1);
    expect(thick()).toBeLessThan(2 * z0);
  });
});
