import type { Vector3 } from 'three';
import type { UPos } from '../core/upos';
import { G } from '../sim/physics';
import type { SimSystem } from '../sim/SystemSim';
import { Body, type SpaceObject } from './Body';
import type { ExoPlanet, LiveDraw, PlanetarySystem, StarMassSource } from './Planets';
import { type BodyJson, describeBody, type Family, type GuestLight } from './SolarSystem';
import type { BlackHole } from './BlackHoles';
import type { CatalogStar } from './Stars';

/**
 * Another star's planetary system as live physics takes it (src/app/LivePhysics.ts, through the
 * `SimSystem` of src/sim/SystemSim.ts): its star and its planets as bodies, each standing for the
 * object the app draws and the explorer selects (the CatalogStar, an ExoPlanet). Real systems are
 * the NASA Exoplanet Archive's, as the app ships them; generated ones the app's own (Planets.ts),
 * and they say so.
 *
 * Masses are the data's and nothing else: a planet's is the archive's (where the archive gives
 * none, the estimate from its radius, which it marks), or the generator's; the star's is as
 * `PlanetarySystem.hostMass` says (the archive's, Kepler's third law from a measured orbit, or the
 * generator's). A star whose mass is not known at all cannot be simulated (`simulable`).
 *
 * Where everything is, before live physics and after Back to reality: on the rails the app draws
 * (`update`), the star at its catalogue place and each planet on the Kepler orbit of its period
 * about it. Live physics starts from that (capture), so turning it on moves nothing: each planet's
 * place and velocity about its star are the rail's, to the last bit. Only the frame is chosen: the
 * one in which the system's centre of mass is at rest (the rails' velocities less the centre of
 * mass's), so that the star swings about that centre as its planets pull it, and does not drift
 * away from where the catalogue has it. Positions are metres from the star's catalogue place at
 * the moment live physics began (`origin`).
 *
 * While live physics runs it (`PlanetarySystem.live`, set by the app), the star and its planets are
 * drawn where the simulation has them (`place`), the orbit line of each is the orbit it is on now
 * (`orbit`), and a body taken away is not drawn (`gone`). `detach` puts them back on their rails.
 */

/** the bodies' numbers in the simulation: far from any of the Solar System's (NAIF's, and the made worlds' from 900,000,001) */
export const SIM_HOST_ID = 800_000_000;

/** A body of another star's system as live physics knows it: standing for what the app draws (`shows`). */
export class SimBody extends Body {
  constructor(id: number, name: string, kind: 'star' | 'planet', readonly shows: ExoPlanet | CatalogStar | BlackHole, readonly system: PlanetarySystem) {
    super(id, name, kind);
    (this as { key: string }).key = `sim:${shows.key}`;
  }
}

/**
 * A body the explorer made round another star (src/app/WhatIf.ts, App.add): simulated in that star's system, drawn, found and
 * named with the Solar System's own as a guest there (SolarSystem.addGuest), lit by its own system's stars.
 */
export class GuestBody extends Body {
  constructor(bj: BodyJson, readonly system: PlanetarySystem) {
    super(bj.id, bj.name, bj.type);
    describeBody(bj, this);
  }
}

/** Where the bodies made round another star are drawn and found with the Solar System's (SolarSystem: addGuest, removeGuest). */
export interface GuestBook {
  addGuest(b: Body, light: GuestLight): void;
  removeGuest(b: Body): void;
}

/** How a body's mass is known, for the card: measured; estimated (the archive's mark); from a planet's orbit (a star the archive gives no mass for); generated; or not at all. */
/** how a world's mass is known; 'least': only the least it can be (the star's wobble alone, the orbit's tilt unknown: the archive's "Msini") */
export type MassKnown = 'measured' | 'estimated' | 'least' | 'orbits' | 'reweighed' | 'generated' | 'light' | 'pair' | 'unknown';

export class PlanetarySim implements SimSystem, LiveDraw {
  readonly bodies: Body[] = [];
  readonly byId = new Map<number, Body>();
  readonly sun: SimBody;
  readonly origin: UPos;
  private readonly home = new Map<Body, Body | null>();
  private readonly away = new Set<Body>();
  private readonly of = new Map<SpaceObject, SimBody>();
  private readonly known = new Map<Body, MassKnown>();
  /** each catalogue body but the centre's rail: where it is from the centre (m) and how it moves (m/s) at a Julian date */
  private readonly rails = new Map<SimBody, (jd: number, pos: Vector3, vel: Vector3) => void>();

