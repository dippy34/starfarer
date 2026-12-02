/**
 * God mode at the galaxies: live physics for whole galaxies, on its own clock of billions of years.
 *
 * A change to a galaxy (its mass, moving or throwing it, taking it away) starts it for the galaxy's group:
 * every galaxy weighed in our data within `GROUP_REACH` of it is a member, its centre moving as van der
 * Marel et al. (2012) move them (src/sim/GalaxyDynamics.ts). The Milky Way, M31 and M33 move as measured
 * (their velocities in the Galactocentric rest frame); a galaxy whose motion is not measured starts at rest
 * there. A galaxy not weighed within `RIDE_REACH` of a member rides with it (keeping its place relative to
 * the member that pulls it most: its own orbit is not in the data); one farther out stays where it is.
 *
 * A galaxy made in god mode (src/universe/MadeGalaxy.ts) is weighed by the stars it was made with; made
 * while the simulation runs, it joins it (`join`), at rest beside the galaxy it was made by.
 *
 * The biggest `STAR_GALAXIES` members, and any galaxy made, are drawn as stars (src/render/GalaxySwarm.ts): each galaxy's stars
 * are sampled from its own look (src/render/GalaxiesLayer.ts, the Milky Way from its model), and keep
 * their places about its centre while nothing disturbs it (as the drawn galaxies do: their turning is not
 * shown); once another galaxy's tide at its edge reaches `WAKE_TIDE` of its own pull there, its stars are
 * set going on their orbits (a disc's on circles, a bulge's with its dispersion) and from then on each is
 * moved by the pull of every galaxy.
 *
 * What is shown is seen from the Milky Way: positions are measured from its centre, which stays where it
 * is (and with it the Sun, and the sky as we know it), unless it has been taken away.
 *
 * Units here are the simulation's: kpc, kpc/Gyr, Gyr, solar masses; galactocentric axes (src/universe/Galaxy.ts).
 */
import { Vector3 } from 'three';
import { KPC, PC } from '../core/units';
import type { UPos } from '../core/upos';
import type { GalaxyModel } from '../render/GalaxiesLayer';
import {
  type Centre, centreStep, G, Merging, rng, settle, SpheroidSigma, STAR_STEP, StarPull, spinOf, stepCentres, stepStars, type Vec,
} from '../sim/GalaxyDynamics';
import { Galaxy } from '../universe/Galaxies';
import { GALAXY, sampleMilkyWay } from '../universe/Galaxy';
import { type MassEntry, weigh, type Weighed } from '../universe/GalaxyMass';
import type { MilkyWay } from '../universe/MilkyWay';

export type GalaxyObj = Galaxy | MilkyWay;

/** a change to a galaxy brings in the weighed galaxies within this (kpc): its group (the Local Group's big three are within 900 kpc of one another) */
export const GROUP_REACH = 1500;
/** a galaxy not weighed rides with a member within this (kpc) */
export const RIDE_REACH = 300;
/** this many of the members, the heaviest in stars, are drawn as stars */
export const STAR_GALAXIES = 3;
/** a galaxy's stars are set going once another's tide at its edge is this share of its own pull there */
export const WAKE_TIDE = 0.01;
/** the most the centres are stepped at once while no stars are going (Gyr) */
const CENTRE_STEP_MOST = 0.01;

/** A galaxy taking part: weighed, with its centre in the simulation. */
export interface Member {
  readonly obj: GalaxyObj;
  readonly name: string;
  readonly weighed: Weighed;
  /** its sphere in the galaxies' orbits; its mass is the weighed one times `scale` */
  readonly centre: Centre;
  /** where it was (galactocentric kpc) */
  readonly home: Vec;
  /** its place in the app as it was, to the last bit, for Back to reality */
  readonly was: UPos;
  /** the way its disc turns (galactocentric unit vector, by the right hand) */
  readonly spin: Vec;
  /** whether the way it turns is measured (else taken: see `spinFor`) */
  readonly spinMeasured: boolean;
  /** its mass as a multiple of its own (the Mass power) */
  scale: number;
  /** its pull on stars, when it has stars of its own drawn */
  pull: StarPull | null;
  sigma: SpheroidSigma | null;
  /** its stars, [from, to) in the arrays; `awake`: set going (else they keep their places about its centre) */
  stars: { from: number; to: number; awake: boolean; radius: number } | null;
}

/** How a pair of members is watched for what happens (`GalaxyLive.notice`): see `GalaxyLive.pairWatch`. */
export interface PairWatch { closing: boolean; merged: boolean; last: number; lastApart: number }

