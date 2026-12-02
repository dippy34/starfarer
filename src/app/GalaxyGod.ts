/**
 * God mode at the galaxies, the app's side (the simulation is src/app/GalaxyLive.ts): the powers on a
 * galaxy's card (Mass, Move with Throw, Remove), the watch and the galaxies' own clock, Undo and Back to
 * reality, and what the live pill, the clock chip and the Time sheet say while galaxies are simulated.
 *
 * As with worlds: a change makes nothing happen by itself. Time waits (the galaxies' clock stands at the
 * moment of the change) and Watch is offered; watched, the clock goes at a pace at which what happens can
 * be seen (`watchRate`: the time the closest two galaxies take to cross the distance between them, in ten
 * seconds), as fast or slow as the Time sheet then makes it. Its clock is its own: billions of years pass
 * while the date of the rest of the app stands still.
 *
 * Galaxies of measured motion (the Milky Way, M31 and M33) have a future of their own: on their cards,
 * Watch shows it before anything is changed.
 *
 * Add on a weighed galaxy's card makes a galaxy of your own beside it (src/universe/MadeGalaxy.ts): a
 * spiral, an elliptical or a dwarf, at rest there, in view; a change like the others (Undo, or Back to
 * reality, takes it away again, for good).
 */
import { type Quaternion, Vector3 } from 'three';
import { KPC, LY } from '../core/units';
import type { Hold } from './Input';
import { FLICK_SLOWEST, fingerVelocity, onPlane, type FingerAt } from './Powers';
import { G, KMS, type Vec } from '../sim/GalaxyDynamics';
import { Galaxy, type GalaxyData } from '../universe/Galaxies';
import { MADE_STARS, madeEntry, madeGalaxyData, madeMass, madeRadius, type MadeKind } from '../universe/MadeGalaxy';
import { GALAXY_LIMITS, type GalaxyScene } from './GalaxyScene';
import { bad } from './SceneWorld';
import type { MilkyWay } from '../universe/MilkyWay';
import type { SpaceObject } from '../universe/Body';
import { galDir, galOfIcrf, type GalaxyLive, type GalaxyObj, type GalaxyState, type JournalEntry, type Member } from './GalaxyLive';
import type { GalaxySwarm } from '../render/GalaxySwarm';
import type { GalaxiesLayer } from '../render/GalaxiesLayer';
import type { CameraRig } from './CameraRig';

/** What god mode at the galaxies needs of the app. */
export interface GalaxyApp {
  readonly galaxyLive: GalaxyLive;
  readonly swarm: GalaxySwarm;
  readonly galaxies: GalaxiesLayer;
  readonly milkyWay: MilkyWay;
  readonly rig: CameraRig;
  readonly lean: boolean;
  readonly hud: { toast(text: string, seconds?: number): void };
  project(rel: Vector3): { x: number; y: number } | null;
  readonly view: { pixelRatio: number; pixelAngle: number; quat: Quaternion; width: number; height: number };
  /** a galaxy made (its catalogue entry): put among the catalogue's, drawn, named and picked as they are */
  addGalaxy(data: GalaxyData): Galaxy;
  /** the part of the view the interface leaves clear (CSS px), or null (all of it) */
  clearBox(): { l: number; t: number; r: number; b: number } | null;
}

/** the stars drawn for the galaxies in all: a phone's or a headset's, a computer's */
const STARS_LEAN = 14_000, STARS = 36_000;
/** a replay steps this long each frame (ms): a phone's, a computer's (the frame goes slower meanwhile: a few seconds) */
const REPLAY_MS_LEAN = 28, REPLAY_MS = 36;
/** a change is made again once the replay's clock is within this of its moment (Gyr: a year) */
const REPLAY_EPS = 1e-9;

/** a link's simulation as it is gone through again: the link, the next change, the galaxies made again, and how it begins */
interface Replay {
  s: GalaxyScene;
  next: number;
  made: Galaxy[];
  acted: GalaxyObj;
  budget: number;
  drawn: (m: Member) => boolean;
}
/** a watch goes at a pace at which the closest two galaxies cross the distance between them in this many seconds */
const WATCH_CROSS = 10;
/** the slowest and fastest the galaxies' clock goes (Gyr a second) */
export const RATE_MOST = 1, RATE_LEAST = 0.001;
/** a flick throws a galaxy as if the galaxies' clock went this fast while the finger moved it (Gyr a second), at most `THROW_MOST` km/s */
const THROW_CLOCK = 0.1, THROW_MOST = 3000;
/** how near the middle of a galaxy a finger (or the pointer) must come down to take hold of it (px) */
const REACH_FINGER = 40, REACH_POINTER = 16;
/** Undo goes back this many changes at most */
const UNDO_MOST = 8;

/** What the simulation of the galaxies leaves out, for the live sheet (docs/notes: galaxies). */
export const GALAXY_LEFT_OUT: readonly string[] = [
  "Each galaxy's dark matter keeps its shape: it pulls as a whole, and is slowed by the others' (as van der Marel and others modelled the Milky Way, M31 and M33 in 2012), but it is not torn or spread",
  'The stars pull nothing: only the galaxies as wholes pull them, and each star shown stands for millions',
  'Gas and dust, and the new stars a collision lights up',
  'The expansion of the universe: far galaxies stay where they are',
  'Small galaxies with no mass in our data ride along with the big one they are near',
  "Which way a galaxy turns, where it is not measured (it is for the Milky Way, M31 and M33)",
  'A link or a save keeps each galaxy and every change made, not each star: opened, it is played again from the start, the stars drawn afresh (Skip lays them out afresh at the end)',
];

