/**
 * Watching the Sun's whole life (src/sim/StarLife.ts, Hurley, Pols & Tout 2000): from today to the white dwarf it
 * leaves, in about forty seconds, chapter by chapter (src/sim/LifeTimeline.ts). The Sun swells, reddens and brightens
 * as the formulae say, the worlds it reaches are swallowed, and the others drift out as it loses mass (slow mass loss
 * widens an orbit as 1/M, its shape kept: SolarSystem.spread). It is a showing, not a change: closed, the Sun and its
 * worlds are as they were, and nothing of it goes into a save or a link.
 *
 * The drawn star starts as the measured Sun and comes to the formulae's (a few per cent off it today: 0.956 L☉,
 * 0.985 R☉) over the first part of the showing, so that it does not jump at the start.
 */
import { SUN_RADIUS } from '../core/units';
import type { BodiesLayer } from '../render/Bodies';
import { LifeTimeline, chapterOf, lifeFrom, type LifeMoment } from '../sim/LifeTimeline';
import { G, M_SUN } from '../sim/physics';
import { HE_WD, MS, lifeOf, teff, type LifePoint } from '../sim/StarLife';
import type { Body } from '../universe/Body';
import type { SolarSystem } from '../universe/SolarSystem';
import { lifeSummary, lifeYears, remnantWords } from './lifeWords';
import { the } from './Powers';

/** the Sun's age, Myr (the oldest solids in meteorites: Bouvier & Wadhwa 2010, 4.567 billion years) */
export const SUN_AGE = 4567;
/** seconds the whole showing takes */
export const SHOW_SECONDS = 40;
/** a white dwarf is shown this long after it is left (Myr): white-hot still. (Eq. 90's cooling, Mestel's, runs too fast later on: a 0.52 M☉ dwarf at 2,400 K after 7.5 billion years, where models have 4,000 K) */
export const WHITE_DWARF_SHOWN = 300;
/** the share of the showing over which the drawn star goes over from the measured one to the formulae's */
const BLEND = 0.06;
/** the Sun's absolute visual magnitude, as the app has it (system.json) */
const SUN_ABS = 4.83;

/** what the drawn star is at a moment: size (R☉), temperature (K), light (L☉), mass (M☉) and kind */
export interface Drawn {
  r: number;
  teff: number;
  l: number;
  mt: number;
  kind: number;
  t: number;
}

export class LifeShow {
  readonly star: Body;
  readonly timeline: LifeTimeline;
  /** the life from today on (its first point today) */
  readonly points: LifePoint[];
  /** its mass today, M☉ */
  readonly m0: number;
  /** how far through the showing (0 to 1) */
  u = 0;
  playing = true;
  /** held at its moment: it does not move on (the browser checks measure a moment so; a pause could) */
  held = false;
  /** what the star is drawn as now */
  drawn: Drawn;
  /** news not yet told: worlds swallowed, the end */
  readonly news: string[] = [];
  /** the worlds round it and how far from it each is today (m), nearest first */
  readonly worlds: { b: Body; d: number }[];
  readonly swallowed: Body[] = [];
  private was: { radius: number; radii: [number, number, number]; teff: number; absMag: number; gm: number };
  /** for each point, the farthest the star's surface has reached so far, measured in today's distances (R / k, m) */
  private reach: number[];
  private styled: { teff: number; r: number; kind: number } | null = null;
  private told = false;

  constructor(star: Body, readonly system: SolarSystem, readonly bodies: BodiesLayer) {
    this.star = star;
    this.m0 = star.gm / (G * M_SUN);
    // (to the end of its burning, and a while after: lived once to find when that is, then again to just then)
    const whole = lifeOf(this.m0, 20000);
    const left = whole.find((p) => p.kind >= HE_WD);
    const life = left ? lifeOf(this.m0, left.t + WHITE_DWARF_SHOWN) : whole;
    this.points = lifeFrom(life, SUN_AGE);
    this.timeline = new LifeTimeline(this.points, 0);
    this.was = { radius: star.radius, radii: [...star.radii] as [number, number, number], teff: star.teff, absMag: star.absMag, gm: star.gm };
    // (what each world is from the star today: the clock stands still while it is watched)
    this.worlds = system.bodies
      .filter((b) => b.parent === star && b.valid && b.kind !== 'star')
      .map((b) => ({ b, d: b.pos.distanceTo(star.pos) }))
      .sort((a, b) => a.d - b.d);
    let far = 0;
    this.reach = this.points.map((p) => (far = Math.max(far, (this.scaleR(p.r, 1) * SUN_RADIUS * p.mt) / this.m0)));
    this.drawn = this.drawnAt(this.timeline.at(0), 0);
  }

  /** the measured star's size against the formulae's today, in R☉, leaning from it to them over the first part of the showing */
  private scaleR(r: number, lean: number): number {
    const today = this.points[0].r, measured = this.was.radius / SUN_RADIUS;
    return r * (measured / today) ** (1 - lean);
  }

