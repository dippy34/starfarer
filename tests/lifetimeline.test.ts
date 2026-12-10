import { describe, expect, it } from 'vitest';
import { LifeTimeline, SHELL_SHARE, chapterOf, endsInSupernova, lifeFrom, nearestNow, pointAt, stepWeight, withShell } from '../src/sim/LifeTimeline';
import { CO_WD, EARLY_AGB, GAP, GIANT, HE_BURNING, HE_GIANT, HE_MS, HE_WD, LATE_AGB, MS, MS_LOW, NEUTRON_STAR, lifeOf, track } from '../src/sim/StarLife';

describe("a star's life shown as chapters", () => {
  const sun = lifeOf(1);
  const now = sun.findIndex((p) => p.t >= 4570);

  it("the Sun from now: its chapters in order (the helium flash one of its own), each a share of the showing that adds up to the whole, the white dwarf's a tenth", () => {
    const tl = new LifeTimeline(sun, now);
    expect(tl.chapters.map((c) => [c.kind, !!c.event])).toEqual([[MS, false], [GAP, false], [GIANT, false], [GIANT, true], [HE_BURNING, false], [EARLY_AGB, false], [LATE_AGB, false], [CO_WD, false]]);
    expect(tl.chapters.reduce((a, c) => a + c.share, 0)).toBeCloseTo(1, 12);
    // (the flash: the giant branch's tip alone, six hundredths of the showing; the rest no less than 8 % of their part)
    const flash = tl.chapters[3];
    expect(flash.first).toBe(flash.last);
    expect(sun[flash.first].kind).toBe(GIANT);
    expect(sun[flash.first + 1].kind).toBe(HE_BURNING);
    expect(flash.share).toBeCloseTo(0.06, 12);
    for (const c of tl.chapters.slice(0, -1)) if (!c.event) expect(c.share).toBeGreaterThanOrEqual(0.08 * 0.84 - 1e-12);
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
    expect(tl.chapters.map((c) => [c.kind, !!c.shell])).toEqual([MS, GAP, GIANT, GIANT, HE_BURNING, EARLY_AGB, LATE_AGB].map((x) => [x, false]).concat([[CO_WD, true], [CO_WD, false]]));
    const [shell, left] = tl.chapters.slice(-2);
    expect(shell.share).toBeCloseTo(SHELL_SHARE, 12);
    expect(left.share).toBeCloseTo(0.1, 12);
    expect(tl.chapters.reduce((a, c) => a + c.share, 0)).toBeCloseTo(1, 12);
    expect(tl.at(shell.start).t).toBe(t0);
    // (step by step: each of its points where the showing comes to it, the white dwarf barely changing, so each step as
    // long as the last; the last on to the white dwarf's next point)
    for (const j of [0, 10, 30, 59]) expect(tl.at(tl.uOf(k + 1 + j)).t).toBeCloseTo(drawn[j].t, 9);
    const steps = [10, 30, 50].map((j) => tl.uOf(k + 2 + j) - tl.uOf(k + 1 + j));
    for (const w of steps) expect(w / steps[0]).toBeCloseTo(1, 6);
    expect((tl.at(shell.start + shell.share * (1 - 1e-9)).t - t0) * 1e6).toBeGreaterThan(25000);
    // a life that leaves nothing behind it (a red dwarf's, still burning), and one shown from what it leaves, as they were
    const red = lifeOf(0.2, 20000);
    expect(withShell(red, 30, 25000).points).toBe(red);
    const wd = sun.slice(k);
    expect(withShell(wd, 30, 25000)).toEqual({ points: wd, until: -Infinity });
  });

  it("each step shown for as long as what changes in it: the helium flash's twentyfold shrink over many steps' time, the step into a supernova's remnant in one", () => {
    const tl = new LifeTimeline(sun, now);
    // (the formulae's own steps: most change nothing by more than a tenth, one step each)
    let ones = 0, n = 0;
    for (let i = now; i + 1 < sun.length; i++) { n++; if (stepWeight(sun[i], sun[i + 1]) === 1) ones++; }
    expect(ones / n).toBeGreaterThan(0.6);
    // the flash: the giant branch's tip to the start of helium burning, a decade and more of size, shown over 20-30 steps' time
    const i = sun.findIndex((p, j) => p.kind === GIANT && sun[j + 1]?.kind === HE_BURNING);
    expect(sun[i].r / sun[i + 1].r).toBeGreaterThan(10);
    const w = stepWeight(sun[i], sun[i + 1]);
    expect(w).toBeGreaterThan(20);
    expect(w).toBeLessThanOrEqual(30);
    // (so a chapter of its own, six hundredths of the showing, eased in and out: a quarter of the way through it, less than
    // a quarter of the way through its shrink in the logarithm; half way, half way)
    const flash = tl.chapters.find((c) => c.event)!;
    expect(tl.uOf(i)).toBeCloseTo(flash.start, 12);
    expect(tl.uOf(i + 1) - tl.uOf(i)).toBeCloseTo(0.06, 12);
    const part = (x: number) => Math.log(sun[i].r / tl.at(flash.start + x * flash.share).r) / Math.log(sun[i].r / sun[i + 1].r);
    expect(part(0.25)).toBeCloseTo(0.15625, 6);
    expect(part(0.5)).toBeCloseTo(0.5, 6);
    // the step into a supernova's neutron star: one step (the showing's own explosion shows it)
    const big = lifeOf(19, 20000), k = big.findIndex((p) => p.kind >= CO_WD);
    expect(big[k].kind).toBe(NEUTRON_STAR);
    expect(stepWeight(big[k - 1], big[k])).toBe(1);
    // and where a step changes nothing, one
    expect(stepWeight(sun[now], sun[now])).toBe(1);
  });

  it('no chapter of a burning star is more than four tenths of its burning, where there are chapters enough to share it', () => {
    for (const m of [1, 2.5, 5]) {
      const life = lifeOf(m, 20000), tl = new LifeTimeline(life, 0);
      const burning = tl.chapters.filter((c) => c.kind < CO_WD && c.kind < 10);
      const whole = burning.reduce((a, c) => a + c.share, 0);
      if (burning.length >= 3) for (const c of burning) expect(c.share / whole).toBeLessThanOrEqual(0.4 + 1e-9);
      expect(tl.chapters.reduce((a, c) => a + c.share, 0)).toBeCloseTo(1, 12);
    }
  });

  it("every star's chapters fill the whole showing, from wherever in its life it is shown: none ends early, a still picture after (a red dwarf from the end of its main sequence came to 0.88 of it)", () => {
    // (the lives as the app has them: LifeShow.forStar's, to a red dwarf's 1.3 of its main sequence)
    const lives = (m: number) => lifeOf(m, Math.max(20000, 1.3 * track(m).tBgb + 300));
    // the case found: 0.1 M☉ from the last point of its main sequence, a chapter of one step held at the floor, its two
    // long chapters both at the most (four tenths each): the room left over goes to those two, by weight
    const dwarf = lives(0.1), tl = new LifeTimeline(lifeFrom(dwarf, dwarf[20].t));
    expect(tl.chapters.map((c) => c.kind)).toEqual([MS, GAP, GIANT]);
    expect(tl.chapters[0].first).toBe(tl.chapters[0].last);
    expect(tl.chapters[0].share).toBeCloseTo(0.08, 12);
    expect(tl.chapters[1].share).toBeGreaterThan(0.4);
    expect(tl.chapters[2].share).toBeGreaterThan(tl.chapters[1].share);
    expect(tl.chapters[2].start + tl.chapters[2].share).toBeCloseTo(1, 12);
    expect(tl.at(0.99).t).toBeGreaterThan(tl.at(0.9).t);
    // and stars of every mass from a tenth of the Sun's to a hundred times, shown from the first point of each chapter
    let lives_ = 0;
    for (let lm = -1; lm <= 2.0001; lm += 0.25) {
      const life = lives(10 ** lm);
      for (let i = 0; i < life.length && life[i].kind < HE_WD; i++) {
        if (i > 0 && chapterOf(life[i].kind) === chapterOf(life[i - 1].kind)) continue;
        const t = new LifeTimeline(lifeFrom(life, life[i].t)), last = t.chapters[t.chapters.length - 1];
        expect(last.start + last.share).toBeCloseTo(1, 9);
        lives_++;
      }
    }
    expect(lives_).toBeGreaterThan(50);
  });
});
