import type { SimClock } from '../core/time';
import { AU, DAY } from '../core/units';
import { G } from '../sim/physics';
import { Vector3 } from 'three';
import { breakup, type Breakup, type Cloud, diskRoche, fluidRoche, MOON_AT, MOON_ROCK, moonMass, moonTime, PIECE_LEAST, ROCHE_FLUID, tornApart } from '../sim/Breakup';
import { type DebrisRecord, debrisPieces } from '../sim/Debris';
import { LEFT_OUT, type Meeting, NBody, type NBodyBodies, type NBodySnapshot, type Parting, type SimEvent } from '../sim/NBody';
import { apply, capture, type Live, liveDate, release, riders, type SimSystem } from '../sim/SystemSim';
import type { Comet } from '../render/SmallBodies';
import type { Body, SpaceObject } from '../universe/Body';
import type { BodyJson, Family } from '../universe/SolarSystem';
import { COMET_FIRST_ID, CometBody } from './CometBody';
import { breakTold, dayWords, farWords, listed, massWords, type Met, type Orbit, orbitOf, orbitWords, speedWords, stretchWords, the } from './Powers';
import { COMET_NUMBER_MOST, type LiveWorld, type MadeRecord, SEED_MOST, WORLD_LIMITS, WorldError } from './SceneWorld';
import { isPiece, type Kind, MADE_FIRST_ID, PIECES_MOST, rocheLimit, schwarzschild } from './WhatIf';

/**
 * Live physics: the Solar System under its own gravity, from the moment the explorer changes
 * something in it (the owner's rule: the real universe stays real until you touch it; then that
 * system is simulated, and one button goes back to reality).
 *
 * Until then nothing here does anything, and the bodies are where the ephemeris has them. The
 * first change starts a simulation (src/sim/NBody.ts) from where every body is at that date and
 * how it moves; from then on the clock follows the simulation, each frame the bodies are put
 * where it has them, what it tells of (a collision, a world thrown out, a capture) is put into
 * words, and `Body.parent` is what each body goes round now. `backToReality` undoes all of it.
 *
 * What is simulated from the start: the Sun, the planets, Pluto, Ceres and the seven asteroids
 * that have been weighed, and the twenty moons heavy enough to matter to anything (Mimas and up).
 * Every other body (a moon too light to pull on anything, or of unknown mass; an asteroid nobody
 * has weighed) rides on what it goes round in the catalogue, on its catalogued path, until that
 * body or it is changed or taken away: then it is simulated too, one of unknown mass as a body
 * that is pulled and does not pull. (The catalogue's places for the smallest moons are not a
 * state their orbits can keep: Saturn's Helene, which shares Dione's orbit, runs into Dione
 * within twenty years if it is stepped from where the catalogue has it.)
 *
 * Nothing here knows of the page or of the renderer: `LiveScene` is what it asks of the app.
 */

/** What live physics asks of whoever shows the bodies. */
export interface LiveScene {
  /** `b` is no longer there: taken away, or made one with `into` */
  left(b: Body, into: Body | null): void;
  /** `b`, which the explorer made, has been taken out of the system altogether (back to reality, or its making undone) */
  dropped(b: Body): void;
}

/** a moon is simulated from the start if G times its mass is at least this (m³/s²): Mimas, the least of the round ones, has 2.5 times it */
const MOON_GM = 1e9;
/** What live physics leaves out besides what the simulation itself does (NBody's LEFT_OUT), in plain words. */
const ALSO_LEFT_OUT: readonly string[] = [
  'A moon too light to pull on anything, and a world whose mass is not known, keeps its real path round its planet until you change that planet or it.',
  'A world keeps its size whatever mass you give it, unless you change that too: with Size, or with Same density, which has it grow as a ball of rock would (R = R₀ (M / M₀)^⅓; a real giant planet stops growing above about a Jupiter\'s mass, squeezed by its own weight). Its face is drawn as it is, larger or smaller; what theory says a world of that mass would turn into is told, not shown. A sun you add is the exception: its size, colour and light follow its mass as a star of the main sequence, before Done and after.',
  'You cannot land on a world whose size you have changed: its ground is drawn as measured, for its real size. Its air keeps its measured depth over its new ground; Saturn\'s rings keep their measured size.',
  'The 75,000 small asteroids of the belt and the comets cannot be simulated one by one: they keep their real paths while the Sun is as it was, and are left out once you change it or take it away. An asteroid of the belt that is tapped, or found by its name, becomes a world of its own, with no mass measured: it can be moved, thrown or taken away like any world, the simulation carrying it with no mass. A comet can be taken away, or moved or thrown: from then on the simulation carries it, with no mass (it is pulled and pulls nothing), from where its own orbit had it at that moment, and it comes back to its recorded path with Undo. A comet carried by the simulation is left out once you change the Sun or take it away, like the others. The real spacecraft are left out too: they flew their paths in the real Solar System.',
  'Run backwards, time undoes what gravity did, but two bodies that have become one stay one.',
  'A world you add is plain: a copy of the Earth, of Jupiter or of the Sun has the spin and face of the real one, but no air, clouds, rings or city lights, and its ground is made up. Its size follows the mass you give it by a rule, said in its details: rock as dense as the Earth, a giant as big as Jupiter, a star of the main sequence. A star made lighter than the Sun is drawn as if all its light were visible light: a red dwarf would look fainter.',
  'Where there are two suns, each world is lit by the one that is brighter in its sky, not by both.',
  'A black hole you add is dormant: it has the mass you give it, no disk of gas and no jets, and what is drawn of it is its shadow and the sky bent round it. A world that comes within its Roche limit (R (2 M_hole / M_world)^⅓: where its tides would tear the world apart, worked for a ball of even density) is swallowed: gone, and the hole has its mass. What is left of it is drawn as a cloud of pieces round the hole, each gone where its orbit takes it inside the horizon; no light is given off by what falls in: there is no gas, no heating and no glow. A hole is not given a spin, a charge, or the loss of energy to gravitational waves.',
  'When two worlds are about to meet, time slows to show it, and a flash marks where they meet: the flash is drawn, its brightness is not worked out. The card says the energy of the hit (half the product of their masses over their sum, times their speed squared) against what holds the lighter together, worked out as for a ball of even density (3GM²/5R: a real world is denser at its centre and held more tightly, the Earth by about a tenth).',
  'The path drawn ahead of a world you hold or aim is the simulation run on, every pull counted, as time would run while the change is watched: for three of its turns or a hundred years at most, and only until it hits something, leaves for good or goes round something else.',
];
/** What breaking apart leaves out (src/sim/Breakup.ts), in plain words: in the Solar System and in another star's planetary system alike. */
export const BREAKING_LEFT_OUT: readonly string[] = [
  'Worlds that hit each other break as the scaling laws of Leinhardt and Stewart (2012) say, from their masses, sizes, speed and angle: slower than their escape velocity they become one; faster, the largest piece left is less, the next largest (two, as a body of their own each when over 10¹⁸ kg) fly off faster than escape, and the rest is debris; a grazing hit can leave both flying on, the smaller lighter. Those laws are fits to simulations, good to about a tenth near head on and less for grazing hits. Where the pieces go is not worked out from the hit itself: they are thrown off the way the projectile went; two worlds that graze part at 0.8 of the speed they met with (an assumption). A star takes in whatever hits it, and a black hole too.',
  'The debris of a hit is drawn as thousands of pieces, each on its own orbit round one body: a splash that falls back, a disk round what was hit after a glancing blow (a tenth of it is the mass of the disk at most: an assumption set by simulations of the Moon\'s making), and a stream round the star of what flew off. A piece feels only the body it goes round, pulls nothing and hits nothing; the disk\'s mass is counted with the world it goes round, and the stream\'s leaves the simulation. Its light is that of rock in pieces 100 m across, sunlit, and of molten rock cooling from 2,500 K as a whole cloud radiating from its surface would.',
  'A disk of debris gathers into one moon some three months after the hit round the Earth (300 orbits at its Roche limit: simulations of the Moon\'s gathering find it made within several months to a year), 1.3 Roche limits out, of the mass a fit to those simulations gives (Kokubo, Makino and Ida 2000), and the rest falls back. The moon is there whole at that moment: its gathering is not drawn.',
  'A world that comes within the Roche limit of a heavier one (2.44 times its radius times the cube root of their masses\' ratio: where tides pull apart a world held together by its own gravity) is torn apart: its pieces spread round into a ring, and its mass is counted with what tore it. Whether it has come so near is looked at once a frame, so at a fast rate of time a quick pass may be missed, and a run played again may tear it a frame apart. A world must be in it for as long as it takes to fall in on itself (1/√(Gρ): half an hour for the Moon), so one passing fast hits what it passes or flies on whole. A world less than 300 km across is held together by the strength of its rock, and is not torn; nor is a pair already that near when the simulation began, while it stays so.',
];
/** What live physics leaves out in another star's planetary system (src/universe/PlanetarySim.ts), besides what the simulation itself does (NBody's LEFT_OUT), in plain words. */
export const PLANETARY_LEFT_OUT: readonly string[] = [
  'Only this star and its planets are simulated. The Solar System and every other star stay as they really are, and a companion star, if it has one, does not pull here.',
  'Each planet starts exactly where it is drawn on its orbit, as fast as it goes there: the orbits of the NASA Exoplanet Archive (or of the app\'s generator, for a system it made up). Its planets then pull on one another, which the drawn orbits leave out, so they drift from them a little, as the real ones do.',
  'Masses are the archive\'s, marked where the archive estimated them. A star the archive gives no mass for is weighed by a planet\'s measured orbit (Kepler\'s third law), and so is one whose mass in the archive disagrees with its planets\' measured orbits where those agree among themselves (the archive\'s mass is said with it), for its planets to go round on the orbits drawn; a made-up system\'s star has the mass its planets were made with. A star with no planets known is weighed by its light, an estimate said with its mass: by the mass–luminosity relation of the main sequence for most stars (a supergiant comes out heavier than it is, up to twice), 1.5 Suns for a cool giant, 0.6 for a white dwarf, 0.05 for a brown dwarf, 1.4 for a neutron star.',
  'A planet keeps its size and look whatever mass you give it, unless you change its size too, which needs a measured size. A star keeps its size, colour and light.',
  'What you make here (a world, a moon, a second sun, a black hole) is simulated with this star and its planets, pulled by them and pulling them. A world you make is lit by the star brightest in its sky, in the colour of the Sun\'s light; the archive\'s planets are lit by their own star alone, never by a sun you make.',
  'Run backwards, time undoes what gravity did, but two bodies that have become one stay one.',
  'A link or a save keeps what you changed here round a star with a name of its own; round one of the many millions with none, only the view, for now.',
  'Round a black hole of the catalogue: the hole, of the mass it has (its measured one, or what its own Mass made it), and its companion star if it has one, going round it on the orbit drawn (its size worked out from its period with the gravity of this simulation). A hole gives no light: what you make there is lit by its companion, or by nothing. What comes within its Roche limit is swallowed, as by a black hole you make. Its disk of gas and its jets are drawn round wherever the hole is, as they are; they pull nothing and are not changed by what it swallows.',
];
/** what a world made from nothing (in an empty universe) was made by, in a world record: no body (NAIF's 0, the Solar System's barycentre, is none) */
export const NOTHING = 0;
/** an unbound body this far from what it left has left for good */
const EDGE = 2000 * AU;
/** the stepping may take this share of a frame, and between these many milliseconds */
const BUDGET_SHARE = 0.25, BUDGET_MIN = 3, BUDGET_MAX = 12;
/**
 * A family of moons whose every orbit would go round in less than this many seconds on the screen
 * is carried on rails (NBody.railsBelow): at a year a second a moon is a blur anyway, and stepping
 * each of its turns would leave no time for the planets. If the stepping still cannot keep up with
 * the time asked for, more is carried, a stage at a time, until another rate is asked for: first
 * the larger figure is used, then families whose moons cross each other's paths are carried too
 * (NBody.railsCross). What goes round a star is always stepped.
 */