/** A member's centre as a change left it (galactocentric kpc and kpc/Gyr), by its place among the members; `joined`: it joined with that change (a galaxy made). */
export interface ChangedCentre { i: number; joined: boolean; pos: Vec; vel: Vec; scale: number; on: boolean }

/**
 * A change, as a link replays it (src/app/GalaxyGod.ts): when (the galaxies' clock stands while a change is made, so
 * each is made at one moment), and the members it left otherwise than it found them.
 */
export interface JournalEntry { t: number; changed: ChangedCentre[] }

/** a member's centre as it stands (to tell later what a change did to it) */
interface CentreNow { pos: Vec; vel: Vec; scale: number; on: boolean }
const nowOf = (m: Member): CentreNow => ({ pos: [...m.centre.pos] as Vec, vel: [...m.centre.vel] as Vec, scale: m.scale, on: m.centre.on });
const same3 = (a: Vec, b: Vec) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

/** What a galaxy simulation was at one moment (GalaxyLive.snapshot), to go back to. */
export interface GalaxyState {
  readonly t: number;
  readonly centres: readonly { pos: Vec; vel: Vec; on: boolean; scale: number; awake: boolean }[];
  readonly pos: Float64Array;
  readonly vel: Float64Array;
  readonly log: number;
  readonly pairs: readonly [string, { lastApart: number; merged: boolean; last: number; closing: boolean }][];
  /** the journal's length, and the change under way (see `GalaxyLive.journal`) */
  readonly journal: number;
  readonly mark: { t: number; centres: readonly CentreNow[] } | null;
}

/** A galaxy not weighed that keeps its place relative to the member that pulls it most. */
export interface Rider { readonly obj: GalaxyObj; readonly host: Member; readonly offset: Vec; readonly home: Vec; readonly was: UPos }

/** What the galaxies are, for god mode: the catalogue, our galaxy, the masses (galaxies made are weighed into it), and each galaxy's look. */
export interface GalaxyWorld {
  readonly galaxies: readonly Galaxy[];
  readonly milkyWay: MilkyWay;
  readonly masses: Map<string, MassEntry>;
  readonly model: (g: Galaxy) => GalaxyModel;
}

/** where a galaxy is, galactocentric kpc */
export function galactocentric(obj: GalaxyObj): Vec {
  return galOfIcrf(obj.upos.toVector3(new Vector3()));
}

/** a place in the app's frame (heliocentric ICRF metres) as galactocentric kpc */
export function galOfIcrf(p: Vector3): Vec {
  const v = p.clone().multiplyScalar(1 / PC);
  GALAXY.toGal(v, v);
  return [v.x / 1000, v.y / 1000, v.z / 1000];
}

/** a direction or a difference in the app's axes, in galactocentric axes (no shift) */
export function galDir(v: Vector3): Vec {
  const g = GALAXY.dirToGal(v.clone());
  return [g.x, g.y, g.z];
}

/** a galactocentric place (kpc) as the app's (heliocentric ICRF metres) */
export function icrfOf(p: Vec, out = new Vector3()): Vector3 {
  return GALAXY.toIcrf(out.set(p[0] * 1000, p[1] * 1000, p[2] * 1000), out).multiplyScalar(PC);
}

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const same = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const len = (a: Vec) => Math.hypot(a[0], a[1], a[2]);
const toGalDir = (v: Vector3): Vec => { const g = GALAXY.dirToGal(v.clone()); return [g.x, g.y, g.z]; };

/**
 * The way a galaxy's disc turns: the Milky Way's (clockwise seen from the north Galactic pole); one whose
 * side coming towards us is measured, by it (M31, M33: van der Marel et al. 2012 table 1); any other one
 * taken to turn about its drawn axis pointing away from us (not measured: an assumption).
 */
export function spinFor(obj: GalaxyObj, w: Weighed): { spin: Vec; measured: boolean } {
  if (!(obj instanceof Galaxy)) return { spin: [0, 0, -1], measured: true };
  if (w.approaching !== null) {
    const s = spinOf({ major: obj.major.toArray() as Vec, normal: obj.normal.toArray() as Vec }, obj.data.paDeg, w.approaching, obj.upos.toVector3(new Vector3()).normalize().toArray() as Vec);
    return { spin: toGalDir(new Vector3(...s)), measured: true };
  }
  return { spin: toGalDir(obj.normal), measured: false };
}

