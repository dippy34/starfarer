import {
  CustomBlending, DstColorFactor, Group, InstancedBufferAttribute, InstancedMesh, Matrix3, Matrix4, OneFactor, PlaneGeometry, Quaternion,
  ShaderMaterial, Vector3, ZeroFactor,
} from 'three';
import { FIX_LOGDEPTH, GLOBALS, PROJECT_PARS } from '../render/shaders/xr';
import { UPos } from '../core/upos';
import { Body, type SpaceObject } from '../universe/Body';
import { Landmark } from '../universe/Landmarks';
import { ExoPlanet, type PlanetType } from '../universe/Planets';
import type { App } from './App';
import type { UnderwaterView } from '../render/Underwater';

/**
 * Walking on the surface of a solid world: a first-person character controller in the world's
 * body-fixed frame (so the ground does not slide away as the world turns), with gravity from the
 * world's GM, ballistic jumps, a slope limit and the low-gravity lope.
 *
 * The physics (`WalkBody`) is independent of the app: the ground is a function returning the
 * ground radius below a body-fixed unit direction. `Walk` connects it to the app: the drawn
 * landing terrain (`TerrainPatch.below` / `groundRadius`), the camera rig, desktop keys and
 * mouse, VR controllers, a HUD line.
 */

export const G_NEWTON = 6.6743e-11;
/** eye height above the feet (m), standing and crouching */
export const EYE_STAND = 1.7;
export const EYE_CROUCH = 1.05;
export const WALK_SPEED = 1.4;
export const CROUCH_SPEED = 0.7;
/** steeper ground cannot be walked up: you slide down it */
export const SLOPE_LIMIT = (35 * Math.PI) / 180;
/** take-off speed of a standing jump (m/s): the legs push the same on any world */
export const JUMP_SPEED = 2.5;
/** a jump never rises higher than this (m) or faster than a small fraction of the escape velocity */
export const MAX_JUMP_HEIGHT = 25;
/** highest step (a rock, a ledge) walked up without jumping (m) */
export const STEP_UP = 0.4;
/** the walker's body radius for bumping into rocks (m) */
export const BODY_RADIUS = 0.25;
/** gravity below which running becomes a bounding lope (m/s²) */
export const LOPE_G = 5;
/** offered within this height of the ground (m); higher up, walking first flies down to land */
export const WALK_REACH = 100;
/**
 * Swimming (the owner, 28 Nov 2026: "if it's an ocean planet, I should be able to actually swim around in the ocean, look
 * up, see everything"): floating, the eye this far over the water (m); a swimmer's pace (m/s; the fast one a strong crawl),
 * how fast they dive and come up (m/s), how fast they come up of themselves, left alone (air in the lungs), and how deep
 * they can go (m: a free diver's few tens of metres; no sea floor is drawn under the open sea, it is too deep to see).
 */
export const FLOAT_EYE = 0.32;
export const SWIM_SPEED = 0.9, SWIM_FAST = 1.8, SWIM_ACCEL = 1.5, DIVE_SPEED = 1.2, RISE_SPEED = 1.4, BUOYANCY = 0.5, MAX_DIVE = 40;

/**
 * Coming down to walk (the owner, 28 Nov 2026: "I need the on land to be way smoother and easier, try making it as human and
 * realistic as possible"). One eased glide from wherever Land was pressed down to standing: in log height (each tenfold of
 * height takes about the same moment), starting at the pace the flight that brought the eye had (no stop between the flight
 * and the landing), the view pitching over from the world below to the horizon ahead on the way (as the Apollo landers
 * pitched over to see their site) and level well before the ground, the last metres slowing to a step down's pace, the knees
 * taking the touchdown. (It was a jump from rest to kilometres a second, the view held looking straight down until the last
 * moment, then swung up to the horizon on the ground.)
 */
export const TOUCHDOWN_SPEED = 1.5;
/** the log height's scale (m): the glide follows ln(1 + clearance / DESCENT_SCALE) */
const DESCENT_SCALE = 1;
/** where the view looks at the touchdown (rad): a little under the horizon, at the ground ahead */
export const DESCENT_END_PITCH = -0.1;
/** the knees' give at the touchdown (m/s, into the dip spring) */
const TOUCHDOWN_DIP = 1.6;

/** Seconds the glide down takes from `clearance` metres over standing height: ~2.5 s from 20 m, ~5 s from 20 km, at most 6. */
export function descentSeconds(clearance: number): number {
  return Math.min(6, Math.max(1.6, 1.4 + 0.36 * Math.log1p(Math.max(0, clearance) / DESCENT_SCALE)));
}

