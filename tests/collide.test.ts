import { describe, expect, it } from 'vitest';
import { BETA, collisionOutcome, interactingShare, largestShare, N_SLR, qStarRD, SUPER } from '../src/sim/Collide';
import { G } from '../src/sim/physics';

const M_EARTH = 5.972e24, R_EARTH = 6.371e6;
const M_MARS = 6.417e23, R_MARS = 3.39e6;
const earth = { m: M_EARTH, r: R_EARTH }, mars = { m: M_MARS, r: R_MARS };

/** the speed (m/s) at which two bodies meet with Q_R = k Q'*_RD head on (b = 0: all of the projectile interacts) */
function speedAt(a: { m: number }, c: { m: number }, k: number): number {
  const mTot = a.m + c.m, mu = (a.m * c.m) / mTot, gamma = Math.min(a.m, c.m) / Math.max(a.m, c.m);
  return Math.sqrt((2 * k * qStarRD(mTot, gamma) * mTot) / mu);
}

describe('collisions (Leinhardt & Stewart 2012)', () => {
  it('the catastrophic disruption criterion of equal masses is c* (4/5) π ρ₁ G R_C1², and the mass ratio enters as ¼(γ+1)²/γ', () => {
    const m = 2 * M_EARTH, rC1 = Math.cbrt((3 * m) / (4 * Math.PI * 1000));
    expect(qStarRD(m, 1)).toBeCloseTo(1.9 * 0.8 * Math.PI * 1000 * G * rC1 * rC1, -2);
    // (γ and 1/γ are the same pair the other way round)
    expect(qStarRD(m, 0.25) / qStarRD(m, 4)).toBeCloseTo(1, 12);
    // (an unequal pair needs more energy per kilogram to be disrupted)
    expect(qStarRD(m, 0.1)).toBeGreaterThan(qStarRD(m, 1));
  });

  it('the universal law gives half the mass at Q*_RD and a tenth at 1.8 of it, where the super-catastrophic law takes over without a jump', () => {
    expect(largestShare(1)).toBeCloseTo(0.5, 12);
    expect(largestShare(SUPER - 1e-9)).toBeCloseTo(0.1, 6);
    expect(largestShare(SUPER)).toBeCloseTo(0.1, 12);
    expect(largestShare(2 * SUPER)).toBeCloseTo(0.1 * Math.pow(2, -1.5), 12);
    expect(largestShare(0)).toBe(1);
  });

  it('the share of a projectile that strikes: all of it head on, none at a graze, a spherical cap between', () => {
    expect(interactingShare(R_EARTH, R_MARS, 0)).toBe(1);
    expect(interactingShare(R_EARTH, R_MARS, 1)).toBe(0);
    const half = interactingShare(R_EARTH, R_MARS, 1 - R_MARS / (R_EARTH + R_MARS));
    // (l = r: half of the projectile's sphere along its path)
    expect(half).toBeCloseTo(0.5, 12);
  });

  it('two worlds meeting slower than their mutual escape velocity become one', () => {
    const o = collisionOutcome(earth, mars, 9_000, 0.2);
    expect(o.vEsc).toBeGreaterThan(9_000);
    expect(o.regime).toBe('merge');
    expect(o.mLr).toBe(M_EARTH + M_MARS);
    expect(o.mDebris).toBe(0);
  });

  it('equal masses head on at Q_R = Q*_RD: half of them is left in one piece, two second largest pieces and a cloud, all the mass accounted for', () => {
    const o = collisionOutcome(earth, earth, speedAt(earth, earth, 1), 0);
    expect(o.q).toBeCloseTo(1, 9);
    expect(o.regime).toBe('disruption');
    expect(o.mLr / o.mTot).toBeCloseTo(0.5, 9);
    expect(o.nSlr).toBe(N_SLR);
    expect(o.mSlr / o.mTot).toBeCloseTo(((3 - BETA) * 0.5) / (N_SLR * BETA), 12);
    expect(o.mLr + o.nSlr * o.mSlr + o.mDebris).toBeCloseTo(o.mTot, -12);
  });

  it('faster is worse: the largest remnant gets smaller as the speed grows, and past 1.8 Q*_RD the pair is shattered', () => {
    let last = Infinity;
    for (const k of [0.2, 0.6, 1, 1.5, 2, 4, 10]) {
      const o = collisionOutcome(earth, earth, speedAt(earth, earth, k), 0);
      expect(o.mLr).toBeLessThan(last);
      last = o.mLr;
      if (k >= SUPER) expect(o.regime).toBe('super');
      expect(o.mLr + o.nSlr * o.mSlr + o.mDebris).toBeCloseTo(o.mTot, -12);
    }
  });

  it('a Mars-sized world striking the Earth a little faster than escape, not grazing: partial accretion, the Earth heavier, a few per cent thrown off', () => {
    const o = collisionOutcome(earth, mars, 12_500, 0.4);
    expect(o.bCrit).toBeCloseTo(R_EARTH / (R_EARTH + R_MARS), 12);
    expect(o.regime).toBe('partial');
    expect(o.mLr).toBeGreaterThan(M_EARTH);
    const off = (o.mTot - o.mLr) / o.mTot;
    expect(off).toBeGreaterThan(0);
    expect(off).toBeLessThan(0.1);
    expect(o.mLr + o.nSlr * o.mSlr + o.mDebris).toBeCloseTo(o.mTot, -12);
  });

  it('a grazing hit: the target flies on whole, the projectile with no more than it had, the difference a cloud', () => {
    const o = collisionOutcome(mars, earth, 14_000, 0.9);
    expect(o.regime).toBe('hit-and-run');
    expect(o.mLr).toBe(M_EARTH);
    expect(o.nSlr).toBe(1);
    expect(o.mSlr).toBeLessThanOrEqual(M_MARS);
    expect(o.mSlr).toBeGreaterThan(0);
    expect(o.mLr + o.mSlr + o.mDebris).toBeCloseTo(o.mTot, -12);
    // (faster grazes take more off the projectile)
    const faster = collisionOutcome(earth, mars, 40_000, 0.9);
    if (faster.regime === 'hit-and-run') expect(faster.mSlr).toBeLessThanOrEqual(o.mSlr);
  });
});
