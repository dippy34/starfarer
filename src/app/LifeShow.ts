/**
 * Watching a star's whole life (src/sim/StarLife.ts, Hurley, Pols & Tout 2000): from today to what it leaves, in about
 * forty seconds, chapter by chapter (src/sim/LifeTimeline.ts). The star swells, reddens and brightens as the formulae
 * say, the worlds it reaches are swallowed, and the others drift out as it loses mass (slow mass loss widens an orbit
 * as 1/M, its shape kept). It is a showing, not a change: closed, the star and its worlds are as they were, and nothing
 * of it goes into a save or a link. Where it is shown is a stage (`LifeStage`): the Sun's in the Solar System (`SunStage`).
 *
 * The drawn star starts as the measured one and comes to the formulae's (the Sun's a few per cent off it today: 0.956
 * L☉, 0.985 R☉) over the first part of the showing, so that it does not jump at the start.
 *
 * At its end the shell it throws off is shown, a chapter of its own (src/sim/StarShell.ts; LifeTimeline.withShell): the
 * planetary nebula round a white dwarf, the remnant of a supernova; the eye drawn back to keep it in sight (`view`), and
 * home again after.
 */
import { AU, JULIAN_YEAR, LY, SUN_RADIUS } from '../core/units';
import type { BodiesLayer } from '../render/Bodies';
import { LifeTimeline, chapterOf, endsInSupernova, fitMass, lifeFrom, nearestNow, withShell, type LifeMoment } from '../sim/LifeTimeline';
import { NEBULA_SPEED, NEBULA_YEARS, REMNANT_YEARS, ejectaSpeed, fireball, planetaryNebula, shellReach, supernovaRemnant, type Shell } from '../sim/StarShell';
import { G, M_SUN } from '../sim/physics';
import { BLACK_HOLE, GIANT, HE_BURNING, HE_WD, MS, NEUTRON_STAR, NOTHING, lifeOf, teff, track, type LifePoint } from '../sim/StarLife';
import type { Body, SpaceObject } from '../universe/Body';
import type { ExoPlanet, PlanetarySystem } from '../universe/Planets';
import type { SolarSystem } from '../universe/SolarSystem';
import { absMagForLight } from '../universe/StarRadii';
import type { CatalogStar } from '../universe/Stars';
import type { NearStarsLayer } from '../render/NearStars';
import { chapterName, lifeSummary, lifeYears, remnantWords, shellName } from './lifeWords';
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
/** how far from a burning star's track a star's light and colour may be and still be weighed by it (the HR distance of `fitMass`) */
export const FIT_FARTHEST = 0.3;
/**
 * The shell's chapter (its time words) goes from these ages (years) in this many steps (LifeTimeline.withShell); the
 * shell itself is shown on a logarithmic axis of its age from where the star begins to throw it off (SHELL_FIRST years:
 * a nebula's first hundredth of a year, lifting off the star; a remnant's first day, as the fireball breaks out, or less
 * for a star a few Suns across, a Wolf-Rayet star's or a blue supergiant's: the time its ejecta take to cross it, a minute
 * for some, in which they reach as far again as the star) to the end of that chapter, and the eye drawn back with it until these ages (years: as it fades it is held). The chapter's share of the
 * showing: a nebula's, a supernova's (its fireball and its remnant).
 */
const NEBULA_FIRST = 30, REMNANT_FIRST = 0.03, SHELL_STEPS = 60, NEBULA_HOLD = 8000, REMNANT_HOLD = 12000;
/** home again over this share of the chapter after the shell's */
const HOMEWARD = 0.6;
/** a supernova's fireball is drawn this long (years: DeepSkyLayer.shellLooks), its remnant's ejecta glowing round it from their first weeks */
const FIREBALL_SHOWN = 1.5;
const SHELL_FIRST = { planetary: 0.01, remnant: 1 / 365.25 };
const NEBULA_SHARE = 0.17, REMNANT_SHARE = 0.28;
/** a red giant of less than this (M☉) ignites helium in a flash (HPT's M_HeF at Z = 0.02: 1.995) */
const HELIUM_FLASH_MASS = 1.995;
/**
 * How much of the view's half narrow side the star's radius takes (LifeShow.view): FRAME_START at its start, as its size
 * to FRAME_POWER after, from FRAME_LEAST to FRAME_MOST.
 */
