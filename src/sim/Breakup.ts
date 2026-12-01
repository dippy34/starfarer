import { Vector3 } from 'three';
import { collisionOutcome, type CollisionOutcome } from './Collide';
import type { DebrisKind, DebrisRecord, Triple } from './Debris';
import type { Meeting, Parting } from './NBody';
import { G } from './physics';

/**
 * Breaking apart: what two worlds that meet become, as bodies the simulation carries on with and as
 * clouds of debris (src/sim/Debris.ts) that are drawn. The outcome (how much stays in one piece, the
 * next largest pieces, what is lost) is Leinhardt & Stewart's (src/sim/Collide.ts); where the pieces
 * go, and which of the lost mass goes where, is worked out here, and what is assumed in that is said
 * where it is (and, in plain words, in what live physics leaves out).
 *
 * - The two meet as the simulation has them when it finds them touching; the moment they touched is
 *   found on their two-body orbit about each other: the place on the target struck (`up`), the way the
 *   projectile went along its surface (`along`), and the impact parameter b (0 head on, 1 grazing).
 * - The largest remnant keeps the target's number: it is the target, changed (lighter, heavier, a
 *   tenth of what it was). In a hit and run the projectile flies on too, with what it kept.
 * - The second largest pieces (two of them, the paper's N_slr) are made bodies of their own when they
 *   are big enough to matter (`PIECE_LEAST`) and there is room for them; the rest of what is lost is a
 *   stream of debris round the star (or round the remnant, if it goes round nothing).
 * - An oblique hit that leaves the target whole or grown puts a disk of debris into orbit round it (the
 *   Moon was made from one); its mass stays counted with the remnant's, which is where its pull is, as
 *   seen from outside it.
 * - Every hit throws up a splash that falls back within hours: only drawn, its mass never taken.
 *
 * Mass is kept: what the simulation has after is what it had, less the stream, which leaves. So is
 * momentum: the remnant and the pieces move about the centre of mass of the two as they did, the
 * stream (spread on all sides of it) with it.
 */

/** a piece of a hit is a body of its own from this mass (kg): about 40 km across at the density of rock */
export const PIECE_LEAST = 1e18;
/** a cloud is made from this mass (kg): about the impactor that ended the dinosaurs */
export const CLOUD_LEAST = 1e15;
/**
 * The disk an oblique hit puts into orbit round the remnant: this share of the projectile's mass at b² (head on none). An
 * assumption, set so that the canonical Moon-forming impact (a Mars-sized body at about the Earth's escape velocity, at 45°:
 * b ≈ 0.7) leaves a disk of about one and a half Moons, as the simulations of it do (Canup 2004, Icarus 168:433: disks of
 * 1.5 to 2.5 lunar masses in its successful cases). No more than a tenth of the remnant.
 */
export const DISK_SHARE = 0.3, DISK_MOST = 0.1;
/** what a splash throws up and lets fall back: this share of the projectile's mass (only drawn) */
export const SPLASH_SHARE = 0.05;
/**
 * In a hit and run the two part at this share of the speed they met with. An assumption: the paper says what each keeps, not
 * how fast they part. Slow grazes then fall together again later, as graze-and-merge collisions do in the simulations.
 */
export const PART_SPEED = 0.8;
/** the pieces of a hit start this many times the sum of their radius and the remnant's from its centre, flying off this many times faster than escape */
const PIECE_OUT = 1.6, PIECE_FAST = 1.25;
/** how many pieces each kind of cloud is drawn with */
export const CLOUD_COUNT: Record<DebrisKind, number> = { splash: 900, disk: 3000, stream: 1800, tidal: 3000 };

/** A piece of a hit that is a body of its own now. */
export interface Piece { id: number; kg: number; radius: number; seed: number }

/** A cloud a hit or a tide made, as the simulation's time has it (whoever keeps it gives it a number and a date: `jd`). */
export type Cloud = Omit<DebrisRecord, 'id' | 'jd'> & { time: number };

