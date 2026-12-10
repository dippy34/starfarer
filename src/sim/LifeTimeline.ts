/**
 * A star's life (src/sim/StarLife.ts) as a story to watch: its phases as chapters, each given a share of the showing
 * (eleven billion years of main sequence and five million on the AGB would otherwise be a whole film and a blink),
 * the life within a chapter shown step by step (StarLife's steps are made so that nothing changes by more than a tenth
 * in one, so they pace the showing by what changes), and where a real star is in its life found from its light and
 * colour.
 */
import { BLACK_HOLE, HE_GIANT, HE_MS, HE_WD, MS, MS_LOW, NEUTRON_STAR, NOTHING, type LifePoint, teff } from './StarLife';

/** a moment of the life: the point before it (`i`) and how far toward the next (`f`), with the state there */
export interface LifeMoment {
  i: number;
  f: number;
  /** Myr since the zero-age main sequence */
  t: number;
  kind: number;
  mt: number;
  l: number;
  r: number;
  teff: number;
}

/** a chapter: a run of points of one kind (the main sequence's two kinds, and a helium star's three, are one chapter each) */
export interface Chapter {
  kind: number;
  first: number;
  last: number;
  /** its share of the showing, and where it starts in it */
  share: number;
  start: number;
  /** the first years of what is left, while the shell the star threw off is shown (see `withShell`) */
  shell?: boolean;
  /** a jump from one chapter into the next (the helium flash), shown as a chapter of its own (EVENT_SHARE) */
  event?: boolean;
}

/** the chapter a kind belongs to: the main sequence's two kinds together, a naked helium star's three */
export function chapterOf(kind: number): number {
  if (kind === MS_LOW) return MS;
  if (kind >= HE_MS && kind <= HE_GIANT) return HE_MS;
  return kind;
}

/** no chapter of a burning star shown for less than this share of the whole (then all shares made to add to one again) */
const SHARE_LEAST = 0.08;
/** nor for more than this share of the burning star's showing: a long quiet stretch (a supergiant burning helium for a million years, barely changing) is not most of it */
const SHARE_MOST = 0.4;
/** the share of what is left at the end */
const REMNANT_SHARE = 0.1;
/** the share of the shell the star throws off, shown as a chapter of its own (see `withShell`), unless given */
export const SHELL_SHARE = 0.15;
/**
 * Within a chapter each step of the life is shown for as long as what changes in it (STEP_*: a decade of size in 20 steps'
 * time, of light in 12, of temperature in 50): the formulae's steps change nothing by more than a tenth, but where the
 * star jumps (the helium flash shrinks a red giant twentyfold in one step) the jump is shown as a change, not a cut. At
 * most STEP_MOST steps' time; the step into what is left, as a supernova's, shown by the showing's own (see LifeShow).
 */
const STEP_R = 0.05, STEP_L = 0.08, STEP_T = 0.02, STEP_MOST = 30;
/**
 * A step from one burning chapter into the next that is worth this many steps or more (the helium flash: a red giant
 * shrinking twentyfold, its light falling fifty-fold) is a chapter of its own, of this share of the showing (some
 * two and a half seconds of forty), eased in and out: a change seen happening, not a cut.
 */
const EVENT_WEIGHT = 15, EVENT_SHARE = 0.06;

/** how long the step from point a to point b is shown, in steps (see STEP_R) */
export function stepWeight(a: LifePoint, b: LifePoint): number {
  if (a.kind < HE_WD && b.kind >= HE_WD && (b.kind === NEUTRON_STAR || b.kind === BLACK_HOLE || b.kind === NOTHING)) return 1;
  const dr = Math.abs(Math.log10(b.r / a.r)), dl = Math.abs(Math.log10(b.l / a.l)), dt = Math.abs(Math.log10(teff(b.l, b.r) / teff(a.l, a.r)));
  return Math.min(STEP_MOST, Math.max(1, dr / STEP_R, dl / STEP_L, dt / STEP_T));
}

export class LifeTimeline {
  readonly chapters: Chapter[] = [];
  readonly points: LifePoint[];
  /** the point the showing starts from */
  readonly from: number;
  /** for each point, how long the showing has taken to it from the first, in steps (`stepWeight`) */
  private readonly cum: number[] = [];