export class GalaxyLive {
  members: Member[] = [];
  riders: Rider[] = [];
  /** time since it began (Gyr) */
  t = 0;
  /** the stars: place and velocity (galactocentric kpc and kpc/Gyr; while asleep, place about its centre), kind (0 disc, 1 spheroid), part (for colours) */
  pos = new Float64Array(0);
  vel = new Float64Array(0);
  kind = new Uint8Array(0);
  part = new Uint8Array(0);
  /** each member's stars' whole light (L☉, V) */
  light: number[] = [];
  /** what has happened, oldest first: when (Gyr) and what */
  readonly log: { t: number; text: string }[] = [];
  /** the galaxy whose change began it (null: none runs) */
  acted: GalaxyObj | null = null;
  /** galaxies taken away for good (made, and taken away again: src/app/GalaxyGod.ts): never members, never riders */
  readonly away = new Set<GalaxyObj>();
  /** galaxies a replay makes later on (src/app/GalaxyGod.ts, a link's): not members until they join */
  readonly waiting = new Set<GalaxyObj>();
  /**
   * What was changed and when, oldest first (each change at one moment: the clock stands while it is made): what a
   * link replays, so that the stars of the page that opens it go through what they went through here.
   */
  readonly journal: JournalEntry[] = [];
  /** the change under way: the members as they were before it, and when (into the journal as time goes on) */
  private mark: { t: number; centres: CentreNow[] } | null = null;
  /** whether the journal holds every change since it began (one opened from a link that kept none does not: its own links then keep none) */
  journalKept = true;
  /**
   * The stars' accelerations as the last step ended (3 a star), and what they were worked out for: the members that pull
   * them (by place, in order), whose stars were set going, their masses and where their centres were. A step that begins
   * with all of that as it was begins with these, to the last bit (`stepStars`); anything else, and they are worked out.
   */
  private acc = new Float64Array(0);
  private accFor: { on: number[]; awake: number[]; scale: number[]; at: number[] } | null = null;
  private pairs = new Map<string, { merging: Merging; last: number; closing: boolean }>();

  constructor(readonly world: GalaxyWorld) {}

  get on(): boolean { return this.members.length > 0; }

  /** the member that is this galaxy, if any */
  member(obj: GalaxyObj): Member | undefined { return this.members.find((m) => m.obj === obj); }

  /**
   * The weighed galaxies and the riders of `acted`'s group, its stars drawn from `budget` in all (`drawn`:
   * which members are drawn as stars, where a link says; else the heaviest and any made); nothing moves yet.
   */
  begin(acted: GalaxyObj, budget: number, drawn?: (m: Member) => boolean): void {
    this.end();
    this.acted = acted;
    const all: GalaxyObj[] = [this.world.milkyWay, ...this.world.galaxies].filter((o) => !this.away.has(o) && !this.waiting.has(o));
    const at = galactocentric(acted);
    const near = all.filter((o) => len(sub(galactocentric(o), at)) <= GROUP_REACH);
    for (const o of near) {
      const e = this.world.masses.get(o.name);
      if (!e) continue;
      const shape = o instanceof Galaxy ? shapeOf(this.world.model(o), o) : { spheroid: 0, rd: 3, re: 0.6 };
      const w = weigh(e, shape);
      const home = galactocentric(o);
      const { spin, measured } = spinFor(o, w);
      this.members.push({
        obj: o, name: o.name, weighed: w, home, was: o.upos.clone(), spin, spinMeasured: measured, scale: 1, pull: null, sigma: null, stars: null,
        centre: { halo: { mass: w.whole.mass, a: w.whole.a }, pos: [...home], vel: w.vel ? [...w.vel] : [0, 0, 0], on: true },
      });
    }
    for (const o of near) {
      if (this.member(o)) continue;
      const p = galactocentric(o);
      let host: Member | null = null, best = 0;
      for (const m of this.members) {
        const d = len(sub(m.home, p));
        const pull = m.weighed.mVir / (d * d);
        if (d <= RIDE_REACH && pull > best) { best = pull; host = m; }
      }
      if (host) this.riders.push({ obj: o, host, offset: sub(p, host.home), home: p, was: o.upos.clone() });
    }
    this.drawStars(budget, drawn);
  }

  /** The heaviest members' stars, and any made galaxy's, sampled from their looks; `budget` shared by the square root of their stars' masses. */
  private drawStars(budget: number, pick?: (m: Member) => boolean): void {
    const heaviest = [...this.members].sort((a, b) => b.weighed.stars - a.weighed.stars).slice(0, STAR_GALAXIES);
    const drawn = this.members.filter(pick ?? ((m) => heaviest.includes(m) || m.weighed.from === 'made'));
    const weights = drawn.map((m) => Math.sqrt(m.weighed.stars));
    const sum = weights.reduce((a, b) => a + b, 0);
    const counts = drawn.map((_, i) => Math.max(500, Math.round((budget * weights[i]) / sum)));
    const n = counts.reduce((a, b) => a + b, 0);
    this.pos = new Float64Array(3 * n);
    this.vel = new Float64Array(3 * n);
    this.kind = new Uint8Array(n);
    this.part = new Uint8Array(n);
    this.light = this.members.map(() => 0);
    let from = 0;
    drawn.forEach((m, k) => {
      this.sampleStars(m, from, counts[k]);
      from += counts[k];
    });
  }