  /** the bodies made here, oldest first (each also in `bodies`) */
  private readonly guests: GuestBody[] = [];

  /** `book`: where what is made here is drawn and found (the Solar System's own: none in a test of the simulation alone) */
  constructor(readonly system: PlanetarySystem, private readonly book: GuestBook | null = null) {
    const host = system.host;
    this.origin = host.upos.clone();
    const star = (this.sun = new SimBody(SIM_HOST_ID, host.name, 'star', host, system));
    // (a black hole of the catalogue starts with the mass it has now: its own Mass, the hole itself, may have changed it)
    star.gm = star.systemGm = G * system.hostMass.kg * ('factor' in host ? host.factor : 1);
    star.radius = host.radius;
    star.radii = [host.radius, host.radius, host.radius];
    // (a black hole at the centre gives no light of its own: its system is lit by its companion, if it has one)
    const lit = 'teff' in host ? host : null;
    star.hole = !lit;
    star.radiusEstimated = lit ? !lit.measured && !lit.shape : false;
    star.teff = lit?.teff ?? 0;
    star.absMag = lit?.absMag ?? Infinity;
    this.join(star, null, starKnown(system.hostMass.from));
    system.planets.forEach((p, k) => {
      const s = p.spec, b = new SimBody(SIM_HOST_ID + 1 + k, s.name, 'planet', p, system);
      b.gm = b.systemGm = G * s.massKg;
      b.radius = s.radiusM;
      b.radii = [s.radiusM, s.radiusM, s.radiusM];
      // (measured only in a transit, as src/app/powersFor.ts sizeOf has it)
      b.radiusEstimated = !s.real || s.est.includes('radius') || s.method !== 'Transit';
      b.albedo = s.albedo;
      this.join(b, star, !s.real ? 'generated' : s.est.includes('mass') ? 'estimated' : s.est.includes('massMin') ? 'least' : 'measured');
      this.rails.set(b, (jd, pos, vel) => system.state(s, jd, pos, vel));
    });
    // (a black hole's companion, or a double star's partner: a star on the orbit it is drawn on, its mass the data's or the pair's)
    system.companions.forEach((c, k) => {
      const s = c.star, b = new SimBody(SIM_HOST_ID + 1 + system.planets.length + k, s.name, 'star', s, system);
      b.gm = b.systemGm = G * c.massKg;
      b.radius = s.radius;
      b.radii = [s.radius, s.radius, s.radius];
      b.radiusEstimated = !s.measured && !s.shape;
      b.teff = s.teff;
      b.absMag = s.absMag;
      this.join(b, star, c.known === 'pair' ? 'pair' : 'measured');
      this.rails.set(b, (jd, pos, vel) => c.state(jd, pos, vel));
    });
  }

  private join(b: SimBody, parent: SimBody | null, known: MassKnown): void {
    this.bodies.push(b);
    this.byId.set(b.id, b);
    this.of.set(b.shows, b);
    this.home.set(b, parent);
    this.known.set(b, known);
    if (parent) { b.parent = parent; parent.children.push(b); }
  }

  /** Can this system be simulated: is its star's mass known, and do its planets' measured orbits agree with it? */
  get simulable(): boolean {
    return this.sun.gm > 0 && this.system.hostMass.from !== 'disagree';
  }

  /** The body that stands for `o` (the system's star, or one of its planets), or null. */
  bodyOf(o: SpaceObject | null): SimBody | null {
    return o ? this.of.get(o) ?? null : null;
  }

  /** How a body's catalogued mass is known (its mark on the card). */
  massKnown(b: Body): MassKnown {
    return this.known.get(b) ?? 'measured';
  }

  // ------------------------------------------------------------------ the rails (SimSystem)

  /**
   * Every body on its rail at `jd` (TDB): the star at its catalogue place, each planet on the Kepler
   * orbit of its period about it (PlanetarySystem.state), each velocity less the centre of mass's
   * (see above). While live physics has not begun, the origin follows the star's catalogue place
   * (it is made exact when the star's catalogue tile comes in).
   */
  update(jd: number): void {
    if (!this.system.live) this.origin.copy(this.system.host.upos);
    const star = this.sun;
    star.pos.set(0, 0, 0);
    star.vel.set(0, 0, 0);
    let gm = 0, mx = 0, my = 0, mz = 0;
    // (the catalogue's bodies: what was made here has no rail, and is where the simulation puts it)
    for (const b of this.bodies) {
      if (!(b instanceof SimBody)) continue;
      if (b !== star) this.rails.get(b)!(jd, b.pos, b.vel);
      if (this.away.has(b)) continue;
      gm += b.gm;
      mx += b.gm * b.vel.x; my += b.gm * b.vel.y; mz += b.gm * b.vel.z;
    }
    const k = gm > 0 ? 1 / gm : 0;
    for (const b of this.bodies) {
      if (!(b instanceof SimBody)) continue;
      b.vel.set(b.vel.x - k * mx, b.vel.y - k * my, b.vel.z - k * mz);
      b.upos.copy(this.origin).addVec(b.pos);
    }
  }