/** A stretch of the galaxies' time in words: "4.1 billion years", "350 million years", "20,000 years". */
export function yearsWords(gyr: number): string {
  const y = Math.abs(gyr) * 1e9;
  const sig = (x: number) => Number(x.toPrecision(x < 10 ? 2 : 3)).toLocaleString('en-US');
  if (y >= 1e9) return `${sig(y / 1e9)} billion years`;
  if (y >= 1e6) return `${sig(y / 1e6)} million years`;
  return `${Math.round(y).toLocaleString('en-US')} years`;
}

/** A galaxy's mass in words: "1.5 trillion Suns", "45 billion Suns". */
export function galaxyMassWords(msun: number): string {
  const sig = (x: number) => Number(x.toPrecision(2)).toLocaleString('en-US');
  if (msun >= 1e12) return `${sig(msun / 1e12)} trillion Suns`;
  if (msun >= 1e9) return `${sig(msun / 1e9)} billion Suns`;
  return `${sig(msun / 1e6)} million Suns`;
}

/** A distance between galaxies in words: "130,000 light years", "2.6 million light years". */
export function galaxyFarWords(kpc: number): string {
  const ly = (kpc * KPC) / LY;
  if (ly >= 1e6) return `${Number((ly / 1e6).toPrecision(2))} million light years`;
  return `${Number(ly.toPrecision(2)).toLocaleString('en-US')} light years`;
}

/**
 * The future of the Local Group's big three as van der Marel et al. (2012, Paper III) measured it, for their cards, with how sure
 * it is: the newer measurement of M31's motion (Sawala et al. 2025, Gaia DR3 and HST) makes a merger within 10 billion years about
 * as likely as not. Null for any other galaxy.
 */
export function futureWords(name: string): string | null {
  const unsure = 'as measured in 2012; with newer measurements (2025) a merger within 10 billion years is about as likely as not';
  if (name === 'Andromeda Galaxy') return `Comes by the Milky Way in about 4 billion years, and they merge about 2 billion years later (${unsure})`;
  if (name === 'Milky Way') return `Andromeda comes by in about 4 billion years, and they merge about 2 billion years later (${unsure})`;
  if (name === 'Triangulum Galaxy') return 'Goes round Andromeda, and then round the galaxy the Milky Way and Andromeda make (as measured in 2012)';
  return null;
}

const isGalaxy = (o: SpaceObject | null | undefined): o is GalaxyObj => !!o && o.kind === 'galaxy' && 'upos' in o && (o instanceof Galaxy || o.key === 'galaxy:mw');

export class GalaxyGod {
  /** the galaxies' clock (Gyr a second; 0: standing) */
  rate = 0;
  /** watching: the clock goes at the watch's pace, `watchRate` */
  watching = false;
  /** a change has been made and its watch is offered */
  offered = false;
  /** the galaxy whose Move is on, and what it does where it is let go */
  moving: GalaxyObj | null = null;
  how: 'keep' | 'circle' | 'throw' = 'keep';
  holding = false;
  /** the stepping could not keep up lately: the clock went slower than asked */
  behind = false;
  /** the states before each change, newest last; 'begun': the change began the simulation (undone, nothing is simulated) */
  private undos: (GalaxyState | 'begun')[] = [];
  /** the rate asked for while watching, as a share of the watch's pace (the Time sheet's Faster and Slower) */
  private pace = 1;
  /** the galaxies made, and beside which (the card goes back to it when one is taken away again), and their numbers (their names) */
  private made: { g: Galaxy; near: GalaxyObj; n: number }[] = [];
  /** the number of the last galaxy made (the next is "New galaxy" and that plus one) */
  private madeNumber = 0;
  /** galaxies made and taken away again (Undo, Back to reality): never drawn, named, picked or simulated again (the simulation's `away`) */
  get unmade(): ReadonlySet<GalaxyObj> { return this.live.away; }

  constructor(private app: GalaxyApp) {}

  get live(): GalaxyLive { return this.app.galaxyLive; }
  get on(): boolean { return this.live.on; }
  isGalaxy(o: SpaceObject | null | undefined): o is GalaxyObj { return isGalaxy(o); }

  /** whether it is weighed in our data (else it cannot take part: it may ride with one that is) */
  weighed(o: GalaxyObj): boolean { return this.live.world.masses.has(o.name); }

  /** the member it is, or null; `start`: begin the simulation of its group if none runs (`began` says whether it did) */
  member(o: GalaxyObj, start = false): Member | null {
    this.began = false;
    const m = this.live.member(o);
    if (m || !start || this.on || !this.weighed(o)) return m ?? null;
    this.live.begin(o, this.app.lean ? STARS_LEAN : STARS);
    this.app.swarm.build(this.live, (g) => this.app.galaxies.modelOf(g));
    this.began = true;
    return this.live.member(o) ?? null;
  }
  /** the last `member` call began the simulation */
  private began = false;

  /** whether a galaxy simulation runs and this galaxy is not in it (one at a time) */
  elsewhere(o: GalaxyObj): boolean { return this.on && !this.live.member(o) && !this.live.riders.some((r) => r.obj === o); }