const RAILS_SECONDS = [2, 20, 20], RAILS_CROSS = [undefined, undefined, 1];
/** the stepping "cannot keep up" when it has managed less than this share of the time asked for... */
const PRESSED_BELOW = 0.75;
/** ...for this many frames at one stage */
const PRESSED_AFTER = 40;
/** as many events are kept as this */
const LOG_MOST = 60;
/** the clouds of debris kept at most, and the pieces drawn of them all together: past either, the oldest go first */
export const DEBRIS_MOST = 12, DEBRIS_PIECES_TOTAL = 15_000;

interface Real { gm: number; systemGm: number; radius: number; radii: [number, number, number] }

/** A body as a checkpoint keeps it: its mass and size, a sun's colour and light, where it stands in the families, and whether it is there. */
interface Kept extends Family { gm: number; systemGm: number; radius: number; radii: [number, number, number]; teff: number; absMag: number }

/**
 * Everything live physics and the worlds it changes are at a moment, for Undo and Replay: the
 * simulation to the last bit (NBody.snapshot) and what its bodies stand for, every body's mass,
 * size and family and whether it is there, what the explorer has made, the log, and how the
 * stepping was keeping up. Restored (`restore`), everything carries on from there exactly as it
 * did the first time.
 */
export interface LiveCheckpoint {
  /** the date (TDB Julian) */
  readonly jd: number;
  /** the simulation, and the moons each of its bodies stands for; null: the real Solar System */
  readonly sim: { readonly snap: NBodySnapshot; readonly jd0: number; readonly carried: readonly [number, readonly Body[]][] } | null;
  readonly bodies: readonly Kept[];
  readonly made: readonly Body[];
  readonly real: readonly [Body, Real][];
  /** the small things taken away */
  readonly away: readonly SpaceObject[];
  /** the comets the simulation carries */
  readonly comets: readonly CometBody[];
  readonly log: readonly { jd: number; text: string }[];
  /** the share of the time asked for that the stepping managed, the rate what is on rails was chosen for, the frames it has fallen short, the stage, the simulation's own word on crossing */
  readonly pace: readonly [number, number, number, number, number];
  /** the clouds of debris, the pairs left whole by tides, and how many clouds have been numbered */
  readonly debris: readonly DebrisRecord[];
  readonly exempt: readonly string[];
  readonly near: readonly [string, number][];
  readonly clouds: number;
}

export interface LiveStatus {
  /** the day it began, in words */
  since: string;
  /** the share of the time asked for that the simulation manages (1: all of it) */
  share: number;
  /** what is carried on rails now, in words ('' when everything is stepped) */
  rails: string;
  /** what the simulation leaves out, always */
  leftOut: readonly string[];
  /** what has happened, newest first */
  log: { day: string; text: string }[];
}

/**
 * Two worlds that met (each `weighty`): the lighter, which became part of the heavier, each as it was; how fast (m/s) and the energy of
 * the hit (J); when (TDB), into what, and what was said of it; what the hit made of them (src/sim/Breakup.ts), when they broke otherwise
 * than as one body (absent: they became one, as a black hole or a star takes in what hits it).
 */
export interface Hit { small: Met; big: Met; speed: number; energy: number; jd: number; into: Body; told: string; broke?: Breakup }

export class LivePhysics {
  /** the simulation, once something has been changed */
  live: Live | null = null;
  /** what has happened, oldest first */
  readonly log: { jd: number; text: string }[] = [];
  /**
   * The bodies the explorer has made since the system was last the real one, oldest first (those
   * taken away again among them: they are gone like any world taken away, until the return to
   * reality).
   */
  readonly made: Body[] = [];
  /**
   * The small things the explorer has taken away (comets: they are not bodies of the system, and
   * the simulation does not carry them): hidden by whoever draws them, until the return to reality.
   */
  readonly away = new Set<SpaceObject>();
  /**
   * The comets the simulation carries (moved or thrown), each by the stand-in of no mass it is
   * there as (src/app/CometBody.ts), keyed by the comet it stands for. A third state beside a
   * comet on its recorded path and one taken away.
   */
  readonly carried = new Map<SpaceObject, CometBody>();
  /** every comet's stand-in made so far (carried or not): on its recorded path, it follows the comet's own orbit (`tend`) */
  private stood = new Map<SpaceObject, CometBody>();
  /** The comet of a number in the catalogue of comets (what a link or a save names it by), or none: set by whoever has the comets (src/app/App.ts). */
  cometOf: (number: number) => Comet | undefined = () => undefined;
  /** how many changes have been made, ever: a gesture that changed nothing leaves it as it was */
  changes = 0;
  private news: string[] = [];
  private hits: Hit[] = [];
  /** the catalogue's values of the bodies whose mass or size has been changed */
  private real = new Map<Body, Real>();
  private share = 1;
  /** the rate of time what is on rails was last chosen for (simulated seconds a second), for how many frames the stepping has fallen short at it, and how far more has been put on rails for that */
  private rate = 0;
  private slowFor = 0;
  private stage = 0;
  /** the simulation's own word on which moons may cross on rails */
  private cross = 0;
  /** the clouds of debris of hits and tides (src/sim/Debris.ts), oldest first, each drawn until it is gone (`tidy`) */
  readonly debris: DebrisRecord[] = [];
  /** how many clouds have been numbered */
  private clouds = 0;
  /** when each splash has all come down (TDB Julian), by its number: it is gone then */
  private down = new Map<number, number>();
  /** when each disk gathers into a moon (TDB Julian), by its number (src/sim/Breakup.ts: moonTime) */
  private gathers = new Map<number, number>();
  /** the pairs of a world and a heavier body ("world:heavier", by number) that were within its Roche limit when the simulation began: left whole while they stay so */
  private exempt = new Set<string>();
  /** the pairs within a Roche limit now, and since when (the simulation's time, s): a world is torn once it has been in for its own time to fall (`tearTime`) */
  private near = new Map<string, number>();
  /**
   * How a world made here is described (src/app/App.ts: madeJson, as for a world made again from a link): the pieces of hits are made with it.
   * A number for a new body (the app's count of what it has made).
   */
  madeJson: ((m: MadeRecord) => BodyJson) | null = null;
  newId: () => number = () => MADE_FIRST_ID + 99_000 + this.idsEver++;
  private idsEver = 0;

  /**
   * `system`: the Solar System, or one other star's planetary system (src/universe/PlanetarySim.ts);
   * `alsoLeftOut`: what is left out of it besides what the simulation itself leaves out, in plain words.
   */
  constructor(readonly system: SimSystem, private scene: LiveScene, private alsoLeftOut: readonly string[] = ALSO_LEFT_OUT) {}

  get on(): boolean {
    return this.live !== null;
  }

  /** Is this body's motion the simulation's now (and not the ephemeris's)? */
  simulated(b: Body): boolean {
    if (b instanceof CometBody) return this.carried.get(b.shows) === b && !!this.live;
    return !!this.live && this.live.index.has(b);
  }

  /** The bodies whose motion is the simulation's. */
  bodies(): Iterable<Body> {
    return this.live ? this.live.index.keys() : [];
  }

  /** G times the mass the catalogue gives a body (m³/s²), whatever it has been given since. */
  realGm(b: Body): number {
    return this.real.get(b)?.gm ?? b.gm;
  }

  /** The share of the time asked for that the stepping has managed lately (1: all of it, and while nothing is live). */
  get keeping(): number {
    return this.live ? Math.max(0, Math.min(1, this.share)) : 1;
  }

  /**
   * Are the asteroids and comets that are not bodies of their own (the belt's 75,000, the comets)
   * where they belong? They are drawn on their catalogued paths round the Sun and cannot be
   * simulated one by one: once the Sun is changed or gone they are left out.
   */
  get sunAsWas(): boolean {
    const sun = this.system.sun;
    return !this.live || (!this.system.isGone(sun) && sun.gm === this.realGm(sun));
  }

  // ------------------------------------------------------------------ the powers

  /**
   * Give a body another mass (G times it, m³/s²): its pull changes from now on. Its size stays,
   * unless `radii` (m) are given: a sun the explorer made has the size of its mass (src/app/WhatIf.ts,
   * madeSize), and a world given the same density grows with it.
   */
  setMass(b: Body, gm: number, jd: number, radii?: readonly [number, number, number]): void {
    const live = this.start(jd);
    this.changes++;
    this.keep(b);
    // (what rides on it would keep its catalogued path round a body that no longer pulls as it did)
    release(live, this.system, [b, ...riders(live, this.system, b)]);
    if (radii) this.reshape(b, radii);
    live.sim.setMass(b.id, gm, radii ? b.radius : undefined);
    b.systemGm += gm - b.gm;
    b.gm = gm;
    this.settle(live);
  }

  /**
   * Give a body another size (its mean radius, m), its shape kept and its mass the same: how hard
   * its ground pulls, what reaches it and what hits it follow (the simulation counts its radius).
   * What rides on it is let go, so that a moon it has grown round is not carried on through it.
   */
  setSize(b: Body, radius: number, jd: number): void {
    const live = this.start(jd);
    this.changes++;
    this.keep(b);
    release(live, this.system, [b, ...riders(live, this.system, b)]);
    const k = radius / b.radius;
    this.reshape(b, [k * b.radii[0], k * b.radii[1], k * b.radii[2]]);
    live.sim.setMass(b.id, b.gm, b.radius);
    this.settle(live);
  }

  /** The radius the catalogue gives a body (m; for a world the explorer made, the one it was made with), whatever it has been given since. */
  realRadius(b: Body): number {
    return this.real.get(b)?.radius ?? b.radius;
  }

  /** Has the body been given another size than its real one? (Its ground, measured for that, is not landed on.) */
  resized(b: Body): boolean {
    const r = this.real.get(b);
    return !!r && r.radius !== b.radius;
  }