/** What a hit made, for whoever tells of it and draws it (Parting.info). */
export interface Breakup {
  outcome: CollisionOutcome;
  /** the target (the heavier) and the projectile, by number */
  target: number;
  projectile: number;
  /** their speed against each other as they touched (m/s), and the impact parameter */
  speed: number;
  impact: number;
  /** where the target was struck (from its centre) and the way the projectile went along its surface, as they touched (unit vectors) */
  up: Triple;
  along: Triple;
  /** the target as it is now: its mass (kg; with the disk's) and radius (m) */
  remnant: { kg: number; radius: number };
  /** in a hit and run, the projectile as it flies on: its mass (kg) and radius (m) */
  runner: { kg: number; radius: number } | null;
  /** the pieces made bodies */
  pieces: Piece[];
  /** the disk round the remnant and the stream (kg) */
  disk: number;
  stream: number;
  clouds: Cloud[];
}

/** What a breakup needs besides the meeting. */
export interface BreakupRoom {
  /** a number for a new body, never used before */
  newId(): number;
  /** how many pieces may be made bodies */
  pieces: number;
}

const v3 = (a: ArrayLike<number>) => new Vector3(a[0], a[1], a[2]);
const t3 = (v: Vector3): Triple => [v.x, v.y, v.z];

/** Two unit vectors at right angles to `n` and each other. */
function across(n: Vector3): [Vector3, Vector3] {
  const t = Math.abs(n.x) < 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
  const a = t.cross(n).normalize();
  return [a, new Vector3().crossVectors(n, a).normalize()];
}

/** A number in [0, 2³²) from a few: the same everywhere. */
export function mix(...xs: number[]): number {
  let h = 0x811c9dc5;
  for (const x of xs) {
    const lo = Math.floor(Math.abs(x)) >>> 0, hi = Math.floor(Math.abs(x) / 4294967296) >>> 0;
    for (const w of [lo, hi, x < 0 ? 1 : 0]) {
      h = Math.imul(h ^ (w & 0xffff), 0x01000193) >>> 0;
      h = Math.imul(h ^ (w >>> 16), 0x01000193) >>> 0;
    }
  }
  return h >>> 0;
}

/**
 * The moment two bodies touched, from their relative state where the simulation found them (`r`, `v`: the projectile from the
 * target, m and m/s; `mu`: G times both masses): the point at `touch` (m) on the way in along their two-body orbit, its velocity
 * there (scaled to `speed`), and the orbit's direction to periapsis (null head on).
 */
export function contact(r: Vector3, v: Vector3, mu: number, touch: number, speed: number): { r: Vector3; v: Vector3; P: Vector3 | null } {
  const h = new Vector3().crossVectors(r, v), hl = h.length();
  const rl = r.length();
  // (head on, or as near as makes no difference: along the line between them)
  if (!(hl > 1e-9 * rl * Math.max(v.length(), 1e-9))) {
    const up = rl > 0 ? r.clone().divideScalar(rl) : new Vector3(1, 0, 0);
    return { r: up.clone().multiplyScalar(touch), v: up.clone().multiplyScalar(-speed), P: null };
  }
  const ev = new Vector3().crossVectors(v, h).divideScalar(mu).addScaledVector(r, -1 / rl);
  const e = ev.length(), p = (hl * hl) / mu;
  if (!(e > 1e-9)) return { r: r.clone().setLength(touch), v: v.clone().setLength(speed), P: null };
  const P = ev.clone().divideScalar(e), Q = new Vector3().crossVectors(h, P).normalize();
  const cosNu = Math.min(1, Math.max(-1, (p / touch - 1) / e));
  // (on the way in: before periapsis)
  const nu = -Math.acos(cosNu);
  const rc = P.clone().multiplyScalar(touch * Math.cos(nu)).addScaledVector(Q, touch * Math.sin(nu));
  const vc = P.clone().multiplyScalar(-Math.sin(nu)).addScaledVector(Q, e + Math.cos(nu)).multiplyScalar(mu / hl);
  return { r: rc, v: vc.setLength(speed), P };
}

/**
 * What two worlds that meet become (see above): the simulation's bodies after (`Parting.bodies`) and what a hit made
 * (`Parting.info`, a Breakup). `around`: the body the stream goes round (the star), or -1 for none.
 */