  // ---- changes ----

  /** Kept for Undo before a change (`begun`: the simulation began for it); the watch of what came before ends, and the change's is offered. */
  private change(begun = false): void {
    this.undos.push(begun ? 'begun' : this.live.snapshot());
    if (this.undos.length > UNDO_MOST) this.undos.shift();
    // (what it changes goes into the journal when time goes on: a link replays it)
    this.live.markChange();
    this.watching = false;
    this.rate = 0;
    this.offered = true;
  }

  /** Mass: the slider from a tenth of its mass to ten times it (`factor`) */
  setMass(o: GalaxyObj, factor: number): void {
    this.skipReplay();
    const m = this.member(o, true);
    if (!m || factor === m.scale) { if (this.began && !this.massHolding) this.reality(true); return; }
    if (!this.massHolding) this.change(this.began);
    this.live.setScale(m, factor);
  }

  /** a finger on the mass slider: one change from when it comes down until it lifts */
  massHolding = false;
  massHeld(o: GalaxyObj, held: boolean): void {
    this.skipReplay();
    if (held && !this.massHolding && this.member(o, true)) this.change(this.began);
    this.massHolding = held;
  }

  /** Remove: the galaxy taken away, its stars and the small ones riding with it */
  remove(o: GalaxyObj): void {
    this.skipReplay();
    const m = this.member(o, true);
    if (!m || !m.centre.on) return;
    this.change(this.began);
    this.live.remove(m);
    if (this.moving === o) this.moving = null;
    this.app.hud.toast(`${o.name} taken away: Undo brings it back`);
  }

  /**
   * Add: a galaxy of `kind` made beside `near` (a weighed galaxy), at rest there and in view (to the side of
   * it across the view, as far as fits: `near` and it both in the frame where the view allows), weighed by
   * the stars it is made with; it joins the simulation (or begins it). Returns it, or null.
   */
  make(kind: MadeKind, near: GalaxyObj): Galaxy | null {
    this.skipReplay();
    if (!this.weighed(near) || this.elsewhere(near) || this.live.gone(near)) return null;
    const n = ++this.madeNumber;
    const place = this.besidePlace(near, madeRadius(kind, MADE_STARS[kind]) * KPC);
    // (a disc turned 50° from facing the one who made it: its arms seen, and its thickness)
    const sight = place.clone().sub(this.app.rig.upos.toVector3(new Vector3())).normalize();
    const up = new Vector3(0, 1, 0).applyQuaternion(this.app.view.quat);
    up.addScaledVector(sight, -up.dot(sight)).normalize();
    const tilt = (50 * Math.PI) / 180;
    const normal = sight.clone().multiplyScalar(-Math.cos(tilt)).addScaledVector(up, Math.sin(tilt));
    const data = madeGalaxyData(kind, n, place, MADE_STARS[kind], normal);
    const g = this.app.addGalaxy(data);
    this.live.world.masses.set(g.name, madeMass(g.name, MADE_STARS[kind]));
    this.made.push({ g, near, n });
    if (!this.on) {
      this.member(g, true);
      this.change(true);
    } else {
      this.change(false);
      this.live.join(g, this.live.member(near) ?? null, this.app.lean ? STARS_LEAN : STARS);
      this.app.swarm.build(this.live, (x) => this.app.galaxies.modelOf(x));
    }
    this.app.hud.toast(`${g.name} made beside ${near.name}: move it, throw it, or watch what happens`);
    return g;
  }

  /**
   * Where a galaxy of radius `R` (m) is made beside `near`, in the app's axes (from the Sun): apart from it
   * by three and a half of its radii and two and a half of the new one's (its name clear of the other's),
   * and in view, where the interface leaves the view clear: seen 0.6 of the way from `near` to that part's
   * edge, along its longer side (up on an upright phone, right on a wide screen); across the view at
   * `near`'s distance where they are that far apart there, else farther off along that line of sight.
   */
  private besidePlace(near: GalaxyObj, R: number): Vector3 {
    const { width: W, height: H } = this.app.view;
    const cam = this.app.rig.upos.toVector3(new Vector3());
    const at = near.upos.toVector3(new Vector3());
    const toNear = at.clone().sub(cam);
    const D = Math.max(toNear.length(), 1);
    const n = toNear.clone().divideScalar(D);
    const box = this.app.clearBox() ?? { l: 0, t: 0, r: W, b: H };
    const mid = { x: (box.l + box.r) / 2, y: (box.t + box.b) / 2 };
    const seen = this.app.project(toNear);
    // (near where it is seen, if that is in the clear part; else the clear part's middle)
    const from = seen && seen.x >= box.l && seen.x <= box.r && seen.y >= box.t && seen.y <= box.b ? seen : mid;
    const tall = box.b - box.t >= box.r - box.l;
    const to = tall ? { x: from.x, y: from.y - 0.6 * (from.y - box.t) } : { x: from.x + 0.6 * (box.r - from.x), y: from.y };
    const dir = this.app.rig.ray(to.x, to.y).normalize();
    const apart = Math.max(3.5 * near.radius + 2.5 * R, 1.2 * (near.radius + R), 40 * KPC);
    const cos = Math.min(1, Math.max(-1, dir.dot(n))), sin = Math.sqrt(1 - cos * cos);
    const side = dir.clone().addScaledVector(n, -cos);
    // (that far apart across the view at its distance: there, at the side; else farther off on the line of sight, the far root)
    if (side.lengthSq() > 1e-12 && D * sin / Math.max(cos, 1e-6) >= apart) return at.addScaledVector(side.normalize(), apart);
    const L = D * cos + Math.sqrt(Math.max(0, apart * apart - D * D * sin * sin));
    return cam.addScaledVector(dir, L);
  }