  private reshape(b: Body, radii: readonly [number, number, number]): void {
    b.radii = [radii[0], radii[1], radii[2]];
    b.radius = Math.cbrt(radii[0] * radii[1] * radii[2]);
  }

  /**
   * Give a body the explorer has made another mass (G times it, m³/s²) and size (`radii`, m), as
   * while it is being put in place (src/app/WhatIf.ts: madeSize). What it was made with is its own
   * mass from then on: there is no catalogue's to go back to.
   */
  resize(b: Body, gm: number, radii: readonly [number, number, number], jd: number): void {
    const live = this.start(jd);
    this.changes++;
    b.systemGm += gm - b.gm;
    b.gm = gm;
    this.reshape(b, radii);
    live.sim.setMass(b.id, gm, b.radius);
    this.settle(live);
  }

  /**
   * Put a body somewhere else (`pos`: m from the system's centre), moving at `vel` there (m/s).
   * What goes round it comes with it, keeping its place and its motion about it.
   */
  move(b: Body, pos: ArrayLike<number>, vel: ArrayLike<number>, jd: number): void {
    const live = this.start(jd);
    this.changes++;
    if (b instanceof CometBody) {
      // (a comet: carried by the simulation from here on, from where its own orbit had it; nothing rides on it)
      this.carry(live, b);
      live.sim.setState(b.id, pos, vel);
      this.settle(live);
      return;
    }
    release(live, this.system, b);
    const d = [pos[0] - b.pos.x, pos[1] - b.pos.y, pos[2] - b.pos.z], w = [vel[0] - b.vel.x, vel[1] - b.vel.y, vel[2] - b.vel.z];
    // (the simulated bodies that go round it, and round those; what rides on any of them follows by itself)
    const family = [...live.index.keys()].filter((m) => goesRound(m, b));
    for (const m of [b, ...family]) {
      live.sim.setState(m.id, [m.pos.x + d[0], m.pos.y + d[1], m.pos.z + d[2]], [m.vel.x + w[0], m.vel.y + w[1], m.vel.z + w[2]]);
    }
    this.settle(live);
  }

  /**
   * The body that holds sway at a place (m from the system's centre): the one a small body put
   * there would go round, by the measure of Laplace's sphere of influence (distance to the fifth
   * power over mass squared: the simulation's own for pairing bodies). Never `but` itself, nor
   * what goes round it. `heavy`: only one with at least this G times mass (m³/s²): a body goes round
   * one at least as heavy as itself, as the simulation has it (NBody: census), so a sun made beside
   * the Earth does not go round the Earth. Null where nothing has a mass (or is heavy enough).
   */
  swayAt(pos: ArrayLike<number>, but: Body, heavy = 0): Body | null {
    let best: Body | null = null, least = Infinity;
    for (const q of this.system.bodies) {
      if (q === but || !q.valid || !(q.gm > 0) || q.gm < heavy || goesRound(q, but)) continue;
      const d = Math.hypot(pos[0] - q.pos.x, pos[1] - q.pos.y, pos[2] - q.pos.z);
      const measure = d ** 5 / (q.gm + but.gm) ** 2;
      if (measure < least) { least = measure; best = q; }
    }
    return best;
  }

  /**
   * Make a body, described as the catalogue describes one (src/app/WhatIf.ts), for `about`: at
   * `pos` from it, moving at `vel` against it (m, m/s). It is simulated from the start: making
   * something is a change like any other. `told`: what to say of it.
   */
  make(json: BodyJson, about: Body, pos: ArrayLike<number>, vel: ArrayLike<number>, jd: number, told: string): Body {
    const live = this.start(jd);
    this.changes++;
    const b = this.system.add(json);
    this.made.push(b);
    live.sim.add({
      id: b.id, gm: b.gm, radius: b.radius, stepped: b.kind === 'star',
      pos: [about.pos.x + pos[0], about.pos.y + pos[1], about.pos.z + pos[2]],
      vel: [about.vel.x + vel[0], about.vel.y + vel[1], about.vel.z + vel[2]],
    });
    this.tell(liveDate(live), told);
    this.settle(live);
    return b;
  }

  /**
   * A body the explorer made, being put in place, is made again as another (a planet that has become a star, a star a planet): the old one is
   * taken out as if it had never been made, the new one (`json`, `pos`, `vel`: as for `make`) takes its place. One change with its making.
   */
  exchange(old: Body, json: BodyJson, about: Body, pos: ArrayLike<number>, vel: ArrayLike<number>, jd: number, told: string): Body {
    const live = this.start(jd);
    if (live.sim.indexOf(old.id) >= 0) live.sim.remove(old.id);
    const at = this.made.indexOf(old);
    if (at >= 0) this.made.splice(at, 1);
    this.real.delete(old);
    this.drop(old, false);
    return this.make(json, about, pos, vel, jd, told);
  }

  /** Take a body away: everything else carries on without it. */
  remove(b: Body, jd: number): void {
    const live = this.start(jd);
    this.changes++;
    release(live, this.system, riders(live, this.system, b));
    if (live.sim.indexOf(b.id) >= 0) live.sim.remove(b.id);
    this.depart(b, null);
    this.tell(liveDate(live), `${capital(the(b.name))} is gone.`);
    this.settle(live);
  }

  /**
   * Everything taken away at once (the empty universe, App.emptyUniverse): every body of the system, the Sun with them, and so
   * the belt and the comets, which go round it (`sunAsWas`). One change: Undo and Back to reality bring it all back. The scene
   * is told of none of them one by one (the app chooses what it looks at next itself).
   */
  clearAll(jd: number): void {
    const live = this.start(jd);
    this.changes++;
    for (const b of this.system.bodies) {
      if (this.system.isGone(b)) continue;
      if (live.sim.indexOf(b.id) >= 0) live.sim.remove(b.id);
      this.system.setGone(b, true);
    }
    this.tell(liveDate(live), 'Everything is gone: empty space, the stars far off.');
    this.settle(live);
  }

  /**
   * Take a comet away (or any small thing drawn on its own recorded path): live physics starts
   * from here as for any change, and it is hidden until Undo or the return to reality. It has no
   * mass, so nothing else is pulled differently.
   */
  removeSmall(o: SpaceObject, jd: number): void {
    const live = this.start(jd);
    this.changes++;
    const b = this.carried.get(o);
    if (b) {
      if (live.sim.indexOf(b.id) >= 0) live.sim.remove(b.id);
      this.carried.delete(o);
    }
    this.away.add(o);
    this.tell(liveDate(live), `${o.name} is gone.`);
    this.settle(live);
  }

  /**
   * The stand-in for a comet (made at its first asking: on its recorded path at `jd`), which the
   * powers act on in its place (src/app/CometBody.ts).
   */
  standIn(c: Comet, jd: number): CometBody {
    let b = this.stood.get(c);
    if (!b) {
      b = new CometBody(c);
      this.stood.set(c, b);
      b.onPath(jd, this.system.sun);
    }
    return b;
  }

  /** Each frame: the stand-ins of comets the simulation does not carry go where their own orbits have them at `jd`. */
  tend(jd: number): void {
    for (const [c, b] of this.stood) if (!this.carried.has(c)) b.onPath(jd, this.system.sun);
  }

  /** The simulation takes a comet on: from where its own orbit has it now, with no mass. */
  private carry(live: Live, b: CometBody): void {
    if (this.carried.get(b.shows) === b && live.sim.indexOf(b.id) >= 0) return;
    b.onPath(liveDate(live), this.system.sun);
    live.sim.add({ id: b.id, gm: 0, radius: b.radius, pos: [b.pos.x, b.pos.y, b.pos.z], vel: [b.vel.x, b.vel.y, b.vel.z] });
    this.carried.set(b.shows, b);
  }

  // ------------------------------------------------------------------ each frame

  /**
   * Take the simulation to the clock's date, or as near as the frame's share of work allows, and
   * set the clock to where it got: in live physics the simulation keeps the time. `frameSeconds`:
   * how long a frame takes now.
   */
  follow(clock: SimClock, frameSeconds: number): void {
    const live = this.live;
    if (!live) return;
    // (a moon whose moment has come gathers first, at that moment: the frame before was cut there)
    if (this.gather(live)) {
      this.system.update(liveDate(live));
      this.place(liveDate(live));
    }
    const asked = (clock.jdTdb - liveDate(live)) * DAY;
    if (asked === 0) return;
    const next = asked > 0 ? Math.min(Infinity, ...this.gathers.values()) : Infinity;
    const want = Math.min(asked, Math.max(0, (next - liveDate(live)) * DAY));
    if (want === 0) return;
    const budget = Math.max(BUDGET_MIN, Math.min(BUDGET_MAX, BUDGET_SHARE * frameSeconds * 1000));
    // (the rate as it is, whoever sets it: the clock, the ship's own; not for every small change of it)
    const rate = Math.abs(asked) / Math.max(frameSeconds, 1e-3);
    if (rate > 2 * this.rate || rate < this.rate / 2) { this.rate = rate; this.slowFor = 0; this.stage = 0; }
    live.sim.railsBelow = live.sim.lightRailsBelow = RAILS_SECONDS[this.stage] * this.rate;
    live.sim.railsCross = RAILS_CROSS[this.stage] ?? this.cross;
    const moved = live.sim.advance(want, budget);
    this.share += (moved / want - this.share) * 0.15;
    this.slowFor = this.share < PRESSED_BELOW ? this.slowFor + 1 : 0;
    if (this.slowFor > PRESSED_AFTER && this.stage < RAILS_SECONDS.length - 1) { this.stage++; this.slowFor = 0; }
    clock.jdTdb = liveDate(live);
    this.hear(live);
    this.swallow(live);
    if (this.tides(live) || this.gather(live)) {
      this.system.update(liveDate(live));
      this.place(liveDate(live));
    }
    this.tidy(liveDate(live));
  }

  /**
   * Put the bodies where the simulation has them (after `SolarSystem.update` for the same date,
   * which gives those it leaves out their own motion), each going round what it goes round now.
   */
  place(jd: number): void {
    const live = this.live;
    if (!live) return;
    const system = this.system;
    apply(live, system);
    const primaries = live.sim.primaries;
    for (const [b, i] of live.index) {
      const id = primaries[i];
      if (id === -2) continue;
      const p = id >= 0 ? system.byId.get(id) ?? null : null;
      if (b.parent !== p && !(p && system.isGone(p))) system.adopt(b, p);
      // (a moon keeps a face to what it goes round, wherever that is now)
      if (b.kind === 'moon') system.updateOrientation(b, jd);
    }
    // the comets the simulation carries
    const sim = live.sim;
    for (const b of this.carried.values()) {
      const i = sim.indexOf(b.id);
      if (i < 0) continue;
      const o = 3 * i, id = primaries[i];
      b.pos.set(sim.pos[o], sim.pos[o + 1], sim.pos[o + 2]);
      b.vel.set(sim.vel[o], sim.vel[o + 1], sim.vel[o + 2]);
      b.upos.set(b.pos.x, b.pos.y, b.pos.z);
      if (id !== -2) b.parent = id >= 0 ? system.byId.get(id) ?? null : null;
    }
  }

