import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Ephemeris } from '../src/astro/ephemeris';
import { stateToElements } from '../src/astro/kepler';
import { LifeShow, SUN_AGE, WHITE_DWARF_SHOWN } from '../src/app/LifeShow';
import { SUN_RADIUS } from '../src/core/units';
import type { BodiesLayer } from '../src/render/Bodies';
import { CO_WD, EARLY_AGB, GIANT, HE_MS, HE_WD, LATE_AGB, MS, lifeOf, teff, track } from '../src/sim/StarLife';
import { lifeFrom } from '../src/sim/LifeTimeline';
import { NEBULA_SPEED, planetaryNebula } from '../src/sim/StarShell';
import { AU } from '../src/core/units';
import type { Body } from '../src/universe/Body';
import { SolarSystem } from '../src/universe/SolarSystem';

// the Solar System as shipped, its planets from JPL's approximate elements (no ephemeris file here)
const data = JSON.parse(readFileSync(new URL('../public/data/solar/system.json', import.meta.url), 'utf8'));
const index = JSON.parse(readFileSync(new URL('../public/data/ephem/index.json', import.meta.url), 'utf8'));
const ephemeris = new Ephemeris(index, '/data/ephem', data.approxElements);
ephemeris.request = () => null;
ephemeris.isLoaded = () => false;
const JD = 2461376.5;

/** a stand-in for the renderer: what the showing asks of it */
function renderer() {
  const calls: string[] = [];
  const layer = {
    restyle: (b: Body, t: number, r: number) => calls.push(`restyle ${b.name} ${Math.round(t)} K ${r.toPrecision(3)}`),
    unstyle: (b: Body) => calls.push(`unstyle ${b.name}`),
    sunLight: (t: number | null) => calls.push(t === null ? 'light own' : 'light'),
  } as unknown as BodiesLayer;
  return { layer, calls };
}

function setup() {
  const system = new SolarSystem(data, ephemeris);
  system.update(JD);
  const { layer, calls } = renderer();
  const named = (n: string) => system.bodies.find((b) => b.name === n)!;
  return { system, calls, show: LifeShow.forSun(system.sun, system, layer), named };
}

/** the showing at u, the Solar System put where it then is */
function at(s: ReturnType<typeof setup>, u: number) {
  s.show.u = u;
  s.show.frame(0);
  s.system.update(JD);
}