  // ---- in a link or a save (src/app/GalaxyScene.ts) ----

  /** the galaxies made and still there, in the order made */
  private alive(): { g: Galaxy; near: GalaxyObj; n: number }[] {
    return this.made.filter((x) => !this.unmade.has(x.g));
  }

  /** a galaxy as a link names it: the Milky Way, a catalogued galaxy by its name, a galaxy made by its place among those made and still there */
  private keyOf(o: GalaxyObj): string {
    if (!(o instanceof Galaxy)) return 'mw';
    const k = this.alive().findIndex((x) => x.g === o);
    return k >= 0 ? `made:${k}` : `name:${o.name}`;
  }

  /** The simulation as a link keeps it: what began it, the galaxies made, the clock, each member's centre, what has happened (null: none runs). */
  scene(): GalaxyScene | null {
    const live = this.live;
    // (while a link's is gone through again: that link's, as it was shared)
    if (this.replay) return this.replay.s;
    if (!this.on || !live.acted) return null;
    const made = this.alive().map(({ g, near, n }) => {
      const d = g.data, e = live.world.masses.get(g.name);
      return {
        kind: d.made!, n, near: this.keyOf(near), ra: d.ra, dec: d.dec, distPc: d.distPc, majArcmin: d.majArcmin, minArcmin: d.minArcmin, paDeg: d.paDeg,
        stars: e && e.from === 'made' ? e.mStar : MADE_STARS[d.made!],
      };
    });
    const centres = live.members.map((m) => ({
      key: this.keyOf(m.obj), on: m.centre.on, stars: !!m.stars, awake: !!m.stars?.awake, scale: m.scale,
      pos: [...m.centre.pos] as [number, number, number], vel: [...m.centre.vel] as [number, number, number],
    }));
    const log = live.log.map((e) => {
      const [kind, i, j, r] = e.text.split(':');
      return { t: e.t, i: Number(i), j: Number(j), r: kind === 'closest' ? Number(r) : null };
    });
    const journal = live.journalKept ? live.journalNow() : null;
    return { acted: this.keyOf(live.acted), made, t: live.t, centres, log, pairs: live.pairWatch(), journal: journal && journal.length <= GALAXY_LIMITS.journal ? journal : null };
  }

  /**
   * A simulation a link keeps, made again: the galaxies made, made again (their names their own numbers), and
   * what began it. Where it has stars set going and keeps what was changed and when (its journal), it is gone
   * through again from its start, at speed, a frame at a time (`replaying`), each change made at its moment and
   * each galaxy made joining when it was made, so that its stars go through what they went through on the page
   * that sent it (statistically: they are drawn afresh); at its end every centre is put as kept, to the bit.
   * Otherwise (or on Skip) it is put at once: each centre, the clock and what has happened as it has them, the
   * stars laid out afresh about their galaxies, set going where they were. Time then waits, Watch offered;
   * nothing to undo. Throws WorldError, with a few plain words, if it cannot be made again here.
   */
  adopt(s: GalaxyScene): void {
    this.reality(true);
    for (const x of this.alive()) this.live.away.add(x.g);
    const catalogue = (name: string) => this.live.world.galaxies.find((g) => g.name === name && !g.data.made) ?? null;
    const made: Galaxy[] = [];
    const resolve = (key: string): GalaxyObj => {
      if (key === 'mw') return this.app.milkyWay;
      if (key.startsWith('made:')) return made[Number(key.slice(5))] ?? bad('a galaxy in it was never made');
      return catalogue(key.slice(5)) ?? bad('a galaxy in it is not in this app\'s catalogue');
    };
    for (const m of s.made) {
      const g = this.app.addGalaxy(madeEntry(m.kind, m.n, m));
      this.live.world.masses.set(g.name, madeMass(g.name, m.stars));
      made.push(g);
      this.madeNumber = Math.max(this.madeNumber, m.n);
    }
    s.made.forEach((m, k) => this.made.push({ g: made[k], near: resolve(m.near), n: m.n }));
    const acted = resolve(s.acted);
    if (!this.weighed(acted)) bad('the galaxy that began it has no mass in our data');
    const budget = this.app.lean ? STARS_LEAN : STARS;
    // (drawn as stars where it says: which galaxies are depends on what there was when it began, not on what there is now)
    const withStars = new Set(s.centres.filter((c) => c.stars).map((c) => c.key));
    const plan: Replay = { s, next: 0, made, acted, budget, drawn: (m) => withStars.has(this.keyOf(m.obj)) };
    this.undos = [];
    this.watching = false;
    this.rate = 0;
    this.moving = null;
    if (this.startReplay(plan)) return;
    this.putFinal(plan);
  }