  /**
   * The life `points`, shown from point `from` on (a real star's now: see `nearestNow`); what is left until time
   * `shellUntil` (Myr), while the shell it threw off is shown, a chapter of its own (see `withShell`) of `shellShare`.
   */
  constructor(points: LifePoint[], from = 0, shellUntil = -Infinity, shellShare = SHELL_SHARE) {
    this.points = points;
    this.from = from;
    let c = 0;
    for (let i = 0; i < points.length; i++) {
      this.cum.push(c);
      if (i + 1 < points.length) c += stepWeight(points[i], points[i + 1]);
    }
    for (let i = from; i < points.length; i++) {
      const c = chapterOf(points[i].kind);
      const shell = points[i].kind >= HE_WD && points[i].t <= shellUntil;
      const last = this.chapters[this.chapters.length - 1];
      if (last && last.kind === c && !!last.shell === shell) last.last = i;
      else this.chapters.push({ kind: c, first: i, last: i, share: 0, start: 0, ...(shell ? { shell } : {}) });
    }
    // (a jump from a burning chapter into the next: its last point a chapter of its own, the step on from it its showing)
    for (let n = 0; n + 1 < this.chapters.length; n++) {
      const c = this.chapters[n], next = this.chapters[n + 1];
      if (c.kind >= HE_WD || next.kind >= HE_WD || c.last <= c.first) continue;
      if (stepWeight(points[c.last], points[next.first]) < EVENT_WEIGHT) continue;
      this.chapters.splice(n + 1, 0, { kind: c.kind, first: c.last, last: c.last, share: 0, start: 0, event: true });
      c.last -= 1;
      n++;
    }
    // (a chapter's share as the square root of its steps: the long climbs given more, the brief ones never lost; what is
    // left at the end, which only cools, a tenth; the shell it threw off, SHELL_SHARE; a jump, EVENT_SHARE)
    const left = this.chapters.filter((c) => c.kind >= HE_WD && !c.shell).length;
    const shells = this.chapters.filter((c) => c.shell).length;
    const events = this.chapters.filter((c) => c.event).length;
    const burning = 1 - REMNANT_SHARE * left - shellShare * shells - EVENT_SHARE * events;
    const weights = this.chapters.map((c) => (c.kind >= HE_WD || c.event ? 0 : Math.sqrt(c.last - c.first + 1)));
    const shares = weights.map(() => 0);
    // (those below the floor held at it, those above the most at that, the rest of the room shared by weight, until none
    // is out; with too few chapters for the most to hold, the most is let go)
    const nBurning = weights.filter((w) => w > 0).length;
    const most = SHARE_MOST * nBurning >= 1 ? SHARE_MOST : 1;
    const floored = new Set<number>(), capped = new Set<number>();
    for (;;) {
      const free = weights.map((_, j) => j).filter((j) => weights[j] > 0 && !floored.has(j) && !capped.has(j));
      const room = 1 - SHARE_LEAST * floored.size - most * capped.size, sum = free.reduce((a, j) => a + weights[j], 0);
      let more = false;
      for (const j of free) shares[j] = (room * weights[j]) / sum;
      for (const j of free) {
        if (shares[j] < SHARE_LEAST) { floored.add(j); more = true; } else if (shares[j] > most) { capped.add(j); more = true; }
      }
      if (!more || free.length === 0) break;
    }
    for (const j of floored) shares[j] = SHARE_LEAST;
    for (const j of capped) shares[j] = most;
    // (every chapter held at the floor or the most, what room is left goes to those at the most, by weight: the most let go
    // before a step held out. A red dwarf shown from the end of its main sequence, its one step there at the floor, its
    // two long chapters at the most, came to 0.88 of the whole, its last tenth and more a still picture)
    const given = shares.reduce((a, s, j) => a + (weights[j] > 0 ? s : 0), 0), cappedWeight = [...capped].reduce((a, j) => a + weights[j], 0);
    if (given < 1 && cappedWeight > 0) for (const j of capped) shares[j] += ((1 - given) * weights[j]) / cappedWeight;
    const anyBurning = weights.some((w) => w > 0);
    // (a life shown from what is left: its chapters shared in the same proportions)
    const fixed = REMNANT_SHARE * left + shellShare * shells + EVENT_SHARE * events;
    weights.forEach((w, j) => {
      const own = this.chapters[j].event ? EVENT_SHARE : this.chapters[j].shell ? shellShare : REMNANT_SHARE;
      shares[j] = w > 0 ? shares[j] * burning : anyBurning ? own : own / fixed;
    });
    let start = 0;
    this.chapters.forEach((c, k) => { c.share = shares[k]; c.start = start; start += shares[k]; });
  }