const FRAME_START = 0.22, FRAME_POWER = 0.22, FRAME_LEAST = 0.15, FRAME_MOST = 0.45;

/** what the drawn star is at a moment: size (R☉), temperature (K), light (L☉), mass (M☉) and kind */
export interface Drawn {
  /** its size, as the eye frames it and the worlds it swallows */
  r: number;
  /**
   * the size its own face is drawn (R☉): its size, but while a supernova's fireball burns, what it leaves. The fireball is
   * then its face, drawn as hot gas round it (DeepSkyLayer) from as big as the star was: the star's own face, no hotter
   * than 9,000 K (hotter is drawn blue), was a flat grey disc in the white burst for its first second (10 Dec 2026)
   */
  face: number;
  teff: number;
  l: number;
  mt: number;
  kind: number;
  t: number;
}

/** a world round a star whose life is watched, and how far from it it is today (m) */
export interface StageWorld {
  name: string;
  d: number;
  /** told of when swallowed (a planet or dwarf planet; not every small body) */
  told: boolean;
}

/**
 * A star's whole light (L☉) from its radius and temperature (Stefan-Boltzmann, T☉ 5,772 K): for a star whose radius was
 * measured (Betelgeuse's, by interferometry) truer than its visual magnitude with a bolometric correction, and for the
 * rest (their radius estimated from that magnitude: StarRadii.estimateStarRadius) the same.
 */
export function wholeLight(star: { radius: number; teff: number }): number {
  return (star.radius / SUN_RADIUS) ** 2 * (star.teff / 5772) ** 4;
}

/** where a life is shown: the star drawn as it then is, and the worlds round it put where they then are */
export interface LifeStage {
  /** what was chosen, and the star's name as words say it ("the Sun", "Betelgeuse") */
  readonly star: SpaceObject;
  readonly name: string;
  /** the star today as measured: radius (m), temperature (K), its whole light (L☉) */
  readonly today: { radius: number; teff: number; l: number };
  /** how far from the star the eye keeps in sight while its life is watched (m), the shell it throws off aside */
  readonly home: number;
  /** the worlds round it, nearest first */
  readonly worlds: StageWorld[];
  /** the star drawn at this moment (`d`), its pull `share` of today's, the worlds `k` times as far out */
  draw(d: Drawn, share: number, k: number): void;
  /** a world (and what goes round it) not there until `unswallow` */
  swallow(w: StageWorld): void;
  unswallow(): void;
  /** everything as it was */
  restore(): void;
}

export class LifeShow {
  readonly stage: LifeStage;
  readonly timeline: LifeTimeline;
  /** the life from today on (its first point today) */
  readonly points: LifePoint[];
  /** its mass today, M☉ */
  readonly m0: number;
  /** how long the showing takes (s): six seconds a chapter the star burns through, fourteen for its end, from 26 to SHOW_SECONDS */
  readonly seconds: number;
  /** how far through the showing (0 to 1) */
  u = 0;
  playing = true;
  /** held at its moment: it does not move on (the browser checks measure a moment so; a pause could) */
  held = false;
  /** what the star is drawn as now */
  drawn: Drawn;
  /** news not yet told: worlds swallowed, the end */
  readonly news: string[] = [];
  readonly swallowed: StageWorld[] = [];
  /** for each point, the farthest the star's surface has reached so far, measured in today's distances (R / k, m) */
  private reach: number[];
  private told = false;
  /** where in the showing it explodes (a supernova), its size just before (R☉) and its ejecta's speed (m/s); null: it does not */
  private supernova: { u: number; r: number; v: number; told: boolean } | null = null;
  /** the helium flash: where in the showing its core ignites helium and the red giant shrinks (from, to), and to what (R☉) */
  private flash: { from: number; to: number; r0: number; r1: number; told: boolean } | null = null;
  /** how it was weighed: its mass measured, or worked out from its light and colour (`fitMass`) */
  weighed: 'measured' | 'fitted' = 'measured';
  /**
   * What it throws off at its end (null: nothing: it ends burning still): a planetary nebula or a supernova remnant, the
   * star `r0` (m) across as it starts (a nebula: where its outer layers begin to lift off; a remnant: the star that
   * exploded), `ejecta` (kg) thrown out
   */
  readonly thrown: { kind: Shell['kind']; r0: number; ejecta: number; told: boolean } | null = null;
  /**
   * The shell's span in the showing, from where the star begins to throw it off to the end of its chapter, its age
   * going through it on a logarithmic axis from `first` to `years` years (SHELL_FIRST, SHELL_YEARS)
   */
  private span: { from: number; to: number; first: number; years: number } | null = null;
  /** the shell as it is at the moment shown, while it is seen (null before and after) */
  shell: Shell | null = null;