  /**
   * The replay begun, if there is one to show and it can be: stars set going by the end, the journal kept, every
   * galaxy made but the one that began it joining with a change, and the group it begins with the link's but those.
   */
  private startReplay(r: Replay): boolean {
    const { s, made } = r;
    if (!s.journal || !s.centres.some((c) => c.awake)) return false;
    const joins = new Set(s.journal.flatMap((e) => e.changed.filter((c) => c.joined).map((c) => s.centres[c.i].key)));
    const later = made.filter((_, k) => `made:${k}` !== s.acted);
    if (joins.has(s.acted) || made.some((_, k) => `made:${k}` !== s.acted && !joins.has(`made:${k}`))) return false;
    for (const g of later) this.live.waiting.add(g);
    this.live.begin(r.acted, r.budget, r.drawn);
    const keys = this.live.members.map((m) => this.keyOf(m.obj)).sort().join('|');
    const want = s.centres.map((c) => c.key).filter((k) => !joins.has(k)).sort().join('|');
    if (keys !== want) { this.live.end(); this.live.waiting.clear(); return false; }
    this.replay = r;
    this.offered = false;
    this.live.place();
    this.app.swarm.build(this.live, (x) => this.app.galaxies.modelOf(x));
    return true;
  }

  /** The link's simulation put at once (or at the end of a skipped replay): see `adopt`. */
  private putFinal(r: Replay): void {
    const { s, made, budget } = r;
    this.replay = null;
    this.live.waiting.clear();
    this.live.begin(r.acted, budget, r.drawn);
    for (const g of made) if (!this.live.member(g)) this.live.join(g, this.live.member(this.made.find((x) => x.g === g)?.near ?? g) ?? null, budget);
    // (each member as it names it, in its order: a member it does not name, or one it names that is not one, cannot be made again)
    if (!this.putCentres(s)) {
      this.reality(true);
      bad('its galaxies could not be made again here');
    }
    for (const [k, c] of s.centres.entries()) if (c.awake) this.live.wakeStars(this.live.members[k]);
    this.ended(s);
  }

  /** every member put as the link has it, in its order (false: the members are not the link's) */
  private putCentres(s: GalaxyScene): boolean {
    const live = this.live;
    const byKey = new Map(live.members.map((m) => [this.keyOf(m.obj), m]));
    if (byKey.size !== s.centres.length || s.centres.some((c) => !byKey.has(c.key))) return false;
    live.reorder(s.centres.map((c) => byKey.get(c.key)!));
    for (const [k, c] of s.centres.entries()) {
      const m = live.members[k];
      live.putCentre(m, c.pos, c.vel);
      if (m.scale !== c.scale) live.setScale(m, c.scale);
      m.centre.on = c.on;
    }
    return true;
  }

  /** the clock, what has happened and what was changed as the link has them; each galaxy placed; Watch offered */
  private ended(s: GalaxyScene): void {
    const live = this.live;
    live.t = s.t;
    live.log.length = 0;
    for (const e of s.log) live.log.push({ t: e.t, text: e.r === null ? `merged:${e.i}:${e.j}` : `closest:${e.i}:${e.j}:${e.r}` });
    // (and what happens next told as it would have been: how each pair was watched)
    live.setPairWatch(s.pairs);
    // (what was changed goes on in this page's own links: the link's, or none kept if it kept none)
    live.keepJournal(s.journal);
    // (each galaxy where its centre is from now, not from the next frame: a link's camera is put from the galaxy it was at)
    live.place();
    this.app.swarm.build(live, (x) => this.app.galaxies.modelOf(x));
    this.watching = false;
    this.rate = 0;
    this.offered = true;
  }

  /** a link's simulation being gone through again (its stars with it) to the moment it was shared */
  private replay: Replay | null = null;
  get replaying(): boolean { return !!this.replay; }

  /** how far the replay has come, in the unit of its end: "0.66 of 1 billion years", "498 of 537 million years" */
  replayWords(): string {
    const r = this.replay;
    if (!r) return '';
    const of = yearsWords(r.s.t);
    const n = Math.min(this.live.t, r.s.t) / (r.s.t >= 1 ? 1 : 1e-3);
    const now = n <= 0 ? '0' : Number(n.toPrecision(n < 10 ? 2 : 3)).toLocaleString('en-US');
    return `${now} of ${of}`;
  }

  /** the replay on, as far as `ms` of stepping allows; each change made at its moment; at its end, every centre put as kept */
  private stepReplay(ms: number): void {
    const r = this.replay!, live = this.live, journal = r.s.journal!;
    const t0 = performance.now();
    for (;;) {
      const e = journal[r.next];
      const until = e ? e.t : r.s.t;
      if (live.t < until - REPLAY_EPS) {
        live.advance(until - live.t, ms - (performance.now() - t0));
        if (performance.now() - t0 >= ms) return;
        continue;
      }
      if (!e) break;
      // (a change it cannot make here: straight to the end)
      if (!this.replayChange(e, r)) { this.skipReplay(); return; }
      r.next++;
    }
    this.replay = null;
    if (!this.putCentres(r.s)) { this.replay = r; this.skipReplay(); return; }
    // (stars the sender's tides had set going, by a hair not set going here: set going now)
    for (const [k, c] of r.s.centres.entries()) if (c.awake) live.wakeStars(live.members[k]);
    this.ended(r.s);
    this.app.hud.toast('Replayed: as it was shared');
  }