/** Cubic Hermite from (0, a) to (1, b) with slopes ma and mb (per unit of t), at t in [0, 1]. */
function hermite01(t: number, a: number, b: number, ma: number, mb: number): number {
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * a + (t3 - 2 * t2 + t) * ma + (-2 * t3 + 3 * t2) * b + (t3 - t2) * mb;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * The glide down from `clearance` metres over standing height, coming down at `speed` m/s when it starts: its length (s) and
 * the clearance (m) `t` seconds in (0 at the end, where the feet touch down at TOUCHDOWN_SPEED). Monotone: never below the
 * ground, never back up (Fritsch–Carlson's limit on the two slopes).
 */
export function descentPlan(clearance: number, speed = 0): { T: number; at: (t: number) => number } {
  const c0 = Math.max(0, clearance);
  const T = descentSeconds(c0);
  const L0 = Math.log1p(c0 / DESCENT_SCALE);
  let s0 = -Math.max(0, speed) / (DESCENT_SCALE + c0), s1 = -TOUCHDOWN_SPEED / DESCENT_SCALE;
  if (L0 > 1e-9) {
    const D = -L0 / T, a = s0 / D, b = s1 / D, m = Math.hypot(a, b);
    if (m > 3) { s0 *= 3 / m; s1 *= 3 / m; }
  }
  return {
    T,
    at: (t: number) => {
      if (t >= T || L0 <= 1e-9) return 0;
      const L = hermite01(Math.max(0, t) / T, L0, 0, s0 * T, s1 * T);
      return DESCENT_SCALE * Math.expm1(Math.max(0, L));
    },
  };
}

/**
 * Steps a second of someone walking or running at `v` m/s where gravity is `g` m/s²: ~1.9 at an easy walk on Earth (steps
 * ~0.7 m long), ~2.6-2.8 running; slower and longer under low gravity (~1.3 a second on the Moon, steps over a metre). The
 * footfalls, the bootprints and the head's rise and fall keep this beat. (It was 2.2 steps a second per m/s, a shuffle of
 * 3 a second at a walk and 8 running.)
 */
export function cadence(v: number, g: number): number {
  const earth = v < 2.2 ? 0.9 + 0.75 * Math.max(0, v) : 2.55 + 0.1 * (v - 2.2);
  return earth * Math.min(1.1, Math.max(0.65, Math.pow(Math.max(g, 1e-3) / 9.80665, 0.25)));
}

/** The touch stick's dead middle (a share of its reach): a thumb resting on it does not creep. */
export const STICK_DEAD = 0.12;
/** Fastest turn with the stick pushed all the way to a side (rad/s): about a person's turn on the spot. */
export const STICK_TURN = 1.7;

/**
 * What the touch stick asks for, `x` right and `y` down (-1..1 each): how far ahead (1) or back (-1) to go, how fast to turn
 * (rad/s, positive to the left), and how far past a walk towards a run (0..1). Up walks ahead, as fast as it is pushed, a walk
 * at three quarters of the way and a run all the way; down steps back, at a slow walk; to a side it turns, the more the
 * farther, as a person turns to go another way (it was a sidestep, a camera on rails).
 */
export function stickIntent(x: number, y: number): { ahead: number; turn: number; pace: number } {
  const mag = Math.min(1, Math.hypot(x, y));
  if (mag <= STICK_DEAD) return { ahead: 0, turn: 0, pace: 0 };
  const k = (mag - STICK_DEAD) / (1 - STICK_DEAD) / mag;
  const fwd = -y * k, side = x * k;
  const ahead = fwd > 0 ? Math.min(1, fwd / 0.75) : fwd < 0 ? Math.max(-0.6, (fwd / 0.75) * 0.6) : 0;
  const pace = fwd > 0.75 ? Math.min(1, (fwd - 0.75) / 0.2) : 0;
  return { ahead, turn: side ? -Math.sign(side) * side * side * STICK_TURN : 0, pace };
}

/**
 * The spring that carries the head over the ground's small rises and falls (rad/s): nine tenths of a rise in about a third of
 * a second (a step up), bumps a stride apart or closer mostly smoothed away.
 */
const HEAD_SPRING = 11;

/** A critically damped spring's exact step towards `target` (rate `w`, rad/s) over `dt` s: its new place and speed. */
export function spring(x: number, v: number, target: number, w: number, dt: number): [number, number] {
  const e = x - target, a = v + w * e, k = Math.exp(-w * dt);
  return [target + (e + a * dt) * k, (v - w * a * dt) * k];
}

/** Surface gravity (m/s²) at distance r (m) from the centre of a world of gravitational parameter gm (m³/s²). */
export function gravityAt(gm: number, r: number): number {
  return r > 0 ? gm / (r * r) : 0;
}

/** Running speed (m/s): ~3.8 on Earth and Mars, ~2.9 on the Moon (traction limits it in low gravity). */
export function runSpeed(g: number): number {
  return Math.min(3.8, Math.max(2.6, 2.2 + 0.45 * g));
}

/** Horizontal acceleration the feet can give (m/s²): friction, so less in low gravity. */
export function traction(g: number): number {
  return Math.min(10, Math.max(1.5, 1.0 + 1.2 * g));
}

/** Take-off speed of a jump (m/s), limited so it never goes too high on a small world. */
export function jumpSpeed(g: number): number {
  return Math.min(JUMP_SPEED, Math.sqrt(2 * Math.max(g, 1e-6) * MAX_JUMP_HEIGHT));
}

/**
 * Take-off speed of a lope hop while running in low gravity (m/s). On the Moon this gives hops
 * about 0.6 s long and strides near 1.8 m, the gait of the Apollo films.
 */
export function hopSpeed(g: number): number {
  return Math.min(0.6, 0.3 * g);
}

/** Escape velocity (m/s). */
export function escapeSpeed(gm: number, r: number): number {
  return Math.sqrt((2 * gm) / Math.max(r, 1));
}

/** What the player asks for this step. */
export interface WalkIntent {
  /** wanted direction of motion: body-fixed, tangent to the ground, length 0..1 */
  wish: Vector3;
  run: boolean;
  crouch: boolean;
  /** a jump was asked for (kept for a short moment so a press just before landing counts) */
  jump: boolean;
  /** swimming: down (1), up (-1), or neither (0: the swimmer comes up of themselves) */
  dive?: number;
  /** the touch stick: how far from a walk (0) to a run (1); the wish's length scales a walk below that */
  pace?: number;
}

/** Ground radius (m from the world's centre) below a body-fixed unit direction. */
export type GroundFn = (n: Vector3) => number;

const _t1 = new Vector3(), _t2 = new Vector3(), _n = new Vector3(), _up = new Vector3(), _vt = new Vector3(), _a = new Vector3(), _g = new Vector3();

/** Unit tangents t1, t2 at unit vertical `up` (any right-handed pair). */
/** how long (s) a walker come down on a mountain's top is held on its highest ground while they stand still, and how fast (m/s) they are taken over to it */
const SUMMIT_HOLD = 60, SUMMIT_GLIDE = 6;

/**
 * The highest ground of `ground` within `reach` metres of body-fixed direction `n`, looked for on a square grid `step` metres apart
 * (at most 61 by 61 heights): the direction of it, or `n` where nothing is higher. Walking to a mountain's top lands there
 * (Walk.updateDescend; Landmarks.ts `summit`).
 */
export function summitNear(n: Vector3, reach: number, step: number, ground: GroundFn): Vector3 {
  const at = n.clone().normalize(), R0 = Math.max(ground(at), 1);
  const t1 = new Vector3(), t2 = new Vector3();
  tangents(at, t1, t2);
  const k = Math.min(30, Math.floor(reach / step));
  let best = at, top = ground(at);
  const p = new Vector3();
  for (let i = -k; i <= k; i++) for (let j = -k; j <= k; j++) {
    if (i * i + j * j > k * k) continue;
    p.copy(at).multiplyScalar(R0).addScaledVector(t1, i * step).addScaledVector(t2, j * step).normalize();
    const g = ground(p);
    if (g > top) { top = g; best = p.clone(); }
  }
  return best;
}

function tangents(up: Vector3, t1: Vector3, t2: Vector3): void {
  if (Math.abs(up.z) < 0.9) t1.set(0, 0, 1); else t1.set(1, 0, 0);
  t1.cross(up).normalize();
  t2.crossVectors(up, t1);
}

/**
 * The walker's body: feet position and velocity in the world's body-fixed frame (m, m/s).
 * Integrates gravity exactly per step (constant over a step), so jump arcs are true parabolas.
 */
export class WalkBody {
  readonly pos = new Vector3();
  readonly vel = new Vector3();
  onGround = true;
  /** gravitational parameter of the world (m³/s²) */
  gm = 0;
  /** bound in low gravity while running */
  lope = true;
  /** slope of the ground under the feet (radians) and its uphill direction (body-fixed tangent) */
  slope = 0;
  readonly uphill = new Vector3();
  /** events of the last step */
  landed = false;
  jumped = false;
  /** downward speed when the feet last touched down (m/s) */
  impact = 0;
  /** seconds in the air so far (0 on the ground) */
  airTime = 0;
  /** highest point of the current flight above the take-off ground (m) */
  apex = 0;
  private takeoffR = 0;
  private hopWait = 0;
  /** rocks near the walker this step (body-fixed centres, bounding radii): walked on, stepped up, bumped into */
  rocks: { centre: Vector3; radius: number }[] = [];
  /** the last step was stopped or deflected by a wall (a boulder, a ledge) */
  blocked = false;
  private terrainFn: GroundFn | null = null;
  /** open water at a body-fixed unit direction (oceans, lakes): swum in; null on dry worlds */
  water: ((n: Vector3) => boolean) | null = null;
  /** in open water, swimming: `pos` is then on the water's surface, and the eye `depth` under it (negative: over it, floating) */
  swim = false;
  depth = -FLOAT_EYE;
  private depthVel = 0;
  /** went into the water this step (from the shore, or falling in) */
  splashed = false;

  /** In the water at unit direction `n` (on its surface, `r` from the centre), `depth` under it, with velocity `vel` (kept along it, slowed). */
  private enterWater(n: Vector3, r: number, depth: number, vel: Vector3): void {
    this.swim = true;
    this.onGround = false;
    this.splashed = true;
    this.depth = depth;
    this.depthVel = 0;
    this.airTime = 0;
    this.pos.copy(n).multiplyScalar(r);
    this.vel.copy(vel).addScaledVector(n, -vel.dot(n)).multiplyScalar(0.5);
  }

  /**
   * A step swimming: along the water's surface at a swimmer's pace, down and up as asked (left alone, up to float), out of
   * the water where a shore rises gently from it (onto a beach; a cliff stops the swimmer).
   */
  private swimStep(dt: number, intent: WalkIntent, ground: GroundFn): void {
    const r = this.pos.length();
    const up = _up.copy(this.pos).divideScalar(r);
    const want = _a.copy(intent.wish).addScaledVector(up, -intent.wish.dot(up));
    if (want.lengthSq() > 1) want.normalize();
    want.multiplyScalar(intent.run ? SWIM_FAST : SWIM_SPEED);
    const vt = _vt.copy(this.vel).addScaledVector(up, -this.vel.dot(up));
    approach(vt, want, SWIM_ACCEL * dt);
    const dive = intent.dive ?? 0;
    const vWant = dive > 0 ? DIVE_SPEED : dive < 0 ? -RISE_SPEED : this.depth > -FLOAT_EYE + 1e-3 ? -BUOYANCY : 0;
    this.depthVel += Math.max(-3 * dt, Math.min(3 * dt, vWant - this.depthVel));
    this.depth += this.depthVel * dt;
    if (this.depth < -FLOAT_EYE) { this.depth = -FLOAT_EYE; this.depthVel = Math.max(0, this.depthVel); }
    if (this.depth > MAX_DIVE) { this.depth = MAX_DIVE; this.depthVel = Math.min(0, this.depthVel); }
    if (vt.lengthSq() * dt * dt < 1e-14) { this.vel.copy(vt); return; }
    const nUp = _n.copy(this.pos).addScaledVector(vt, dt).normalize().clone();
    if (this.water && !this.water(nUp)) {
      const gR = ground(nUp);
      if (gR - r < STEP_UP + 0.6 && this.depth < 1.5) {
        // a shore that rises gently out of the water: walked out onto it
        this.swim = false;
        this.onGround = true;
        this.landed = true;
        this.impact = 0;
        this.depth = -FLOAT_EYE;
        this.depthVel = 0;
        this.pos.copy(nUp).multiplyScalar(gR);
        this.vel.copy(vt).addScaledVector(nUp, -vt.dot(nUp));
        return;
      }
      // a cliff out of the sea: not climbed
      this.blocked = true;
      this.vel.set(0, 0, 0);
      return;
    }
    this.pos.copy(nUp).multiplyScalar(ground(nUp));
    this.vel.copy(vt).addScaledVector(nUp, -vt.dot(nUp));
  }

  /** Horizontal unit direction from the feet towards the water nearby (body-fixed tangent). */
  private shoreNormal(fallback: Vector3): Vector3 {
    const up = this.pos.clone().normalize();
    const t1 = new Vector3(), t2 = new Vector3(), sum = new Vector3(), q = new Vector3();
    tangents(up, t1, t2);
    const R = this.pos.length();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const dir = t1.clone().multiplyScalar(Math.cos(a)).addScaledVector(t2, Math.sin(a));
      if (this.water!(q.copy(this.pos).addScaledVector(dir, 0.75).divideScalar(R).normalize())) sum.add(dir);
    }
    if (sum.lengthSq() < 1e-9) sum.copy(fallback);
    sum.addScaledVector(up, -sum.dot(up));
    return sum.lengthSq() > 1e-12 ? sum.normalize() : sum.set(0, 0, 0);
  }

  /** Radius of what the feet stand on along unit direction `n`: the ground, or the top of a rock there. */
  surface(n: Vector3, ground: GroundFn): number {
    let r = ground(n);
    for (const k of this.rocks) {
      // where the ray from the world's centre along n leaves the rock's sphere (if it meets it)
      const along = n.dot(k.centre);
      const px = k.centre.x - n.x * along, py = k.centre.y - n.y * along, pz = k.centre.z - n.z * along;
      const disc = k.radius * k.radius - (px * px + py * py + pz * pz);
      if (disc > 0) r = Math.max(r, along + Math.sqrt(disc));
    }
    return r;
  }

  /**
   * A rock taller than a step that the body at feet position `p` would be inside (its slice at
   * the height of the feet, plus the body radius), unless the feet are already up near its top
   * (standing on it after a jump). Returns the rock's horizontal direction from `p` (unit, tangent), or null.
   */
  private rockWall(p: Vector3, terrain: GroundFn): Vector3 | null {
    const feetR = p.length();
    const up = p.clone().divideScalar(feetR);
    for (const k of this.rocks) {
      const cR = k.centre.length();
      const top = cR + k.radius;
      if (feetR > top - STEP_UP) continue;               // up on it (or above it)
      if (top - terrain(k.centre.clone().divideScalar(cR)) <= STEP_UP) continue; // low: stepped onto
      const dz = feetR - cR;
      const slice = Math.abs(dz) < k.radius ? Math.sqrt(k.radius * k.radius - dz * dz) : 0;
      const h = k.centre.clone().sub(p);
      h.addScaledVector(up, -h.dot(up));
      const dist = h.length();
      if (dist < slice + BODY_RADIUS) return dist > 1e-9 ? h.divideScalar(dist) : h.set(0, 0, 0);
    }
    return null;
  }

  /** The walked-on surface as a ground function (just the ground when no rocks are near). */
  private surfaceFn(ground: GroundFn): GroundFn {
    return this.rocks.length ? (n) => this.surface(n, ground) : ground;
  }

  /** Stand on the ground below body-fixed direction `n`. */
  placeOn(n: Vector3, ground: GroundFn): void {
    const u = _n.copy(n).normalize();
    this.pos.copy(u).multiplyScalar(this.surface(u, ground));
    this.vel.set(0, 0, 0);
    this.onGround = true;
    this.airTime = 0;
    this.swim = false;
    this.depth = -FLOAT_EYE;
    this.depthVel = 0;
  }

  /** Put in the water at unit direction `n`, floating on its surface, at rest. */
  floatOn(n: Vector3, ground: GroundFn): void {
    const u = _n.copy(n).normalize();
    this.enterWater(u.clone(), ground(u), -FLOAT_EYE, new Vector3());
    this.splashed = false;
  }

  get radius(): number {
    return this.pos.length();
  }

  get gravity(): number {
    return gravityAt(this.gm, this.pos.length());
  }

  /** speed along the ground (m/s) */
  get groundSpeed(): number {
    const up = _up.copy(this.pos).normalize();
    return _vt.copy(this.vel).addScaledVector(up, -this.vel.dot(up)).length();
  }

  /** Height of the feet above what they stand on (the ground or a rock) (m). */
  height(ground: GroundFn): number {
    const up = _up.copy(this.pos).normalize();
    return this.pos.length() - this.surface(up, ground);
  }

  /** Uphill gradient (rise per metre, body-fixed tangent) of `ground` at unit direction `up`, into `out`. */
  private gradient(up: Vector3, ground: GroundFn, out: Vector3, eps = 0.5): Vector3 {
    const r0 = ground(up);
    const t1 = new Vector3(), t2 = new Vector3(), q = new Vector3();
    tangents(up, t1, t2);
    const h1 = ground(q.copy(up).multiplyScalar(r0).addScaledVector(t1, eps).normalize()) - r0;
    const h2 = ground(q.copy(up).multiplyScalar(r0).addScaledVector(t2, eps).normalize()) - r0;
    return out.copy(t1).multiplyScalar(h1 / eps).addScaledVector(t2, h2 / eps);
  }

  /**
   * Horizontal unit direction into a wall met at unit direction `n` (body-fixed tangent): away from
   * the rock's centre when a rock stands there, else uphill on the terrain.
   */
  private wallNormal(n: Vector3, terrain: GroundFn, ground: GroundFn): Vector3 {
    const out = new Vector3();
    const t = terrain(n);
    let best: { centre: Vector3; radius: number } | null = null, top = t;
    for (const k of this.rocks) {
      const along = n.dot(k.centre);
      const perp2 = k.centre.lengthSq() - along * along;
      const disc = k.radius * k.radius - perp2;
      if (disc > 0 && along + Math.sqrt(disc) > top) { top = along + Math.sqrt(disc); best = k; }
    }
    if (best) out.copy(best.centre).sub(this.pos);
    else this.gradient(n, ground, out, 0.15);
    out.addScaledVector(n, -out.dot(n));
    return out.lengthSq() > 1e-12 ? out.normalize() : out.set(0, 0, 0);
  }

  /** Slope of the ground at unit direction `up` (sets `slope`, `uphill`); returns the ground radius there. */
  private sampleSlope(up: Vector3, ground: GroundFn): number {
    const r0 = ground(up);
    this.gradient(up, ground, _g);
    const grad = _g.length();
    this.slope = Math.atan(grad);
    if (grad > 1e-9) this.uphill.copy(_g).divideScalar(grad); else this.uphill.set(0, 0, 0);
    return r0;
  }

  step(dt: number, intent: WalkIntent, terrain: GroundFn): void {
    this.landed = false;
    this.jumped = false;
    this.blocked = false;
    this.splashed = false;
    this.terrainFn = terrain;
    const ground = this.surfaceFn(terrain);
    if (dt <= 0) return;
    if (this.swim) { this.swimStep(dt, intent, ground); return; }
    const r = this.pos.length();
    const up = _up.copy(this.pos).divideScalar(r);
    const g = gravityAt(this.gm, r);
    const vmaxAll = 0.3 * escapeSpeed(this.gm, r);
    const speed = intent.crouch ? CROUCH_SPEED : intent.pace !== undefined ? WALK_SPEED + Math.min(1, Math.max(0, intent.pace)) * (runSpeed(g) - WALK_SPEED)
      : intent.run ? runSpeed(g) : WALK_SPEED;
    const want = _a.copy(intent.wish).addScaledVector(up, -intent.wish.dot(up));
    if (want.lengthSq() > 1) want.normalize();
    want.multiplyScalar(speed);
    this.hopWait = Math.max(0, this.hopWait - dt);

    if (this.onGround) {
      this.airTime = 0;
      const gR = this.sampleSlope(up, ground);
      const vt = _vt.copy(this.vel).addScaledVector(up, -this.vel.dot(up));
      const acc = traction(g);
      if (this.slope > SLOPE_LIMIT) {
        // too steep: no push uphill; slide down, held back a little by friction
        const into = want.dot(this.uphill);
        if (into > 0) want.addScaledVector(this.uphill, -into);
        const s = this.slope;
        vt.addScaledVector(this.uphill, -g * Math.sin(s) * Math.cos(s) * 0.85 * dt);
        approach(vt, vt.clone().add(want), acc * 0.25 * dt);
      } else {
        approach(vt, want, (want.lengthSq() > 0 ? acc : acc * 1.4) * dt);
      }
      let vUp = 0;
      if (intent.jump) {
        vUp = jumpSpeed(g);
        this.jumped = true;
      } else if (this.lope && intent.run && g < LOPE_G && this.hopWait <= 0 && vt.length() > 0.6 * runSpeed(g) && this.slope <= SLOPE_LIMIT) {
        // the low-gravity gait: running becomes a series of low bounds
        vUp = hopSpeed(g);
      }
      if (vUp > 0) {
        this.onGround = false;
        this.takeoffR = r;
        this.apex = 0;
        this.vel.copy(vt).addScaledVector(up, vUp);
        if (this.vel.length() > vmaxAll) this.vel.setLength(vmaxAll);
        this.integrateAir(dt, up, g, ground, want);
        return;
      }
      // move along the ground and stay on it, unless it falls away like a cliff edge
      let d = vt.length() * dt;
      let nUp = _n.copy(this.pos).addScaledVector(vt, dt).normalize().clone();
      let nR = ground(nUp);
      const wallAt = (u: Vector3, rr: number) => this.rockWall(u.clone().multiplyScalar(rr), terrain);
      const tooHigh = (rr: number, dd: number) => rr - gR > STEP_UP + dd * Math.tan(SLOPE_LIMIT);
      // the shoreline: walked into, the water is swum in (it was a wall: "fly to dry land to walk")
      const dry = !this.water || !this.water(up);
      if (dry && this.water && this.water(nUp) && !wallAt(nUp, Math.min(nR, r))) {
        this.enterWater(nUp, nR, -FLOAT_EYE, vt);
        return;
      }
      const wet = (u: Vector3) => dry && !!this.water && this.water(u);
      let rockHit = wallAt(nUp, Math.min(nR, r));
      let shore = wet(nUp);
      if (rockHit || shore || tooHigh(nR, d)) {
        // a wall (a boulder, a ledge, the water's edge): not crossed; slide along it instead
        this.blocked = true;
        const wall = rockHit ?? (shore ? this.shoreNormal(vt.clone().normalize()) : this.wallNormal(nUp, terrain, ground));
        const into = vt.dot(wall);
        if (into > 0) vt.addScaledVector(wall, -into);
        d = vt.length() * dt;
        // along the wall, kept a hair off it (a curved face would otherwise be met again)
        nUp = _n.copy(this.pos).addScaledVector(vt, dt).addScaledVector(wall, -(0.5 * d + 1e-3)).normalize().clone();
        nR = ground(nUp);
        rockHit = wallAt(nUp, Math.min(nR, r));
        shore = wet(nUp);
        if (rockHit || shore || tooHigh(nR, d)) {
          // still into it: stop here
          vt.set(0, 0, 0);
          d = 0;
          nUp = up.clone();
          nR = gR;
        }
      }
      const drop = gR - nR;
      if (d > 1e-6 && drop > Math.max(0.05, d * Math.tan((62 * Math.PI) / 180))) {
        this.onGround = false;
        this.takeoffR = r;
        this.apex = 0;
        this.pos.copy(nUp).multiplyScalar(r);
        this.vel.copy(vt).addScaledVector(nUp, -vt.dot(nUp));
        return;
      }
      this.pos.copy(nUp).multiplyScalar(nR);
      // carry the velocity over to the new tangent plane, keeping its size
      const sp = vt.length();
      this.vel.copy(vt).addScaledVector(nUp, -vt.dot(nUp));
      if (this.vel.lengthSq() > 0) this.vel.setLength(sp);
      return;
    }
    this.integrateAir(dt, up, g, ground, want);
    if (this.vel.length() > vmaxAll) this.vel.setLength(vmaxAll);
  }

  private integrateAir(dt: number, up: Vector3, g: number, ground: GroundFn, want: Vector3): void {
    // limited air control: nudge the horizontal velocity towards the wanted one
    const vt = _vt.copy(this.vel).addScaledVector(up, -this.vel.dot(up));
    const ctl = new Vector3();
    if (want.lengthSq() > 0) {
      ctl.copy(want).sub(vt);
      const lim = 0.6 * Math.min(1, traction(g) / 4);
      if (ctl.length() > lim) ctl.setLength(lim);
    }
    const a = ctl.addScaledVector(up, -g);
    const prevUp = this.pos.clone().normalize();
    this.pos.addScaledVector(this.vel, dt).addScaledVector(a, 0.5 * dt * dt);
    this.vel.addScaledVector(a, dt);
    this.airTime += dt;
    const r = this.pos.length();
    this.apex = Math.max(this.apex, r - this.takeoffR);
    const nUp = _n.copy(this.pos).divideScalar(r);
    let gR = ground(nUp);
    // coming down on the water (a jump off the shore, or landing on the sea): into it, a little under, slowed
    if (this.water && this.water(nUp) && r <= gR) {
      this.enterWater(nUp, gR, Math.min(1.2, 0.2 + 0.25 * Math.max(0, -this.vel.dot(nUp))), this.vel);
      return;
    }
    if ((r <= gR && gR - r > STEP_UP) || this.rockWall(this.pos, this.terrainFn ?? ground)) {
      // flew into the side of something (a boulder): back out sideways, keep falling
      this.blocked = true;
      this.pos.copy(prevUp).multiplyScalar(r);
      const vUp = this.vel.dot(prevUp);
      this.vel.copy(prevUp).multiplyScalar(vUp);
      nUp.copy(prevUp);
      gR = ground(nUp);
    }
    if (r <= gR) {
      // touch down: the downward speed is absorbed by the legs, the horizontal speed kept
      this.impact = Math.max(0, -this.vel.dot(nUp));
      this.pos.copy(nUp).multiplyScalar(gR);
      this.vel.addScaledVector(nUp, -this.vel.dot(nUp));
      this.onGround = true;
      this.landed = true;
      this.hopWait = 0.1;
    }
  }

  /** Recover from bad numbers (never expected): back on the ground, at rest. */
  sanitize(fallback: Vector3, ground: GroundFn): boolean {
    const ok = Number.isFinite(this.pos.x + this.pos.y + this.pos.z + this.vel.x + this.vel.y + this.vel.z) && this.pos.lengthSq() > 1;
    if (!ok) this.placeOn(fallback, ground);
    return ok;
  }
}

/** Move `v` towards `target` by at most `maxDelta`. */
function approach(v: Vector3, target: Vector3, maxDelta: number): void {
  const dx = target.x - v.x, dy = target.y - v.y, dz = target.z - v.z;
  const d = Math.hypot(dx, dy, dz);
  if (d <= maxDelta || d < 1e-9) { v.copy(target); return; }
  const k = maxDelta / d;
  v.x += dx * k; v.y += dy * k; v.z += dz * k;
}

const GAS_TYPES = new Set<PlanetType>(['subneptune', 'icegiant', 'giant', 'hotgiant']);

/** A world of gas with no ground (a giant of the catalogue or one made, a gas planet of another star): floated over, not landed on. */
export function isGasWorld(o: SpaceObject | null): boolean {
  if (o instanceof Body) {
    const made = (o.meta.madeAs as { kind?: string } | undefined)?.kind;
    return o.kind !== 'star' && made !== 'hole' && (o.isGasGiant || made === 'giant' || made === 'icegiant' || made === 'jupiter');
  }
  return o instanceof ExoPlanet && GAS_TYPES.has(o.spec.type);
}

/** Gravitational parameter of a world (m³/s²); estimated from its size for a body without a measured mass. */
export function worldGM(owner: object): number {
  if (owner instanceof Body) {
    if (owner.gm > 0) return owner.gm;
    return G_NEWTON * 2000 * (4 / 3) * Math.PI * owner.radius ** 3;
  }
  if (owner instanceof ExoPlanet) return G_NEWTON * owner.spec.massKg;
  const r = (owner as { radius?: number }).radius ?? 1e6;
  return G_NEWTON * 3000 * (4 / 3) * Math.PI * r ** 3;
}

/** Why nobody can walk on this (null if it is a solid world). */
export function cannotWalkReason(o: SpaceObject | null): string | null {
  if (!o) return 'Nothing to stand on here: fly to a planet or a moon first';
  if (o instanceof Body) {
    if (o.kind === 'star') return `${o.name} is a star: a ball of hot plasma, nothing to stand on`;
    // (a world the explorer made is what it was made as: a black hole, or a giant of gas or ice, is nothing to stand on)
    const made = (o.meta.madeAs as { kind?: string } | undefined)?.kind;
    if (made === 'hole') return `${o.name} is a black hole: nothing to stand on, and nothing comes back out`;
    if (o.isGasGiant || made === 'giant' || made === 'icegiant' || made === 'jupiter') return `${o.name} is a giant planet with no solid surface: its gases just get denser and hotter with depth`;
    if (o.name === 'Venus' || o.name === 'Titan') return `${o.name}'s thick atmosphere hides its ground: no landing terrain here yet`;
    return null;
  }
  if (o instanceof ExoPlanet) {
    if (GAS_TYPES.has(o.spec.type)) return `${o.name} is a gas planet: no solid surface to stand on`;
    return null;
  }
  if (o instanceof Landmark) return null;
  if (o.kind === 'star' || o.kind === 'blackhole') return `Nothing to stand on at ${o.name}`;
  return `Can't walk on ${o.name}: fly to a planet or a moon first`;
}

/** Worlds with a dusty regolith that keeps bootprints (not Earth's grass and water, not lava or ocean worlds). */
export function leavesPrints(o: object | null): boolean {
  if (o instanceof Body) return o.name !== 'Earth';
  if (o instanceof ExoPlanet) return !['ocean', 'lava', 'terran'].includes(o.spec.type);
  return false;
}

/** Drag on dust (1/s): none in vacuum; Mars' thin air keeps fine dust up longer. */
export function airDrag(o: object | null): number {
  const n = (o as { name?: string } | null)?.name;
  if (n === 'Earth') return 3;
  if (n === 'Mars') return 0.8;
  if (o instanceof ExoPlanet && ['terran', 'ocean', 'desert'].includes(o.spec.type)) return 2;
  return 0;
}

/** Why walking stops at open water. */
export function waterReason(o: object | null): string {
  const n = (o as { name?: string } | null)?.name ?? 'this world';
  return `That's open water on ${n === 'Earth' ? 'Earth' : n}: fly to dry land to walk`;
}

/** How much air carries the sound of footsteps (0: vacuum, only the thump through the suit). */
export function airCarry(o: object | null): number {
  const n = (o as { name?: string } | null)?.name;
  if (n === 'Earth') return 1;
  if (n === 'Mars') return 0.25; // under 1% of Earth's pressure: faint and dull
  if (o instanceof ExoPlanet && ['terran', 'ocean', 'desert'].includes(o.spec.type)) return 1;
  return 0;
}

export type WalkState = 'off' | 'approach' | 'descend' | 'walk';

export interface WalkSettings {
  /** VR: darken the edges of the view while moving */
  vignette: boolean;
  /** VR: 'standing' uses the headset's real height; 'seated' lifts the view to a standing eye height */
  height: 'standing' | 'seated';
  /** desktop: a gentle footstep bob of the view (never in VR) */
  bob: boolean;
  /** bound when running in low gravity */
  lope: boolean;
}

/**
 * Walking mode: B on the desktop, the Walk button in VR. Owns the camera while walking (App
 * skips the free-flight rig and the ground clamp then).
 */
export class Walk {
  state: WalkState = 'off';
  readonly body = new WalkBody();
  readonly settings: WalkSettings = { vignette: true, height: 'standing', bob: true, lope: true };
  /** the world walked on (Body or ExoPlanet) and its name */
  world: SpaceObject | null = null;
  /** body-fixed -> world rotation of the walked-on world, updated every frame */
  readonly R = new Matrix3();
  private centre = new UPos();
  /** heading: body-fixed unit tangent */
  private fwd = new Vector3(1, 0, 0);
  private pitch = 0;
  private eye = EYE_STAND;
  /** the radius the eye stands over: the feet's, carried over the ground's small rises and falls by a spring (and its speed) */
  private visR = 0;
  private visV = 0;
  /** the feet's radius and speed up last frame (m, m/s): the eye's offset from them is carried through the air */
  private lastPr = 0;
  private lastVr = 0;
  /** seconds the feet have been on the ground; how much the steps' rise and fall shows (0..1, eased) */
  private groundFor = 0;
  private stepW = 0;
  /** the stick's turn (rad/s, positive to the left), eased */
  private turnRate = 0;
  /** the feet have just come down from the glide (its speed, m/s): the first step on the ground lands them */
  private touchdown = 0;
  private dip = 0;
  private dipVel = 0;
  private bobPhase = 0;
  private jumpBuffer = 0;
  private crouchToggle = false;
  /** the touch pad's Dive (1) or Up (-1) held while swimming, or neither (0) */
  private padDive = 0;
  /** the swell's phase (s), for a floating head's rise and fall */
  private swellPhase = 0;
  /** the eye's height over the feet as last placed (m; swimming, over the water's surface: below 0, under it) */
  private lift = EYE_STAND;

  /**
   * Under the water, swimming: how deep the eye is, the water's up and its sun (world axes), for the view of the sea round
   * it (src/render/Underwater.ts). Null when the eye is not under water.
   */
  underwater(): UnderwaterView | null {
    if (this.state !== 'walk' || !this.body.swim || this.lift > -0.02) return null;
    const u = this.app.terrain.current?.material.uniforms;
    const sun = u?.uSunDir?.value as Vector3 | undefined, irr = (u?.uSunIrr?.value as number | undefined) ?? 0;
    return { depth: -this.lift, up: this.body.pos.clone().normalize().applyMatrix3(this.R).normalize(), sun: sun && irr > 0 ? sun.clone() : null, sunIrr: irr };
  }
  private lastGround = 0;
  /** seconds the drawn terrain under the walker has been missing */
  private lostFrame = 0;
  private approachTarget: SpaceObject | null = null;
  private approachWait = 0;
  /** the eye's height over the ground on the way in (m; -1 unknown) and the moment it was taken over, for the flight's pace */
  private approachH = -1;
  private approachDt = 0;
  /**
   * The glide down (descentPlan): seconds in, its plan, the clearance last frame (m), the view's pitch at the start and at the
   * end (rad), the heading (body-fixed, along the ground), the ground under the eye eased (m from the centre), and what turned
   * the view off level at the start (its roll: faded out early on).
   */
  private descend = {
    t: 0, plan: descentPlan(0), c: 0, pitch0: 0, pitchEnd: DESCENT_END_PITCH, head: new Vector3(1, 0, 0), ground: 0,
    offset: new Quaternion(),
  };
  /** body-fixed direction of the place being landed at (walking at a landmark), or null: straight down */
  private descendTo: Vector3 | null = null;
  /** the place being landed at was chosen here (landingSpot), not asked for (a landmark): looked at again, nearer, from low down */
  private spotChosen = false;
  private spotRefined = false;
  /**
   * landing on a mountain's top (a landmark marked a summit): how far the search for the height data's highest ground near it has
   * gone (0: not yet; 1: within 150 m, from 3 km up; 2: within 30 m, from 300 m up, the ground drawn finer)
   */
  private summitPass = -1;
  /**
   * come down on a mountain's top: for how many seconds more the walker is held on the highest ground within 30 m as finer ground
   * comes in (its top found again twice a second: `summitTo`), until they first move. (Everest's finest tiles came in after the
   * touchdown, and put its top 18 m off and 14 m higher.)
   */
  private summitHold = 0;
  private summitEvery = 0;
  private summitTo: Vector3 | null = null;
  /** VR controller inputs for the next update */
  private vr = { x: 0, y: 0, run: false, turn: 0 };
  private hudEl: HTMLDivElement | null = null;
  /** a touch screen: the move stick under the left thumb (x right, y down, -1..1), Jump and Fly under the right */
  private pad = { x: 0, y: 0 };
  private padEl: HTMLDivElement | null = null;
  private hudTimer = 0;
  /** short status for the HUD and the VR wrist */
  status = '';
  /** the last thing walking said (a toast may be replaced by another; tests read this) */
  said = '';
  /** bootprints and dust */
  readonly marks = new GroundMarks();
  private stepIndex = 0;
  /** orbit lines are hidden while walking (they cross the sky and the ground) */
  private orbitsBefore: boolean | null = null;
  private foot = 1;

  constructor(private app: App) {
    if (typeof document !== 'undefined' && app.hud?.root) {
      const el = document.createElement('div');
      el.className = 'walk-hud';
      el.style.cssText = 'position:absolute;left:50%;bottom:44px;transform:translateX(-50%);padding:6px 14px;border-radius:14px;'
        + 'background:rgba(8,12,22,0.72);border:1px solid rgba(127,178,255,0.45);color:#d8e2f0;font:13px Inter,system-ui,sans-serif;'
        + 'white-space:nowrap;pointer-events:none;display:none;text-align:center;';
      app.hud.root.appendChild(el);
      this.hudEl = el;
      this.buildPad(app.hud.root);
    }
    this.marks.group.visible = false;
    app.renderer?.scene.add(this.marks.group);
  }

  /**
   * The controls for walking by touch: a stick under the left thumb (push it to walk, all the way
   * to run), Jump and Fly under the right; one finger dragged on the view looks around.
   */
  private buildPad(root: HTMLElement): void {
    const pad = document.createElement('div');
    pad.className = 'walk-pad touch-only';
    pad.hidden = true;
    pad.innerHTML = '<div class="walk-stick" role="slider" aria-label="Walk: push the way to go"><i></i></div>'
      + '<div class="walk-buttons"><button class="walk-dive" type="button" hidden>Dive</button><button class="walk-jump" type="button">Jump</button><button class="walk-fly" type="button">Fly</button></div>';
    root.appendChild(pad);
    this.padEl = pad;
    const stick = pad.querySelector<HTMLElement>('.walk-stick')!, knob = stick.querySelector<HTMLElement>('i')!;
    let id = -1;
    const at = (e: PointerEvent) => {
      const b = stick.getBoundingClientRect(), R = b.width / 2;
      let x = (e.clientX - (b.left + R)) / R, y = (e.clientY - (b.top + R)) / R;
      const m = Math.hypot(x, y);
      if (m > 1) { x /= m; y /= m; }
      this.pad.x = x;
      this.pad.y = y;
      knob.style.transform = `translate(${(x * R * 0.6).toFixed(1)}px, ${(y * R * 0.6).toFixed(1)}px)`;
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = -1;
      this.pad.x = this.pad.y = 0;
      knob.style.transform = '';
    };
    stick.addEventListener('pointerdown', (e) => { id = e.pointerId; try { stick.setPointerCapture(id); } catch { /* gone */ } at(e); });
    stick.addEventListener('pointermove', (e) => { if (e.pointerId === id) at(e); });
    stick.addEventListener('pointerup', end);
    stick.addEventListener('pointercancel', end);
    pad.querySelector('.walk-jump')!.addEventListener('click', () => { if (!this.body.swim) this.jump(); });
    // swimming, Jump is Up: held, the swimmer comes up; Dive held goes down
    const hold = (sel: string, way: number) => {
      const btn = pad.querySelector<HTMLElement>(sel)!;
      btn.addEventListener('pointerdown', () => { if (this.body.swim) this.padDive = way; });
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) btn.addEventListener(ev, () => { if (this.padDive === way) this.padDive = 0; });
    };
    hold('.walk-dive', 1);
    hold('.walk-jump', -1);
    pad.querySelector('.walk-fly')!.addEventListener('click', () => this.exit());
  }

  /** There is ground below to land and walk on (with nothing in the way of it: water, gas, a star). */
  canStartHere(): boolean {
    if (this.active) return false;
    const app = this.app, below = app.terrain.below(app.rig.upos), owner = app.terrain.owner as SpaceObject | null;
    return !!below && !!owner && !cannotWalkReason(owner);
  }

  /** walking or about to (flying down to land) */
  get active(): boolean {
    return this.state !== 'off';
  }

  /** feet on (or jumping above) the ground: the walker owns the camera */
  get walking(): boolean {
    return this.state === 'walk';
  }

  get gravity(): number {
    return this.body.gravity;
  }

  // ------------------------------------------------------------------ entering and leaving
  /** B / the VR Walk button. */
  toggle(): void {
    if (this.active) this.exit();
    else this.start();
  }

  /** Start walking here: on the ground below, flying down first if needed. Returns false (with a message) if impossible. */
  start(target?: SpaceObject): boolean {
    const app = this.app;
    // footsteps (src/game/Audio.ts): audio may only start from a gesture, like this key press
    if (!app.game.active) { app.game.audio.start(); app.game.audio.update(0, false); }
    if (app.game.active) {
      app.game.setMode('off');
      this.say('You climb out of the ship');
    }
    const below = app.terrain.below(app.rig.upos);
    const owner = app.terrain.owner as SpaceObject | null;
    // over the ground already (B, the Walk button), or Land on the world whose ground is drawn under the eye: down from here,
    // in one glide (no flight first down to a stop over it)
    if (below && owner && (!target || (target === owner && !(target instanceof Landmark)))) {
      const why = cannotWalkReason(owner);
      if (why) { this.say(why); return false; }
      this.bindWorld(owner);
      app.rig.cancelGoto();
      const h = below.dist - below.ground;
      if (h <= EYE_STAND + 1.5) this.beginWalk();
      else this.beginDescend(h);
      return true;
    }
    // no ground drawn here: fly to the world (or the place) first
    const cand = target ?? this.nearbyWorld();
    const world = cand instanceof Landmark ? cand.world : cand;
    const why = cannotWalkReason(world);
    if (why) { this.say(why); return false; }
    this.approachTarget = cand!;
    this.approachWait = 0;
    this.approachH = -1;
    this.state = 'approach';
    if (cand instanceof Landmark && app.vr.active) {
      // the headset's own travel (blink, re-aim, vignette), then down from the viewpoint
      app.vr.travelTo(cand, { above: 1500 });
    } else if (cand instanceof Landmark) {
      app.select(cand);
      app.rig.flyTo(cand, 1500, undefined, true, cand.up());
    } else {
      const w = cand as SpaceObject;
      const th = Math.max(40e3, w.radius * 0.03);
      app.rig.flyTo(w, w.radius + th * 0.4);
    }
    this.say(`Landing on ${(world as SpaceObject).name}…`);
    return true;
  }

  /** Walk at a place (tour): fly there, land, walk. */
  walkAt(place: SpaceObject): void {
    if (this.walking) this.exit(true);
    this.start(place);
  }

  /** Back to free flight. */
  exit(quiet = false): void {
    const app = this.app;
    const was = this.state;
    this.state = 'off';
    this.approachTarget = null;
    this.descendTo = null;
    this.summitPass = -1;
    this.summitHold = 0;
    this.lostFrame = 0;
    app.vr.comfort = 0;
    this.marks.group.visible = false;
    if (this.orbitsBefore !== null) { app.orbits.enabled = this.orbitsBefore; this.orbitsBefore = null; }
    if (this.hudEl) this.hudEl.style.display = 'none';
    if (this.padEl) this.padEl.hidden = true;
    this.pad.x = this.pad.y = 0;
    if (typeof document !== 'undefined' && document.pointerLockElement) document.exitPointerLock?.();
    if (was === 'walk' || was === 'descend') {
      app.rig.stop();
      if (this.world) app.rig.setAnchor(this.world);
      // the free-flight view: no pitch limit, same direction
    }
    if (was === 'approach') app.rig.cancelGoto();
    if (!quiet) this.say('Free flight');
  }

  private say(msg: string): void {
    this.said = msg;
    this.app.hud.toast(msg, 3);
    if (this.app.vr.active) this.app.vr.flash(msg);
  }

  /** The world the explorer is near (or has selected), for "land and walk". */
  private nearbyWorld(): SpaceObject | null {
    const app = this.app;
    const sel = app.selection;
    const a = app.rig.anchor;
    const near = (o: SpaceObject | null) => !!o && o.upos.sub(app.rig.upos, new Vector3()).length() < Math.max(o.radius * 20, 5e6);
    if (sel instanceof Landmark && near(sel.world)) return sel;
    if (a && (a instanceof Body || a instanceof ExoPlanet) && near(a)) return a;
    if (sel && (sel instanceof Body || sel instanceof ExoPlanet)) return sel;
    return a ?? sel ?? null;
  }

  private bindWorld(owner: SpaceObject): void {
    if (this.marks.owner !== owner) this.marks.clear(owner);
    this.world = owner;
    this.body.gm = worldGM(owner);
    this.body.lope = this.settings.lope;
    this.updateFrame();
  }

  /** Find the world's centre and orientation from the terrain's body-fixed queries. Returns false without terrain. */
  private updateFrame(): boolean {
    const t = this.app.terrain;
    if (!this.world || t.owner !== this.world) return false;
    const b = t.below(this.app.rig.upos);
    if (!b) return false;
    this.centre.copy(b.centre);
    // probe the three world axes: below() gives them in the body-fixed frame = the rows of R
    const D = Math.max(b.dist, 1);
    const rows: Vector3[] = [];
    for (const e of [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)]) {
      const p = t.below(b.centre.clone().addVec(e, D));
      if (!p) return false;
      rows.push(p.dir);
    }
    this.R.set(rows[0].x, rows[0].y, rows[0].z, rows[1].x, rows[1].y, rows[1].z, rows[2].x, rows[2].y, rows[2].z);
    return true;
  }

  private ground: GroundFn = (n) => {
    const t = this.app.terrain;
    if (this.world && t.owner === this.world) {
      const r = t.groundRadius(n);
      if (r > 0) { this.lastGround = r; return r; }
    }
    return this.lastGround || this.body.radius;
  };

  /** body-fixed direction of the camera now */
  private camBF(): Vector3 {
    const rel = this.app.rig.upos.sub(this.centre, new Vector3());
    return rel.applyMatrix3(this.R.clone().transpose()).normalize();
  }

  /** Open water below body-fixed direction `n` on the world walked on (the terrain's sea test). */
  private isWater(n: Vector3): boolean {
    const t = this.app.terrain as { isSea?: (n: Vector3) => boolean };
    return !!t.isSea && t.isSea(n);
  }

  private beginWalk(): void {
    const app = this.app;
    this.summitHold = this.summitPass >= 0 ? SUMMIT_HOLD : 0;
    this.summitEvery = 0;
    this.summitTo = null;
    this.descendTo = null;
    this.updateFrame();
    const n = this.camBF();
    // (come down on the sea: floating in it, swimming)
    const wet = this.isWater(n);
    if (wet) this.body.floatOn(n, this.ground);
    else this.body.placeOn(n, this.ground);
    this.visR = this.lastPr = this.body.radius;
    this.visV = this.lastVr = 0;
    this.groundFor = this.stepW = 0;
    this.turnRate = 0;
    this.touchdown = 0;
    this.dip = this.dipVel = 0;
    this.eye = wet ? FLOAT_EYE : EYE_STAND;
    if (wet) this.say(`Swimming in the sea of ${this.world?.name ?? 'this world'}: ${this.app.input.touch ? 'Dive and Up go down and up' : 'C dives, Space comes up'}`);
    this.jumpBuffer = 0;
    this.crouchToggle = false;
    // heading: where the view looked, along the ground
    const RT = this.R.clone().transpose();
    const up = n.clone();
    const f = app.rig.forward(new Vector3()).applyMatrix3(RT);
    const pitch = Math.asin(Math.max(-1, Math.min(1, f.dot(up))));
    f.addScaledVector(up, -f.dot(up));
    if (f.lengthSq() < 1e-6) f.copy(app.rig.up(new Vector3()).applyMatrix3(RT)).addScaledVector(up, -app.rig.up(new Vector3()).applyMatrix3(RT).dot(up));
    if (f.lengthSq() < 1e-6) tangents(up, f, new Vector3());
    this.fwd.copy(f.normalize());
    this.pitch = Math.max(-1.2, Math.min(1.2, pitch));
    this.state = 'walk';
    if (this.orbitsBefore === null) { this.orbitsBefore = app.orbits.enabled; app.orbits.enabled = false; }
    app.rig.cancelGoto();
    app.rig.stop();
    if (!app.vr.active) {
      try {
        const p = (app.input.element.requestPointerLock as () => Promise<void> | void)?.call(app.input.element);
        if (p && typeof (p as Promise<void>).catch === 'function') (p as Promise<void>).catch(() => undefined);
      } catch { /* drag to look instead */ }
    }
    const g = this.body.gravity;
    // (said once, as a toast that goes: on a touch screen with how, there being no box of it over the view)
    const how = this.app.input.touch ? '. The stick walks and turns, a finger looks around' : '';
    if (!wet) this.say(`On ${this.worldName()}, ${gravityWords(g)}${how}`);
    this.place(0);
  }

  /** Glide down from `h` metres over the ground, coming down at `speed` m/s already (the flight that brought the eye here). */
  private beginDescend(h: number, speed = 0): void {
    const app = this.app;
    this.state = 'descend';
    if (h > WALK_REACH) this.say(`Coming down to walk on ${this.worldName()}…`);
    const RT = this.R.clone().transpose();
    const n = this.camBF();
    const f = app.rig.forward(new Vector3()).applyMatrix3(RT).normalize();
    const u = app.rig.up(new Vector3()).applyMatrix3(RT).normalize();
    // the heading: where the view looks along the ground; looking (nearly) straight down, where the top of the screen points
    const head = f.clone().addScaledVector(n, -f.dot(n));
    if (head.lengthSq() < 4e-4) head.copy(u).addScaledVector(n, -u.dot(n));
    if (head.lengthSq() < 1e-10) tangents(n, head, new Vector3());
    head.normalize();
    // (a headset's dolly stays level: the head does the looking)
    const pitch0 = app.vr.active ? 0 : Math.asin(Math.max(-1, Math.min(1, f.dot(n))));
    const d = this.descend;
    d.t = 0;
    d.plan = descentPlan(h - EYE_STAND, speed);
    d.c = Math.max(0, h - EYE_STAND);
    d.pitch0 = pitch0;
    d.pitchEnd = app.vr.active ? 0 : DESCENT_END_PITCH;
    d.head.copy(head);
    d.ground = this.ground(n);
    // what the view had that the glide's own does not (a roll, the aim on an upright phone's screen): eased out early on
    d.offset.copy(this.descentView(n, head, pitch0).invert().multiply(app.rig.quat)).normalize();
    // where to come down: as a person would step down, on lit, level ground near here (a landmark asked for overrides it: update)
    const spot = this.landingSpot(n, Math.min(30e3, Math.max(10, 0.5 * h)), h);
    this.descendTo = spot;
    this.spotChosen = !!spot;
    this.spotRefined = false;
    this.summitPass = -1;
  }

  /**
   * Where to come down near body-fixed unit direction `n`, as a person would step down: where the Sun is up, on level, dry
   * ground. From the night side, first towards where the Sun stands some 25 degrees up (from `height` metres up no farther over
   * the ground than four times that, and at most 120 degrees of arc: from high up the glide goes round the world into the
   * sunlight, from a few metres up nowhere); then, of the ground within `reach` metres of that, the most level spot the
   * Sun lights, the nearest of equals: over land on land (not a lake, while there is land), over the sea in the sea (to swim
   * in: the owner asked for that). Null: straight down will do. (The owner,
   * 29 Nov 2026, of landing: "it's horrible"; it came down wherever was under the eye: a crater's wall to slide down, the dark.)
   */
  private landingSpot(n: Vector3, reach: number, height = 0): Vector3 | null {
    const t = this.app.terrain as { isSea?: (n: Vector3) => boolean; sunClearance?: (n: Vector3) => number };
    const u = this.app.terrain.current?.material.uniforms;
    const sunW = u?.uSunDir?.value as Vector3 | undefined, irr = (u?.uSunIrr?.value as number | undefined) ?? 0;
    if (!sunW || !(irr > 0)) return null;
    const sun = sunW.clone().applyMatrix3(this.R.clone().transpose()).normalize();
    const deg = Math.PI / 180;
    const at = n.clone().normalize();
    const el = Math.asin(Math.max(-1, Math.min(1, at.dot(sun))));
    const R0 = Math.max(this.ground(at), 1);
    if (el < 8 * deg) {
      const axis = at.clone().cross(sun);
      const most = Math.min(120 * deg, (4 * height) / R0);
      if (axis.lengthSq() > 1e-12 && most > 0) at.applyAxisAngle(axis.normalize(), Math.min(25 * deg - el, most)).normalize();
    }
    const t1 = new Vector3(), t2 = new Vector3();
    tangents(at, t1, t2);
    const off = (p: Vector3, a: Vector3, m: number) => p.clone().multiplyScalar(R0).addScaledVector(a, m).normalize();
    const step = Math.max(5, reach / 40);
    const slopeAt = (p: Vector3) => {
      const q1 = new Vector3(), q2 = new Vector3();
      tangents(p, q1, q2);
      const r0 = this.ground(p), a = this.ground(off(p, q1, step)) - r0, b = this.ground(off(p, q2, step)) - r0;
      return Math.atan(Math.hypot(a, b) / step);
    };
    const wet = (p: Vector3) => !!t.isSea && t.isSea(p);
    const lit = (p: Vector3) => p.dot(sun) > Math.sin(5 * deg) && (!t.sunClearance || t.sunClearance(p) > 0);
    let best: Vector3 | null = null, bestScore = Infinity, anyDry = false;
    const cands: Vector3[] = [at.clone()];
    for (const k of [0.25, 0.5, 0.75, 1]) for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * 2 * Math.PI + k;
      cands.push(off(at, t1.clone().multiplyScalar(Math.cos(ang)).addScaledVector(t2, Math.sin(ang)), k * reach));
    }
    const scored = cands.map((p) => ({ p, dry: !wet(p) }));
    // (the kind of place it is above, straight down from the eye, not where the low Sun took the search: over the sea in the sea,
    // over land on land while there is any. At Nazaré at dawn the search went a few heights east, onto the beach)
    const overSea = wet(n.clone().normalize());
    anyDry = scored.some((c) => c.dry);
    for (const { p, dry } of scored) {
      if (overSea ? dry : anyDry && !dry) continue;
      const sl = slopeAt(p) / deg;
      const score = Math.max(0, sl - 4) / 3 + (lit(p) ? 0 : 6) + (p.angleTo(at) * R0) / Math.max(reach, 1) * 0.5;
      if (score < bestScore) { bestScore = score; best = p; }
    }
    return best && best.angleTo(n) * R0 > 1 ? best : null;
  }

  /** The glide's view (world axes) over body-fixed `n`, looking along body-fixed heading `head` pitched by `pitch` (rad, up +). */
  private descentView(n: Vector3, head: Vector3, pitch: number): Quaternion {
    const upW = n.clone().applyMatrix3(this.R).normalize();
    const hW = head.clone().applyMatrix3(this.R);
    hW.addScaledVector(upW, -hW.dot(upW)).normalize();
    const rW = new Vector3().crossVectors(hW, upW).normalize();
    const fW = hW.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(upW, Math.sin(pitch));
    const uW = hW.clone().multiplyScalar(-Math.sin(pitch)).addScaledVector(upW, Math.cos(pitch));
    return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(rW, uW, fW.negate()));
  }

  worldName(): string {
    const n = this.world?.name ?? '';
    return ['Moon', 'Sun'].includes(n) ? `the ${n}` : n;
  }

  // ------------------------------------------------------------------ input
  /** Desktop keys; true if the key was used. */
  onKey(e: KeyboardEvent): boolean {
    if (e.code === 'KeyB') { if (!e.repeat) this.toggle(); return true; }
    if (!this.walking) {
      if (this.state !== 'off' && e.code === 'Escape') { this.exit(); return true; }
      return false;
    }
    switch (e.code) {
      case 'Space': if (!e.repeat) this.jump(); e.preventDefault(); return true;
      // (swimming, C held dives: no crouching in the water)
      case 'KeyC': if (!e.repeat && !this.body.swim) this.crouchToggle = !this.crouchToggle; return true;
      case 'KeyQ': case 'KeyE': case 'KeyR': case 'KeyF': return true;
      // flying somewhere else, or into the ship: stop walking first
      case 'KeyG': case 'KeyJ': case 'KeyV': this.exit(true); return false;
      default:
        if (/^Digit\d$/.test(e.code)) this.exit(true);
        return false;
    }
  }

  /** Desktop click while walking: grab the mouse for looking around (true: used). */
  onClick(): boolean {
    if (!this.walking || this.app.vr.active) return false;
    if (typeof document !== 'undefined' && document.pointerLockElement === this.app.input.element) return true;
    try {
      const p = (this.app.input.element.requestPointerLock as () => Promise<void> | void)?.call(this.app.input.element);
      if (p && typeof (p as Promise<void>).catch === 'function') (p as Promise<void>).catch(() => undefined);
    } catch { /* ignore */ }
    return true;
  }

  jump(): void {
    this.jumpBuffer = 0.18;
  }

  /** Turn about the local vertical (VR snap / smooth turn), radians, positive = left. */
  turn(angle: number): void {
    const up = this.body.pos.clone().normalize();
    this.fwd.applyAxisAngle(up, angle).normalize();
  }

  /** VR left stick (x right, y down as the gamepad reports it) and grip (run). */
  vrMove(x: number, y: number, run: boolean): void {
    this.vr.x = x;
    this.vr.y = y;
    this.vr.run = run;
  }

  /** VR smooth turning this frame (for the comfort vignette). */
  vrTurning(rate: number): void {
    this.vr.turn = Math.max(this.vr.turn, Math.abs(rate));
  }

  // ------------------------------------------------------------------ per frame
  /** Called every frame instead of the free-flight rig while walking. Returns true if it moved the camera. */
  update(dt: number): boolean {
    const app = this.app;
    if (this.state === 'off') return false;
    if (this.state === 'approach') {
      app.vr.comfort = this.settings.vignette ? 0.45 : 0;
      const target = this.approachTarget;
      // flying to a world (not to a place on it): once its ground is drawn under the eye, the glide down takes over from the
      // flight, at the pace it had (the flight would have come to a stop high over the ground first)
      if (app.rig.autopilot && !app.vr.traveling && target && !(target instanceof Landmark)) {
        const b = app.terrain.below(app.rig.upos);
        const h = b && app.terrain.owner === target ? b.dist - b.ground : -1;
        // (the pace from the height over the world's sphere, known before its ground is)
        const hs = target.upos.sub(app.rig.upos, new Vector3()).length() - target.radius;
        if (h > EYE_STAND + 1.5 && !cannotWalkReason(target)) {
          const speed = this.approachH > hs && this.approachDt > 0 ? (this.approachH - hs) / this.approachDt : 0;
          const keep = app.rig.target;
          app.rig.cancelGoto();
          // (still "at" the world, as the flight's end would have left it: its card's Land, Fly back up)
          app.rig.target = keep;
          this.bindWorld(target);
          this.beginDescend(h, speed);
          return this.updateDescend(dt);
        }
        this.approachH = hs;
        this.approachDt = dt;
      }
      if (app.rig.autopilot || app.vr.traveling) return false;
      const below = app.terrain.below(app.rig.upos);
      const owner = app.terrain.owner as SpaceObject | null;
      if (below && owner) {
        const why = cannotWalkReason(owner);
        if (why) { this.say(why); this.exit(true); return false; }
        this.bindWorld(owner);
        // a place: glide down onto it, not straight down from the viewpoint the travel arrived at
        const to = target instanceof Landmark && target.world === owner ? target.up().applyMatrix3(this.R.clone().transpose()).normalize() : below.dir;
        // (over the sea the descent ends floating in it: beginWalk)
        this.beginDescend(below.dist - below.ground);
        if (target instanceof Landmark && target.world === owner) { this.descendTo = to; this.spotChosen = false; this.summitPass = target.def.summit ? 0 : -1; }
        return false;
      }
      // the ground is still being built (or loaded): wait a little
      this.approachWait += dt;
      if (this.approachWait > 25 || !target) { this.say('No ground to land on here'); this.exit(true); }
      return false;
    }
    // something else took over the camera: a flight, a VR travel
    if (app.rig.autopilot || app.vr.traveling) { this.exit(true); return false; }
    if (this.updateFrame()) this.lostFrame = 0;
    else {
      // the terrain went away (it is being rebuilt, or another world came closer): walk on with the
      // frame we had, but give up after a moment rather than stand on nothing
      this.lostFrame += dt;
      if (this.state === 'descend' || this.lostFrame > 3) {
        this.say(`No ground under you any more: back to free flight`);
        this.exit(true);
        return false;
      }
    }
    if (this.state === 'descend') return this.updateDescend(dt);
    this.updateWalk(dt);
    return true;
  }

  private updateDescend(dt: number): boolean {
    const app = this.app;
    app.input.consume();
    app.input.look.dx = app.input.look.dy = 0;
    const d = this.descend;
    d.t = Math.min(d.plan.T, d.t + dt);
    const tau = d.t / d.plan.T;
    const c = d.plan.at(d.t);
    let n = this.camBF();
    // (the place chosen from high up, looked at again from low down, where the ground is drawn finely: within 400 m of it)
    if (this.spotChosen && !this.spotRefined && this.descendTo && d.c < 3000) {
      this.spotRefined = true;
      this.descendTo = this.landingSpot(this.descendTo, Math.min(400, Math.max(10, 0.5 * d.c))) ?? this.descendTo;
    }
    // (a mountain's top: on the height data's highest ground near the place surveyed, not on its slope a little below it, where the
    // ground above stood in front of the stars; the fix list, #11, "Everest stands a little low". Looked for twice, as the ground
    // is drawn finer: within 150 m from 3 km up, within 30 m from 300 m up)
    if (this.descendTo && ((this.summitPass === 0 && d.c < 3000) || (this.summitPass === 1 && d.c < 300))) {
      const fine = this.summitPass === 1;
      this.summitPass++;
      this.descendTo = summitNear(this.descendTo, fine ? 30 : 150, fine ? 1 : 5, this.ground);
    }
    if (this.descendTo) {
      // glide over to the place at the same pace as the height comes down
      const ang = n.angleTo(this.descendTo);
      const k = d.c > 1e-6 ? 1 - c / d.c : 1;
      if (ang > 1e-12) {
        const axis = new Vector3().crossVectors(n, this.descendTo).normalize();
        n = n.clone().applyAxisAngle(axis, ang * Math.min(1, Math.max(0, k))).normalize();
      }
    }
    // the ground under the eye comes in finer as its tiles load: followed smoothly, and exactly by the touchdown
    const gR = this.ground(n);
    d.ground += (gR - d.ground) * (1 - Math.exp(-dt / 0.2));
    const g = d.ground + (gR - d.ground) * smoothstep(0.8, 1, tau);
    const eyeR = Math.max(g + EYE_STAND + c, gR + 0.3);
    const up = n.clone().applyMatrix3(this.R).normalize();
    app.rig.upos.copy(this.centre).addVec(up, eyeR);
    // the view: pitching over from where it looked to the horizon ahead, level from about 70% of the way
    d.head.addScaledVector(n, -d.head.dot(n));
    if (d.head.lengthSq() < 1e-10) tangents(n, d.head, new Vector3());
    d.head.normalize();
    const pitch = d.pitch0 + (d.pitchEnd - d.pitch0) * smoothstep(0.04, 0.72, tau);
    app.rig.quat.copy(this.descentView(n, d.head, pitch)).multiply(new Quaternion().slerp(d.offset, 1 - smoothstep(0, 0.45, tau)));
    app.rig.speed = Math.max(0, d.c - c) / Math.max(dt, 1e-6);
    d.c = c;
    app.vr.comfort = this.settings.vignette && app.vr.active ? 0.35 : 0;
    if (tau >= 1) {
      this.beginWalk();
      // the feet come down: the knees give, a footfall, prints and a little dust (next frame, on the ground)
      this.touchdown = TOUCHDOWN_SPEED;
    }
    return true;
  }

  private updateWalk(dt: number): void {
    const app = this.app;
    const b = this.body;
    const vrOn = app.vr.active;
    const up = b.pos.clone().normalize();
    // keep the heading tangent (parallel transport as we move over the curved ground)
    this.fwd.addScaledVector(up, -this.fwd.dot(up));
    if (this.fwd.lengthSq() < 1e-8) tangents(up, this.fwd, new Vector3());
    this.fwd.normalize();
    const right = new Vector3().crossVectors(this.fwd, up).normalize();

    // look (desktop): pointer lock motion or left drag
    const consumed = app.input.consume();
    const look = app.input.look;
    const dx = look.dx + consumed.look.dx, dy = look.dy + consumed.look.dy;
    look.dx = look.dy = 0;
    if (!vrOn && (dx || dy)) {
      const k = (app.rig.fov / 50) * 0.0022;
      this.turn(-dx * k);
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - dy * k));
    }
    // a finger (or two) on the view: the sky goes with it
    const tx = consumed.touch.dx + consumed.pan.dx, ty = consumed.touch.dy + consumed.pan.dy;
    if (!vrOn && (tx || ty)) {
      const px = app.rig.pixelAngle;
      this.turn(tx * px);
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + ty * px));
    }
    right.crossVectors(this.fwd, up).normalize();

    // movement wish in body-fixed axes
    const keys = app.input.keys;
    const wish = new Vector3();
    let run = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const crouch = this.crouchToggle || keys.has('ControlLeft') || keys.has('ControlRight');
    const kf = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const kr = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    if (kf || kr) wish.addScaledVector(this.fwd, kf).addScaledVector(right, kr).normalize();
    if (vrOn && (this.vr.x || this.vr.y)) {
      // relative to where the head looks, along the ground
      const RT = this.R.clone().transpose();
      const headQ = app.renderer.camera.getWorldQuaternion(new Quaternion());
      const hf = new Vector3(0, 0, -1).applyQuaternion(headQ).applyMatrix3(RT);
      hf.addScaledVector(up, -hf.dot(up));
      if (hf.lengthSq() < 1e-6) hf.copy(this.fwd);
      hf.normalize();
      const hr = new Vector3().crossVectors(hf, up).normalize();
      const mag = Math.min(1, Math.hypot(this.vr.x, this.vr.y));
      wish.copy(hf).multiplyScalar(-this.vr.y).addScaledVector(hr, this.vr.x);
      if (wish.lengthSq() > 0) wish.setLength(mag * mag);
      run = run || this.vr.run;
    }
    // the stick (a touch screen): up walks ahead, as fast as it is pushed (all the way: a run), down steps back, and to a side
    // it turns, easing into and out of the turn (stickIntent)
    let pace: number | undefined;
    const stick = !vrOn && (this.pad.x || this.pad.y) ? stickIntent(this.pad.x, this.pad.y) : null;
    this.turnRate += ((stick?.turn ?? 0) - this.turnRate) * (1 - Math.exp(-dt / 0.12));
    if (Math.abs(this.turnRate) < 1e-4 && !stick?.turn) this.turnRate = 0;
    if (this.turnRate) {
      this.turn(this.turnRate * dt);
      right.crossVectors(this.fwd, up).normalize();
    }
    if (stick && stick.ahead) {
      wish.copy(this.fwd).multiplyScalar(stick.ahead);
      pace = stick.pace;
      run = run || stick.pace > 0;
    }
    this.vr.x = this.vr.y = 0;
    const vrRunning = this.vr.run;
    this.vr.run = false;

    // physics, in small steps
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    // holding Space keeps asking for a jump (a press shorter than a frame still counts via the buffer)
    if (keys.has('Space') && !vrOn) this.jumpBuffer = Math.max(this.jumpBuffer, dt + 1e-3);
    b.lope = this.settings.lope && !(vrOn && !vrRunning);
    // rocks near the feet are walked on and bumped into (only the ones drawn on this world)
    const rocks = app.rocks;
    b.rocks = rocks && rocks.group.visible && app.terrain.owner === this.world
      ? rocks.rocksNear(b.pos, 3 + b.vel.length() * dt * 2, 0.2) : [];
    const t = app.terrain as { isSea?: (n: Vector3) => boolean };
    b.water = t.isSea && app.terrain.owner === this.world ? (nn) => t.isSea!(nn) : null;
    // (on a mountain's top, held on its highest ground as finer ground comes in, until the walker first moves: summitNear)
    if (this.summitHold > 0) {
      if (wish.lengthSq() > 0 || this.jumpBuffer > 0 || b.swim || !b.onGround) this.summitHold = 0;
      else {
        this.summitHold -= dt;
        if ((this.summitEvery -= dt) <= 0) { this.summitEvery = 0.5; this.summitTo = summitNear(up, 30, 1, this.ground); }
        const to = this.summitTo, ang = to ? up.angleTo(to) : 0, dist = ang * b.radius;
        if (to && dist > 0.05) {
          const axis = new Vector3().crossVectors(up, to);
          if (axis.lengthSq() > 1e-24) b.placeOn(up.clone().applyAxisAngle(axis.normalize(), ang * Math.min(1, (SUMMIT_GLIDE * dt) / dist)), this.ground);
        }
      }
    }
    const n = Math.max(1, Math.ceil(dt / (1 / 90)));
    let landed = false, impact = 0, jumped = false, splashed = false;
    // (swimming: C, Ctrl or Dive held go down; Space or Up held come up)
    const dive = (keys.has('KeyC') || crouch || this.padDive > 0 ? 1 : 0) - ((keys.has('Space') && !vrOn) || this.padDive < 0 || (vrOn && this.jumpBuffer > 0) ? 1 : 0);
    if (b.swim) this.crouchToggle = false;
    for (let i = 0; i < n; i++) {
      const wantJump = this.jumpBuffer > 0 && b.onGround;
      b.step(dt / n, { wish, run, crouch, jump: wantJump, dive, pace }, this.ground);
      if (b.jumped) { jumped = true; this.jumpBuffer = 0; }
      if (b.landed) { landed = true; impact = Math.max(impact, b.impact); }
      if (b.splashed) splashed = true;
    }
    if (b.swim) this.jumpBuffer = 0;
    if (splashed) this.app.game.audio.step(0.4, airCarry(this.world));
    b.sanitize(up, this.ground);
    if (jumped && vrOn) this.app.vr.pulse(0.3, 15);
    if (landed && vrOn && impact > 0.6) this.app.vr.pulse(Math.min(0.6, impact * 0.25), 25);

    // the feet just down from the glide: a landing, as from a step down (on the ground; in the sea it was a splash)
    if (this.touchdown > 0) {
      if (!b.swim && b.onGround) { landed = true; impact = Math.max(impact, this.touchdown); if (!vrOn) this.dipVel -= TOUCHDOWN_DIP; }
      this.touchdown = 0;
    }

    // eye: crouch, the knees' give on landing (not in a headset), the head's rise and fall with the steps (optional)
    const eyeWant = b.swim ? -b.depth : crouch ? EYE_CROUCH : EYE_STAND;
    this.eye += (eyeWant - this.eye) * (1 - Math.exp(-dt * (b.swim ? 6 : 10)));
    if (landed && !vrOn) this.dipVel -= Math.min(2.5, impact * 0.3);
    // spring back (critically damped, exactly: steady at any frame rate)
    [this.dip, this.dipVel] = spring(this.dip, this.dipVel, 0, 10, dt);
    this.dip = Math.max(-0.45, Math.min(0.1, this.dip));
    const gs = b.groundSpeed;
    let bob = 0, sway = 0;
    // (floating: the swell lifts and lowers the head, a little)
    if (b.swim && b.depth < 0.2) { this.swellPhase += dt; bob = 0.05 * Math.sin(this.swellPhase * 1.3) + 0.025 * Math.sin(this.swellPhase * 2.9 + 1); }
    // a person's steps: lowest as a foot comes down, highest over it at mid-step; a little from side to side, over the foot
    // that carries the weight, once each two steps (the view stays level: no roll). It comes in as walking starts and goes as
    // it stops, and not while bounding (a lope's bounds are its own rise and fall)
    this.groundFor = b.onGround ? this.groundFor + dt : 0;
    const stepping = b.onGround && gs > 0.2 && this.groundFor > 0.4;
    this.stepW += ((stepping ? 1 : 0) - this.stepW) * (1 - Math.exp(-dt / 0.2));
    if (b.onGround && gs > 0.2) this.bobPhase += dt * cadence(gs, b.gravity);
    if (!vrOn && this.settings.bob && !b.swim && this.stepW > 1e-3) {
      bob = -Math.min(0.05, 0.025 * gs) * Math.cos(this.bobPhase * Math.PI) ** 2 * this.stepW;
      sway = 0.012 * Math.min(1, gs / 1.4) * Math.sin(this.bobPhase * Math.PI) * this.stepW;
    }
    // the head over the ground: the legs take its small rises and falls (a stone, a rut, a rock stepped onto) and the eye goes
    // over them smoothly, on a spring that takes about a third of a second (it was a twentieth: the view jolted over every
    // bump). In the air the eye goes with the body, its arc exactly, what the legs held off it at the take-off easing away;
    // it lands with the body's speed, and the spring's give is the knees'
    const pr = b.radius, vr = b.vel.dot(b.pos) / Math.max(pr, 1);
    if (b.onGround) {
      [this.visR, this.visV] = spring(this.visR, this.visV, pr, HEAD_SPRING, dt);
      if (Math.abs(pr - this.visR) > 0.5) this.visR = pr + Math.sign(this.visR - pr) * 0.5;
    } else {
      const [o, ov] = spring(this.visR - this.lastPr, this.visV - this.lastVr, 0, HEAD_SPRING * 1.5, dt);
      this.visR = pr + o;
      this.visV = vr + ov;
    }
    this.lastPr = pr;
    this.lastVr = vr;
    this.place(bob + this.dip, sway);
    this.updateMarks(dt, landed, impact, up);

    // comfort vignette while moving or turning (VR)
    if (vrOn) {
      const moving = Math.min(1, gs / 2.5) * 0.45 + (b.onGround ? 0 : Math.min(0.2, Math.abs(b.vel.dot(up)) * 0.08));
      const turning = Math.min(1, this.vr.turn) * 0.4;
      app.vr.comfort = this.settings.vignette ? Math.max(moving, turning) : 0;
    }
    this.vr.turn = 0;
    app.rig.speed = b.vel.length();

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) { this.hudTimer = 0.2; this.updateHud(); }
  }

  /** Bootprints at each step (and both feet on landing), dust from landings and running. */
  private updateMarks(dt: number, landed: boolean, impact: number, upOld: Vector3): void {
    const b = this.body;
    const up = b.pos.clone().normalize();
    const g = b.gravity;
    const prints = leavesPrints(this.world);
    const drag = airDrag(this.world);
    const vt = b.vel.clone().addScaledVector(up, -b.vel.dot(up));
    const heading = vt.lengthSq() > 0.04 ? vt.clone().normalize() : this.fwd.clone();
    const side = new Vector3().crossVectors(heading, up).normalize();
    const footAt = (sgn: number) => b.pos.clone().addScaledVector(side, 0.11 * sgn);
    const air = airCarry(this.world);
    if (landed) {
      this.app.game.audio.step(Math.min(1, 0.25 + impact / 3), air);
      if (prints) { this.marks.addPrint(footAt(1), heading, up); this.marks.addPrint(footAt(-1), heading, up); }
      const n = Math.round(Math.min(90, 10 + impact * 22 + vt.length() * 6));
      if (impact > 0.4 || vt.length() > 1.5) this.marks.kick(b.pos, up, n, Math.min(2.2, 0.35 + impact * 0.45 + vt.length() * 0.15), vt.clone().multiplyScalar(0.25));
    } else if (b.onGround) {
      const step = Math.floor(this.bobPhase);
      if (step !== this.stepIndex) {
        this.stepIndex = step;
        this.foot = -this.foot;
        if (prints) this.marks.addPrint(footAt(this.foot), heading, up);
        this.app.game.audio.step(vt.length() > 2 ? 0.55 : 0.3, air);
        if (vt.length() > 2) this.marks.kick(footAt(this.foot), up, 6, 0.5, vt.clone().multiplyScalar(0.2));
      }
    }
    void upOld;
    const camRel = this.app.rig.upos.sub(this.centre, new Vector3());
    this.marks.update(dt, g, drag, up, b.onGround ? b.radius : this.ground(up), this.R, camRel, true);
  }

  /**
   * Put the camera rig where the walker's eyes are (VR: the dolly at the feet; the headset adds its height), `eyeExtra` metres
   * higher and `side` metres to the right (the steps' rise and fall and sway; not in a headset).
   */
  private place(eyeExtra: number, side = 0): void {
    const app = this.app;
    const b = this.body;
    const up = b.pos.clone().normalize();
    const upW = up.clone().applyMatrix3(this.R).normalize();
    const fW = this.fwd.clone().applyMatrix3(this.R);
    fW.addScaledVector(upW, -fW.dot(upW)).normalize();
    const rW = new Vector3().crossVectors(fW, upW).normalize();
    const feet = up.clone().multiplyScalar(this.visR || b.radius).applyMatrix3(this.R);
    let lift: number;
    if (app.vr.active) {
      // the dolly stands on the ground; seated (or no floor-level tracking): lift to a standing eye
      // a headset that tracks the floor puts its own height on top (the dolly stands on the ground);
      // seated, or a pose with no floor height (3-DoF, or a runtime whose origin is at the eyes),
      // is lifted to a standing eye instead
      const headY = app.renderer.camera.position.y;
      lift = this.settings.height === 'seated' || headY < 0.5 ? this.eye - Math.max(0, Math.min(this.eye, headY)) : this.eye - EYE_STAND;
    } else {
      lift = this.eye + eyeExtra;
    }
    this.lift = lift;
    app.rig.upos.copy(this.centre).addVec(feet).addVec(upW, lift);
    if (side && !app.vr.active) app.rig.upos.addVec(rW, side);
    const m = new Matrix4().makeBasis(rW, upW, fW.clone().negate());
    app.rig.quat.setFromRotationMatrix(m);
    if (!app.vr.active) app.rig.quat.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), this.pitch));
    app.rig.altitude = Math.max(0.1, lift);
  }

  private updateHud(): void {
    const b = this.body;
    const g = b.gravity;
    const motion = b.swim ? (b.depth > 0.05 ? `${b.depth.toFixed(1)} m under the water` : 'floating') + ` · ${b.groundSpeed.toFixed(1)} m/s`
      : !b.onGround ? `in the air ${b.airTime.toFixed(1)} s` : b.slope > SLOPE_LIMIT ? 'too steep: sliding' : `${b.groundSpeed.toFixed(1)} m/s`;
    const doing = b.swim ? `Swimming in the sea of ${this.worldName()}` : `Walking on ${this.worldName()}`;
    this.status = `${doing} · gravity ${g.toFixed(2)} m/s² · ${motion}`;
    if (!this.hudEl) return;
    const vr = this.app.vr.active;
    // (on a touch screen no box over the view: the chip at the top says where, the pad is the controls, and the words on arriving
    // say how. The owner, 29 Nov 2026, of walking: "it's horrible"; the box was two lines of figures over the sky the whole time)
    this.hudEl.style.display = this.state === 'walk' && !vr && !this.app.photoMode && !this.app.input.touch ? 'block' : 'none';
    if (this.padEl) {
      this.padEl.hidden = !(this.state === 'walk' && !vr && !this.app.photoMode);
      // (swimming: Dive and Up; on land: Jump)
      this.padEl.querySelector<HTMLElement>('.walk-dive')!.hidden = !b.swim;
      const jump = this.padEl.querySelector<HTMLElement>('.walk-jump')!;
      if (jump.textContent !== (b.swim ? 'Up' : 'Jump')) jump.textContent = b.swim ? 'Up' : 'Jump';
      if (!b.swim) this.padDive = 0;
    }
    const how = b.swim
      ? (this.app.input.touch ? 'the stick swims (all the way: fast) · drag to look · Dive · Up · Fly to take off' : 'W A S D swim · mouse look · Shift fast · C/Ctrl dive · Space up · B fly')
      : this.app.input.touch ? 'the stick walks and turns (all the way up: run) · drag to look · Jump · Fly to take off' : 'W A S D move · mouse look · Shift run · Space jump · C/Ctrl crouch · B fly';
    this.hudEl.innerHTML = `<b>${escapeHtml(doing)}</b>, gravity ${g.toFixed(2)} m/s² (${(g / 9.80665).toFixed(2)} g) · ${motion}`
      + `<br><span style="opacity:.65">${how}</span>`;
  }

  /** For tests and the console. */
  debug() {
    const b = this.body;
    const up = b.pos.clone().normalize();
    const g = b.surface(up, this.ground);
    const eyeR = this.app.rig.upos.sub(this.centre, new Vector3()).length();
    return {
      state: this.state, world: this.world?.name ?? null, gravity: b.gravity, onGround: b.onGround, slope: (b.slope * 180) / Math.PI,
      feetH: b.radius - g, eyeH: eyeR - g, speed: b.groundSpeed, vUp: b.vel.dot(up), airTime: b.airTime, apex: b.apex,
      finite: Number.isFinite(eyeR) && Number.isFinite(b.pos.x), rocks: b.rocks.length, onRock: b.surface(up, this.ground) > this.ground(up) + 0.02, blocked: b.blocked,
      // the view stays upright: its right axis is horizontal (no roll)
      roll: new Vector3(1, 0, 0).applyQuaternion(this.app.rig.quat).dot(up.clone().applyMatrix3(this.R).normalize()),
      pos: b.pos.toArray(), swim: b.swim, depth: b.depth,
    };
  }
}


