import { describe, expect, it } from 'vitest';
import {
  BLACK_HOLE, CO_WD, EARLY_AGB, GAP, GIANT, HE_BURNING, HE_GAP, HE_GIANT, HE_MS, HE_WD, M_CH, M_FGB, M_HEF, MS, MS_LOW,
  NEUTRON_STAR, ONE_WD, R_NS, giantParams, heTrack, lZams, lifeOf, mainSequence, mcBagb, mcHeI, place, rWd, rZams,
  remnantMass, teff, track, type LifePoint, type Star,
} from '../src/sim/StarLife';

const star = (kind: number, m0: number, mt: number, age: number, mc = 0): Star => ({ kind, m0, mt, age, mc, mcCo: 0, l: 0, r: 0 });
const ends = (life: LifePoint[]) => life[life.length - 1];
/** the mass at which f (increasing) reaches y, by halving */
const solve = (f: (m: number) => number, y: number, lo: number, hi: number) => {
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (f(mid) < y) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
};

describe("a star's life: the published formulae (Hurley, Pols & Tout 2000; Tout et al. 1996) at Z = 0.02", () => {
  it('starts on the zero-age main sequence of Tout et al. (1996): the young Sun 0.698 L☉ and 0.888 R☉, as their eqs. 1 and 2 give by hand', () => {
    expect(lZams(1)).toBeCloseTo(8.92467 / 12.79125, 4);
    expect(rZams(1)).toBeCloseTo(19.48909 / 21.94101, 4);
    // (heavier stars brighter and bigger, all along)
    for (let m = 0.1; m < 100; m *= 1.1) {
      expect(lZams(m * 1.1)).toBeGreaterThan(lZams(m));
      expect(rZams(m * 1.1)).toBeGreaterThan(rZams(m));
    }
  });

  it("the Sun now (4.57 billion years): within 5 per cent of its real light and size, as close as the fits claim to their models", () => {
    const sun = mainSequence(1, 4570);
    expect(Math.abs(sun.l - 1)).toBeLessThan(0.05);
    expect(Math.abs(sun.r - 1)).toBeLessThan(0.05);
    expect(teff(1, 1)).toBe(5772);
  });

  it("the giant branch as long as the paper's Table 1 says: (t_HeI − t_BGB)/t_BGB 6.4e-2, 2.0e-2 and 2.4e-3 at 1, 2 and 5 M☉, with log A'_H −4.8, −4.1, −3.4", () => {
    const share = (m: number) => { const t = track(m); return (t.tHeI - t.tBgb) / t.tBgb; };
    expect(Number(share(1).toPrecision(2))).toBe(6.4e-2);
    expect(Number(share(2).toPrecision(2))).toBe(2.0e-2);
    expect(Number(share(5).toPrecision(2))).toBe(2.4e-3);
    expect(Math.log10(giantParams(1).A)).toBeCloseTo(-4.8, 10);
    expect(Math.log10(giantParams(2).A)).toBeCloseTo(-4.1, 10);
    expect(Math.log10(giantParams(5).A)).toBeCloseTo(-3.4, 10);
    // (t_BGB of order 10^4, 10^3 and 10^2 Myr)
    expect(Math.round(Math.log10(track(1).tBgb))).toBe(4);
    expect(Math.round(Math.log10(track(2).tBgb))).toBe(3);
    expect(Math.round(Math.log10(track(5).tBgb))).toBe(2);
  });

  it('a Sun-like star flashes into helium burning with a core of 0.48 M☉, its age set anew on the clock of the mass it has kept', () => {
    expect(mcHeI(1)).toBeCloseTo(0.477, 3);
    const tip = place(star(GIANT, 1, 0.8, track(1).tHeI * (1 - 1e-9), 0.47));
    expect(tip.kind).toBe(GIANT);
    const flashed = place({ ...tip, age: track(1).tHeI });
    expect(flashed.kind).toBe(HE_BURNING);
    expect(flashed.m0).toBe(0.8);
    expect(flashed.age).toBe(track(0.8).tHeI);
    // (from the tip of the giant branch, near 175 R☉, to the horizontal branch, about ten times smaller)
    expect(tip.r).toBeGreaterThan(150);
    expect(flashed.r).toBeLessThan(tip.r / 8);
  });

  it('flows on without a jump from each phase to the next (the formulae are made to join), but for the helium flash, and where the small-envelope rule starts', () => {
    // (eqs. 97-105 lean a star with little envelope toward its core from the gap on, not on the main sequence: a heavy star whose
    // core is already a big share of it when the gap starts, μ < 1 there, shrinks by up to 5 per cent at the join; as SSE)
    const envelopeShare = (s: Star) => ((s.mt - s.mc) / s.mt) * Math.min(5, Math.max(1.2, (s.l / 7e4) ** -0.5));
    const joins: [string, number, number][] = [];
    for (const m of [0.8, 1, 1.5, 2.2, 3, 5, 8, 12, 16, 25, 40, 70]) {
      const t = track(m);
      const across = (kind: number, at: number, mc = 0): [Star, Star] => {
        const before = place(star(kind, m, m, at * (1 - 1e-10), mc));
        return [before, place({ ...before, age: at * (1 + 1e-10) })];
      };
      const pairs: [Star, Star][] = [across(MS, t.tMs)];
      const gap = place(star(GAP, m, m, t.tBgb * (1 - 1e-10)));
      pairs.push([gap, place({ ...gap, age: t.tBgb * (1 + 1e-10) })]);
      if (m > M_HEF && m <= M_FGB) {
        const giant = place(star(GIANT, m, m, t.tHeI * (1 - 1e-10), gap.mc));
        pairs.push([giant, place({ ...giant, age: t.tHeI * (1 + 1e-10) })]);
      }
      const burning = place(star(HE_BURNING, m, m, t.tBagb * (1 - 1e-10), t.mcHeI));
      pairs.push([burning, place({ ...burning, age: t.tBagb * (1 + 1e-10) })]);
      if (t.mcSn > t.mcDu) {
        const early = place(star(EARLY_AGB, m, m, t.tDu * (1 - 1e-10), t.mcBagb));
        pairs.push([early, place({ ...early, age: t.tDu * (1 + 1e-10) })]);
      }
      for (const [a, b] of pairs) {
        expect(b.kind).not.toBe(a.kind);
        const leaning = a.kind <= MS && envelopeShare(b) < 1;
        joins.push([`${m} M☉ ${a.kind}→${b.kind}`, Math.max(Math.abs(Math.log(b.l / a.l)), Math.abs(Math.log(b.r / a.r))), leaning ? 0.05 : 1e-5]);
      }
    }
    for (const [what, jump, most] of joins) expect(jump, what).toBeLessThan(most);
    // (12 masses through three joins each; five of them have a giant branch to leave (M_HeF to M_FGB), seven reach the late AGB)
    expect(joins.length).toBe(12 * 3 + 5 + 7);
    expect(joins.filter(([, , most]) => most > 1e-5).length).toBeLessThan(5);
  });

  it("M_up and M_ec where the core at the base of the AGB is 1.6 and 2.25 M☉ (eq. 66): 6.31 and 8.20 M☉; below M_up a carbon/oxygen white dwarf, above it oxygen/neon; the lightest neutron star's from between the two, as the paper says", () => {
    const up = solve(mcBagb, 1.6, 1, 20), ec = solve(mcBagb, 2.25, 1, 20);
    expect(up).toBeCloseTo(6.307, 3);
    expect(ec).toBeCloseTo(8.203, 3);
    expect(ends(lifeOf(up - 0.01)).kind).toBe(CO_WD);
    expect(ends(lifeOf(up + 0.01)).kind).toBe(ONE_WD);
    const firstNs = solve((m) => (ends(lifeOf(m)).kind === NEUTRON_STAR ? 1 : 0), 0.5, up, 12);
    expect(firstNs).toBeGreaterThan(up);
    expect(firstNs).toBeLessThan(ec);
  });

  it("leaves the white dwarfs of the paper's Figure 18 (read off its Z = 0.02 curve at a pixel's width, 0.001 M☉): within 0.01 M☉ from 1.25 to 7.5 M☉", () => {
    const figure: [number, number][] = [[1.25, 0.543], [1.5, 0.575], [2, 0.635], [2.5, 0.686], [3, 0.747], [3.5, 0.808], [4, 0.866], [5, 0.998], [5.5, 1.068], [6, 1.139], [6.5, 1.213], [7, 1.288], [7.5, 1.364]];
    for (const [mi, mf] of figure) {
      const e = ends(lifeOf(mi));
      expect([CO_WD, ONE_WD], `${mi} M☉`).toContain(e.kind);
      expect(Math.abs(e.mt - mf), `${mi} M☉: ${e.mt}`).toBeLessThan(0.01);
    }
    // (the Sun: a white dwarf of 0.52 M☉, 12.5 billion years on)
    const sun = lifeOf(1);
    expect(ends(sun).kind).toBe(CO_WD);
    expect(ends(sun).mt).toBeCloseTo(0.52, 2);
    expect(sun.find((p) => p.kind === CO_WD)!.t).toBeGreaterThan(12400);
    expect(sun.find((p) => p.kind === CO_WD)!.t).toBeLessThan(12500);
  });

  it('leaves neutron stars of 1.3 M☉ and more (the lightest from a core of M_Ch), black holes above 3 M☉ (Belczynski et al. 2002, as SSE)', () => {
    expect(remnantMass(M_CH, 10)).toBeCloseTo(1.3, 3);
    let blackHoles = 0;
    for (let m = 8; m <= 150; m *= 1.05) {
      const e = ends(lifeOf(m));
      expect([ONE_WD, NEUTRON_STAR, BLACK_HOLE], `${m}`).toContain(e.kind);
      if (e.kind === NEUTRON_STAR) { expect(e.mt).toBeGreaterThanOrEqual(remnantMass(M_CH, 10) - 1e-12); expect(e.mt).toBeLessThanOrEqual(3); }
      if (e.kind === BLACK_HOLE) { blackHoles++; expect(e.mt).toBeGreaterThan(3); expect(e.r).toBeCloseTo(4.24e-6 * e.mt, 12); }
    }
    expect(blackHoles).toBeGreaterThan(10);
    // (10 km; a white dwarf of 0.6 M☉ 0.0128 R☉, the size of the Earth)
    expect(R_NS).toBe(1.4e-5);
    expect(rWd(0.6)).toBeCloseTo(0.0115 * Math.sqrt((1.44 / 0.6) ** (2 / 3) - (0.6 / 1.44) ** (2 / 3)), 12);
  });

  it('whole lives from 0.1 to 150 M☉: every number sound, time only forward, mass only lost, never more than 1 per cent of it a step', () => {
    for (let m = 0.1; m <= 150; m *= 1.08) {
      const life = lifeOf(m);
      expect(life.length, `${m}`).toBeLessThan(3000);
      for (let i = 0; i < life.length; i++) {
        const p = life[i];
        expect(Number.isFinite(p.l) && Number.isFinite(p.r) && p.l > 0 && p.r > 0 && p.mt > 0, `${m} M☉ at ${p.t}`).toBe(true);
        if (i === 0) continue;
        const q = life[i - 1];
        expect(p.t).toBeGreaterThan(q.t);
        expect(p.mt).toBeLessThanOrEqual(q.mt);
        // (a step's wind at most 1 per cent; a whole envelope goes only when the star becomes something else)
        if (p.kind === q.kind && p.kind < HE_WD) expect(q.mt - p.mt, `${m} M☉ at ${p.t}`).toBeLessThanOrEqual(0.01 * q.mt * (1 + 1e-9));
      }
      // (the lightest still burning hydrogen after 20 billion years; from 0.9 M☉ every star has come to its end)
      if (m < 0.85) expect([MS_LOW, MS]).toContain(ends(life).kind);
      if (m > 0.9) expect(ends(life).kind).toBeGreaterThanOrEqual(HE_WD);
    }
  });

  it("a giant's radius changes by at most a tenth a step (as SSE limits it), where the wind is light", () => {
    for (const m of [1, 1.5, 2.5]) {
      const life = lifeOf(m);
      for (let i = 1; i < life.length; i++) {
        const p = life[i], q = life[i - 1];
        if (p.kind !== q.kind || ![MS, GAP, GIANT].includes(p.kind)) continue;
        expect(Math.abs(p.r / q.r - 1), `${m} M☉ at ${p.t}`).toBeLessThan(0.11);
      }
    }
  });

  it('a star stripped to its core becomes what the core can be: a helium white dwarf (degenerate), a helium star, or a helium giant with its CO core', () => {
    // a low-mass giant with no envelope left: a helium white dwarf of its core
    const t1 = track(1.2), mid1 = (t1.tBgb + t1.tHeI) / 2;
    const core1 = place(star(GIANT, 1.2, 1.2, mid1)).mc;
    const lm = place(star(GIANT, 1.2, core1 * 0.99, mid1, core1));
    expect(lm.kind).toBe(HE_WD);
    expect(lm.mt).toBe(core1 * 0.99);
    // above M_HeF: a zero-age helium star of the mass left
    const t4 = track(4);
    const im = place(star(GIANT, 4, t4.mcEhg * 0.99, (t4.tBgb + t4.tHeI) / 2, t4.mcEhg));
    expect(im.kind).toBe(HE_MS);
    expect(im.age).toBe(0);
    // during helium burning: an evolved helium star, as far through its own main sequence as the core had burnt (eq. 76)
    const t20 = track(20), mid20 = t20.tHeI + 0.5 * t20.tHe;
    const core20 = place(star(HE_BURNING, 20, 20, mid20, t20.mcHeI)).mc;
    const half = place(star(HE_BURNING, 20, core20 * 0.99, mid20, t20.mcHeI));
    expect(half.kind).toBe(HE_MS);
    expect(half.mt).toBe(core20 * 0.99);
    expect(half.age / heTrack(core20 * 0.99).tMs).toBeCloseTo(0.5, 10);
    // on the early AGB: a helium giant of the helium core's mass
    const t6 = track(6);
    const agb = place(star(EARLY_AGB, 6, t6.mcBagb, (t6.tBagb + t6.tDu) / 2, t6.mcBagb));
    expect([HE_GAP, HE_GIANT]).toContain(agb.kind);
    expect(agb.mt).toBeCloseTo(t6.mcBagb, 12);
  });

  it('remnants grown past their limit: an oxygen/neon white dwarf over M_Ch collapses to a neutron star, a neutron star over 3 M☉ to a black hole', () => {
    expect(place(star(ONE_WD, 1.45, 1.45, 100)).kind).toBe(NEUTRON_STAR);
    expect(place(star(CO_WD, 1.45, 1.45, 100)).mt).toBe(0);
    expect(place(star(NEUTRON_STAR, 3.2, 3.2, 100)).kind).toBe(BLACK_HOLE);
    // (white dwarfs fade as (t + 0.1)^-1.4, eq. 90: 25 times fainter from 100 million years to a billion)
    const young = place(star(CO_WD, 0.6, 0.6, 100)), old = place(star(CO_WD, 0.6, 0.6, 1000));
    expect(young.l / old.l).toBeCloseTo((1000.1 / 100.1) ** 1.4, 10);
    expect(young.r).toBe(old.r);
  });
});