export function breakup(m: Meeting, room: BreakupRoom): Parting & { info: Breakup } {
  const a = m.a, b = m.b;
  const mT = a.gm / G, mP = b.gm / G, mTot = mT + mP;
  const xa = v3(a.pos), xb = v3(b.pos), va = v3(a.vel), vb = v3(b.vel);
  const xcm = xa.clone().multiplyScalar(mT).addScaledVector(xb, mP).divideScalar(mTot);
  const vcm = va.clone().multiplyScalar(mT).addScaledVector(vb, mP).divideScalar(mTot);
  // the moment they touched
  const rel = xb.clone().sub(xa), relv = vb.clone().sub(va);
  const c = contact(rel, relv, a.gm + b.gm, m.touch, m.speed);
  const up = c.r.clone().normalize();
  const along = c.v.clone().addScaledVector(up, -c.v.dot(up));
  if (along.lengthSq() < 1e-12 * c.v.lengthSq() || !(along.lengthSq() > 0)) along.copy(across(up)[0]);
  along.normalize();
  const side = new Vector3().crossVectors(up, along);
  const impact = Math.min(1, Math.max(0, new Vector3().crossVectors(c.r, c.v).length() / (m.touch * Math.max(m.speed, 1e-9))));
  const o = collisionOutcome({ m: mT, r: a.radius }, { m: mP, r: b.radius }, m.speed, impact);
  // the density of the two together, which the remnant and the pieces have
  const rho = mTot / ((4 / 3) * Math.PI * (a.radius ** 3 + b.radius ** 3));
  const ball = (kg: number) => Math.cbrt((3 * kg) / (4 * Math.PI * rho));
  const seed = mix(a.id, b.id, m.time * 1000);
  const bodies: Parting['bodies'] = [];
  const pieces: Piece[] = [];
  let disk = 0, stream = 0, runner: Breakup['runner'] = null;
  let xr = xcm.clone(), vr = vcm.clone(), mRem = mTot, rRem = Math.cbrt(a.radius ** 3 + b.radius ** 3);

  if (o.regime === 'hit-and-run') {
    // both fly on, parting where their orbit about each other leaves the sphere they touched on, slower (PART_SPEED)
    const kept = o.mSlr, M = mT + kept;
    const P = c.P ?? up;
    const rOut = P.clone().multiplyScalar(2 * c.r.dot(P)).sub(c.r).multiplyScalar(1.02);
    const vOut = c.v.clone().sub(P.clone().multiplyScalar(2 * c.v.dot(P))).multiplyScalar(PART_SPEED);
    xr = xcm.clone().addScaledVector(rOut, -kept / M);
    vr = vcm.clone().addScaledVector(vOut, -kept / M);
    mRem = mT;
    rRem = a.radius;
    runner = { kg: kept, radius: b.radius * Math.cbrt(kept / mP) };
    bodies.push({ id: a.id, gm: G * mT, radius: rRem, pos: t3(xr), vel: t3(vr) });
    bodies.push({ id: b.id, gm: G * kept, radius: runner.radius, pos: t3(xcm.clone().addScaledVector(rOut, mT / M)), vel: t3(vcm.clone().addScaledVector(vOut, mT / M)) });
    stream = o.mDebris;
  } else {
    const whole = o.regime === 'merge' || o.regime === 'partial' || o.regime === 'erosion';
    const mLr = o.mLr;
    disk = whole ? Math.min(DISK_SHARE * impact * impact * mP, DISK_MOST * mLr) : 0;
    // the pieces: big enough, and room for them
    const made: { kg: number; r: number; d: Vector3 }[] = [];
    for (let k = 0; k < o.nSlr; k++) {
      if (o.mSlr < PIECE_LEAST || made.length >= room.pieces) { stream += o.mSlr; continue; }
      // (thrown off the way the projectile went, upward from the place struck, one to each side of its way)
      const d = along.clone().multiplyScalar(0.8).addScaledVector(up, 0.5).addScaledVector(side, k % 2 === 0 ? 0.3 : -0.3).normalize();
      made.push({ kg: o.mSlr, r: ball(o.mSlr), d });
    }
    stream += o.mDebris;
    mRem = mLr;
    // (the remnant's body is what is left without the disk, at the two's density; the disk's mass is counted with it)
    rRem = o.regime === 'merge' ? Math.cbrt(a.radius ** 3 + b.radius ** 3) * Math.cbrt((mLr - disk) / mTot) : ball(mLr - disk);
    // places and motions: the pieces off the remnant faster than escape, the remnant and they about the centre of mass of the two
    const kept = mRem + made.reduce((s, p) => s + p.kg, 0);
    const shift = new Vector3(), kick = new Vector3();
    const out = made.map((p) => {
      const s = PIECE_OUT * (rRem + p.r), u = PIECE_FAST * Math.sqrt((2 * G * (mRem + p.kg)) / s);
      shift.addScaledVector(p.d, (p.kg * s) / kept);
      kick.addScaledVector(p.d, (p.kg * u) / kept);
      return { s, u };
    });
    xr = xcm.clone().sub(shift);
    vr = vcm.clone().sub(kick);
    bodies.push({ id: a.id, gm: G * mRem, radius: rRem, pos: t3(xr), vel: t3(vr) });
    made.forEach((p, k) => {
      const id = room.newId();
      pieces.push({ id, kg: p.kg, radius: p.r, seed: mix(seed, k + 1) });
      bodies.push({ id, gm: G * p.kg, radius: p.r, pos: t3(xr.clone().addScaledVector(p.d, out[k].s)), vel: t3(vr.clone().addScaledVector(p.d, out[k].u)) });
    });
  }

  // the clouds, from the remnant as it is now
  const clouds: Cloud[] = [];
  const escape = Math.sqrt((2 * G * mRem) / rRem);
  const onRemnant = (kind: DebrisKind, kg: number, k: number): Cloud => ({
    kind, center: a.id, time: m.time, seed: mix(seed, 100 + k), mass: kg, gm: G * mRem, radius: rRem,
    pos: t3(up.clone().multiplyScalar(rRem)), vel: [0, 0, 0], up: t3(up), along: t3(along), speed: escape, size: rRem, count: CLOUD_COUNT[kind], hot: 1,
  });
  const splash = SPLASH_SHARE * mP;
  if (splash >= CLOUD_LEAST) clouds.push(onRemnant('splash', splash, 0));
  if (disk >= CLOUD_LEAST) clouds.push(onRemnant('disk', disk, 1));
  if (stream >= CLOUD_LEAST) {
    // round what the target went round, from where the remnant is now; round the remnant if it went round nothing
    const star = m.around >= 0 && m.around !== a.id && m.around !== b.id ? m.at(m.around) : null;
    if (star && star.gm > 0) {
      clouds.push({
        kind: 'stream', center: m.around, time: m.time, seed: mix(seed, 102), mass: stream, gm: star.gm, radius: star.radius,
        pos: t3(xr.clone().sub(v3(star.pos))), vel: t3(vr.clone().sub(v3(star.vel))), up: t3(up), along: t3(along), speed: escape, size: rRem,
        count: CLOUD_COUNT.stream, hot: 1,
      });
    } else clouds.push(onRemnant('stream', stream, 2));
  }
  const info: Breakup = {
    outcome: o, target: a.id, projectile: b.id, speed: m.speed, impact, up: t3(up), along: t3(along),
    remnant: { kg: mRem, radius: rRem }, runner, pieces, disk, stream, clouds,
  };
  return { bodies, info };
}