  /** the life `points` (the first today) of a star of `m0` M☉ today, shown on `stage` */
  constructor(stage: LifeStage, points: LifePoint[], m0: number) {
    this.stage = stage;
    this.m0 = m0;
    // (what it throws off at its end shown as a chapter of its own: see `withShell`)
    const k = points.findIndex((p) => p.kind >= HE_WD);
    let until = -Infinity, j = k - 1;
    const blast = k > 0 && endsInSupernova(points);
    if (k > 0) {
      const before = points[k - 1], left = points[points.length - 1];
      // (a nebula begins as the star's outer layers lift off: from where it last began to shrink to its core, its winds
      // blowing hardest. That is the Sun's early AGB's end, 220 Suns across, the late AGB just after; a star of 0.9 M☉
      // has shrunk from 134 Suns to a bare core two fifths of one by the end of its early AGB, and its late AGB is that
      // core's: a nebula begun there, at the core, was thrown off by nothing it was seen to do)
      if (!blast) while (j > 0 && points[j - 1].r > points[j].r) j--;
      this.thrown = { kind: blast ? 'remnant' : 'planetary', r0: points[blast ? k - 1 : j].r * SUN_RADIUS, ejecta: Math.max(before.mt - left.mt, 0.1) * M_SUN, told: false };
      ({ points, until } = withShell(points, blast ? REMNANT_FIRST : NEBULA_FIRST, blast ? REMNANT_YEARS : NEBULA_YEARS, SHELL_STEPS));
    }
    this.points = points;
    this.timeline = new LifeTimeline(points, 0, until, blast ? REMNANT_SHARE : NEBULA_SHARE);
    const burning = this.timeline.chapters.filter((c) => c.kind < HE_WD).length;
    this.seconds = Math.min(SHOW_SECONDS, Math.max(26, 6 * burning + 14));
    let far = 0;
    this.reach = points.map((p) => (far = Math.max(far, (this.scaleR(p.r, 1) * SUN_RADIUS * p.mt) / m0)));
    const shellChapter = this.timeline.chapters.find((c) => c.shell);
    if (k > 0 && shellChapter) {
      // (a supernova from the star as it last was, before the step down to what is left: it does not shrink first)
      const from = this.timeline.uOf(blast ? k - 1 : j);
      // (the shell from its first day (a remnant) or hundredth of a year (a nebula), or round a smaller star from when it
      // reaches as far as the eye sees round the star at its closest (FRAME_MOST): a Wolf-Rayet star of 42 M☉ framed at
      // 0.022 AU, its remnant a day old reaches 33, and the eye would be thrown back as far in a frame; a nebula round a
      // red giant of a quarter of the Sun's mass, half as far again)
      const v = ejectaSpeed(this.thrown!.ejecta), th = this.thrown!, speed = blast ? v : NEBULA_SPEED;
      const room = th.r0 / FRAME_MOST / shellReach({ kind: th.kind, age: 0, radius: 1, glow: 0 }) - th.r0;
      const first = Math.min(blast ? SHELL_FIRST.remnant : SHELL_FIRST.planetary, room / speed / JULIAN_YEAR);
      this.span = { from, to: shellChapter.start + shellChapter.share, first, years: blast ? REMNANT_YEARS : NEBULA_YEARS };
      if (blast) this.supernova = { u: from, r: points[k - 1].r, v, told: false };
    }
    // (the helium flash: a red giant of less than two Suns ignites helium in its core all at once and shrinks some twentyfold)
    if (m0 < HELIUM_FLASH_MASS) {
      const i = points.findIndex((p, n) => p.kind === GIANT && points[n + 1]?.kind === HE_BURNING);
      if (i >= 0 && points[i].r > 3 * points[i + 1].r) this.flash = { from: this.timeline.uOf(i), to: this.timeline.uOf(i + 1), r0: points[i].r, r1: points[i + 1].r, told: false };
    }
    this.drawn = this.drawnAt(this.timeline.at(0), 0);
  }