  /** the life at u of the showing (0 its start, 1 its end) */
  at(u: number): LifeMoment {
    const x = Math.min(1, Math.max(0, u));
    let k = 0;
    while (k < this.chapters.length - 1 && x >= this.chapters[k + 1].start) k++;
    const c = this.chapters[k];
    // (within a chapter, step by step, each as long as what changes in it; across into the next chapter's first point at its end)
    const next = k + 1 < this.chapters.length ? this.chapters[k + 1].first : c.last;
    const along = c.share > 0 ? Math.min(1, Math.max(0, (x - c.start) / c.share)) : 1;
    const want = this.cum[c.first] + along * (this.cum[next] - this.cum[c.first]);
    let lo = c.first, hi = next;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid] <= want) lo = mid;
      else hi = mid;
    }
    const i = Math.min(lo, this.points.length - 1);
    const span = i + 1 < this.points.length ? this.cum[i + 1] - this.cum[i] : 0;
    const f = span > 0 ? Math.min(1, Math.max(0, (want - this.cum[i]) / span)) : 0;
    return this.moment(i, c.event ? f * f * (3 - 2 * f) : f);
  }

  /** where in the showing point `i` is shown: its chapter's start, and as far through it as its steps have taken (0 before the first shown, 1 after the last) */
  uOf(i: number): number {
    const k = this.chapters.findIndex((c) => i >= c.first && i <= c.last);
    if (k < 0) return i < this.from ? 0 : 1;
    const c = this.chapters[k];
    const next = k + 1 < this.chapters.length ? this.chapters[k + 1].first : c.last;
    const span = this.cum[next] - this.cum[c.first];
    return c.start + (span > 0 ? (this.cum[i] - this.cum[c.first]) / span : 0) * c.share;
  }

  /** the state between point i and the next, f of the way: luminosity and radius as their logarithms, the rest straight */
  moment(i: number, f: number): LifeMoment {
    const a = this.points[i], b = this.points[Math.min(i + 1, this.points.length - 1)];
    const kind = f < 1 ? a.kind : b.kind;
    const l = Math.exp(Math.log(a.l) + (Math.log(b.l) - Math.log(a.l)) * f);
    const r = Math.exp(Math.log(a.r) + (Math.log(b.r) - Math.log(a.r)) * f);
    return { i, f, t: a.t + (b.t - a.t) * f, kind, mt: a.mt + (b.mt - a.mt) * f, l, r, teff: teff(l, r) };
  }

  /** the last point: what the star ends as */
  get end(): LifePoint {
    return this.points[this.points.length - 1];
  }
}

/**
 * Where a star now is in a life of its mass: the point (still burning, not a remnant) nearest its luminosity and
 * temperature on the Hertzsprung-Russell diagram (in decades of luminosity and tenths of a decade of temperature, so
 * that a star's colour counts as much as its light). A Sun-like star near its start; a red supergiant near its end.
 */
export function nearestNow(points: LifePoint[], l: number, t: number): number {
  let best = 0, bestD = Infinity;
  const ll = Math.log10(l), lt = Math.log10(t);
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.kind >= HE_WD) break;
    const d = (Math.log10(p.l) - ll) ** 2 + (10 * (Math.log10(teff(p.l, p.r)) - lt)) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

/** whether the life ends in a supernova (a neutron star, a black hole, or nothing left of a star that blew up) */
export function endsInSupernova(points: LifePoint[]): boolean {
  const e = points[points.length - 1].kind;
  return e === NEUTRON_STAR || e === BLACK_HOLE || e === NOTHING;
}

/**
 * The life from time `t` on (Myr since the zero-age main sequence): its first point put at t exactly, between the two
 * it falls between (light and size as their logarithms), so that a star of known age (the Sun, 4.57 billion years)
 * starts where it is, not at the step before.
 */
export function lifeFrom(points: LifePoint[], t: number): LifePoint[] {
  const k = points.findIndex((p) => p.t > t);
  if (k <= 0) return k === 0 ? points.slice() : points.slice(-1);
  const a = points[k - 1], b = points[k];
  const f = (t - a.t) / (b.t - a.t);
  const lerpLog = (x: number, y: number) => Math.exp(Math.log(x) + (Math.log(y) - Math.log(x)) * f);
  const first: LifePoint = { t, kind: a.kind, mt: a.mt + (b.mt - a.mt) * f, mc: a.mc + (b.mc - a.mc) * f, l: lerpLog(a.l, b.l), r: lerpLog(a.r, b.r) };
  return [first, ...points.slice(k)];
}