function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

// ------------------------------------------------------------------ bootprints and dust
const MARK_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
${PROJECT_PARS}
attribute float aA;
uniform float uBillboard;
varying vec2 vUv;
varying float vA;
void main() {
  vUv = uv;
  vA = aA;
  vec4 mv;
  if (uBillboard > 0.5) {
    // camera-facing quad of the instance's size
    mat4 im = instanceMatrix;
    float s = length(im[0].xyz);
    mv = viewMatrix * modelMatrix * vec4(im[3].xyz, 1.0);
    mv.xy += position.xy * s;
  } else {
    mv = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
  }
  gl_Position = projectView(mv);
  #include <logdepthbuf_vertex>
${FIX_LOGDEPTH}
}`;

/** Bootprint: darkens the ground below it (dst x factor), tread stripes inside a sole outline. */
const PRINT_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec2 vUv;
varying float vA;
void main() {
  #include <logdepthbuf_fragment>
  vec2 p = vUv * 2.0 - 1.0;               // x across, y along the foot (toe at +1)
  float w = mix(0.62, 0.95, smoothstep(-0.9, 0.3, p.y));   // narrower heel
  float waist = 1.0 - 0.18 * exp(-pow((p.y + 0.15) * 4.0, 2.0));
  float e = length(vec2(p.x / (w * waist), p.y));
  float m = 1.0 - smoothstep(0.86, 1.0, e);
  float rim = smoothstep(0.78, 0.92, e) * (1.0 - smoothstep(0.92, 1.0, e));
  float tread = step(0.5, fract(p.y * 7.0 + 0.25));
  float f = 1.0 - m * vA * (0.42 + 0.16 * tread) + rim * vA * 0.16;
  gl_FragColor = vec4(vec3(f), 1.0);
}`;