  /** a change of the journal made again: each member it changed as it left it, a galaxy made joining (false: it cannot be) */
  private replayChange(e: JournalEntry, r: Replay): boolean {
    let joined = false;
    for (const c of e.changed) {
      const key = r.s.centres[c.i].key;
      let m = this.live.members.find((x) => this.keyOf(x.obj) === key) ?? null;
      if (c.joined) {
        const g = r.made[Number(key.slice(5))];
        if (m || !g) return false;
        const near = this.made.find((x) => x.g === g)?.near;
        m = this.live.join(g, near ? this.live.member(near) ?? null : null, r.budget);
        joined = true;
      }
      if (!m) return false;
      this.live.putCentre(m, c.pos, c.vel);
      if (m.scale !== c.scale) this.live.setScale(m, c.scale);
      m.centre.on = c.on;
    }
    if (joined) this.app.swarm.build(this.live, (x) => this.app.galaxies.modelOf(x));
    return true;
  }

  /** Skip: straight to the moment the link was shared, its stars laid out afresh there (as a link that keeps no journal opens) */
  skipReplay(): void {
    const r = this.replay;
    if (!r) return;
    this.replay = null;
    this.putFinal({ ...r, next: 0 });
  }

  /** the galaxy a made one was made beside (where its card goes when it is taken away again) */
  madeNear(g: GalaxyObj): GalaxyObj | null { return this.made.find((x) => x.g === g)?.near ?? null; }

  /** made galaxies no longer in the simulation are taken away for good */
  private settleMade(): void {
    for (const { g } of this.made) if (!this.live.member(g)) this.live.away.add(g);
  }

  /** Move on (or off) for a galaxy */
  toggleMove(o: GalaxyObj | null): void {
    this.skipReplay();
    // (Move turned off with nothing moved: a simulation begun only for it is ended, as if it had never begun)
    if (this.moveBegan && !this.holding) { this.moveBegan = false; this.moving = null; if (!this.undos.length) this.reality(true); return; }
    this.moving = o && this.moving !== o && this.member(o, true) ? o : null;
    // (Move on its own changes nothing: a simulation begun only for it is Back to reality's to end, or the first drag's to keep)
    this.moveBegan = this.moving ? this.began : false;
    this.how = 'keep';
  }
  /** Move's simulation was begun by turning Move on: the first hold is the change that began it */
  private moveBegan = false;

  /**
   * A finger (or the pointer) come down on the view: if Move is on for a galaxy and it is on that galaxy,
   * it takes hold of it. The galaxy goes where the finger goes, across the view; let go it keeps its
   * speed, goes in a circle round the galaxy that pulls it most, or (a flick, or Throw) is thrown the way
   * the finger went. One change, the galaxies' clock standing while it is held.
   */
  grab(x: number, y: number, touch: boolean, t: number): Hold | null {
    this.skipReplay();
    const o = this.moving, m = o && this.live.member(o);
    if (!o || !m || !m.centre.on) return null;
    const rel = o.upos.sub(this.app.rig.upos, new Vector3());
    const at = this.app.project(rel);
    if (!at) return null;
    const radiusPx = Math.atan2(o.radius, rel.length()) / this.app.view.pixelAngle / this.app.view.pixelRatio;
    if (Math.hypot(at.x - x, at.y - y) > Math.max(radiusPx * 0.6, touch ? REACH_FINGER : REACH_POINTER)) return null;
    this.change(this.moveBegan);
    this.moveBegan = false;
    this.offered = false;
    this.holding = true;
    // (across the view: the plane through the galaxy square to the line of sight, in the app's axes from the eye)
    const sight = rel.clone().normalize();
    const n: Vec = [sight.x, sight.y, sight.z];
    const through: Vec = [rel.x, rel.y, rel.z];
    const hit0 = onPlane(this.app.rig.ray(x, y).toArray() as Vec, through, n);
    const off = hit0 ? rel.clone().sub(new Vector3(...hit0)) : new Vector3();
    const places: FingerAt[] = [{ t, x, y }];
    // (where the finger is, on the plane: from the eye, in the app's axes)
    const onView = (px: number, py: number): Vector3 | null => {
      const hit = onPlane(this.app.rig.ray(px, py).toArray() as Vec, through, n);
      return hit ? new Vector3(...hit).add(off) : null;
    };
    const put = (px: number, py: number) => {
      const p = onView(px, py);
      if (p) this.live.moveTo(m, galOfIcrf(this.app.rig.upos.toVector3(new Vector3()).add(p)));
    };
    return {
      move: (px, py, pt) => { places.push({ t: pt, x: px, y: py }); put(px, py); },
      end: (px, py, pt, cancelled) => {
        places.push({ t: pt, x: px, y: py });
        put(px, py);
        this.holding = false;
        this.offered = true;
        if (cancelled) return;
        // (a flick, or Throw and a finger still moving as it lifts: thrown the way it went, as fast; a finger that rested first keeps its speed)
        const v = fingerVelocity(places);
        const a = onView(px, py), b = onView(px - v.dx * 0.05, py - v.dy * 0.05);
        if ((v.speed >= FLICK_SLOWEST || (this.how === 'throw' && v.speed >= FLICK_SLOWEST / 5)) && a && b) this.throwBy(m, a.sub(b).multiplyScalar(1 / 0.05));
        else if (this.how === 'circle') this.circle(m);
      },
    };
  }