describe("the Sun's life watched", () => {
  it('starts from today, the Sun as measured (no jump: 1 R☉, 5,772 K, its own light), its life from its age on', () => {
    const s = setup();
    expect(s.show.points[0].t).toBe(SUN_AGE);
    expect(s.show.m0).toBeCloseTo(1, 4);
    at(s, 0);
    expect(s.system.sun.radius).toBeCloseTo(SUN_RADIUS, 0);
    expect(s.system.sun.teff).toBeCloseTo(5772, 6);
    expect(s.system.sunShine).toBeCloseTo(1, 9);
    expect(s.system.lifeSpread).toBe(1);
    // (and it ends a while after the white dwarf is left: white-hot still)
    const end = s.show.points[s.show.points.length - 1];
    expect(end.kind).toBe(CO_WD);
    expect(end.t - s.show.points.find((p) => p.kind >= HE_WD)!.t).toBeCloseTo(WHITE_DWARF_SHOWN, 6);
  });

  it('the worlds drift out as the Sun loses mass: each k = M0/M times as far, orbits the same shape, moons going with their planets', () => {
    const s = setup();
    const earth = s.named('Earth'), moon = s.named('Moon'), sun = s.system.sun;
    const before = earth.pos.clone().sub(sun.pos), moonRel = moon.pos.clone().sub(earth.pos);
    const el0 = stateToElements(before, earth.vel.clone().sub(sun.vel), sun.gm + earth.systemGm, JD);
    // the tip of the giant branch, where it has lost a quarter of its mass
    const tip = s.show.timeline.chapters.find((c) => c.kind === GIANT)!;
    at(s, tip.start + tip.share * 0.999);
    const k = s.show.spread;
    expect(k).toBeGreaterThan(1.25);
    expect(k).toBeCloseTo(s.show.m0 / s.show.drawn.mt, 12);
    const after = earth.pos.clone().sub(sun.pos);
    expect(after.distanceTo(before.clone().multiplyScalar(k)) / after.length()).toBeLessThan(1e-12);
    expect(moon.pos.clone().sub(earth.pos).distanceTo(moonRel)).toBeLessThan(1e-3);
    // (the orbit drawn from where it is and how it moves: k times the axis, the same eccentricity)
    const el = stateToElements(after, earth.vel.clone().sub(sun.vel), sun.gm + earth.systemGm, JD);
    const a = (e: typeof el) => e.q / (1 - e.e);
    expect(a(el) / a(el0)).toBeCloseTo(k, 3);
    expect(el.e).toBeCloseTo(el0.e, 3);
  });

  it('swallows Mercury (and only Mercury) when its surface reaches where Mercury has drifted to; skipped to the end, the same', () => {
    for (const how of ['watched', 'skipped']) {
      const s = setup();
      if (how === 'watched') { for (let i = 0; i <= 500; i++) at(s, i / 500); }
      else { s.show.skip(); s.system.update(JD); }
      expect(s.show.swallowed.map((b) => b.name), how).toEqual(['Mercury']);
      expect(s.named('Mercury').valid).toBe(false);
      for (const n of ['Venus', 'Earth', 'Moon', 'Mars']) expect(s.named(n).valid, n).toBe(true);
      const news = s.show.news.join(' ');
      expect(news).toContain('Mercury was swallowed by the Sun.');
      const shown = (s.show.points[s.show.points.length - 1].t - s.show.points[0].t) / 1000;
      expect(news).toContain(`The Sun is a white dwarf of 0.52 Suns, the size of the Earth now, ${Number(shown.toPrecision(2))} billion years from today. The worlds it did not swallow are 1.9 times as far from it as today.`);
    }
  });

  it("the Sun's own face while it burns hydrogen, then a giant's and a white dwarf's; its light the colour of its surface", () => {
    const s = setup();
    at(s, 0.01);
    expect(s.calls.filter((c) => c.startsWith('restyle'))).toEqual([]);
    // (up the giant branch: the face made again as it grows, a red giant of more than 150 R☉ at its tip, 3,000 K, 2,000 Suns' light)
    const tip = s.show.timeline.chapters.find((c) => c.kind === GIANT)!;
    let coolest = Infinity, brightest = 0;
    for (let i = 0; i <= 400; i++) {
      at(s, tip.start + (tip.share * i) / 400 - 1e-9);
      coolest = Math.min(coolest, s.system.sun.teff);
      brightest = Math.max(brightest, s.system.sunShine);
    }
    const radii = s.calls.filter((c) => c.startsWith('restyle')).map((c) => Number(c.split(' ').pop()));
    expect(radii.length).toBeGreaterThan(50);
    expect(Math.max(...radii)).toBeGreaterThan(150);
    expect(coolest).toBeLessThan(3300);
    expect(brightest).toBeGreaterThan(2000);
    s.show.skip();
    expect(s.system.sun.radius / SUN_RADIUS).toBeLessThan(0.02);
    expect(s.system.sun.teff).toBeGreaterThan(5000);
    expect(s.calls).toContain('light');
    expect(s.show.drawn.kind).toBe(CO_WD);
  });

  it('closed, everything is as it was, to the bit: the Sun, every world, Mercury back', () => {
    const s = setup();
    const fresh = new SolarSystem(data, ephemeris);
    fresh.update(JD);
    const sun = s.system.sun, was = { radius: sun.radius, radii: [...sun.radii], teff: sun.teff, absMag: sun.absMag, gm: sun.gm };
    s.show.skip();
    s.system.update(JD);
    s.show.close();
    s.system.update(JD);
    expect({ radius: sun.radius, radii: [...sun.radii], teff: sun.teff, absMag: sun.absMag, gm: sun.gm }).toEqual(was);
    expect(s.system.sunShine).toBe(1);
    expect(s.system.lifeSpread).toBe(1);
    expect(s.system.lifeGone.size).toBe(0);
    s.system.bodies.forEach((b, i) => {
      const f = fresh.bodies[i];
      expect(b.valid, b.name).toBe(f.valid);
      expect(b.pos.equals(f.pos) && b.vel.equals(f.vel), b.name).toBe(true);
    });
    expect(s.calls.slice(-2)).toEqual(['unstyle Sun', 'light own']);
  });

  it('from the start again: Mercury back until it is swallowed again; time read from today', () => {
    const s = setup();
    s.show.skip();
    s.show.restart();
    s.system.update(JD);
    expect(s.named('Mercury').valid).toBe(true);
    expect(s.show.fromNow).toBe(0);
    expect(s.show.playing).toBe(true);
    expect(s.show.drawn.kind).toBe(MS);
    // (and the clock of the showing: from today to the white dwarf, as the card says)
    s.show.skip();
    expect(s.show.fromNow / 1000).toBeCloseTo(7.9 + WHITE_DWARF_SHOWN / 1000, 0);
  });

  it("throws off a planetary nebula as its outer layers lift off: from its own surface, said as it lights up, the eye drawn back with it, held as it fades, then home", () => {
    const s = setup();
    const show = s.show, th = show.thrown!, ch = show.timeline.chapters, k = ch.findIndex((c) => c.shell), shell = ch[k], after = ch[k + 1];
    const span = (show as unknown as { span: { from: number; to: number; first: number; years: number } }).span;
    expect(th.kind).toBe('planetary');
    expect(ch[k - 1].kind).toBe(LATE_AGB);
    expect(after.kind).toBe(CO_WD);
    // (it begins where the star last began to shrink to its core, its radius's last peak, from which it only falls: the
    // Sun's at the end of its early AGB, 220 Suns across, a few steps before its late AGB (a nebula begun on the late AGB
    // was, for a star of 0.9 M☉, begun round a bare core: see LifeShow); and ends with the shell's chapter, its age
    // through it on a logarithmic axis from a hundredth of a year to 25,000)
    const pts = show.timeline.points, left = pts.findIndex((p) => p.kind >= HE_WD);
    const j = pts.findIndex((p, i) => i < left && p.r * SUN_RADIUS === th.r0);
    expect(pts[j].kind).toBe(EARLY_AGB);
    expect(pts[j - 1].r).toBeLessThanOrEqual(pts[j].r);
    for (let i = j + 1; i < left; i++) expect(pts[i].r).toBeLessThan(pts[i - 1].r);
    expect(th.r0 / SUN_RADIUS).toBeGreaterThan(215);
    expect(th.r0 / SUN_RADIUS).toBeLessThan(225);
    expect(span.from).toBeCloseTo(show.timeline.uOf(j), 12);
    expect(span.from).toBeLessThan(ch[k - 1].start);
    expect(span.from).toBeGreaterThan(ch[k - 1].start - 0.02);
    expect(span.to).toBeCloseTo(shell.start + shell.share, 12);
    expect(span.first).toBe(0.01);
    expect(span.years).toBe(25000);
    const uFor = (age: number) => span.from + ((span.to - span.from) * Math.log(age / span.first)) / Math.log(span.years / span.first);
    // before it: none
    at(s, span.from - 1e-6);
    expect(show.shell).toBeNull();
    expect(show.momentWords).toBeNull();
    // as it begins: at the star's own surface (its radius then: some 200 Suns), a little out from it, lighting up
    at(s, uFor(0.03));
    expect(th.r0 / SUN_RADIUS).toBeGreaterThan(150);
    expect(show.shell!.radius / th.r0).toBeLessThan(1.3);
    expect(show.shell!.glow).toBeGreaterThan(0);
    // its 2,000th year: lit, 25 km/s out from where the star was, the eye back as far as its barrel reaches
    at(s, uFor(2000));
    const pn = show.shell!;
    expect(show.inShell).toBe(true);
    expect(show.momentWords).toBe('Planetary nebula');
    expect(pn.age).toBeCloseTo(2000, 6);
    expect(pn).toEqual(planetaryNebula(pn.age, th.r0));
    expect(pn.glow).toBe(1);
    expect(pn.radius / AU).toBeGreaterThan(10000);
    expect(show.view).toBeCloseTo(1.6 * pn.radius, 0);
    expect(show.news.join(' ')).toContain("The Sun's outer layers drift off as a planetary nebula, glowing round the white dwarf at its heart for some 25,000 years.");
    // held as it fades: at its end, the eye as far back as at 8,000 years
    at(s, shell.start + shell.share * (1 - 1e-6));
    expect(show.view).toBeCloseTo(1.6 * planetaryNebula(8000, th.r0).radius, 0);
    // after it: none drawn, the eye home (3.2 AU: the worlds left round the white dwarf) over the first 60 % of what follows,
    // smoothly in the logarithm (half way, half way in it)
    const held = 1.6 * planetaryNebula(8000, th.r0).radius;
    at(s, after.start + 1e-9);
    expect(show.shell).toBeNull();
    expect(show.view / held).toBeCloseTo(1, 6);
    at(s, after.start + 0.3 * after.share);
    expect(Math.log(show.view)).toBeCloseTo((Math.log(3.2 * AU) + Math.log(held)) / 2, 6);
    at(s, after.start + 0.6 * after.share + 1e-9);
    expect(show.view).toBe(3.2 * AU);
    // said once, however long it is watched; skipped over, not said
    const said = (t: string[]) => t.join(' ').split('planetary nebula').length - 1;
    expect(said(show.news)).toBe(1);
    const t = setup();
    t.show.skip();
    expect(said(t.show.news)).toBe(0);
    expect(t.show.shell).toBeNull();
    expect(t.show.view).toBe(3.2 * AU);
    // (25 km/s: a thousand years on, 5,300 AU out)
    expect((NEBULA_SPEED * 1000 * 3.15576e7) / AU).toBeCloseTo(5274, -1);
  });

  it('the helium flash: the red giant shrinks back over a few seconds of the showing, not in a frame, named and said once', () => {
    const s = setup();
    const show = s.show, fl = (show as unknown as { flash: { from: number; to: number; r0: number; r1: number } }).flash;
    // (some 180 Suns at the tip, ten after: shown over two seconds or more of the forty)
    expect(fl.r0 / fl.r1).toBeGreaterThan(10);
    expect((fl.to - fl.from) * show.seconds).toBeGreaterThan(2);
    // its size on the way: in between, smoothly (each fortieth of it a step of no more than a tenth of a decade)
    let last = fl.r0 * 1.0001;
    for (let n = 0; n <= 40; n++) {
      at(s, fl.from + ((fl.to - fl.from) * n) / 40 - 1e-9);
      const r = show.drawn.r;
      expect(Math.log10(last / r)).toBeLessThan(0.1);
      expect(r).toBeLessThanOrEqual(last);
      last = r;
      if (n > 0 && n < 40) expect(show.momentWords).toBe('Helium flash');
    }
    expect(show.news.join(' ').split('Helium in its core ignites in a flash, and the Sun shrinks back from').length - 1).toBe(1);
  });

  it('the eye keeps the Sun big while it lives: a fifth of the view at its start, more as it grows, never a dot; the worlds it reaches in sight', () => {
    const s = setup();
    const show = s.show, half = (u: number) => { at(s, u); return (show.drawn.r * SUN_RADIUS) / show.view; };
    // (the share of the view's half narrow side the Sun's radius takes)
    expect(half(0)).toBeCloseTo(0.22, 2);
    const tip = show.timeline.chapters.find((c) => c.kind === GIANT)!;
    const span = (show as unknown as { span: { from: number } }).span;
    let least = 1;
    for (let u = 0; u < span.from; u += 0.002) least = Math.min(least, half(u));
    expect(least).toBeGreaterThan(0.1);
    // as Mercury's orbit comes in reach, it is in sight with it
    at(s, tip.start + tip.share * 0.6);
    const mercury = show.stage.worlds.find((w) => w.name === 'Mercury')!;
    if (!show.swallowed.includes(mercury) && mercury.d * show.spread < 2.5 * show.drawn.r * SUN_RADIUS) expect(show.view).toBeGreaterThanOrEqual(1.2 * mercury.d * show.spread);
  });
});

