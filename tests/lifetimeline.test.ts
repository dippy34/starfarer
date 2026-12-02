import { describe, expect, it } from 'vitest';
import { LifeTimeline, chapterOf, endsInSupernova, nearestNow } from '../src/sim/LifeTimeline';
import { CO_WD, EARLY_AGB, GAP, GIANT, HE_BURNING, HE_GIANT, HE_MS, LATE_AGB, MS, MS_LOW, NEUTRON_STAR, lifeOf } from '../src/sim/StarLife';

describe("a star's life shown as chapters", () => {
  const sun = lifeOf(1);
  const now = sun.findIndex((p) => p.t >= 4570);

  it("the Sun from now: its chapters in order, each a share of the showing that adds up to the whole, the white dwarf's a tenth", () => {
    const tl = new LifeTimeline(sun, now);
    expect(tl.chapters.map((c) => c.kind)).toEqual([MS, GAP, GIANT, HE_BURNING, EARLY_AGB, LATE_AGB, CO_WD]);
    expect(tl.chapters.reduce((a, c) => a + c.share, 0)).toBeCloseTo(1, 12);
    for (const c of tl.chapters.slice(0, -1)) expect(c.share).toBeGreaterThanOrEqual(0.08 * 0.9 - 1e-12);
    expect(tl.chapters[tl.chapters.length - 1].share).toBeCloseTo(0.1, 12);
    // (the long climb up the giant branch has the most)
    expect(Math.max(...tl.chapters.map((c) => c.share))).toBe(tl.chapters[2].share);
    // each chapter starts where the one before ends
    tl.chapters.forEach((c, k) => { if (k > 0) expect(c.start).toBeCloseTo(tl.chapters[k - 1].start + tl.chapters[k - 1].share, 12); });
  });

  it('starts at the point given and ends at the last; time only goes forward; each chapter shows its own kind', () => {
    const tl = new LifeTimeline(sun, now);
    expect(tl.at(0).t).toBe(sun[now].t);
    expect(tl.at(1).t).toBe(sun[sun.length - 1].t);
    expect(tl.at(1).kind).toBe(CO_WD);
    let t = -1;
    for (let u = 0; u <= 1; u += 0.001) {
      const m = tl.at(u);
      expect(m.t).toBeGreaterThanOrEqual(t);
      t = m.t;
      const c = tl.chapters.find((ch, k) => u >= ch.start && (k === tl.chapters.length - 1 || u < tl.chapters[k + 1].start))!;
      // (within a chapter its own kind, but for its last stretch toward the next chapter's first point)
      if (m.f < 1 && m.i < c.last) expect(chapterOf(m.kind)).toBe(c.kind);
    }
  });

  it('between two points: luminosity and radius in proportion (as their logarithms), the temperature from them', () => {
    const tl = new LifeTimeline(sun, 0);
    const i = 300, a = sun[i], b = sun[i + 1];
    const m = tl.moment(i, 0.5);
    expect(m.l).toBeCloseTo(Math.sqrt(a.l * b.l), 9);
    expect(m.r).toBeCloseTo(Math.sqrt(a.r * b.r), 9);
    expect(m.teff).toBeCloseTo(5772 * (m.l / m.r ** 2) ** 0.25, 6);
    expect(m.t).toBeCloseTo((a.t + b.t) / 2, 9);
  });

  it('finds where a star is in its life from its light and colour: the Sun near its age; a red supergiant near its end', () => {
    const i = nearestNow(sun, 1, 5772);
    expect(sun[i].kind).toBe(MS);
    expect(Math.abs(sun[i].t - 4570)).toBeLessThan(1500);
    // a star of 18 suns, 100,000 times the Sun's light at 3,600 K (as Betelgeuse): burning helium as a red supergiant
    const big = lifeOf(18);
    const j = nearestNow(big, 1e5, 3600);
    expect([HE_BURNING, EARLY_AGB]).toContain(big[j].kind);
    expect(big[j].r).toBeGreaterThan(500);
    expect(big[j].r).toBeLessThan(1500);
    // and its end is a supernova, which the Sun's is not
    expect(endsInSupernova(big)).toBe(true);
    expect(endsInSupernova(sun)).toBe(false);
    const shown = new LifeTimeline(big, j);
    expect(shown.end.kind).toBe(NEUTRON_STAR);
    expect(shown.chapters[shown.chapters.length - 1].share).toBeCloseTo(0.1, 12);
  });

  it("the main sequence's two kinds are one chapter, and a naked helium star's three", () => {
    expect(chapterOf(MS_LOW)).toBe(MS);
    expect(chapterOf(HE_GIANT)).toBe(HE_MS);
    // a star stripped to a Wolf-Rayet star on its way: one chapter for the helium star
    const wr = new LifeTimeline(lifeOf(40), 0);
    const kinds = wr.chapters.map((c) => c.kind);
    expect(kinds).toContain(HE_MS);
    expect(new Set(kinds).size).toBe(kinds.length);
  });
});
