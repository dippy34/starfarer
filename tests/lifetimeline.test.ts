import { describe, expect, it } from 'vitest';
import { LifeTimeline, SHELL_SHARE, chapterOf, endsInSupernova, nearestNow, pointAt, withShell } from '../src/sim/LifeTimeline';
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

  it("the shell it throws off, a chapter of its own after its last burning: its age on a logarithmic axis, from its first decades to its end", () => {
    const { points, until } = withShell(sun, 30, 25000, 60);
    const k = sun.findIndex((p) => p.kind >= CO_WD);
    const t0 = sun[k].t;
    // (the white dwarf's first point, then sixty, thirty years to 25,000 after it, then the white dwarf's own points after)
    expect(points.slice(0, k + 1)).toEqual(sun.slice(0, k + 1));
    expect(until).toBeCloseTo(t0 + 0.025, 12);
    const drawn = points.slice(k + 1, k + 61);
    expect(drawn.map((p) => p.kind).every((x) => x === CO_WD)).toBe(true);
    expect((drawn[0].t - t0) * 1e6).toBeCloseTo(30, 4);
    expect((drawn[59].t - t0) * 1e6).toBeCloseTo(25000, 4);
    for (let j = 1; j < 60; j++) expect((drawn[j].t - t0) / (drawn[j - 1].t - t0)).toBeCloseTo((25000 / 30) ** (1 / 59), 4);
    expect(points.slice(k + 61)).toEqual(sun.filter((p) => p.t > until));
    // (each in between where the life was then)
    expect(drawn[30]).toEqual(pointAt(sun, drawn[30].t));
    // its chapter, then what is left: the shell's SHELL_SHARE, the white dwarf's a tenth, the rest as before shared
    const tl = new LifeTimeline(points, now, until);
    expect(tl.chapters.map((c) => [c.kind, !!c.shell])).toEqual([MS, GAP, GIANT, HE_BURNING, EARLY_AGB, LATE_AGB].map((x) => [x, false]).concat([[CO_WD, true], [CO_WD, false]]));
    const [shell, left] = tl.chapters.slice(-2);
    expect(shell.share).toBeCloseTo(SHELL_SHARE, 12);
    expect(left.share).toBeCloseTo(0.1, 12);
    expect(tl.chapters.reduce((a, c) => a + c.share, 0)).toBeCloseTo(1, 12);
    expect(tl.at(shell.start).t).toBe(t0);
    // (step by step: its first step to its thirtieth year, then each step as far again through the decades of its age; the
    // last on to the white dwarf's next point)
    const age = (u: number) => (tl.at(shell.start + u * shell.share).t - t0) * 1e6;
    expect(age(1 / 61)).toBeCloseTo(30, 3);
    for (const j of [10, 30, 59]) expect(Math.log(age((j + 1) / 61)) - Math.log(30)).toBeCloseTo((j / 59) * Math.log(25000 / 30), 6);
    expect(age(1 - 1e-9)).toBeGreaterThan(25000);
    // a life that leaves nothing behind it (a red dwarf's, still burning), and one shown from what it leaves, as they were
    const red = lifeOf(0.2, 20000);
    expect(withShell(red, 30, 25000).points).toBe(red);
    const wd = sun.slice(k);
    expect(withShell(wd, 30, 25000)).toEqual({ points: wd, until: -Infinity });
  });
});