/**
 * The state of a life at time `t` (Myr), between the two points it falls between as `lifeFrom` puts it (light and size as
 * their logarithms, the rest straight; the kind of the point before). Before the first point, the first; after the last,
 * the last.
 */
export function pointAt(points: LifePoint[], t: number): LifePoint {
  const k = points.findIndex((p) => p.t > t);
  if (k === 0) return { ...points[0] };
  if (k < 0) return { ...points[points.length - 1], t };
  const a = points[k - 1], b = points[k];
  const f = (t - a.t) / (b.t - a.t);
  const lerpLog = (x: number, y: number) => Math.exp(Math.log(x) + (Math.log(y) - Math.log(x)) * f);
  return { t, kind: a.kind, mt: a.mt + (b.mt - a.mt) * f, mc: a.mc + (b.mc - a.mc) * f, l: lerpLog(a.l, b.l), r: lerpLog(a.r, b.r) };
}

/**
 * The life with the first `years` of what it leaves drawn out, for the shell it throws off to be shown (a planetary
 * nebula, a supernova remnant: src/sim/StarShell.ts): `n` points after the first point of what is left, at times growing
 * as a geometric series from `first` to `years` years after it, so that the showing (step by step within a chapter: see
 * `at`) goes through the shell's age on a logarithmic axis, its first weeks and its last thousands of years each given
 * their time. The points of what is left before then are given way to; the rest kept. `until`: the time (Myr) of the last
 * of them, for the timeline's `shellUntil`. A life that leaves nothing behind it, or starts from what is left, as it is.
 */
export function withShell(points: LifePoint[], first: number, years: number, n = 60): { points: LifePoint[]; until: number } {
  const k = points.findIndex((p) => p.kind >= HE_WD);
  if (k <= 0) return { points, until: -Infinity };
  const t0 = points[k].t, until = t0 + years / 1e6;
  const drawn: LifePoint[] = [];
  for (let j = 0; j < n; j++) drawn.push(pointAt(points, j === n - 1 ? until : t0 + (first * (years / first) ** (j / (n - 1))) / 1e6));
  return { points: [...points.slice(0, k + 1), ...drawn, ...points.slice(k + 1).filter((p) => p.t > until)], until };
}

/** how far a point is from a star's light `l` (L☉) and temperature `t` (K) on the HR diagram, as `nearestNow` measures it */
function hrDistance(p: LifePoint, ll: number, lt: number): number {
  return (Math.log10(p.l) - ll) ** 2 + (10 * (Math.log10(teff(p.l, p.r)) - lt)) ** 2;
}

/** the nearest burning point of a life to (l, t), and how near */
function nearestOf(points: LifePoint[], ll: number, lt: number): { i: number; d: number } {
  let i = 0, d = Infinity;
  for (let k = 0; k < points.length; k++) {
    if (points[k].kind >= HE_WD) break;
    const dk = hrDistance(points[k], ll, lt);
    if (dk < d) { d = dk; i = k; }
  }
  return { i, d };
}

/**
 * A star's mass from its light and colour, as astronomers weigh a star that has no partner to weigh it by: the mass
 * whose life (StarLife) passes nearest where it is on the Hertzsprung-Russell diagram, and the point of that life
 * nearest it (where the star is in its life now). Masses from 0.1 to 100 M☉ three per cent apart, then a tenth of
 * that round the best. (At the Sun's metallicity: a star poorer in metals, as Arcturus, is hotter for its mass and
 * comes out heavier than it is.)
 */
export function fitMass(l: number, t: number, lives: (m: number) => LifePoint[]): { m: number; life: LifePoint[]; now: number; off: number } {
  const ll = Math.log10(l), lt = Math.log10(t);
  let best = { m: 1, life: [] as LifePoint[], now: 0, off: Infinity };
  const tryMass = (m: number) => {
    const life = lives(m), n = nearestOf(life, ll, lt);
    if (n.d < best.off) best = { m, life, now: n.i, off: n.d };
  };
  for (let m = 0.1; m <= 100; m *= 1.03) tryMass(m);
  const around = best.m;
  for (let k = -10; k <= 10; k++) if (k !== 0) tryMass(around * 1.003 ** k);
  return { ...best, off: Math.sqrt(best.off) };
}