  /** What has been said since the last call, oldest first. */
  takeNews(): string[] {
    const n = this.news;
    this.news = [];
    return n;
  }

  /** The worlds that have met since the last call, oldest first (each is told in the news too). */
  takeHits(): Hit[] {
    const h = this.hits;
    this.hits = [];
    return h;
  }

  // ------------------------------------------------------------------ back to reality

  /**
   * End it: every body as the catalogue has it and where the ephemeris has it, at the moment the
   * first change was made, and what was made taken away (the last made first: a moon before the
   * planet it was made for). Everything after that moment belongs to the changed world, the time
   * the watches ran on included (src/app/App.ts puts the rate of time back as it was then). Returns
   * what to tell the explorer.
   */
  backToReality(clock: SimClock): string {
    const live = this.live;
    if (!live) return '';
    for (const [b, r] of this.real) { b.gm = r.gm; b.systemGm = r.systemGm; b.radius = r.radius; b.radii = r.radii; }
    this.real.clear();
    this.away.clear();
    this.carried.clear();
    this.debris.length = 0;
    this.down.clear();
    this.gathers.clear();
    this.exempt.clear();
    this.near.clear();
    this.system.settle();
    for (const b of this.made.splice(0).reverse()) this.drop(b);
    this.live = null;
    this.log.length = 0;
    this.news = [];
    this.hits = [];
    this.share = 1;
    clock.jdTdb = live.jd0;
    this.system.update(clock.jdTdb);
    return `Back to reality, on ${dayWords(live.jd0)}`;
  }

  // ------------------------------------------------------------------ undo and replay

  /**
   * Everything as it is now (see LiveCheckpoint), at `jd` (the clock's date; while physics is live
   * the simulation's, which the clock follows). Nothing is disturbed: the run of the simulation
   * goes on exactly as it would have.
   */
  checkpoint(jd: number): LiveCheckpoint {
    const live = this.live;
    return {
      jd: live ? liveDate(live) : jd,
      sim: live && { snap: live.sim.snapshot(), jd0: live.jd0, carried: [...live.carried].map(([id, family]) => [id, [...family]]) },
      bodies: this.system.bodies.map((b) => ({ ...this.system.familyOf(b), gm: b.gm, systemGm: b.systemGm, radius: b.radius, radii: [b.radii[0], b.radii[1], b.radii[2]], teff: b.teff, absMag: b.absMag })),
      made: [...this.made],
      real: [...this.real].map(([b, r]) => [b, { ...r, radii: [r.radii[0], r.radii[1], r.radii[2]] }]),
      away: [...this.away],
      comets: [...this.carried.values()],
      log: this.log.map((e) => ({ ...e })),
      pace: [this.share, this.rate, this.slowFor, this.stage, this.cross],
      debris: this.debris.map(copyCloud), exempt: [...this.exempt], near: [...this.near], clouds: this.clouds,
    };
  }

  /**
   * Back to a checkpoint, as if nothing since had happened: what was made since leaves (the last
   * made first), what was made before and taken out since comes back, every body has the mass,
   * size, family and presence it had, the simulation is where it was, and the bodies are put
   * there. The scene is told of each body that leaves it. The clock is the caller's to set
   * (`cp.jd`); a checkpoint can be restored any number of times.
   */
  restore(cp: LiveCheckpoint): void {
    const system = this.system;
    const then = new Map(cp.bodies.map((k) => [k.b, k]));
    const madeThen = new Set(cp.made);
    // (told while each still stands where it does now: the camera and the selection go to what it goes round)
    const leaving = this.made.filter((b) => !madeThen.has(b)).reverse();
    for (const b of leaving) if (!system.isGone(b)) this.scene.left(b, null);
    for (const b of system.bodies) if (!system.isGone(b) && then.get(b)?.gone) this.scene.left(b, null);
    for (const b of cp.made) system.bringBack(b);
    for (const k of cp.bodies) {
      k.b.gm = k.gm; k.b.systemGm = k.systemGm; k.b.radius = k.radius; k.b.radii = [k.radii[0], k.radii[1], k.radii[2]]; k.b.teff = k.teff; k.b.absMag = k.absMag;
    }
    system.restoreFamilies(cp.bodies);
    for (const b of leaving) this.drop(b, false);
    this.made.splice(0, this.made.length, ...cp.made);
    this.real = new Map(cp.real.map(([b, r]) => [b, { ...r, radii: [r.radii[0], r.radii[1], r.radii[2]] }]));
    this.away.clear();
    for (const o of cp.away) this.away.add(o);
    this.carried.clear();
    for (const b of cp.comets) this.carried.set(b.shows, b);
    this.log.splice(0, this.log.length, ...cp.log.map((e) => ({ ...e })));
    this.news = [];
    this.hits = [];
    [this.share, this.rate, this.slowFor, this.stage, this.cross] = cp.pace;
    this.debris.splice(0, this.debris.length, ...cp.debris.map(copyCloud));
    this.exempt = new Set(cp.exempt);
    this.near = new Map(cp.near);
    this.clouds = cp.clouds;
    this.down.clear();
    this.gathers.clear();
    for (const c of this.debris) this.landing(c);
    const sim = cp.sim;
    this.live = sim && {
      sim: this.arm(NBody.restore(sim.snap)), jd0: sim.jd0, carried: new Map(sim.carried.map(([id, family]) => [id, [...family]])),
      index: new Map(), layout: -1, shift: new Float64Array(0),
    };
    system.update(cp.jd);
    this.place(cp.jd);
  }

  // ------------------------------------------------------------------ written down: a link, a save (src/app/SceneWorld.ts)

  /**
   * Live physics as a link or a save keeps it (null while the universe is the real one): the
   * simulation settled now (as by a change: the run of equal steps ends here), what each simulated
   * body stands for, what was made and taken away, the masses and sizes that are not the
   * catalogue's, and the last `lines` lines of the log.
   */
  world(lines: number = WORLD_LIMITS.log): LiveWorld | null {
    const live = this.live;
    if (!live) return null;
    const system = this.system;
    const made: MadeRecord[] = this.made.map((b) => {
      const as = b.meta.madeAs as { kind: Kind; kg: number; icy: boolean }, r = this.real.get(b);
      return {
        id: b.id, kind: as.kind, name: b.name, home: system.homeOf(b)?.id ?? NOTHING, icy: !!as.icy, kg: as.kg, gm: r?.gm ?? b.gm, radius: r?.radius ?? b.radius,
        teff: as.kind === 'sun' ? b.teff : 0, absMag: as.kind === 'sun' ? b.absMag : 0, ...(isPiece(b) ? { piece: true } : {}),
      };
    });
    const sim = live.sim.bodies();
    // (the comets changed, by their numbers in the catalogue: those the simulation carries have their place and motion in `sim`)
    const away = [...this.away].map((o) => (o as { row?: readonly unknown[] }).row?.[11]).filter((n): n is number => typeof n === 'number');
    const comets = this.carried.size || away.length ? { carried: [...this.carried.values()].map((b) => b.id - COMET_FIRST_ID), away } : undefined;
    return {
      jd0: live.jd0, sim,
      asBody: sim.ids.map((id, i) => { const b = system.byId.get(id); return b ? (sim.gm[i] === b.gm ? 1 : 0) | (sim.radius[i] === b.radius ? 2 : 0) : 0; }),
      // (the families of simulated bodies only: one absorbed by another keeps its entry here, with nothing left to carry)
      carried: [...live.carried].filter(([id]) => sim.ids.includes(id)).map(([id, family]) => [id, family.filter((m) => !system.isGone(m)).map((m) => m.id)]),
      made, gone: system.bodies.filter((b) => system.isGone(b)).map((b) => b.id),
      changed: [...this.real].filter(([b, r]) => b.gm !== r.gm || b.radius !== r.radius).map(([b]) => [b.id, b.gm, b.radius]),
      log: this.log.slice(-lines).map((e) => ({ ...e })),
      ...(comets ? { comets } : {}),
      ...(this.debris.length ? { debris: this.debris.slice(-WORLD_LIMITS.debris).map((c) => { const { id: _, ...kept } = copyCloud(c); return kept; }) } : {}),
      ...(this.exempt.size ? { exempt: [...this.exempt].slice(0, WORLD_LIMITS.exempt).map((k) => k.split(':').map(Number) as [number, number]) } : {}),
    };
  }

  /**
   * The simulation starts again from `w` (what `world` gave, as written down and read back): from
   * here it runs exactly as one made from the same on another device does (`adoptWorld`), nothing
   * else changed. What it is planned with next is planned afresh, as after any change.
   */
  rebase(w: LiveWorld): void {
    const live = this.live;
    if (!live) return;
    const byId = (id: number) => this.system.byId.get(id)!;
    (live as { sim: NBody }).sim = this.arm(NBody.fromBodies(filled(w, (id) => byId(id).gm, (id) => byId(id).radius)));
    live.index.clear();
    live.layout = -1;
  }