  /** a member's `count` stars at [from, from + count) of the arrays: sampled from its look about its centre, asleep */
  private sampleStars(m: Member, from: number, count: number): void {
    const r = rng(1 + this.members.indexOf(m) * 7919);
    if (m.obj instanceof Galaxy) {
      const model = this.world.model(m.obj), g = m.obj;
      const R = g.radius / KPC;
      const axes = [g.major, g.minor, g.normal].map(toGalDir);
      let i = from;
      const gen = model.sample(count, r, (x, y, z, comp) => {
        for (let d = 0; d < 3; d++) this.pos[3 * i + d] = R * (x * axes[0][d] + y * axes[1][d] + z * axes[2][d]);
        this.kind[i] = comp === 0 ? 1 : 0;
        this.part[i] = comp;
        i++;
      });
      while (!gen.next().done) { /* (all at once) */ }
      // (a look that ran out of tries leaves the rest at the centre, unseen)
      this.light[this.members.indexOf(m)] = galaxyLight(g);
    } else {
      this.light[this.members.indexOf(m)] = sampleMilkyWay(count, r, this.pos, this.kind, this.part, from);
    }
    m.pull = new StarPull(m.weighed.parts);
    m.pull.scale = m.scale;
    m.sigma = m.weighed.parts.bulge.mass > 0 ? new SpheroidSigma(m.weighed.parts.bulge, m.pull) : null;
    m.stars = { from, to: from + count, awake: false, radius: m.obj.radius / KPC };
  }

  /** the star arrays `n` stars longer (what is in them kept) */
  private grow(n: number): void {
    const more = <T extends Float64Array | Uint8Array>(a: T, k: number): T => {
      const b = new (a.constructor as new (len: number) => T)(a.length + k);
      b.set(a);
      return b;
    };
    this.pos = more(this.pos, 3 * n);
    this.vel = more(this.vel, 3 * n);
    this.kind = more(this.kind, n);
    this.part = more(this.part, n);
  }

  /**
   * A galaxy made while the simulation runs (god mode's Add) joins it: where it is shown, at rest beside
   * `near` (moving as it moves), weighed by the stars it was made with, its stars drawn (a made galaxy's
   * always are) as its share of `budget`, as `drawStars` shares it. Null if it is not weighed.
   */
  join(obj: Galaxy, near: Member | null, budget: number): Member | null {
    const had = this.member(obj);
    if (had) return had;
    this.waiting.delete(obj);
    const e = this.world.masses.get(obj.name);
    if (!e) return null;
    const w = weigh(e, shapeOf(this.world.model(obj), obj));
    const home = galactocentric(obj);
    // (the simulation's frame moves with the Milky Way's centre where it has moved: what is shown is seen from it)
    const a = this.anchor();
    const pos = home.map((x, k) => x + (a ? a.centre.pos[k] - a.home[k] : 0)) as Vec;
    const vel = [...(near ?? a)?.centre.vel ?? [0, 0, 0]] as Vec;
    const { spin, measured } = spinFor(obj, w);
    const m: Member = {
      obj, name: obj.name, weighed: w, home, was: obj.upos.clone(), spin, spinMeasured: measured, scale: 1, pull: null, sigma: null, stars: null,
      centre: { halo: { mass: w.whole.mass, a: w.whole.a }, pos, vel, on: true },
    };
    this.members.push(m);
    this.light.push(0);
    const drawn = this.members.filter((x) => x.stars || x === m);
    const sum = drawn.reduce((s, x) => s + Math.sqrt(x.weighed.stars), 0);
    const count = Math.max(500, Math.round((budget * Math.sqrt(w.stars)) / sum));
    const from = this.kind.length;
    this.grow(count);
    this.sampleStars(m, from, count);
    return m;
  }

  /** The member that the view is seen from: the Milky Way, unless it has been taken away. */
  private anchor(): Member | null {
    const mw = this.members.find((m) => !(m.obj instanceof Galaxy));
    return mw && mw.centre.on ? mw : null;
  }

  /** where a member is as shown (galactocentric kpc, seen from the Milky Way) */
  shown(m: Member, out: Vec = [0, 0, 0]): Vec {
    const a = this.anchor();
    for (let d = 0; d < 3; d++) out[d] = m.centre.pos[d] - (a ? a.centre.pos[d] - a.home[d] : 0);
    return out;
  }