  /** the Sun's life from its age today, in the Solar System */
  static forSun(sun: Body, system: SolarSystem, bodies: BodiesLayer): LifeShow {
    const m0 = sun.gm / (G * M_SUN);
    // (to the end of its burning, and a while after: lived once to find when that is, then again to just then)
    const whole = lifeOf(m0, 20000);
    const left = whole.find((p) => p.kind >= HE_WD);
    const life = left ? lifeOf(m0, left.t + WHITE_DWARF_SHOWN) : whole;
    return new LifeShow(new SunStage(sun, system, bodies), lifeFrom(life, SUN_AGE), m0);
  }

  /**
   * A catalogue star's life, up close (drawn by `near`, its planets in `system`): weighed by its system's mass where that
   * was measured (the planets' orbits, a double star's), else by its light and colour (`fitMass`). Null where its light and
   * colour fit no burning star (a white dwarf, a brown dwarf: FIT_FARTHEST).
   */
  static forStar(star: CatalogStar, near: NearStarsLayer, system: PlanetarySystem | null): LifeShow | null {
    const l = wholeLight(star);
    const from = system?.hostMass.from;
    const measured = system && system.hostMass.kg > 0 && (from === 'measured' || from === 'orbits' || from === 'reweighed' || from === 'pair');
    const lives = (m: number) => {
      // (to the end of its burning and a while after, or as long as the formulae go for a red dwarf: 1.3 of its main sequence)
      const whole = lifeOf(m, Math.max(20000, 1.3 * track(m).tBgb + WHITE_DWARF_SHOWN));
      const left = whole.find((p) => p.kind >= HE_WD);
      return left ? lifeOf(m, left.t + WHITE_DWARF_SHOWN) : whole;
    };
    let m0: number, life: LifePoint[], now: number;
    if (measured) {
      m0 = system.hostMass.kg / M_SUN;
      life = lives(m0);
      now = nearestNow(life, l, star.teff);
    } else {
      const fit = fitMass(l, star.teff, lives);
      if (fit.off > FIT_FARTHEST) return null;
      ({ m: m0, life, now } = fit);
    }
    const stage = new StarStage(star, near, system), points = lifeFrom(life, life[now].t);
    stage.frame(points, m0);
    const show = new LifeShow(stage, points, m0);
    show.weighed = measured ? 'measured' : 'fitted';
    return show;
  }

  /** what was chosen */
  get star(): SpaceObject {
    return this.stage.star;
  }

  /** the measured star's size against the formulae's today, in R☉, leaning from it to them over the first part of the showing */
  private scaleR(r: number, lean: number): number {
    const today = this.points[0].r, measured = this.stage.today.radius / SUN_RADIUS;
    return r * (measured / today) ** (1 - lean);
  }

  /** years since the shell began to be thrown off, at `u` of the showing (null before) */
  private shellAge(u: number): number | null {
    const s = this.span;
    if (!s || u < s.from) return null;
    return s.first * (s.years / s.first) ** Math.min(1, (u - s.from) / Math.max(s.to - s.from, 1e-9));
  }