// ---------------------------------------------------------------- a moon gathers from a disk of debris

/**
 * The density of a moon gathered from a disk (kg/m³): the Moon's, at which the Roche limit of the Earth is 2.9 of its radii, as
 * the simulations of the Moon's gathering have it (Salmon & Canup 2012, ApJ 760:83: "aR≈2.9R⊕").
 */
export const MOON_ROCK = 3300;
/**
 * A disk's moon is gathered this many orbits at the Roche limit after the hit: about three months round the Earth (7 hours an orbit
 * there). N-body simulations of it: "a single large moon is formed just outside the Roche limit, at a distance of about three to
 * four times the Earth's radius, within several months" (Wada, Kokubo & Makino 2006, ApJ 638:1180, of Ida, Canup & Stewart 1997
 * and Kokubo, Makino & Ida 2000); "in a year or less at an average distance of ⟨a⟩≈1.3aR" (Salmon & Canup 2012).
 */
export const MOON_AFTER_TURNS = 300;
/** ...where, in Roche limits from the body's centre (Salmon & Canup 2012) */
export const MOON_AT = 1.3;
/** the share of a disk's mass lost as it gathers, in the moon's mass (Wada, Kokubo & Makino 2006: "Mesc/Mdisk is assumed to be 0.05", after Kokubo, Makino & Ida 2000) */
export const MOON_LOST = 0.05;