  /**
   * Is `w` a changed universe that can be made again here (src/app/SceneWorld.ts)? Everything
   * `adoptWorld` relies on, checked against the catalogue alone (what was made here and what was
   * changed here are left out of the reckoning), and nothing changed: so it can be asked while the
   * universe here is a changed one, before it is let go for another (a save opened, a link come
   * in). Throws WorldError, in a few plain words; returns the simulation it would start with.
   */
  checkWorld(w: LiveWorld): { sim: NBody; gone: Set<number> } {
    const system = this.system, here = new Set(this.made);
    // the catalogue: a body that is not one made here, with its catalogued mass and size
    const cat = (id: number) => { const b = system.byId.get(id); return b && !here.has(b) ? b : undefined; };
    // what each number names: a body of the catalogue, or a world to be made
    const made = new Map<number, MadeRecord>();
    const kindOf = (id: number): string | null => {
      const m = made.get(id);
      if (m) return m.kind === 'moon' ? 'moon' : m.kind === 'sun' ? 'star' : 'planet';
      return cat(id)?.kind ?? null;
    };
    for (const m of w.made) {
      if (m.id < MADE_FIRST_ID || made.has(m.id) || cat(m.id)) bad('a world made in it is numbered twice');
      const home = kindOf(m.home);
      // (made by what it could be made by, as src/app/WhatIf.ts canAdd has it: anything with a mass, and a moon by anything but a
      // star. It was a moon for a planet or a dwarf planet and the rest for a star, until 29 Nov 2026: a link with a black hole
      // made by the Earth was refused)
      // (made from nothing, in an empty universe: anything but a moon, which goes round something)
      const fits = m.home === NOTHING ? m.kind !== 'moon' : home !== null && (made.has(m.home) || (cat(m.home)?.gm ?? 0) > 0) && !(m.kind === 'moon' && home === 'star');
      if (!fits) bad('a world made in it was made for something it cannot be made for');
      made.set(m.id, m);
    }
    // the comets: each a comet of the catalogue, carried or taken away, never both
    const carriedComets = new Set<number>(), awayComets = new Set<number>();
    for (const n of w.comets?.carried ?? []) {
      if (n >= COMET_NUMBER_MOST || !this.cometOf(n) || carriedComets.has(n)) bad('it carries a comet that is not here');
      carriedComets.add(n);
    }
    for (const n of w.comets?.away ?? []) {
      if (n >= COMET_NUMBER_MOST || !this.cometOf(n) || awayComets.has(n) || carriedComets.has(n)) bad('it takes away a comet that is not here');
      awayComets.add(n);
    }
    const exists = (id: number) => made.has(id) || !!cat(id) || carriedComets.has(id - COMET_FIRST_ID);
    const gone = new Set<number>();
    for (const id of w.gone) {
      if (!exists(id) || gone.has(id)) bad('it takes away a body that is not here');
      gone.add(id);
    }
    const simulated = new Set(w.sim.ids);
    for (const id of simulated) if (!exists(id) || gone.has(id)) bad('its simulation has a body that is not here');
    for (const id of made.keys()) if (!gone.has(id) && !simulated.has(id)) bad('a world made in it is not in its simulation');
    for (const n of carriedComets) if (!simulated.has(COMET_FIRST_ID + n)) bad('a comet carried in it is not in its simulation');
    const carried = new Set<number>();
    for (const [id, moons] of w.carried) {
      if (!simulated.has(id) || !cat(id)) bad('it has a family of moons for a body that is not simulated');
      for (const mid of moons) {
        const m = cat(mid);
        if (!m || m.kind !== 'moon' || !(this.realGm(m) > 0) || system.homeOf(m)?.id !== id || simulated.has(mid) || gone.has(mid) || carried.has(mid)) bad('it has a moon in a family it is not of');
        carried.add(mid);
      }
    }
    const changed = new Set<number>();
    for (const [id] of w.changed) {
      if (!exists(id) || changed.has(id)) bad('it changes a body that is not here');
      changed.add(id);
    }
    if (w.asBody.length !== w.sim.ids.length) bad('its simulation could not be read');
    // the clouds of debris go round bodies that are there; the pairs left whole by tides are of bodies that are there
    for (const c of w.debris ?? []) if (!exists(c.center) || gone.has(c.center)) bad('a cloud of debris in it goes round a body that is not here');
    for (const [a, b] of w.exempt ?? []) if (!exists(a) || !exists(b)) bad('it leaves whole a body that is not here');
    // (made by the simulation: a piece of a hit is a world of molten rock, and a moon gathered from a disk is a moon)
    for (const m of w.made) if (m.piece && m.kind !== 'lava' && m.kind !== 'moon') bad('a world made in it could not be read');
    // the masses and sizes the simulation has as the bodies have them: the catalogue's, a made world's, or as changed
    const gmOf = (id: number) => made.get(id)?.gm ?? this.realGm(cat(id)!), radiusOf = (id: number) => made.get(id)?.radius ?? this.realRadius(cat(id)!);
    const newly = new Map(w.changed.map(([id, gm, radius]) => [id, { gm, radius }]));
    try {
      return { sim: NBody.fromBodies(filled(w, (id) => newly.get(id)?.gm ?? gmOf(id), (id) => newly.get(id)?.radius ?? radiusOf(id))), gone };
    } catch {
      return bad('its simulation could not be read');
    }
  }

  /**
   * Live physics from a link or a save (src/app/SceneWorld.ts), on the real universe as it is at
   * the start (nothing changed yet): the worlds made again (`json` describes each as the catalogue
   * would), those taken away taken away, the masses and sizes as they were, the simulation where it
   * was, and the bodies put there. Everything is checked against the catalogue first, and nothing is
   * changed unless all of it is right: throws WorldError (in a few plain words) otherwise.
   */
  adoptWorld(w: LiveWorld, json: (m: MadeRecord) => BodyJson): void {
    const system = this.system;
    if (this.live || this.made.length) bad('the universe here has been changed already');
    const { sim, gone } = this.checkWorld(w);
    // all of it is right: the universe is changed as it says
    for (const m of w.made) {
      const b = system.add(json(m)), k = m.radius / b.radius;
      b.gm = b.systemGm = m.gm;
      b.radii = [k * b.radii[0], k * b.radii[1], k * b.radii[2]];
      b.radius = m.radius;
      if (m.kind === 'sun') { b.teff = m.teff; b.absMag = m.absMag; }
      this.made.push(b);
    }
    for (const id of gone) system.setGone(system.byId.get(id)!, true);
    for (const [id, gm, radius] of w.changed) {
      const b = system.byId.get(id)!, k = radius / b.radius;
      this.keep(b);
      b.systemGm += gm - b.gm;
      b.gm = gm;
      b.radii = [k * b.radii[0], k * b.radii[1], k * b.radii[2]];
      b.radius = radius;
    }
    const live: Live = {
      sim: this.arm(sim), jd0: w.jd0, carried: new Map(w.carried.map(([id, moons]) => [id, moons.map((m) => system.byId.get(m)!)])),
      index: new Map(), layout: -1, shift: new Float64Array(0),
    };
    this.live = live;
    for (const b of this.made) if (w.made.find((m) => m.id === b.id)?.piece) (b.meta.madeAs as { piece?: boolean }).piece = true;
    this.debris.length = 0;
    this.down.clear();
    this.gathers.clear();
    for (const c of w.debris ?? []) this.debris.push({ ...copyCloud({ id: 0, ...c }), id: ++this.clouds });
    for (const c of this.debris) this.landing(c);
    this.exempt = new Set((w.exempt ?? []).map(([a, b]) => `${a}:${b}`));
    this.near.clear();
    // the comets: those carried by the simulation (their place and motion are in it) and those taken away
    this.carried.clear();
    for (const n of w.comets?.carried ?? []) { const c = this.cometOf(n)!; this.carried.set(c, this.standIn(c, w.jd0)); }
    for (const n of w.comets?.away ?? []) this.away.add(this.cometOf(n)!);
    this.log.splice(0, this.log.length, ...w.log.map((e) => ({ ...e })));
    this.news = [];
    this.hits = [];
    this.changes = Math.max(this.changes, 1);
    this.share = 1;
    this.rate = this.slowFor = this.stage = 0;
    this.cross = sim.railsCross;
    const jd = liveDate(live);
    system.update(jd);
    this.place(jd);
  }

  // ------------------------------------------------------------------ telling

  /** What to show of the simulation as a whole. */
  status(): LiveStatus | null {
    const live = this.live;
    if (!live) return null;
    const report = live.sim.report(), name = (id: number) => this.system.byId.get(id)?.name ?? '?';
    const families = report.rails.filter((r) => r.members.length > 1).map((r) => name(r.primary));
    const alone = report.rails.length - families.length;
    const rails = [
      ...(families.length ? [`${listed(families, 4)} with ${families.length > 1 ? 'their' : 'its'} moons`] : []),
      ...(alone ? [`${alone} small ${alone > 1 ? 'bodies' : 'body'}`] : []),
    ].join(', and ');
    return {
      since: dayWords(live.jd0), share: Math.max(0, Math.min(1, this.share)), rails, leftOut: [...LEFT_OUT, ...this.alsoLeftOut, ...BREAKING_LEFT_OUT],
      log: this.log.slice(-12).reverse().map((e) => ({ day: dayWords(e.jd), text: e.text })),
    };
  }

  /** The orbit a body is on now about what it goes round (or about `p`), or null (it goes round nothing, or its mass and its primary's are unknown). */
  orbit(b: Body, p: Body | null = b.parent): Orbit | null {
    if (!p || !(p.gm + b.gm > 0)) return null;
    return orbitOf([b.pos.x - p.pos.x, b.pos.y - p.pos.y, b.pos.z - p.pos.z], [b.vel.x - p.vel.x, b.vel.y - p.vel.y, b.vel.z - p.vel.z], p.gm + b.gm);
  }

  /** What a body's details say of it while physics is live: whether it is simulated, what it goes round, the orbit it is on. */
  rows(b: Body): [string, string][] {
    const live = this.live;
    if (!live) return [];
    if (b instanceof CometBody && !this.simulated(b)) return [['Live physics', 'not simulated: it keeps its recorded path round the Sun']];
    if (!this.simulated(b)) {
      const round = the(this.system.homeOf(b)?.name ?? 'Sun');
      return [['Live physics', `not simulated: it keeps its real path round ${round} (${b.gm > 0 ? `it is too light to matter until it or ${round} is changed` : 'its mass is not known'})`]];
    }
    const rows: [string, string][] = [['Live physics', `simulated since ${dayWords(live.jd0)}`]];
    const o = this.orbit(b);
    // (a body and one at least as heavy that the simulation has go round it, or the other way about: they go round
    // each other, and which of the two goes round which is decided by what else is near each; see `hear`)
    const pair = !(b.gm > 0) ? undefined : b.parent && b.parent.gm <= b.gm ? b.parent : b.children.find((c) => c.valid && c.gm >= b.gm);
    if (pair) rows.push(['Goes round', `each other, with ${the(pair.name)}`]);
    else if (!b.parent) rows.push(['Goes round', 'nothing: it flies free']);
    else rows.push(['Goes round', the(b.parent.name)]);
    if (o) rows.push(['Its orbit', b.parent && o.peri < b.parent.radius + b.radius ? `a path into ${the(b.parent.name)}: it hits it` : orbitWords(o)], ['How stretched', stretchWords(o)]);
    return rows;
  }

  // ------------------------------------------------------------------ inside

  /** The simulation, started now if this is the first change. */
  private start(jd: number): Live {
    if (this.live) return this.live;
    const live = capture(this.system, jd, (b) => b.gm > 0 && (b.kind !== 'moon' || b.gm >= MOON_GM));
    live.sim.edge = EDGE;
    this.arm(live.sim);
    this.live = live;
    // (what is within a heavier body's Roche limit already is held together by more than its own gravity: left whole while it stays so)
    this.exempt = new Set(this.inside(live).map(([b, h]) => `${b.id}:${h.id}`));
    this.near.clear();
    this.rate = 0;
    this.cross = live.sim.railsCross;
    this.settle(live);
    return live;
  }