  /** the star drawn at moment m, `lean` of the way from the measured star to the formulae's */
  private drawnAt(m: LifeMoment, u: number): Drawn {
    const lean = u >= BLEND ? 1 : (u / BLEND) ** 2 * (3 - 2 * (u / BLEND));
    const p0 = this.points[0];
    const r = this.scaleR(m.r, lean);
    const l = m.l * (10 ** (-0.4 * (this.was.absMag - SUN_ABS)) / p0.l) ** (1 - lean);
    const t = m.teff * (this.was.teff / teff(p0.l, p0.r)) ** (1 - lean);
    return { r, teff: t, l, mt: m.mt, kind: m.kind, t: m.t };
  }

  /** how many times as far out the worlds are now: the mass lost so far, slowly (a ∝ 1/M) */
  get spread(): number {
    return this.m0 / Math.max(this.drawn.mt, 1e-6);
  }

  /** Myr from today to the moment shown */
  get fromNow(): number {
    return this.drawn.t - this.points[0].t;
  }

  /** the showing moves on by `dt` seconds of real time, and the star and its worlds are put where it is */
  frame(dt: number): void {
    if (this.playing && !this.held) {
      this.u = Math.min(1, this.u + dt / SHOW_SECONDS);
      if (this.u >= 1) this.playing = false;
    }
    this.apply();
  }

  /** straight to the end */
  skip(): void {
    this.u = 1;
    this.playing = false;
    this.apply();
  }

  /** from today again */
  restart(): void {
    this.u = 0;
    this.playing = true;
    this.told = false;
    this.swallowed.length = 0;
    this.system.lifeGone.clear();
    this.apply();
  }

  private apply(): void {
    const m = this.timeline.at(this.u);
    const d = (this.drawn = this.drawnAt(m, this.u));
    const star = this.star, sys = this.system;
    const r = d.r * SUN_RADIUS;
    const flat = this.was.radii[2] / this.was.radii[0];
    star.radius = r;
    star.radii = [r, r, r * flat];
    star.teff = d.teff;
    star.absMag = SUN_ABS - 2.5 * Math.log10(Math.max(d.l, 1e-12));
    star.gm = this.was.gm * (d.mt / this.m0);
    sys.sunShine = d.l;
    sys.lifeSpread = this.spread;
    // (its own face while it still burns hydrogen; then a giant's, a white dwarf's: made again only when it has changed
    // enough to see, or the star has become something else)
    const s = this.styled;
    if (chapterOf(d.kind) === MS) {
      if (s) { this.bodies.unstyle(star); this.styled = null; }
    } else if (!s || Math.abs(d.teff / s.teff - 1) > 0.004 || Math.abs(d.r / s.r - 1) > 0.01 || chapterOf(d.kind) !== s.kind) {
      this.bodies.restyle(star, d.teff, d.r, star.absMag);
      this.styled = { teff: d.teff, r: d.r, kind: chapterOf(d.kind) };
    }
    this.bodies.sunLight(d.teff);
    // the worlds its surface has reached (so far, skipped to or not)
    const reach = Math.max(this.reach[m.i], (r * d.mt) / this.m0);
    for (const w of this.worlds) {
      if (w.d > reach) break;
      if (this.swallowed.includes(w.b)) continue;
      this.swallowed.push(w.b);
      const all = [w.b];
      for (let k = 0; k < all.length; k++) all.push(...all[k].children);
      for (const b of all) sys.lifeGone.add(b);
      if (w.b.kind === 'planet' || w.b.kind === 'dwarf') this.news.push(`${the(w.b.name)} was swallowed by ${the(star.name)}.`);
    }
    if (!this.playing && !this.told) {
      this.told = true;
      const end = this.points[this.points.length - 1];
      const kept = this.worlds.filter((w) => !this.swallowed.includes(w.b) && (w.b.kind === 'planet' || w.b.kind === 'dwarf'));
      this.news.push(`${the(star.name).replace(/^t/, 'T')} is ${remnantWords(end)} now, ${lifeYears(end.t - this.points[0].t)} from today.`);
      if (end.kind >= HE_WD && kept.length) this.news.push(`The worlds it did not swallow are ${Number(this.spread.toPrecision(2))} times as far from it as today.`);
    }
  }

  /** the few sentences the card and the first toast say about the life to come */
  summary(): string[] {
    return lifeSummary(this.points, this.m0);
  }

  /** everything as it was */
  close(): void {
    const star = this.star, sys = this.system, w = this.was;
    star.radius = w.radius;
    star.radii = [...w.radii] as [number, number, number];
    star.teff = w.teff;
    star.absMag = w.absMag;
    star.gm = w.gm;
    sys.sunShine = 1;
    sys.lifeSpread = 1;
    sys.lifeGone.clear();
    this.bodies.unstyle(star);
    this.bodies.sunLight(null);
  }
}