/** The Roche limit (m) for a disk of rock round a body of G times its mass `gm` (m³/s²) and radius `radius` (m): 2.44 R (ρ / MOON_ROCK)^⅓. */
export function diskRoche(gm: number, radius: number): number {
  const rho = gm / G / ((4 / 3) * Math.PI * radius ** 3);
  return ROCHE_FLUID * radius * Math.cbrt(rho / MOON_ROCK);
}

/** How long after the hit a disk's moon is gathered (s), round a body of `gm` and `radius` (MOON_AFTER_TURNS orbits at its Roche limit). */
export function moonTime(gm: number, radius: number): number {
  const a = diskRoche(gm, radius);
  return MOON_AFTER_TURNS * 2 * Math.PI * Math.sqrt(a ** 3 / gm);
}

/**
 * The mass (kg) of the moon a disk of `mass` (kg) gathers into, from its pieces' orbits (each an equal share of it) about a body of
 * `gm` whose Roche limit is `aR` (m): the fit to N-body simulations of Kokubo, Makino & Ida 2000, as Wada, Kokubo & Makino 2006
 * give it (their eq. 6), M_s / M_disk ≃ 1.9 j_disk / √(G M a_R) − 1.1 − 1.9 M_esc / M_disk, j_disk the disk's angular momentum per
 * unit mass. None (0) when the disk has too little of it: everything falls back.
 */
export function moonMass(orbits: ArrayLike<number>, n: number, mass: number, gm: number, aR: number): number {
  if (!(n > 0)) return 0;
  let j = 0;
  for (let k = 0; k < n; k++) {
    const a = orbits[10 * k + 6], e = orbits[10 * k + 7];
    j += a > 0 && e < 1 ? Math.sqrt(gm * a * (1 - e * e)) : 0;
  }
  const share = 1.9 * (j / n) / Math.sqrt(gm * aR) - 1.1 - 1.9 * MOON_LOST;
  return Math.max(0, Math.min(1, share)) * mass;
}

/** The fluid Roche limit (m) of a world of radius `r` (m) and mass `m` about a body of mass `M` (kg): 2.44 r (M/m)^⅓, inside which tides pull apart a world held together by its own gravity alone. */
export const ROCHE_FLUID = 2.44;
export function fluidRoche(r: number, m: number, M: number): number {
  return ROCHE_FLUID * r * Math.cbrt(M / m);
}

/**
 * A world torn apart by the tides of `big` (each by number, G times its mass, radius, place and motion): the cloud its pieces make
 * about `big`, spreading along its way round into a ring. Cold: tides tear, they do not melt.
 */
export function tornApart(world: { id: number; gm: number; radius: number; pos: ArrayLike<number>; vel: ArrayLike<number> },
  big: { id: number; gm: number; radius: number; pos: ArrayLike<number>; vel: ArrayLike<number> }, time: number): Cloud {
  const r = v3(world.pos).sub(v3(big.pos)), v = v3(world.vel).sub(v3(big.vel));
  const up = r.clone().normalize();
  const along = v.clone().addScaledVector(up, -v.dot(up));
  if (along.lengthSq() < 1e-12 * Math.max(v.lengthSq(), 1e-30)) along.copy(across(up)[0]);
  along.normalize();
  return {
    kind: 'tidal', center: big.id, time, seed: mix(world.id, big.id, time * 1000), mass: world.gm / G, gm: big.gm, radius: big.radius,
    pos: t3(r), vel: t3(v), up: t3(up), along: t3(along), speed: Math.sqrt((2 * world.gm) / world.radius), size: world.radius,
    count: CLOUD_COUNT.tidal, hot: 0,
  };
}