  /**
   * After a change: who goes round whom now, told at once (also while time stands still), and the bodies put there. What a black
   * hole of the explorer's takes in is taken in only while time runs (`frozen`: the clock stands still, or a world is being made):
   * a hole made, or carried, past a world while time waits is put where it is wanted first (the owner, 29 Nov 2026: "place a black
   * hole wherever I want"; one made by the Earth swallowed it in the instant of its making). Its place is known before the camera
   * may be handed to it (a hole that swallowed the world the camera rode with took it on from where it had not yet been put).
   */
  private settle(live: Live): void {
    live.sim.advance(0);
    this.hear(live);
    this.system.update(liveDate(live));
    this.place(liveDate(live));
    if (!this.frozen && this.swallow(live)) {
      this.system.update(liveDate(live));
      this.place(liveDate(live));
    }
  }

  /** Time stands still (the app's clock is paused) or a world is being made: nothing is swallowed until it runs (settle). */
  frozen = false;

  /** Remember a body's catalogued mass and size before the first change to them. */
  private keep(b: Body): void {
    if (!this.real.has(b)) this.real.set(b, { gm: b.gm, systemGm: b.systemGm, radius: b.radius, radii: [b.radii[0], b.radii[1], b.radii[2]] });
  }

  /** A body the explorer made is taken out of the system altogether (`tell`: the scene is told first that it leaves). */
  private drop(b: Body, tell = true): void {
    if (tell) this.scene.left(b, null);
    this.system.remove(b);
    this.scene.dropped(b);
  }

  /** A body leaves the scene: what went round it goes round what it went round, until the simulation says otherwise. */
  private depart(b: Body, into: Body | null): void {
    for (const c of [...b.children]) this.system.adopt(c, into ?? b.parent);
    this.system.setGone(b, true);
    this.scene.left(b, into);
  }

  /** Something has happened: into the log, and told now. */
  private tell(jd: number, text: string): void {
    this.note(jd, text);
    this.news.push(text);
  }

  /** ...or into the log alone. */
  private note(jd: number, text: string): void {
    this.log.push({ jd, text });
    if (this.log.length > LOG_MOST) this.log.shift();
  }

  /** Put what the simulation tells of into words, and into effect: a body absorbed leaves the scene, its mass and size go to the survivor. */
  private hear(live: Live): void {
    const events = live.sim.takeEvents();
    if (!events.length) return;
    const system = this.system;
    // (told for the moment it happened: at a hundred years a second a frame is a long time)
    const when = (e: SimEvent) => live.jd0 + e.time / DAY;
    const body = (id: number) => system.byId.get(id);
    const free: Body[] = [], left: Body[] = [], caught: Extract<SimEvent, { kind: 'orbit' }>[] = [];
    let told = TOLD_FREE.get(live);
    if (!told) TOLD_FREE.set(live, (told = new Map()));
    let jd = liveDate(live);
    // Collisions first, and of those every body that is gone before anything else is looked at:
    // one the simulation no longer has must not be taken for one that rides along on its planet.
    const hits = events.filter((e) => e.kind === 'collision');
    // (a comet that hit something: gone, as one taken away is; it has no mass to add to what it hit)
    for (const e of hits) this.cometHit(e, when(e));
    const lost = hits.map((e) => this.absorbed(live, e));
    // (worlds that broke otherwise than as one: what the hit made of them, src/sim/Breakup.ts)
    hits.forEach((e, k) => (e.parts ? this.broke(live, e, lost[k], when(e)) : this.grown(live, e, lost[k], when(e))));
    for (const e of events) {
      if (e.kind === 'collision') continue;
      if (e.kind === 'unbound' || e.kind === 'escape') {
        const b = body(e.primary);
        // (a family told leaving is told again whenever it gathers a body on its way: that is no news of it)
        const level = e.kind === 'unbound' ? 1 : 2;
        if (b && !system.isGone(b) && (told.get(b) ?? 0) < level) {
          told.set(b, level);
          (e.kind === 'unbound' ? free : left).push(b);
        }
        jd = Math.min(jd, when(e));
      } else if (e.kind === 'orbit') {
        caught.push(e);
        // (one that goes round something again may leave again, and that is told)
        const b = body(e.id);
        if (b && e.around >= 0) told.delete(b);
      }
      else {
        const a = body(e.a), b = body(e.b);
        // (a close pass is kept for the log: it is told only if it was nearly a hit)
        if (a && b && isWorld(a) && isWorld(b)) {
          const text = `${capital(the(a.name))} and ${the(b.name)} passed ${passWords(e.distance)} apart, at ${speedWords(e.speed)}.`;
          if (e.distance < 10 * (a.radius + b.radius)) this.tell(when(e), text);
          else this.note(when(e), text);
        }
      }
    }
    // the worlds are told by name (up to five, so the planets are named before "others"); the small bodies with them
    // only as how many (alone, they are not told at all: an asteroid drifting off is no news)
    const flying = (list: Body[], one: string, many: string) => {
      const worlds = list.filter(isWorld).sort((a, b) => b.gm - a.gm), small = list.length - worlds.length;
      if (!worlds.length) return;
      const names = worlds.map((b, k) => (k === 0 ? capital(the(b.name)) : the(b.name)));
      this.tell(jd, `${listed(names, 4)} ${worlds.length > 1 ? many : one}${small ? ` So ${small > 1 ? `are ${small} smaller bodies` : 'is one smaller body'}.` : ''}`);
    };
    flying(free, 'is flying free: nothing holds it now.', 'are flying free: nothing holds them now.');
    flying(left, 'has left for good.', 'have left for good.');
    // a change of what a world goes round
    const moved = caught.filter((e) => { const b = body(e.id), p = body(e.around); return b && p && isWorld(b) && !system.isGone(b) && !system.isGone(p) && !free.includes(b); })
      .sort((x, y) => body(y.id)!.gm - body(x.id)!.gm);
    for (const e of moved.slice(0, 3)) {
      const b = body(e.id)!, p = body(e.around)!, w = e.was >= 0 ? body(e.was) : undefined;
      // (one at least as heavy as what the simulation has it go round: two of one mass, such as a second sun and the
      // first, go round each other, and which of them is said to go round the other is decided by what else is near
      // each: the lighter side of the pair goes round the heavier)
      if (p.gm > 0 && b.gm >= p.gm) this.tell(when(e), `${capital(the(b.name))} and ${the(p.name)} go round each other now.`);
      else this.tell(when(e), w && !system.isGone(w) ? `${capital(the(b.name))} goes round ${the(p.name)} now, no longer round ${the(w.name)}.` : `${capital(the(b.name))} goes round ${the(p.name)} now.`);
    }
    if (moved.length > 3) this.tell(when(moved[3]), `${moved.length - 3} more worlds have changed what they go round.`);
  }

  /**
   * What a black hole of the explorer's swallows: a world that has come within its Roche limit (src/app/WhatIf.ts: rocheLimit,
   * the rigid body's: where its tides tear the world apart) is gone, and the hole has its mass, and the size that goes with it
   * (the Schwarzschild radius). What rode on the world with it (small moons of its own, on rails) is gone with it; the log and the
   * news say so in plain words. The tearing apart itself is not drawn (said in what live physics leaves out).
   */
  private swallow(live: Live): boolean {
    const system = this.system, sim = live.sim;
    // (the explorer's holes, and the catalogue's at the centre of its system: Body.hole)
    const holes = [...system.bodies.filter((b) => b.hole), ...this.made].filter((b) => isHole(b) && !system.isGone(b) && sim.indexOf(b.id) >= 0);
    if (!holes.length) return false;
    let any = false;
    sim.read();
    const jd = liveDate(live);
    for (const hole of holes) {
      // (the hole's place in the simulation, looked up once, and again after each meal: not once a body)
      let h = sim.indexOf(hole.id);
      for (let i = 0; i < sim.ids.length && h >= 0; i++) {
        const b = system.byId.get(sim.ids[i]);
        if (!b || b === hole || isHole(b) || system.isGone(b) || !isWorld(b) || !(sim.gm[i] > 0)) continue;
        const d = Math.hypot(sim.pos[3 * i] - sim.pos[3 * h], sim.pos[3 * i + 1] - sim.pos[3 * h + 1], sim.pos[3 * i + 2] - sim.pos[3 * h + 2]);
        if (d >= rocheLimit(sim.radius[i], sim.gm[i] / G, sim.gm[h] / G)) continue;
        this.swallowed(live, hole, b, jd);
        any = true;
        // (the bodies of the simulation are numbered afresh: look again from the start)
        i = -1;
        h = sim.indexOf(hole.id);
      }
    }
    return any;
  }

  /** `b` is torn apart and swallowed by `hole`: gone, and the hole is heavier by its mass. */
  private swallowed(live: Live, hole: Body, b: Body, jd: number): void {
    const system = this.system, sim = live.sim;
    sim.settle();
    const lost = riders(live, system, b);
    const gm = sim.gm[sim.indexOf(hole.id)] + sim.gm[sim.indexOf(b.id)], radius = schwarzschild(gm / G);
    // (what is left of it as it goes in: its pieces round the hole, falling in where their orbits go inside its horizon)
    const at = (k: number) => ({ id: sim.ids[k], gm: sim.gm[k], radius: sim.radius[k], pos: [sim.pos[3 * k], sim.pos[3 * k + 1], sim.pos[3 * k + 2]], vel: [sim.vel[3 * k], sim.vel[3 * k + 1], sim.vel[3 * k + 2]] });
    this.addCloud(live, tornApart(at(sim.indexOf(b.id)), { ...at(sim.indexOf(hole.id)), radius }, sim.time));
    sim.remove(b.id);
    for (const r of lost) this.depart(r, null);
    this.depart(b, hole);
    this.keep(hole);
    hole.systemGm += gm - hole.gm;
    hole.gm = gm;
    this.reshape(hole, [radius, radius, radius]);
    sim.setMass(hole.id, gm, radius);
    this.tell(jd, `${capital(the(b.name))} was torn apart and swallowed by ${hole.name === 'Black hole' ? 'the black hole' : hole.name}.${lost.length ? ` ${lost.length} small moon${lost.length > 1 ? 's' : ''} went with it.` : ''}`);
  }

  /** The simulation `sim`, made here: what two worlds that meet in it become is asked of `breaking`. */
  private arm(sim: NBody): NBody {
    sim.breaker = (m) => this.breaking(m);
    return sim;
  }

  /**
   * What two bodies that meet become (NBody.breaker): worlds break as src/sim/Breakup.ts has it; a star or a black hole takes in what
   * hits it, and a comet (with no mass) never gets here. Pieces are made bodies while fewer than PIECES_MOST are there.
   */
  private breaking(m: Meeting): Parting | null {
    const system = this.system, a = system.byId.get(m.a.id), b = system.byId.get(m.b.id);
    if (!a || !b || !breakable(a) || !breakable(b)) return null;
    const pieces = this.made.filter((x) => isPiece(x) && !system.isGone(x)).length;
    return breakup(m, { newId: () => this.newId(), pieces: Math.max(0, PIECES_MOST - pieces) });
  }