  homeOf(b: Body): Body | null {
    return this.home.get(b) ?? null;
  }

  adopt(b: Body, parent: Body | null): void {
    if (b.parent === parent) return;
    if (b.parent) b.parent.children.splice(b.parent.children.indexOf(b), 1);
    b.parent = parent;
    parent?.children.push(b);
  }

  setGone(b: Body, gone: boolean): void {
    if (gone) this.away.add(b);
    else this.away.delete(b);
    b.valid = !gone;
  }

  isGone(b: Body): boolean {
    return this.away.has(b);
  }

  familyOf(b: Body): Family {
    return { b, parent: b.parent, children: [...b.children], gone: this.away.has(b) };
  }

  restoreFamilies(families: Iterable<Family>): void {
    for (const b of this.bodies) { b.parent = null; b.children.length = 0; }
    for (const b of this.away) b.valid = true;
    this.away.clear();
    for (const f of families) {
      f.b.parent = f.parent;
      f.b.children.push(...f.children);
      if (f.gone) { this.away.add(f.b); f.b.valid = false; }
    }
  }

  settle(): void {
    for (const b of this.away) b.valid = true;
    this.away.clear();
    for (const b of this.bodies) b.children.length = 0;
    for (const b of this.bodies) {
      const p = this.homeOf(b);
      b.parent = p;
      p?.children.push(b);
    }
  }

  /**
   * A body made here joins the system (src/app/WhatIf.ts describes it, App.add makes it): from then on it is simulated with
   * the star and its planets, and drawn, found and named with the Solar System's own (the guest book), lit by this system's
   * stars. What it goes round in the description (`parent`) is its home here. Where it is and how it moves is its maker's to say.
   */
  add(bj: BodyJson): Body {
    if (this.byId.has(bj.id)) throw new Error(`a body ${bj.id} is there already`);
    const b = new GuestBody(bj, this.system);
    this.enter(b);
    return b;
  }

  /** A body that `add` put in and `remove` took out comes back, as it was (undo: src/app/LivePhysics.ts). Nothing for one that is there. */
  bringBack(b: Body): void {
    if (!(b instanceof GuestBody) || this.byId.has(b.id)) return;
    this.enter(b);
  }

  /** Take a body out again (one that `add` put in: the catalogue's stay), unless something goes round it. */
  remove(b: Body): void {
    const i = this.bodies.indexOf(b);
    if (!(b instanceof GuestBody) || i < 0 || b.children.length) return;
    this.bodies.splice(i, 1);
    this.guests.splice(this.guests.indexOf(b), 1);
    this.byId.delete(b.id);
    this.home.delete(b);
    this.away.delete(b);
    this.adopt(b, null);
    b.valid = false;
    this.book?.removeGuest(b);
  }

  /** The bodies made here that are here now, oldest first. */
  get made(): readonly GuestBody[] {
    return this.guests;
  }

  /** (`add`, `bringBack`) in the lists, in its family, in the guest book */
  private enter(b: GuestBody): void {
    const home = typeof b.meta.parent === 'number' ? this.byId.get(b.meta.parent) ?? null : null;
    this.bodies.push(b);
    this.guests.push(b);
    this.byId.set(b.id, b);
    this.home.set(b, home);
    b.valid = true;
    this.adopt(b, home);
    this.book?.addGuest(b, (x) => this.sunAt(x.pos));
  }

  /** The star that lights a place here (m, from `origin`): of this system's star and those made here, the one brightest there (as SolarSystem.sunAt). */
  sunAt(pos: Vector3): Body | null {
    let best: Body | null = null, most = 0;
    for (const s of this.bodies) {
      if (s.kind !== 'star' || this.away.has(s) || !s.valid) continue;
      const e = Math.pow(10, -0.4 * s.absMag) / Math.max(pos.distanceToSquared(s.pos), s.radius * s.radius);
      if (e > most) { most = e; best = s; }
    }
    return best;
  }