  /**
   * Time goes on by `dt` (Gyr), in steps; `budgetMs`: the most time it may take (ms) before it gives up
   * the rest (it has then managed less than asked: the return is how much). Wakes stars, notes closest
   * approaches and mergers.
   */
  advance(dt: number, budgetMs = Infinity): number {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    // (time goes on: the change made while it stood is what it is)
    this.settleMark();
    let done = 0;
    const cs = this.members.map((m) => m.centre);
    // (however little is asked, it is gone through: a step of what is left, never none)
    while (done < dt) {
      const awake = this.members.some((m) => m.stars?.awake && m.centre.on);
      const h = Math.min(dt - done, centreStep(cs, awake ? STAR_STEP : CENTRE_STEP_MOST, 0.02));
      if (!(h > 0)) break;
      const before = cs.map((c) => [...c.pos] as Vec);
      stepCentres(cs, h);
      if (awake) this.stepAwake(before, h);
      this.t += h;
      done += h;
      this.notice();
      this.wake();
      if (typeof performance !== 'undefined' && performance.now() - t0 > budgetMs) break;
    }
    return done;
  }

  private stepAwake(before: Vec[], h: number): void {
    const on = this.members.filter((m) => m.centre.on && m.pull);
    const idx = on.map((m) => this.members.indexOf(m));
    const pulls = on.map((m) => m.pull!), c0 = idx.map((i) => before[i]), c1 = on.map((m) => m.centre.pos);
    // (stars are pulled by the members drawn as stars; the others pull them as their whole spheres)
    const rest = this.members.filter((m) => m.centre.on && !m.pull);
    const awake = on.filter((m) => m.stars?.awake).map((m) => this.members.indexOf(m));
    // (the accelerations the last step ended with are this one's to begin with if nothing they were worked out for has
    // changed since: the same members pulling, the same stars set going, the same masses, every centre where it was)
    const k = this.accFor;
    const fresh = !!k && this.acc.length === this.pos.length && same(k.on, idx) && same(k.awake, awake) && on.every((m, i) => k.scale[i] === m.scale)
      && c0.every((c, i) => c[0] === k.at[3 * i] && c[1] === k.at[3 * i + 1] && c[2] === k.at[3 * i + 2]);
    if (this.acc.length !== this.pos.length) this.acc = new Float64Array(this.pos.length);
    for (const m of on) {
      if (!m.stars?.awake) continue;
      stepStars(this.pos, this.vel, m.stars.from, m.stars.to, pulls, c0, c1, h, this.acc, fresh);
      if (rest.length) this.kickByWholes(m.stars.from, m.stars.to, rest, h);
    }
    this.accFor = { on: idx, awake, scale: on.map((m) => m.scale), at: c1.flatMap((c) => [c[0], c[1], c[2]]) };
  }