  /**
   * Thrown the way the finger went, as fast as it went: `mps`, the finger's speed across the view in metres
   * a second of ours, in the app's axes, as kpc a second, and a Gyr of the galaxies' clock to THROW_CLOCK seconds.
   */
  throwBy(m: Member, mps: Vector3): void {
    const dirGal = galDir(mps.clone().multiplyScalar(1 / KPC / THROW_CLOCK));
    const speed = Math.min(Math.hypot(...dirGal), THROW_MOST * KMS);
    const len = Math.hypot(...dirGal) || 1;
    this.live.throwAt(m, dirGal.map((c) => (c / len) * speed) as Vec);
    this.app.hud.toast(`Thrown at ${Math.round(speed / KMS).toLocaleString('en-US')} km/s`);
  }

  /** on a circle round the galaxy that pulls it most, across the view, the way it was going (or the way that turns it about the view's axis) */
  private circle(m: Member): void {
    let best: Member | null = null, pull = 0;
    for (const o of this.live.members) {
      if (o === m || !o.centre.on) continue;
      const d = Math.hypot(o.centre.pos[0] - m.centre.pos[0], o.centre.pos[1] - m.centre.pos[1], o.centre.pos[2] - m.centre.pos[2]);
      const f = o.centre.halo.mass / (d * d);
      if (f > pull) { pull = f; best = o; }
    }
    if (!best) return;
    const r: Vec = [m.centre.pos[0] - best.centre.pos[0], m.centre.pos[1] - best.centre.pos[1], m.centre.pos[2] - best.centre.pos[2]];
    const d = Math.hypot(...r);
    const inside = (best.centre.halo.mass * d * d) / ((d + best.centre.halo.a) ** 2);
    const v = Math.sqrt((G * inside) / d);
    // (square to the line from it to the other, in the plane across the view)
    const sight = galDir(new Vector3(0, 0, -1).applyQuaternion(this.app.view.quat));
    let dir: Vec = [sight[1] * r[2] - sight[2] * r[1], sight[2] * r[0] - sight[0] * r[2], sight[0] * r[1] - sight[1] * r[0]];
    const rel: Vec = [m.centre.vel[0] - best.centre.vel[0], m.centre.vel[1] - best.centre.vel[1], m.centre.vel[2] - best.centre.vel[2]];
    if (dir[0] * rel[0] + dir[1] * rel[1] + dir[2] * rel[2] < 0) dir = dir.map((c) => -c) as Vec;
    const len = Math.hypot(...dir) || 1;
    const a = this.live.members.find((x) => x.obj === this.app.milkyWay && x.centre.on);
    // (throwAt takes the velocity relative to the Milky Way: the other's motion added, the Milky Way's taken away)
    const want = dir.map((c, i) => (c / len) * v + best!.centre.vel[i] - (a && a !== m ? a.centre.vel[i] : 0)) as Vec;
    this.live.throwAt(m, want);
    this.app.hud.toast(`Going round ${best.name} at ${Math.round(v / KMS)} km/s`);
  }

  // ---- the clock ----