  /** the star drawn at moment m, `lean` of the way from the measured star to the formulae's */
  private drawnAt(m: LifeMoment, u: number): Drawn {
    const lean = u >= BLEND ? 1 : (u / BLEND) ** 2 * (3 - 2 * (u / BLEND));
    const p0 = this.points[0];
    let r = this.scaleR(m.r, lean);
    let l = m.l * (this.stage.today.l / p0.l) ** (1 - lean);
    let t = m.teff * (this.stage.today.teff / teff(p0.l, p0.r)) ** (1 - lean);
    // (the supernova: the fireball bursting out of the star (drawn as hot gas: DeepSkyLayer's fireball), its light a billion
    // Suns, falling through its plateau; then what is left. Its face is the fireball's from the first moment, and the eye
    // frames the star as it was until the fireball outgrows it, then draws back with it. (The size it framed once sank into
    // the fireball over its first ten days: the eye went in by a fifth for a red supergiant shown from its last chapters, by
    // two fifths for a Wolf-Rayet star, and out again, as the star burst)
    const sn = this.supernova, age = this.shellAge(u);
    let face = r;
    if (sn && age !== null && u >= sn.u) {
      const fb = fireball(age, sn.r * SUN_RADIUS, sn.v);
      if (fb && fb.l > l) {
        r = Math.max(r, sn.r);
        l = fb.l;
        // (white-hot, for its light and the card's words: a star's face hotter than this is drawn blue)
        t = Math.min(fb.teff, 9000);
        // (its face sunk in the fireball from its first moment: what it leaves, the fireball drawn round it)
        face = this.points[this.points.length - 1].r;
      }
    }
    return { r, face, teff: t, l, mt: m.mt, kind: m.kind, t: m.t };
  }

  /** how many times as far out the worlds are now: the mass lost so far, slowly (a ∝ 1/M) */
  get spread(): number {
    return this.m0 / Math.max(this.drawn.mt, 1e-6);
  }

  /** Myr from today to the moment shown */
  get fromNow(): number {
    return this.drawn.t - this.points[0].t;
  }

  /** the shell `age` years after it was begun (a remnant's from the surface of the star that was) */
  private shellAt(age: number): Shell {
    const th = this.thrown!;
    if (th.kind === 'planetary') return planetaryNebula(age, th.r0);
    const s = supernovaRemnant(age, th.ejecta);
    return { ...s, radius: s.radius + th.r0 };
  }

  /** whether the moment shown is in the shell's chapter */
  get inShell(): boolean {
    const c = this.timeline.chapters.find((ch) => ch.shell);
    return !!c && this.u >= c.start && this.u < c.start + c.share;
  }

  /**
   * What the chip names the moment shown by, where not the star's own chapter: the helium flash while the red giant
   * shrinks; a supernova while its fireball burns, then its remnant; a planetary nebula
   */
  get momentWords(): string | null {
    const fl = this.flash;
    if (fl && this.u >= fl.from && this.u < fl.to) return 'Helium flash';
    if (this.bursting) return 'Supernova';
    return this.inShell && this.thrown ? shellName(this.thrown.kind) : null;
  }

  /** whether the moment shown is a supernova's, its fireball burning */
  get bursting(): boolean {
    const sn = this.supernova, age = this.shellAge(this.u);
    return !!sn && age !== null && !!fireball(age, sn.r * SUN_RADIUS, sn.v);
  }

  /**
   * What the star is at the moment shown, as its card's line says it ("Red supergiant", "Neutron star"); "Supernova" while
   * its fireball burns (its disc then drawn white-hot, at 9,000 K, which by its colour alone would be a blue supergiant's)
   */
  get kindWords(): string {
    return this.bursting ? 'Supernova' : chapterName(this.drawn.kind, this.m0, this.drawn.teff, this.drawn.r);
  }