  /**
   * Worlds have broken (Parting, src/sim/Breakup.ts): the target and a projectile that flies on have the mass and size the simulation
   * gives them, the pieces are made worlds of their own ("Piece of Earth"), the clouds are drawn, and it is told. `lost`: how many small
   * moons went with the one absorbed.
   */
  private broke(live: Live, e: Extract<SimEvent, { kind: 'collision' }>, lost: number, jd: number): void {
    const system = this.system, info = e.info as Breakup, s = system.byId.get(e.survivor), a = system.byId.get(e.absorbed);
    if (!s || !a || !info) return;
    const big = { name: s.name, gm: s.gm, radius: s.radius }, small = { name: a.name, gm: a.gm, radius: a.radius };
    release(live, system, riders(live, system, s));
    const flies = !!info.runner;
    if (flies) release(live, system, riders(live, system, a));
    for (const b of flies ? [s, a] : [s]) this.asSimulated(live, b);
    // the pieces: worlds of molten rock, named for what was hit, going round what it went round
    const home = s.parent && !system.isGone(s.parent) && s.parent.gm > 0 ? s.parent.id : NOTHING;
    for (const p of info.pieces) {
      if (live.sim.indexOf(p.id) < 0 || system.byId.has(p.id)) continue;
      const m: MadeRecord = {
        id: p.id, kind: 'lava', name: this.pieceName(s.name), home, icy: false, kg: p.kg, gm: G * p.kg, radius: p.radius, teff: 0, absMag: 0,
        seed: p.seed % SEED_MOST, piece: true,
      };
      const b = system.add(this.madeJson ? this.madeJson(m) : pieceJson(m));
      const k = m.radius / b.radius;
      b.gm = b.systemGm = m.gm;
      b.radii = [k * b.radii[0], k * b.radii[1], k * b.radii[2]];
      b.radius = m.radius;
      (b.meta.madeAs as { piece?: boolean }).piece = true;
      this.made.push(b);
    }
    for (const c of info.clouds) this.addCloud(live, c);
    const told = breakTold(small, big, e.speed, info, system.byId.get(home)?.name ?? null, lost);
    this.tell(jd, told);
    if (weighty(a) && weighty(s)) this.hits.push({ small, big, speed: e.speed, energy: e.heat, jd, into: s, told, broke: info });
  }

  /** A body has the mass and size the simulation has for it now (after a hit). */
  private asSimulated(live: Live, b: Body): void {
    const i = live.sim.indexOf(b.id);
    if (i < 0) return;
    this.keep(b);
    const k = live.sim.radius[i] / b.radius;
    b.systemGm += live.sim.gm[i] - b.gm;
    b.gm = live.sim.gm[i];
    b.radius *= k;
    b.radii = [b.radii[0] * k, b.radii[1] * k, b.radii[2] * k];
  }

  /** A piece's name: "Piece of Earth", then "Piece of Earth 2" and on (`madeName`). */
  private pieceName(of: string): string {
    return this.madeName(`Piece of ${of}`);
  }

  /** `name`, or with " 2", " 3" and on after it, never one in use; at most a made world's name long. */
  private madeName(name: string): string {
    const taken = (n: string) => this.system.bodies.some((b) => b.name.toLowerCase() === n.toLowerCase());
    for (let k = 1; ; k++) {
      const tail = k > 1 ? ` ${k}` : '', room = WORLD_LIMITS.name - tail.length;
      const it = `${name.length > room ? name.slice(0, room).trim() : name}${tail}`;
      if (!taken(it)) return it;
    }
  }

  /** A cloud a hit or a tide made is drawn from now on (the oldest let go past DEBRIS_MOST, or past DEBRIS_PIECES_TOTAL pieces in all). */
  private addCloud(live: Live, c: Cloud): void {
    const { time, ...rest } = c;
    const rec: DebrisRecord = { ...rest, id: ++this.clouds, jd: live.jd0 + time / DAY };
    this.debris.push(rec);
    this.landing(rec);
    const total = () => this.debris.reduce((n, d) => n + d.count, 0);
    while (this.debris.length > DEBRIS_MOST || (this.debris.length > 1 && total() > DEBRIS_PIECES_TOTAL)) {
      const old = this.debris.shift()!;
      this.down.delete(old.id);
      this.gathers.delete(old.id);
    }
  }

  /** When a splash will all have come down (it is let go then), and when a disk gathers into a moon. */
  private landing(rec: DebrisRecord): void {
    if (rec.kind === 'disk') this.gathers.set(rec.id, rec.jd + moonTime(rec.gm, rec.radius) / DAY);
    if (rec.kind !== 'splash') return;
    const p = debrisPieces(rec);
    let last = 0;
    for (let k = 0; k < p.n; k++) last = Math.max(last, p.extra[4 * k] < 0 ? Infinity : p.extra[4 * k]);
    this.down.set(rec.id, rec.jd + last / DAY);
  }

  /** Each frame: a splash that has all come down is let go, and a cloud whose body is gone. */
  private tidy(jd: number): void {
    for (let k = this.debris.length - 1; k >= 0; k--) {
      const c = this.debris[k], b = this.system.byId.get(c.center), end = this.down.get(c.id);
      if (!b || this.system.isGone(b) || (end !== undefined && jd > end)) {
        this.debris.splice(k, 1);
        this.down.delete(c.id);
        this.gathers.delete(c.id);
      }
    }
  }

  /** The disks whose moment has come gather into moons (or fall back), at that moment. Whether any body was made. */
  private gather(live: Live): boolean {
    const now = liveDate(live);
    let any = false;
    for (const [id, at] of [...this.gathers]) {
      // (within a ten-thousandth of a second: the step was cut at the moment, to within the sum's rounding)
      if (at > now + 1e-9) continue;
      this.gathers.delete(id);
      const k = this.debris.findIndex((c) => c.id === id);
      if (k < 0) continue;
      const [rec] = this.debris.splice(k, 1);
      if (this.gathered(live, rec, now)) any = true;
    }
    return any;
  }

  /**
   * A disk of debris gathers into a moon (src/sim/Breakup.ts: moonMass, MOON_AT): on a circle at 1.3 Roche limits from what it goes
   * round, in the disk's plane, the place struck carried round at the moon's own pace since; its mass taken from that body's, which
   * the disk's was counted with (the rest fell back onto it), their centre of mass and momentum kept. Whether it was made.
   */
  private gathered(live: Live, rec: DebrisRecord, jd: number): boolean {
    const system = this.system, sim = live.sim, p = system.byId.get(rec.center);
    if (!p || system.isGone(p) || sim.indexOf(p.id) < 0) return false;
    const pieces = debrisPieces(rec), x = pieces.exact;
    const kg = moonMass(x, pieces.n, rec.mass, rec.gm, diskRoche(rec.gm, rec.radius));
    sim.settle();
    const i = sim.indexOf(p.id), gm = sim.gm[i];
    if (kg < PIECE_LEAST || G * kg >= 0.5 * gm) {
      this.tell(jd, `The debris round ${the(p.name)} has fallen back onto it: too little of it went round fast enough to gather into a moon.`);
      return false;
    }
    // the disk's plane: its pieces' poles, together
    const n = new Vector3(), P = new Vector3(), Q = new Vector3();
    for (let k = 0; k < pieces.n; k++) n.add(P.set(x[10 * k], x[10 * k + 1], x[10 * k + 2]).cross(Q.set(x[10 * k + 3], x[10 * k + 4], x[10 * k + 5])));
    n.normalize();
    const u = new Vector3(...rec.up);
    u.addScaledVector(n, -u.dot(n));
    if (u.lengthSq() < 1e-12) u.set(1, 0, 0).addScaledVector(n, -n.x);
    u.normalize();
    const a = MOON_AT * diskRoche(gm, sim.radius[i]), w = Math.sqrt(gm / a), turn = (w / a) * (jd - rec.jd) * DAY;
    const side = new Vector3().crossVectors(n, u);
    const dir = u.clone().multiplyScalar(Math.cos(turn)).addScaledVector(side, Math.sin(turn));
    const r = dir.clone().multiplyScalar(a), v = new Vector3().crossVectors(n, dir).multiplyScalar(w);
    // (the two about their centre of mass as the body alone was)
    const f = (G * kg) / gm;
    const xp = new Vector3(sim.pos[3 * i], sim.pos[3 * i + 1], sim.pos[3 * i + 2]).addScaledVector(r, -f);
    const vp = new Vector3(sim.vel[3 * i], sim.vel[3 * i + 1], sim.vel[3 * i + 2]).addScaledVector(v, -f);
    const id = this.newId(), radius = Math.cbrt((3 * kg) / (4 * Math.PI * MOON_ROCK));
    sim.setMass(p.id, gm - G * kg);
    sim.setState(p.id, xp.toArray(), vp.toArray());
    sim.add({ id, gm: G * kg, radius, pos: xp.clone().add(r).toArray(), vel: vp.clone().add(v).toArray() });
    const m: MadeRecord = { id, kind: 'moon', name: this.madeName(`${p.name}'s new moon`), home: p.id, icy: false, kg, gm: G * kg, radius, teff: 0, absMag: 0, piece: true };
    const b = system.add(this.madeJson ? this.madeJson(m) : pieceJson(m));
    const k = radius / b.radius;
    b.gm = b.systemGm = G * kg;
    b.radii = [k * b.radii[0], k * b.radii[1], k * b.radii[2]];
    b.radius = radius;
    (b.meta.madeAs as { piece?: boolean }).piece = true;
    this.made.push(b);
    this.asSimulated(live, p);
    system.update(jd);
    this.tell(jd, `The debris round ${the(p.name)} has gathered into a moon: ${b.name}, ${massWords(kg)}, ${farWords(a)} from its centre.`);
    return true;
  }

  /** The pairs of a simulated world and a heavier body within its Roche limit (black holes apart: they swallow, `swallow`). */
  private inside(live: Live): [Body, Body][] {
    const system = this.system, sim = live.sim, out: [Body, Body][] = [];
    sim.read();
    // (what each body is, looked up once a frame, not once a pair: the lookups in the inner loop cost a frame some milliseconds
    // on a slow machine, more than the stepping had left to it at a thousand years a second: the live suite, 1 Dec 2026)
    const n = sim.ids.length, bodies: (Body | undefined)[] = new Array(n), pulls: boolean[] = new Array(n), torn: number[] = [];
    for (let i = 0; i < n; i++) {
      const b = system.byId.get(sim.ids[i]), here = !!b && !system.isGone(b);
      bodies[i] = b;
      pulls[i] = here && !isHole(b!);
      if (here && tearable(b!) && sim.gm[i] > 0) torn.push(i);
    }
    const pos = sim.pos, gm = sim.gm;
    for (const i of torn) {
      const xi = pos[3 * i], yi = pos[3 * i + 1], zi = pos[3 * i + 2], gi = gm[i], k = ROCHE_FLUID * sim.radius[i], k3 = k * k * k;
      for (let j = 0; j < n; j++) {
        if (j === i || !pulls[j] || !(gm[j] > gi)) continue;
        // (within fluidRoche: d < 2.44 r (M/m)^⅓, as d³ m < (2.44 r)³ M, for every pair each frame)
        const dx = xi - pos[3 * j], dy = yi - pos[3 * j + 1], dz = zi - pos[3 * j + 2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 * Math.sqrt(d2) * gi < k3 * gm[j]) out.push([bodies[i]!, bodies[j]!]);
      }
    }
    return out;
  }