  /** the pull of members not drawn as stars, as their whole Hernquist spheres, on stars [from, to) for a step h (one kick) */
  private kickByWholes(from: number, to: number, rest: Member[], h: number): void {
    // (their centres and masses taken out once, and the stars' arrays held, so that the loop over every star is plain
    // arithmetic: it is a good part of what a step of the stars costs)
    const n = rest.length, cx = new Float64Array(n), cy = new Float64Array(n), cz = new Float64Array(n), gm = new Float64Array(n), sa = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const c = rest[k].centre;
      cx[k] = c.pos[0]; cy[k] = c.pos[1]; cz[k] = c.pos[2];
      gm[k] = G * c.halo.mass * h; sa[k] = c.halo.a;
    }
    const pos = this.pos, vel = this.vel;
    for (let i = from; i < to; i++) {
      const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
      let ax = 0, ay = 0, az = 0;
      for (let k = 0; k < n; k++) {
        const dx = cx[k] - x, dy = cy[k] - y, dz = cz[k] - z;
        const r = Math.sqrt(dx * dx + dy * dy + dz * dz) + 0.25;
        const q = r + sa[k];
        const f = gm[k] / (q * q * r);
        ax += f * dx; ay += f * dy; az += f * dz;
      }
      vel[3 * i] += ax; vel[3 * i + 1] += ay; vel[3 * i + 2] += az;
    }
  }

  /** stars set going where another galaxy's tide has reached them */
  private wake(): void {
    for (const m of this.members) {
      const s = m.stars;
      if (!s || s.awake || !m.centre.on || !m.pull) continue;
      const own = m.pull.pull(s.radius);
      for (const o of this.members) {
        if (o === m || !o.centre.on) continue;
        const d = Math.max(len(sub(o.centre.pos, m.centre.pos)), 1);
        const inside = (o.centre.halo.mass * d * d) / ((d + o.centre.halo.a) * (d + o.centre.halo.a));
        if ((2 * G * inside * s.radius) / (d * d * d) >= WAKE_TIDE * own) { this.wakeStars(m); break; }
      }
    }
  }

  /** a member's stars set going: on their orbits about its centre, moving with it */
  wakeStars(m: Member): void {
    const s = m.stars;
    if (!s || s.awake || !m.pull) return;
    const n = s.to - s.from;
    const rel = this.pos.subarray(3 * s.from, 3 * s.to), vel = this.vel.subarray(3 * s.from, 3 * s.to);
    settle(m.pull, m.sigma, m.spin, rel, this.kind.subarray(s.from, s.to), vel, 17 + s.from);
    for (let i = 0; i < n; i++) for (let d = 0; d < 3; d++) {
      rel[3 * i + d] += m.centre.pos[d];
      vel[3 * i + d] += m.centre.vel[d];
    }
    s.awake = true;
  }

  /** closest approaches and mergers of the members, as they happen */
  private notice(): void {
    for (let i = 0; i < this.members.length; i++) for (let j = i + 1; j < this.members.length; j++) {
      const a = this.members[i], b = this.members[j];
      if (!a.centre.on || !b.centre.on) continue;
      const key = `${i}:${j}`;
      const r = len(sub(a.centre.pos, b.centre.pos));
      let p = this.pairs.get(key);
      // (a pair first looked at is not yet closing in: taken to be, a closest approach was told the first step they were apart)
      if (!p) { p = { merging: new Merging(), last: r, closing: false }; this.pairs.set(key, p); }
      const closing = r < p.last;
      // (a closest approach within three times the larger one's size: one worth telling)
      if (p.closing && !closing && r < 3 * Math.max(a.obj.radius, b.obj.radius) / KPC + 50) this.log.push({ t: this.t, text: `closest:${i}:${j}:${r}` });
      const was = p.merging.merged;
      p.merging.see(this.t, r);
      if (!was && p.merging.merged) this.log.push({ t: p.merging.lastApart, text: `merged:${i}:${j}` });
      p.closing = closing;
      p.last = r;
    }
  }

  /** whether two members have merged (van der Marel et al.: within 5 kpc for a Gyr) */
  merged(a: Member, b: Member): boolean {
    const i = this.members.indexOf(a), j = this.members.indexOf(b);
    return !!this.pairs.get(`${Math.min(i, j)}:${Math.max(i, j)}`)?.merging.merged;
  }

  // ---- the powers ----

  /** Mass: the member's mass (all its parts) as `scale` times its own */
  setScale(m: Member, scale: number): void {
    m.scale = scale;
    m.centre.halo.mass = m.weighed.whole.mass * scale;
    if (m.pull) m.pull.scale = scale;
    if (m.sigma && m.pull) m.sigma = new SpheroidSigma(m.weighed.parts.bulge, m.pull);
  }

  /** Move: the member to `to` as shown (galactocentric kpc), its stars with it */
  moveTo(m: Member, to: Vec): void {
    const now = this.shown(m);
    const d = sub(to, now);
    for (let k = 0; k < 3; k++) m.centre.pos[k] += d[k];
    if (m.stars?.awake) for (let i = m.stars.from; i < m.stars.to; i++) for (let k = 0; k < 3; k++) this.pos[3 * i + k] += d[k];
  }

  /** A member's centre put where, and moving as, a change left it (a link's replay: galactocentric kpc and kpc/Gyr), its stars with it if set going. */
  putCentre(m: Member, pos: Vec, vel: Vec): void {
    const dp = sub(pos, m.centre.pos), dv = sub(vel, m.centre.vel);
    m.centre.pos = [pos[0], pos[1], pos[2]];
    m.centre.vel = [vel[0], vel[1], vel[2]];
    if (m.stars?.awake) for (let i = m.stars.from; i < m.stars.to; i++) for (let k = 0; k < 3; k++) { this.pos[3 * i + k] += dp[k]; this.vel[3 * i + k] += dv[k]; }
  }

  // ---- what was changed, and when (a link replays it) ----

  /** A change begins (the clock standing): the members as they are, to tell what it did when time goes on or the next begins. */
  markChange(): void {
    this.settleMark();
    this.mark = { t: this.t, centres: this.members.map(nowOf) };
  }

  /** the change under way into the journal, if it changed anything */
  private settleMark(): void {
    const e = this.pending();
    this.mark = null;
    if (e) this.journal.push(e);
  }

  /** the change under way as the journal would have it (null: none, or it changed nothing) */
  private pending(): JournalEntry | null {
    const k = this.mark;
    if (!k) return null;
    const changed: ChangedCentre[] = [];
    this.members.forEach((m, i) => {
      const was = k.centres[i], c = m.centre;
      if (was && same3(was.pos, c.pos) && same3(was.vel, c.vel) && was.scale === m.scale && was.on === c.on) return;
      changed.push({ i, joined: !was, pos: [...c.pos] as Vec, vel: [...c.vel] as Vec, scale: m.scale, on: c.on });
    });
    return changed.length ? { t: k.t, changed } : null;
  }

  /** The journal as a link had it (null: it kept none), to go on from (src/app/GalaxyGod.ts, adopt). */
  keepJournal(j: readonly JournalEntry[] | null): void {
    this.journal.length = 0;
    this.mark = null;
    this.journalKept = !!j;
    if (j) for (const e of j) this.journal.push({ t: e.t, changed: e.changed.map((c) => ({ ...c, pos: [...c.pos] as Vec, vel: [...c.vel] as Vec })) });
  }

  /** The journal as a link writes it: what was changed and when, the change under way with it. */
  journalNow(): JournalEntry[] {
    const e = this.pending();
    return e ? [...this.journal, e] : [...this.journal];
  }

  /** Throw: the member's velocity as `v` (kpc/Gyr) relative to the Milky Way, its stars with it */
  throwAt(m: Member, v: Vec): void {
    const a = this.anchor();
    const want: Vec = [v[0] + (a && a !== m ? a.centre.vel[0] : 0), v[1] + (a && a !== m ? a.centre.vel[1] : 0), v[2] + (a && a !== m ? a.centre.vel[2] : 0)];
    const d = sub(want, m.centre.vel);
    for (let k = 0; k < 3; k++) m.centre.vel[k] = want[k];
    if (m.stars?.awake) for (let i = m.stars.from; i < m.stars.to; i++) for (let k = 0; k < 3; k++) this.vel[3 * i + k] += d[k];
  }

  /** Remove: the member taken away, its stars and riders with it */
  remove(m: Member): void {
    m.centre.on = false;
  }

  /** whether a galaxy (member or rider) is taken away */
  gone(obj: GalaxyObj): boolean {
    const m = this.member(obj) ?? this.riders.find((r) => r.obj === obj)?.host;
    return !!m && !m.centre.on;
  }

  // ---- what is shown ----

  /** Each member's and rider's place as shown, set on the catalogue's objects (their upos). */
  place(): void {
    const p = new Vector3();
    const v: Vec = [0, 0, 0];
    for (const m of this.members) m.obj.upos.set(...icrfOf(this.shown(m, v), p).toArray());
    for (const r of this.riders) {
      this.shown(r.host, v);
      m3add(v, r.offset);
      r.obj.upos.set(...icrfOf(v, p).toArray());
    }
  }

  /**
   * The stars' places as shown (galactocentric kpc, from the Milky Way's centre where it was: `out`, 3 per
   * star), and whether each is shown (`seen`, 0 for a taken-away galaxy's).
   */
  starPlaces(out: Float32Array, seen: Uint8Array): void {
    const a = this.anchor();
    const shift: Vec = a ? sub(a.home, a.centre.pos) : [0, 0, 0];
    for (const m of this.members) {
      const s = m.stars;
      if (!s) continue;
      const on = m.centre.on ? 1 : 0;
      for (let i = s.from; i < s.to; i++) {
        seen[i] = on;
        for (let d = 0; d < 3; d++) out[3 * i + d] = this.pos[3 * i + d] + (s.awake ? shift[d] : m.centre.pos[d] + shift[d]);
      }
    }
  }

  /** Everything that changes as it runs, kept to come back to (Undo): the centres, the stars, the time, what has happened. */
  snapshot(): GalaxyState {
    return {
      t: this.t,
      centres: this.members.map((m) => ({ pos: [...m.centre.pos] as Vec, vel: [...m.centre.vel] as Vec, on: m.centre.on, scale: m.scale, awake: !!m.stars?.awake })),
      pos: this.pos.slice(), vel: this.vel.slice(), log: this.log.length,
      pairs: [...this.pairs].map(([k, p]) => [k, { lastApart: p.merging.lastApart, merged: p.merging.merged, last: p.last, closing: p.closing }]),
      journal: this.journal.length, mark: this.mark,
    };
  }

  /** Back to a state kept by `snapshot` (of this same simulation; a galaxy that joined since leaves it again, its stars with it). */
  restore(s: GalaxyState): void {
    if (s.centres.length < this.members.length) {
      this.members.length = s.centres.length;
      this.light.length = s.centres.length;
      const n = s.pos.length / 3;
      this.pos = this.pos.slice(0, 3 * n);
      this.vel = this.vel.slice(0, 3 * n);
      this.kind = this.kind.slice(0, n);
      this.part = this.part.slice(0, n);
    }
    this.t = s.t;
    this.members.forEach((m, k) => {
      const c = s.centres[k];
      if (!c) return;
      m.centre.pos = [...c.pos]; m.centre.vel = [...c.vel]; m.centre.on = c.on;
      this.setScale(m, c.scale);
      if (m.stars) m.stars.awake = c.awake;
    });
    this.pos.set(s.pos);
    this.vel.set(s.vel);
    this.log.length = Math.min(this.log.length, s.log);
    this.pairs.clear();
    for (const [k, p] of s.pairs) {
      const merging = new Merging();
      merging.lastApart = p.lastApart; merging.merged = p.merged;
      this.pairs.set(k, { merging, last: p.last, closing: p.closing });
    }
    // (what was changed as it was then: the changes since, undone, are not replayed; one under way then is again)
    this.journal.length = Math.min(this.journal.length, s.journal);
    this.mark = s.mark ? { t: s.mark.t, centres: [...s.mark.centres] } : null;
  }

  /** The members in this order (all of them, each once), their light with them: as a link has them (src/app/GalaxyGod.ts, adopt). */
  reorder(order: Member[]): void {
    if (order.length !== this.members.length || order.some((m) => !this.members.includes(m)) || new Set(order).size !== order.length) throw new Error('not the members');
    const light = order.map((m) => this.light[this.members.indexOf(m)]);
    this.members = order;
    this.light = light;
    this.pairs.clear();
  }

  /**
   * How what happens is watched for, each pair of members, i < j in order (null: not looked at yet): whether they
   * were closing in, whether they have merged, how far apart at the last look (kpc), the last time they were more than
   * 5 kpc apart (Gyr). As a link keeps it (src/app/GalaxyScene.ts), so that what happens next is told as it would be.
   */
  pairWatch(): (PairWatch | null)[] {
    const out: (PairWatch | null)[] = [];
    for (let i = 0; i < this.members.length; i++) for (let j = i + 1; j < this.members.length; j++) {
      const p = this.pairs.get(`${i}:${j}`);
      out.push(p ? { closing: p.closing, merged: p.merging.merged, last: p.last, lastApart: p.merging.lastApart } : null);
    }
    return out;
  }

  /** The same put back (a link's, its members in its order). */
  setPairWatch(watch: readonly (PairWatch | null)[]): void {
    this.pairs.clear();
    let k = 0;
    for (let i = 0; i < this.members.length; i++) for (let j = i + 1; j < this.members.length; j++) {
      const p = watch[k++];
      if (!p) continue;
      const merging = new Merging();
      merging.lastApart = p.lastApart;
      merging.merged = p.merged;
      this.pairs.set(`${i}:${j}`, { merging, last: p.last, closing: p.closing });
    }
  }

  /** Back to reality: every galaxy where it was, nothing simulated */
  end(): void {
    this.acted = null;
    this.journal.length = 0;
    this.mark = null;
    this.journalKept = true;
    for (const m of this.members) m.obj.upos.copy(m.was);
    for (const r of this.riders) r.obj.upos.copy(r.was);
    this.members = [];
    this.riders = [];
    this.pairs.clear();
    this.log.length = 0;
    this.t = 0;
    this.pos = new Float64Array(0);
    this.vel = new Float64Array(0);
  }
}

function m3add(a: Vec, b: Vec): void { a[0] += b[0]; a[1] += b[1]; a[2] += b[2]; }

/** A galaxy's shape for weighing it by its stars: its spheroid's share of its light, its disc's scale length and its spheroid's effective radius (kpc), from its look. */
export function shapeOf(model: GalaxyModel, g: Galaxy): { spheroid: number; rd: number; re: number } {
  const R = g.radius / KPC;
  return { spheroid: model.frac[0], rd: model.look.hr * R, re: model.look.bulgeRe * R };
}

/** A galaxy's whole light (L☉, V band) from its catalogued magnitude and distance (absolute magnitude of the Sun 4.83); 0 where none is catalogued. */
export function galaxyLight(g: Galaxy): number {
  if (g.data.vmag === null) return 0;
  const M = g.data.vmag - 5 * Math.log10(g.data.distPc / 10);
  return 10 ** (-0.4 * (M - 4.83));
}