  /**
   * How far from the star the eye should see at this moment (m). The star itself, as big as a fifth of the view's narrow
   * side at its start and more as it grows, but never more than nine tenths of it (its size to the 0.22 power: a
   * red giant two hundred times the Sun's fills the view, its growth seen as the eye draws back); a world it is about to
   * reach (within two and a half of its radii) in sight with it; the shell it throws off, as far as that reaches, held as
   * it fades; and once the shell has gone, the stage's home (the Sun's 3.2 AU: the worlds left round its white dwarf).
   * (The eye follows this smoothly: App.frameLife.)
   */
  get view(): number {
    const s = this.span, u = this.u, home = this.stage.home;
    // (a remnant: the eye stays on it as it fades, what is left at its heart)
    if (s && u >= s.to && this.thrown?.kind === 'remnant') return Math.max(home, shellReach(this.shellAt(REMNANT_HOLD)));
    if (s && u >= s.to) {
      // (home again over the first part of what follows, smoothly in the logarithm, from as far back as the shell was held)
      const after = this.timeline.chapters.find((c) => c.start >= s.to - 1e-9 && !c.shell);
      const f = after ? Math.min(1, (u - s.to) / (HOMEWARD * after.share)) : 1;
      if (f >= 1 || !this.thrown) return home;
      const held = Math.max(home, shellReach(this.shellAt(this.thrown.kind === 'planetary' ? NEBULA_HOLD : REMNANT_HOLD)));
      const e = f * f * (3 - 2 * f);
      return Math.exp(Math.log(held) + (Math.log(home) - Math.log(held)) * e);
    }
    const r = this.drawn.r * SUN_RADIUS, r0 = this.stage.today.radius;
    const q = Math.min(FRAME_MOST, Math.max(FRAME_LEAST, FRAME_START * (r / r0) ** FRAME_POWER));
    let v = r / q;
    for (const w of this.stage.worlds) {
      if (this.swallowed.includes(w)) continue;
      const d = w.d * this.spread;
      if (d < 2.5 * r) v = Math.max(v, 1.2 * d);
    }
    const age = this.shellAge(u);
    if (age !== null && this.thrown) v = Math.max(v, shellReach(this.shellAt(Math.min(age, this.thrown.kind === 'planetary' ? NEBULA_HOLD : REMNANT_HOLD))));
    return v;
  }

  /** the showing moves on by `dt` seconds of real time, and the star and its worlds are put where it is */
  frame(dt: number): void {
    if (this.playing && !this.held) {
      this.u = Math.min(1, this.u + dt / this.seconds);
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
    if (this.supernova) this.supernova.told = false;
    if (this.flash) this.flash.told = false;
    if (this.thrown) this.thrown.told = false;
    this.swallowed.length = 0;
    this.stage.unswallow();
    this.apply();
  }

  private apply(): void {
    const m = this.timeline.at(this.u);
    const d = (this.drawn = this.drawnAt(m, this.u));
    this.stage.draw(d, d.mt / this.m0, this.spread);
    // the worlds its surface has reached (so far, skipped to or not)
    const reach = Math.max(this.reach[m.i], (d.r * SUN_RADIUS * d.mt) / this.m0);
    const name = this.stage.name, Name = name.replace(/^t/, 'T');
    for (const w of this.stage.worlds) {
      if (w.d > reach) break;
      if (this.swallowed.includes(w)) continue;
      this.swallowed.push(w);
      this.stage.swallow(w);
      if (w.told) this.news.push(`${w.name} was swallowed by ${name}.`);
    }
    const fl = this.flash;
    if (fl && !fl.told && this.u >= fl.from && this.u < fl.to && this.playing) {
      fl.told = true;
      const today = this.stage.today.radius / SUN_RADIUS;
      this.news.push(`Helium in its core ignites in a flash, and ${name} shrinks back from ${Math.round(fl.r0 / today)} to ${Math.round(fl.r1 / today)} times its size today.`);
    }
    const sn = this.supernova;
    if (sn && !sn.told && this.u >= sn.u) {
      sn.told = true;
      this.news.push(`${Name} explodes: a supernova, for a few weeks as bright as a billion Suns.`);
      // (it loses most of its mass at once, not slowly: a world that was bound to more than twice what is left is flung away)
      const left = this.points[this.points.length - 1].mt, before = this.points[Math.max(0, this.timeline.chapters.find((c) => c.kind >= HE_WD)!.first - 1)].mt;
      const flung = left < before / 2 ? this.stage.worlds.filter((w) => !this.swallowed.includes(w)) : [];
      for (const w of flung) { this.swallowed.push(w); this.stage.swallow(w); }
      if (flung.some((w) => w.told)) this.news.push('Its worlds are flung off into space: what is left holds too little to keep them.');
    }
    // the shell it throws off, while it is seen; said once it has lit up. (A remnant, faint by then, fades out over what
    // follows, the eye on it)
    const th = this.thrown, age = this.shellAge(this.u);
    let shell = th && age !== null ? this.shellAt(age) : null;
    const span = this.span;
    if (shell && span && th?.kind === 'remnant' && this.u > span.to) shell = { ...shell, glow: shell.glow * Math.max(0, 1 - (this.u - span.to) / Math.max(1 - span.to, 1e-9)) };
    // (a remnant's fireball shows from its first day, before its ejecta glow of their own)
    this.shell = shell && (shell.glow > 0 || (th?.kind === 'remnant' && age! < FIREBALL_SHOWN)) ? shell : null;
    if (th && shell && !th.told && shell.glow >= 0.5 && !(sn && fireball(age!, sn.r * SUN_RADIUS, sn.v))) {
      th.told = true;
      if (th.kind === 'planetary') this.news.push(`${Name}'s outer layers drift off as a planetary nebula, glowing round the white dwarf at its heart for some ${NEBULA_YEARS.toLocaleString('en-US')} years.`);
      else {
        const across = (2 * this.shellAt(REMNANT_HOLD).radius) / LY;
        this.news.push(`Its blast sweeps up the gas round it: a supernova remnant ${Math.round(across / 10) * 10} light years across in ${REMNANT_HOLD.toLocaleString('en-US')} years.`);
      }
    }
    if (!this.playing && !this.told) {
      this.told = true;
      const end = this.points[this.points.length - 1];
      const kept = this.stage.worlds.filter((w) => !this.swallowed.includes(w) && w.told);
      if (end.kind === NEUTRON_STAR || end.kind === BLACK_HOLE) this.news.push(`What is left of ${name} is ${remnantWords(end)}.`);
      else if (end.kind === NOTHING) this.news.push(`Nothing is left of ${name}: it blew itself apart.`);
      else this.news.push(`${Name} is ${remnantWords(end)} now, ${lifeYears(end.t - this.points[0].t)} from today.`);
      if (end.kind >= HE_WD && kept.length) this.news.push(`The worlds it did not swallow are ${Number(this.spread.toPrecision(2))} times as far from it as today.`);
    }
  }

  /** the few sentences the card and the first toast say about the life to come */
  summary(): string[] {
    return lifeSummary(this.points, this.m0);
  }

  /** everything as it was */
  close(): void {
    this.stage.restore();
  }
}

/** the Sun's life in the Solar System: the Sun's own size, colour, light and pull, and the worlds round it */
export class SunStage implements LifeStage {
  readonly star: Body;
  readonly name: string;
  readonly today: { radius: number; teff: number; l: number };
  readonly worlds: (StageWorld & { b: Body })[];
  readonly home: number;
  private was: { radii: [number, number, number]; gm: number; absMag: number };
  private styled: { teff: number; r: number; kind: number } | null = null;