  /**
   * Tides: a world within the Roche limit of a heavier body (Breakup.fluidRoche) for as long as it takes to pull it apart (its own
   * time to fall, `tearTime`: a world passing through fast hits what it passes or flies on whole) is torn apart, its pieces a cloud
   * round that body, spreading into a ring, its mass counted with that body's (where the ring's pull is, as seen from outside it). A
   * pair that was that near when the simulation began is left whole while it stays so. Looked at once a frame, while time runs: a
   * world first seen within it is counted in from then. Whether any was torn.
   */
  private tides(live: Live): boolean {
    const now = this.inside(live), keys = new Set(now.map(([b, h]) => `${b.id}:${h.id}`)), t = live.sim.time;
    // (a pair that has left the limit is no longer left whole, nor counted in)
    for (const k of [...this.exempt]) if (!keys.has(k)) this.exempt.delete(k);
    for (const k of [...this.near.keys()]) if (!keys.has(k)) this.near.delete(k);
    let any = false;
    for (const [b, h] of now) {
      const key = `${b.id}:${h.id}`;
      if (this.exempt.has(key) || this.system.isGone(b) || this.system.isGone(h)) continue;
      const since = this.near.get(key);
      if (since === undefined) { this.near.set(key, t); continue; }
      if (Math.abs(t - since) < tearTime(b)) continue;
      this.near.delete(key);
      this.torn(live, b, h, liveDate(live));
      any = true;
    }
    return any;
  }

  /** `b` is torn apart by the tides of `h`: gone, a cloud round `h`, and `h` heavier by its mass, at the two's centre of mass. */
  private torn(live: Live, b: Body, h: Body, jd: number): void {
    const system = this.system, sim = live.sim;
    sim.settle();
    const i = sim.indexOf(b.id), j = sim.indexOf(h.id);
    if (i < 0 || j < 0) return;
    const at = (k: number) => ({ id: sim.ids[k], gm: sim.gm[k], radius: sim.radius[k], pos: [sim.pos[3 * k], sim.pos[3 * k + 1], sim.pos[3 * k + 2]], vel: [sim.vel[3 * k], sim.vel[3 * k + 1], sim.vel[3 * k + 2]] });
    const w = at(i), big = at(j), g = w.gm + big.gm;
    const cloud = tornApart(w, big, sim.time);
    const cm = (u: number[], v: number[]) => [0, 1, 2].map((c) => (big.gm * u[c] + w.gm * v[c]) / g);
    const lost = riders(live, system, b);
    sim.remove(b.id);
    sim.setMass(h.id, g);
    sim.setState(h.id, cm(big.pos, w.pos), cm(big.vel, w.vel));
    for (const r of lost) this.depart(r, null);
    this.depart(b, h);
    this.keep(h);
    h.systemGm += g - h.gm;
    h.gm = g;
    this.addCloud(live, cloud);
    const limit = fluidRoche(w.radius, w.gm / G, big.gm / G);
    this.tell(jd, `${capital(the(b.name))} came within ${farWords(limit)} of ${the(h.name)}, inside its Roche limit, and was torn apart by its tides: its pieces spread round ${the(h.name)}.${lost.length ? ` ${lost.length} small moon${lost.length > 1 ? 's' : ''} went with it.` : ''}`);
  }

  /** A comet the simulation carried has hit something (or another comet): it is gone, hidden as one taken away is, until Undo or the return to reality. */
  private cometHit(e: Extract<SimEvent, { kind: 'collision' }>, jd: number): void {
    const c = [...this.carried.values()].find((b) => b.id === e.absorbed);
    if (!c) return;
    const into = this.system.byId.get(e.survivor) ?? [...this.carried.values()].find((b) => b.id === e.survivor);
    this.carried.delete(c.shows);
    this.away.add(c.shows);
    this.tell(jd, `${c.name} hit ${into ? the(into.name) : 'something'} at ${speedWords(e.speed)} and is gone.`);
  }

  /**
   * Two bodies have become one: the one absorbed leaves the scene, and what rode on it with it (there is nowhere to say where that would
   * be by now). Returns how many rode on it. One that flies on after a hit (a hit and run) is not absorbed.
   */
  private absorbed(live: Live, e: Extract<SimEvent, { kind: 'collision' }>): number {
    const system = this.system, s = system.byId.get(e.survivor), a = system.byId.get(e.absorbed);
    if (!s || !a || e.parts?.includes(e.absorbed)) return 0;
    const lost = riders(live, system, a);
    for (const r of lost) this.depart(r, null);
    this.depart(a, s);
    return lost.length;
  }

  /** ...and the survivor has the mass of both, and their volume; it is told. */
  private grown(live: Live, e: Extract<SimEvent, { kind: 'collision' }>, lost: number, jd: number): void {
    const system = this.system, s = system.byId.get(e.survivor), a = system.byId.get(e.absorbed);
    if (!s || !a) return;
    const big = { name: s.name, gm: s.gm, radius: s.radius };
    // (what rode on it is simulated from here on: it pulls harder than the body their catalogued paths are round)
    release(live, system, riders(live, system, s));
    const i = live.sim.indexOf(s.id);
    // (one that has since been absorbed itself, in the same moment: it is gone, and what took it in has its mass)
    if (i >= 0) {
      this.keep(s);
      const k = live.sim.radius[i] / s.radius;
      s.systemGm += live.sim.gm[i] - s.gm;
      s.gm = live.sim.gm[i];
      s.radius *= k;
      s.radii = [s.radii[0] * k, s.radii[1] * k, s.radii[2] * k];
    }
    const told = `${capital(the(a.name))} hit ${the(s.name)} at ${speedWords(e.speed)} and is part of it now.${lost ? ` ${lost} small moon${lost > 1 ? 's' : ''} went with it.` : ''}`;
    this.tell(jd, told);
    // (the worlds that matter to what is seen of a change: a moonlet into its planet is told, and no more)
    if (weighty(a) && weighty(s)) this.hits.push({ small: { name: a.name, gm: a.gm, radius: a.radius }, big, speed: e.speed, energy: e.heat, jd, into: s, told });
  }
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const bad = (why: string): never => { throw new WorldError(why); };
/** The simulation's bodies of a world written down, with the masses and sizes it has as the bodies have them (LiveWorld.asBody) filled in from `gm` and `radius`. */
function filled(w: LiveWorld, gm: (id: number) => number, radius: (id: number) => number): NBodyBodies {
  const out = { ...w.sim, gm: [...w.sim.gm], radius: [...w.sim.radius] };
  w.sim.ids.forEach((id, i) => {
    if (w.asBody[i] & 1) out.gm[i] = gm(id);
    if (w.asBody[i] & 2) out.radius[i] = radius(id);
  });
  return out;
}
/** Does `m` go round `b`, directly or as a moon of something that does? */
export function goesRound(m: Body, b: Body): boolean {
  for (let p = m.parent; p; p = p.parent) if (p === b) return true;
  return false;
}
/** The bodies of a simulation told leaving (1) or gone for good (2), each told so once. */
const TOLD_FREE = new WeakMap<Live, Map<Body, number>>();

/** a black hole the explorer made, or one of the catalogue at the centre of its system (Body.hole) */
const isHole = (b: Body) => b.hole || (b.meta.madeAs as { kind?: string } | undefined)?.kind === 'hole';
/** a world that breaks when it hits another (a star and a black hole take in what hits them; a comet carried has no mass) */
const breakable = (b: Body) => b.kind !== 'star' && !isHole(b) && !(b instanceof CometBody);
/**
 * How long tides take to pull a world apart once it is within the Roche limit (s): its own time to fall, 1/√(Gρ) (half an hour for
 * the Moon or Mars). A world that passes through faster hits what it passes, or flies on whole (as worlds that pass close do).
 */
export function tearTime(b: Body): number {
  const rho = b.gm / G / ((4 / 3) * Math.PI * b.radius ** 3);
  return 1 / Math.sqrt(G * Math.max(rho, 1e-3));
}
/** tides tear apart a world from this radius (m): one held together by its own gravity (smaller ones are held by the strength of their rock, as the small moons close to Jupiter and Saturn are, well inside their Roche limits) */
export const TEAR_LEAST = 150e3;
/** a world that tides tear apart: one held together by its own gravity (TEAR_LEAST), not a star or a black hole */
const tearable = (b: Body) => b.kind !== 'star' && !isHole(b) && !(b instanceof CometBody) && isWorld(b) && b.radius >= TEAR_LEAST;
/** a cloud of debris, copied (its vectors too) */
function copyCloud(c: DebrisRecord): DebrisRecord {
  return { ...c, pos: [...c.pos], vel: [...c.vel], up: [...c.up], along: [...c.along] };
}
/** What the simulation made, described when there is no app to describe it (the checks): a plain world of rock, or a moon. */
function pieceJson(m: MadeRecord): BodyJson {
  return {
    id: m.id, name: m.name, type: m.kind === 'moon' ? 'moon' : 'planet', parent: m.home === NOTHING ? null : m.home, made: true, radii: [m.radius / 1e3, m.radius / 1e3, m.radius / 1e3], gm: m.gm / 1e9,
    albedo: 0.12, color: [0.45, 0.32, 0.25], ephem: { kind: 'placed' }, madeAs: { kind: m.kind, kg: m.kg, icy: false, ...(m.seed !== undefined ? { seed: m.seed } : {}), piece: true },
  } as BodyJson;
}
/** a body worth telling of by name: a star, a planet or a dwarf planet, or a moon whose mass is known */
const isWorld = (b: Body) => b.kind === 'star' || b.kind === 'planet' || b.kind === 'dwarf' || (b.kind === 'moon' && b.gm > 0);
/**
 * A world heavy enough to matter to what is seen of a change (src/app/App.ts watches the worlds a
 * change matters to): a star, a planet, a dwarf planet, a moon from Mimas up (those simulated from
 * the start), or one the explorer made. The moons below that go round in hours (Metis in 35
 * minutes once Jupiter is twenty times heavier): their pace would leave nothing else to be seen.
 */
export const weighty = (b: Body) => b.kind === 'star' || b.kind === 'planet' || b.kind === 'dwarf' || (b.kind === 'moon' && b.gm >= MOON_GM) || b.meta.made === true;

/** How near two bodies passed, in words (kilometres, millions of them, light years: never AU). */
function passWords(m: number): string {
  return farWords(m);
}