  /** the watch's pace (Gyr a second): the closest two galaxies cross the distance between them in WATCH_CROSS seconds */
  watchRate(): number {
    let tau = Infinity;
    const ms = this.live.members.filter((m) => m.centre.on);
    for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
      const a = ms[i].centre, b = ms[j].centre;
      const r = Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]);
      const v = Math.hypot(a.vel[0] - b.vel[0], a.vel[1] - b.vel[1], a.vel[2] - b.vel[2]);
      // (only pairs that matter to each other: within ten times the bigger one's halo scale)
      if (r > 10 * Math.max(a.halo.a, b.halo.a) + 200) continue;
      tau = Math.min(tau, Math.max(r, 5) / Math.max(v, 10));
    }
    if (!Number.isFinite(tau)) tau = 2;
    return Math.min(0.25, Math.max(0.004, tau / WATCH_CROSS)) * this.pace;
  }

  /** Watch: the galaxies' clock goes at the watch's pace (beginning the simulation for a galaxy of measured motion) */
  watch(o?: GalaxyObj | null): void {
    this.skipReplay();
    if (o && !this.member(o, true)) return;
    if (!this.on) return;
    this.watching = true;
    this.offered = false;
    this.pace = 1;
    this.rate = this.watchRate();
  }

  stop(): void {
    // (Stop while a link's is gone through again: Skip)
    if (this.replay) { this.skipReplay(); return; }
    this.watching = false;
    this.rate = 0;
    this.offered = this.on;
  }

  /** each frame: the clock on (as far as `budgetMs` of stepping allows), and the watch's pace kept */
  frame(rawDt: number, budgetMs: number): void {
    if (!this.on) { this.rate = 0; this.watching = false; this.offered = false; return; }
    if (this.replay) { this.stepReplay(this.app.lean ? REPLAY_MS_LEAN : REPLAY_MS); return; }
    if (this.holding || this.massHolding) return;
    if (this.watching) {
      // (the pace eases to the watch's, so that a close pass slows the clock without a jolt)
      const want = this.watchRate();
      this.rate += (want - this.rate) * Math.min(1, rawDt * 2);
    }
    if (this.rate <= 0) return;
    const ask = this.rate * Math.min(rawDt, 0.25);
    const got = this.live.advance(ask, budgetMs);
    this.behind = got < ask * 0.75;
  }

  /** Time sheet: Pause and play */
  togglePause(): void {
    if (this.replay) { this.skipReplay(); return; }
    if (this.rate > 0) { this.watching = false; this.rate = 0; this.offered = true; }
    else this.watch();
  }

  faster(): void {
    this.skipReplay();
    if (!this.rate) { this.watch(); return; }
    this.pace = Math.min(this.pace * 2, 64);
    this.rate = Math.min(RATE_MOST, this.rate * 2);
  }

  slower(): void {
    this.skipReplay();
    if (!this.rate) return;
    this.pace = Math.max(this.pace / 2, 1 / 64);
    this.rate = Math.max(RATE_LEAST, this.rate / 2);
  }

  // ---- Undo, Back to reality ----

  get canUndo(): boolean { return this.on && this.undos.length > 0; }

  /** Undo: back to just before the last change; the change that began the simulation undone, nothing is simulated */
  undo(): void {
    this.skipReplay();
    const s = this.undos.pop();
    if (!s) return;
    if (s === 'begun') { this.reality(true); this.app.hud.toast('The galaxies are back where they are'); return; }
    const stars = this.live.kind.length;
    this.live.restore(s);
    // (a galaxy made since is gone again, and its stars with it)
    if (this.live.kind.length !== stars) this.app.swarm.build(this.live, (x) => this.app.galaxies.modelOf(x));
    this.settleMade();
    this.watching = false;
    this.rate = 0;
    this.offered = true;
  }

  /** every galaxy back where it was, nothing simulated (`quiet`: no toast) */
  reality(quiet = false): void {
    this.replay = null;
    if (!this.on) { this.live.waiting.clear(); return; }
    this.live.end();
    this.settleMade();
    this.live.waiting.clear();
    this.app.swarm.clear();
    this.undos = [];
    this.rate = 0;
    this.watching = false;
    this.offered = false;
    this.moving = null;
    if (!quiet) this.app.hud.toast('The galaxies are back where they are');
  }

  // ---- what is shown ----

  /** the card's mass, for a weighed galaxy */
  cardMass(o: GalaxyObj): { slider: number; words: string; times: string; says: string; theory: string; decades: number } | null {
    const e = this.live.world.masses.get(o.name);
    if (!e) return null;
    const m = this.live.member(o);
    const scale = m?.scale ?? 1;
    const w = m?.weighed;
    const mVir = w ? w.mVir : e.from === 'vdm2012' ? e.mVir : 0;
    const words = mVir ? galaxyMassWords(mVir * scale) : 'its mass';
    const how = e.from === 'vdm2012' ? '(as van der Marel and others modelled it, 2012)' : e.from === 'made' ? '(its dark matter weighed from the stars you made it with)' : "(estimated from its stars' light)";
    const own = e.from === 'made' ? 'the mass you made it with' : 'its real mass';
    return { slider: Math.log10(scale), words: `${words} ${how}`, times: scale === 1 ? own : `${Number(scale.toPrecision(2))} times ${own}`, says: 'Its pull on the galaxies round it follows', theory: '', decades: 1 };
  }

  /** the card's Move */
  cardMove(o: GalaxyObj): { on: boolean; how: 'keep' | 'circle' | 'throw'; placing: boolean; plane: string; orbit: string; ahead: string } {
    const on = this.moving === o;
    const m = this.live.member(o);
    let orbit = '';
    if (on && m) {
      const a = this.live.members.find((x) => x.obj === this.app.milkyWay && x.centre.on);
      const v = a && a !== m ? m.centre.vel.map((c, i) => c - a.centre.vel[i]) : m.centre.vel;
      orbit = a && a !== m ? `Now ${Math.round(Math.hypot(...v) / KMS).toLocaleString('en-US')} km/s relative to the Milky Way.` : `Now ${Math.round(Math.hypot(...v) / KMS).toLocaleString('en-US')} km/s.`;
    }
    return { on, how: this.how, placing: false, plane: 'Drag it across your view; flick it to throw it.', orbit, ahead: '' };
  }

  /** the clock chip: how far on the galaxies' clock is, and how fast it goes */
  when(): string { return this.live.t > 0 ? `${yearsWords(this.live.t)} on` : 'Now'; }
  speed(): string { return this.rate > 0 ? `${yearsWords(this.rate)} a second` : 'Waiting'; }

  /** what has happened, newest first, for the live sheet */
  log(): { day: string; text: string }[] {
    const name = (i: number) => this.live.members[Number(i)]?.name ?? 'a galaxy';
    return this.live.log.map((e) => {
      const [kind, i, j, r] = e.text.split(':');
      const text = kind === 'closest' ? `${name(Number(i))} and ${name(Number(j))} came within ${galaxyFarWords(Number(r))} of each other`
        : `${name(Number(i))} and ${name(Number(j))} have merged into one galaxy`;
      return { day: `In ${yearsWords(e.t)}`, text };
    }).reverse();
  }

  /** the line beside "Live" in the pill: what is live (the clock chip says how far on it is) */
  mark(): string { return 'galaxies'; }

  /** the live sheet's opening sentence */
  about(): string {
    const names = this.live.members.filter((m) => m.centre.on).map((m) => m.name);
    const list = names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ').replace(/, ([^,]*)$/, ' and $1');
    return `${list} pull on each other, and slow each other down as they pass. Their stars follow. Billions of years go by on the galaxies' own clock; everything else stays as it is now.`;
  }
}