  constructor(sun: Body, readonly system: SolarSystem, readonly bodies: BodiesLayer) {
    this.star = sun;
    this.name = the(sun.name);
    this.today = { radius: sun.radius, teff: sun.teff, l: 10 ** (-0.4 * (sun.absMag - SUN_ABS)) };
    this.was = { radii: [...sun.radii] as [number, number, number], gm: sun.gm, absMag: sun.absMag };
    // (far enough out that the Earth's widened orbit stays in sight: 3.2 AU across the narrow side)
    this.home = 3.2 * AU;
    // (what each world is from it today: the clock stands still while it is watched)
    this.worlds = system.bodies
      .filter((b) => b.parent === sun && b.valid && b.kind !== 'star')
      .map((b) => ({ b, name: the(b.name), d: b.pos.distanceTo(sun.pos), told: b.kind === 'planet' || b.kind === 'dwarf' }))
      .sort((a, b) => a.d - b.d);
  }

  draw(d: Drawn, share: number, k: number): void {
    const sun = this.star, sys = this.system;
    const r = d.face * SUN_RADIUS;
    const flat = this.was.radii[2] / this.was.radii[0];
    sun.radius = r;
    sun.radii = [r, r, r * flat];
    sun.teff = d.teff;
    sun.absMag = SUN_ABS - 2.5 * Math.log10(Math.max(d.l, 1e-12));
    sun.gm = this.was.gm * share;
    sys.sunShine = d.l;
    sys.lifeSpread = k;
    // (its own face while it still burns hydrogen; then a giant's, a white dwarf's: made again only when it has changed
    // enough to see, or the star has become something else)
    const s = this.styled;
    if (chapterOf(d.kind) === MS) {
      if (s) { this.bodies.unstyle(sun); this.styled = null; }
    } else if (!s || Math.abs(d.teff / s.teff - 1) > 0.004 || Math.abs(d.face / s.r - 1) > 0.01 || chapterOf(d.kind) !== s.kind) {
      this.bodies.restyle(sun, d.teff, d.face, sun.absMag);
      this.styled = { teff: d.teff, r: d.face, kind: chapterOf(d.kind) };
    }
    this.bodies.sunLight(d.teff);
  }