describe("any star's life watched, frame by frame", () => {
  // (the lives as the app has them (LifeShow.forStar), on a stage that draws nothing: what the eye is asked to see)
  const lives = (m: number) => {
    const whole = lifeOf(m, Math.max(20000, 1.3 * track(m).tBgb + WHITE_DWARF_SHOWN));
    const left = whole.find((p) => p.kind >= HE_WD);
    return left ? lifeOf(m, left.t + WHITE_DWARF_SHOWN) : whole;
  };
  const show = (m: number, from: (life: ReturnType<typeof lives>) => number) => {
    const life = lives(m), points = lifeFrom(life, life[from(life)].t), p0 = points[0];
    const stage = {
      star: {}, name: 'the star', today: { radius: p0.r * SUN_RADIUS, teff: teff(p0.l, p0.r), l: p0.l }, home: 3.2 * AU, worlds: [],
      draw() {}, swallow() {}, unswallow() {}, restore() {},
    } as unknown as ConstructorParameters<typeof LifeShow>[0];
    return new LifeShow(stage, points, m);
  };
  /** the most the eye's distance changes from one frame to the next (60 a second), as a factor */
  const throws = (sh: LifeShow) => {
    let most = 1, view = sh.view;
    while (sh.playing) {
      sh.frame(1 / 60);
      const v = sh.view;
      most = Math.max(most, v / view, view / v);
      view = v;
    }
    return most;
  };
  const lastBurning = (life: ReturnType<typeof lives>) => {
    const k = life.findIndex((p) => p.kind >= HE_WD), i = (k > 0 ? k : life.length) - 1;
    let j = i;
    while (j > 0 && life[j - 1].kind === life[i].kind) j--;
    return j;
  };

  it("a Wolf-Rayet star's supernova bursts out of the star as it is, not as a fireball a day old 1,500 times as far as the eye then sees", () => {
    // (42 M☉ shown from its naked helium core, a Sun across: its ejecta, a tenth of a Sun's mass, cross it in seconds)
    const sh = show(42.17, (life) => life.findIndex((p) => p.kind === HE_MS));
    const span = (sh as unknown as { span: { first: number } }).span;
    expect(sh.thrown!.kind).toBe('remnant');
    expect(sh.thrown!.r0 / SUN_RADIUS).toBeLessThan(2);
    expect(span.first * 365.25 * 86400).toBeLessThan(60);
    expect(throws(sh)).toBeLessThan(1.2);
  });

  it('a star of 0.9 M☉ throws off its nebula as its outer layers lift off, 134 Suns across, not round the bare core it leaves', () => {
    const sh = show(0.9, () => 0);
    expect(sh.thrown!.kind).toBe('planetary');
    expect(sh.thrown!.r0 / SUN_RADIUS).toBeGreaterThan(100);
    expect(throws(sh)).toBeLessThan(1.2);
  });

  it('the eye is never thrown in a frame, for a star of any mass shown from its start or its last chapter (the most: going home after a nebula, smoothly, at 26 seconds a life)', () => {
    let most = 1;
    for (const m of [0.1, 0.25, 0.5, 0.79, 0.9, 1, 1.8, 4, 8, 12, 24, 42, 100]) {
      most = Math.max(most, throws(show(m, () => 0)), throws(show(m, lastBurning)));
    }
    expect(most).toBeLessThan(1.2);
  });

  it('as a star explodes the eye holds where it was until the fireball outgrows the star, then draws back with it: it never goes in', () => {
    // (the size it framed once sank into the fireball over its first ten days, and the eye went in as the star burst and out
    // again: by a fifth for a red supergiant shown from its last chapter, two fifths for a Wolf-Rayet star, 10 Dec 2026)
    let exploded = 0;
    for (const m of [10, 12, 19, 24, 42, 100]) {
      for (const sh of [show(m, () => 0), show(m, lastBurning)]) {
        const sn = (sh as unknown as { supernova: { u: number } | null }).supernova;
        expect(sn).not.toBeNull();
        let asked: number | null = null, lowest = Infinity, last = sh.view, frames = 0;
        while (sh.playing) {
          sh.frame(1 / 60);
          if (sh.u >= sn!.u && sh.bursting) {
            asked ??= last;
            lowest = Math.min(lowest, sh.view);
            frames++;
          }
          last = sh.view;
        }
        expect(frames).toBeGreaterThan(10);
        expect(lowest / asked!).toBeGreaterThan(0.999);
        exploded++;
      }
    }
    expect(exploded).toBe(12);
  });
});