  /** (a planet's face is drawn by the planet layer from its spin and its star: nothing to keep here) */
  updateOrientation(_b: Body, _jd: number): void {}

  ephemerisKind(_b: Body): string {
    return 'kepler';
  }

  // ------------------------------------------------------------------ drawn (LiveDraw)

  /** Live physics runs this system: it is drawn where the simulation has it. */
  attach(): void {
    this.system.live = this;
  }

  /** Back on the rails: the star at its catalogue place, each planet with its catalogued size, on its orbit at `jd`. */
  detach(jd: number): void {
    if (this.system.live !== this) return;
    this.system.live = null;
    this.system.host.upos.copy(this.origin);
    for (const p of this.system.planets) p.radius = p.spec.radiusM;
    this.system.update(jd);
  }

  place(): void {
    const host = this.system.host, star = this.sun;
    host.upos.copy(this.origin).addVec(star.pos);
    for (const b of this.bodies) {
      // (what was made here is drawn as the Solar System's are, where the simulation has it: LivePhysics.place)
      if (b === star || !(b instanceof SimBody)) continue;
      // (a companion star: drawn where it is, its size its own)
      if (b.shows.kind === 'star') { b.shows.upos.copy(this.origin).addVec(b.pos); continue; }
      const p = b.shows as ExoPlanet;
      p.rel.copy(b.pos).sub(star.pos);
      p.upos.copy(host.upos).addVec(p.rel);
      p.radius = b.radius;
    }
  }

  gone(o: SpaceObject): boolean {
    const b = this.of.get(o);
    return !!b && this.away.has(b);
  }

  /**
   * The orbit a planet is on now about what it goes round (its star, or another planet that has
   * taken it), from where it is and how it moves: the two-body ellipse (e = (v × h)/μ − r/|r|,
   * 1/a = 2/|r| − v²/μ), as points from the star's place. False for one going round nothing, or on an
   * open path.
   */
  orbit(p: ExoPlanet, out: Float32Array, count: number): boolean {
    const b = this.of.get(p), q = b?.parent;
    if (!b || !q || this.away.has(b)) return false;
    const mu = q.gm + b.gm;
    if (!(mu > 0)) return false;
    const rx = b.pos.x - q.pos.x, ry = b.pos.y - q.pos.y, rz = b.pos.z - q.pos.z;
    const vx = b.vel.x - q.vel.x, vy = b.vel.y - q.vel.y, vz = b.vel.z - q.vel.z;
    const r = Math.hypot(rx, ry, rz), v2 = vx * vx + vy * vy + vz * vz;
    const inv = 2 / r - v2 / mu;
    if (!(inv > 0)) return false;
    const a = 1 / inv;
    const hx = ry * vz - rz * vy, hy = rz * vx - rx * vz, hz = rx * vy - ry * vx, h = Math.hypot(hx, hy, hz);
    if (!(h > 0)) return false;
    let ex = (vy * hz - vz * hy) / mu - rx / r, ey = (vz * hx - vx * hz) / mu - ry / r, ez = (vx * hy - vy * hx) / mu - rz / r;
    const e = Math.hypot(ex, ey, ez);
    if (e >= 1) return false;
    // (the line of periapsis; a circle has none: from where it is now)
    if (e > 1e-12) { ex /= e; ey /= e; ez /= e; } else { ex = rx / r; ey = ry / r; ez = rz / r; }
    // (the other axis of the plane: h × P)
    const qx = (hy * ez - hz * ey) / h, qy = (hz * ex - hx * ez) / h, qz = (hx * ey - hy * ex) / h;
    const bAxis = a * Math.sqrt(1 - e * e);
    const s = this.sun, cx = q.pos.x - s.pos.x, cy = q.pos.y - s.pos.y, cz = q.pos.z - s.pos.z;
    for (let i = 0; i < count; i++) {
      const E = (2 * Math.PI * i) / (count - 1), x = a * (Math.cos(E) - e), y = bAxis * Math.sin(E);
      out[3 * i] = cx + x * ex + y * qx;
      out[3 * i + 1] = cy + x * ey + y * qy;
      out[3 * i + 2] = cz + x * ez + y * qz;
    }
    return true;
  }
}

/** a star's mass as its card marks it, from what it is known from */
function starKnown(from: StarMassSource): MassKnown {
  // (a mass its planets' orbits disagree with is not one to start from: such a system is not simulated)
  return from === 'disagree' ? 'unknown' : from;
}