  swallow(w: StageWorld): void {
    const all = [(w as StageWorld & { b: Body }).b];
    for (let k = 0; k < all.length; k++) all.push(...all[k].children);
    for (const b of all) this.system.lifeGone.add(b);
  }

  unswallow(): void {
    this.system.lifeGone.clear();
  }

  restore(): void {
    const sun = this.star, sys = this.system, t = this.today;
    sun.radius = t.radius;
    sun.radii = [...this.was.radii] as [number, number, number];
    sun.teff = t.teff;
    sun.absMag = this.was.absMag;
    sun.gm = this.was.gm;
    sys.sunShine = 1;
    sys.lifeSpread = 1;
    sys.lifeGone.clear();
    this.styled = null;
    this.bodies.unstyle(sun);
    this.bodies.sunLight(null);
  }
}

/** a catalogue star's life, up close: its size, colour and light as the near stars draw it, and the planets round it */
export class StarStage implements LifeStage {
  readonly star: CatalogStar;
  readonly name: string;
  readonly today: { radius: number; teff: number; l: number };
  readonly worlds: (StageWorld & { p: ExoPlanet })[];
  /** set by the life shown on it (`frame`): see LifeStage */
  home: number;
  private styled: { teff: number; r: number; kind: number } | null = null;

  constructor(star: CatalogStar, readonly near: NearStarsLayer, readonly system: PlanetarySystem | null) {
    this.star = star;
    this.name = star.name;
    this.today = { radius: star.radius, teff: star.teff, l: wholeLight(star) };
    this.worlds = (system?.planets ?? [])
      .filter((p) => !system!.lifeGone.has(p) && !system!.live?.gone(p))
      .map((p) => ({ p, name: p.name, d: p.rel.length(), told: true }))
      .sort((a, b) => a.d - b.d);
    this.home = 3 * star.radius;
  }

  /**
   * The eye's home for a life of these `points` (the first today) and `m0`: its biggest a third of the view's narrow side
   * across, or its planets' widest orbit, widened as it loses mass, in sight.
   */
  frame(points: LifePoint[], m0: number): void {
    const burning = points.filter((p) => p.kind < HE_WD);
    const biggest = Math.max(...burning.map((p) => p.r)) * SUN_RADIUS;
    const widest = Math.max(0, ...this.worlds.map((w) => w.d)) * (m0 / Math.min(...burning.map((p) => p.mt)));
    this.home = Math.max(1.5 * biggest, 1.2 * widest, 3 * this.star.radius);
  }

  draw(d: Drawn, _share: number, k: number): void {
    const star = this.star;
    star.radius = d.face * SUN_RADIUS;
    star.teff = d.teff;
    // (as much brighter or fainter than its catalogue magnitude as the formulae have it brighter or fainter than today)
    star.lifeAbsMag = star.absMag + absMagForLight(d.l, d.teff) - absMagForLight(this.today.l, this.today.teff);
    if (this.system) this.system.lifeSpread = k;
    const s = this.styled;
    if (!s || Math.abs(d.teff / s.teff - 1) > 0.004 || Math.abs(d.face / s.r - 1) > 0.01 || chapterOf(d.kind) !== s.kind) {
      this.near.restyle(star, d.teff, d.face, star.lifeAbsMag);
      this.styled = { teff: d.teff, r: d.face, kind: chapterOf(d.kind) };
    }
  }

  swallow(w: StageWorld): void {
    this.system?.lifeGone.add((w as StageWorld & { p: ExoPlanet }).p);
  }

  unswallow(): void {
    this.system?.lifeGone.clear();
  }

  restore(): void {
    const star = this.star, t = this.today;
    star.radius = t.radius;
    star.teff = t.teff;
    star.lifeAbsMag = null;
    this.styled = null;
    this.near.unstyle(star);
    if (this.system) {
      this.system.lifeSpread = 1;
      this.system.lifeGone.clear();
    }
  }
}