/** Dust grain: brightens what is behind it (dst x (1 + a)), sunlit regolith over the ground. */
const DUST_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec2 vUv;
varying float vA;
void main() {
  #include <logdepthbuf_fragment>
  float r = length(vUv * 2.0 - 1.0);
  float a = vA * (1.0 - smoothstep(0.3, 1.0, r));
  if (a < 0.003) discard;
  gl_FragColor = vec4(vec3(a * 0.9), 1.0);
}`;

const MAX_PRINTS = 500;
const MAX_DUST = 600;

interface Grain { p: Vector3; v: Vector3; life: number; settled: number; size: number }

/**
 * Bootprints in the regolith behind the walker and dust kicked up by landings and running.
 * Body-fixed positions (they stay on the turning world), drawn camera-relative each frame.
 * Dust flies ballistically (no air on the Moon; a little drag where there is air).
 */
export class GroundMarks {
  readonly group = new Group();
  private prints: InstancedMesh;
  private dust: InstancedMesh;
  private printPos: { p: Vector3; f: Vector3; up: Vector3; a: number }[] = [];
  private grains: Grain[] = [];
  private printA: InstancedBufferAttribute;
  private dustA: InstancedBufferAttribute;
  private next = 0;
  owner: object | null = null;

  constructor() {
    this.group.name = 'walk-marks';
    this.group.matrixAutoUpdate = false;
    const common = { vertexShader: MARK_VERT, transparent: true, depthWrite: false, depthTest: true, blending: CustomBlending };
    const pg = new PlaneGeometry(0.16, 0.34);
    this.printA = new InstancedBufferAttribute(new Float32Array(MAX_PRINTS), 1);
    pg.setAttribute('aA', this.printA);
    this.prints = new InstancedMesh(pg, new ShaderMaterial({
      name: 'bootprints', fragmentShader: PRINT_FRAG, ...common, blendSrc: DstColorFactor, blendDst: ZeroFactor,
      uniforms: { uBillboard: { value: 0 }, uPullIn: GLOBALS.uPullIn, uDepthK: GLOBALS.uDepthK },
    }), MAX_PRINTS);
    const dg = new PlaneGeometry(1, 1);
    this.dustA = new InstancedBufferAttribute(new Float32Array(MAX_DUST), 1);
    dg.setAttribute('aA', this.dustA);
    this.dust = new InstancedMesh(dg, new ShaderMaterial({
      name: 'walk-dust', fragmentShader: DUST_FRAG, ...common, blendSrc: DstColorFactor, blendDst: OneFactor,
      uniforms: { uBillboard: { value: 1 }, uPullIn: GLOBALS.uPullIn, uDepthK: GLOBALS.uDepthK },
    }), MAX_DUST);
    for (const m of [this.prints, this.dust]) {
      m.frustumCulled = false;
      m.count = 0;
      m.matrixAutoUpdate = false;
      this.group.add(m);
    }
    this.prints.renderOrder = 19.93; // after the terrain and rocks, before the terrain haze
    this.dust.renderOrder = 19.94;
    this.prints.name = 'bootprints';
    this.dust.name = 'walk-dust';
  }

  /** Forget everything (another world). */
  clear(owner: object | null): void {
    this.owner = owner;
    this.printPos = [];
    this.grains = [];
    this.next = 0;
  }

  get printCount(): number { return this.printPos.length; }
  get dustCount(): number { return this.grains.length; }

  /** A print at body-fixed feet position `p` (on the ground), heading `f`, local vertical `up`. */
  addPrint(p: Vector3, f: Vector3, up: Vector3): void {
    const e = { p: p.clone().addScaledVector(up, 0.03), f: f.clone(), up: up.clone(), a: 1 };
    if (this.printPos.length < MAX_PRINTS) this.printPos.push(e);
    else { this.printPos[this.next] = e; this.next = (this.next + 1) % MAX_PRINTS; }
  }

  /** Kick up `n` grains at body-fixed `p` with up to `speed` m/s, biased along `dir` (tangent, may be zero). */
  kick(p: Vector3, up: Vector3, n: number, speed: number, dir: Vector3, rnd: () => number = Math.random): void {
    tangents(up, _t1, _t2);
    for (let i = 0; i < n && this.grains.length < MAX_DUST; i++) {
      const a = rnd() * Math.PI * 2;
      const s = speed * (0.25 + 0.75 * rnd());
      const v = _t1.clone().multiplyScalar(Math.cos(a) * s).addScaledVector(_t2, Math.sin(a) * s)
        .addScaledVector(up, speed * (0.3 + 0.9 * rnd())).addScaledVector(dir, 0.6);
      const q = p.clone().addScaledVector(_t1, (rnd() - 0.5) * 0.3).addScaledVector(_t2, (rnd() - 0.5) * 0.3).addScaledVector(up, 0.03);
      this.grains.push({ p: q, v, life: 0, settled: 0, size: 0.012 + 0.03 * rnd() });
    }
  }

  /**
   * Advance the dust (gravity `g` towards the centre, drag `drag` 1/s; `groundR` the ground
   * radius near the walker, `feet` its body-fixed feet) and place everything relative to the
   * camera: `camRel` = camera - world centre (world axes), `R` body-fixed -> world.
   */
  update(dt: number, g: number, drag: number, feetUp: Vector3, groundR: number, R: Matrix3, camRel: Vector3, visible: boolean): void {
    this.group.visible = visible;
    if (!visible) return;
    const m = new Matrix4(), q = new Quaternion(), s = new Vector3(), pos = new Vector3();
    // dust
    let k = 0;
    const keep: Grain[] = [];
    for (const gr of this.grains) {
      gr.life += dt;
      if (gr.settled > 0) gr.settled += dt;
      else {
        const up = _up.copy(gr.p).normalize();
        gr.v.addScaledVector(up, -g * dt).multiplyScalar(Math.exp(-drag * dt));
        gr.p.addScaledVector(gr.v, dt);
        // the ground near the walker is close to the plane through its feet
        if (gr.p.dot(feetUp) < groundR) { gr.p.addScaledVector(feetUp, groundR - gr.p.dot(feetUp)); gr.settled = 1e-6; }
      }
      const alpha = gr.settled > 0 ? Math.max(0, 0.5 * (1 - gr.settled / 0.6)) : Math.min(0.5, gr.life * 6) * (drag > 0 ? Math.exp(-gr.life * 0.3) : 1);
      if (alpha <= 0.002 || gr.life > 12) continue;
      keep.push(gr);
      if (k >= MAX_DUST) continue;
      pos.copy(gr.p).applyMatrix3(R).sub(camRel);
      s.setScalar(gr.size);
      m.compose(pos, q.identity(), s);
      this.dust.setMatrixAt(k, m);
      this.dustA.setX(k, alpha);
      k++;
    }
    this.grains = keep;
    this.dust.count = k;
    this.dust.instanceMatrix.needsUpdate = true;
    this.dustA.needsUpdate = true;
    // prints (only the ones near the camera are worth drawing)
    let j = 0;
    const basis = new Matrix4();
    const right = new Vector3();
    for (const pr of this.printPos) {
      pos.copy(pr.p).applyMatrix3(R).sub(camRel);
      if (pos.lengthSq() > 250 * 250) continue;
      const upW = pr.up.clone().applyMatrix3(R).normalize();
      const fW = pr.f.clone().applyMatrix3(R).normalize();
      right.crossVectors(fW, upW).normalize();
      basis.makeBasis(right, fW, upW).setPosition(pos);
      this.prints.setMatrixAt(j, basis);
      this.printA.setX(j, pr.a);
      j++;
    }
    this.prints.count = j;
    this.prints.instanceMatrix.needsUpdate = true;
    this.printA.needsUpdate = true;
  }
}

/** A world's gravity in plain words, from its pull at the surface (m/s²): "a sixth of the Earth's gravity", "the Earth's gravity", "2.5 times the Earth's". */
export function gravityWords(g: number): string {
  const k = g / 9.80665;
  if (k > 0.93 && k < 1.07) return "the Earth's gravity";
  if (k >= 1.07) return `${k.toFixed(1)} times the Earth's gravity`;
  const parts: [number, string][] = [[1 / 2, 'half'], [1 / 3, 'a third'], [1 / 4, 'a quarter'], [1 / 5, 'a fifth'], [1 / 6, 'a sixth'], [1 / 8, 'an eighth'], [1 / 10, 'a tenth'], [1 / 20, 'a twentieth'], [1 / 50, 'a fiftieth'], [1 / 100, 'a hundredth']];
  for (const [f, w] of parts) if (Math.abs(k / f - 1) < 0.12) return `${w} of the Earth's gravity`;
  return k >= 0.1 ? `${Math.round(k * 100)} % of the Earth's gravity` : `${(k * 100).toPrecision(2)} % of the Earth's gravity`;
}
