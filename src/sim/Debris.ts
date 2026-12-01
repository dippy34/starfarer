import { Vector3 } from 'three';
import { timeToRadius } from './Kepler';

/**
 * Debris: the small pieces of a collision, or of a world torn apart by tides, each on a Kepler orbit
 * of its own about one body (the remnant, a planet, the star). A cloud is a record of a few numbers
 * (`DebrisRecord`): the pieces follow from them alone, the same on every device and at every replay,
 * so a link or a save keeps a cloud as those numbers. The GPU puts each piece where its orbit has it
 * at any moment (render/Debris.ts solves Kepler's equation per piece); `piecePosition` is the same
 * arithmetic here, for the checks.
 *
 * What a piece does not do (said in what live physics leaves out): pull anything, feel anything but
 * the body it goes round, or hit one another. A piece whose orbit comes down to its body's surface
 * lands there (`land`) and is no longer drawn; its mass was never taken from the body (an impact's
 * outcome, Leinhardt & Stewart's largest remnant, is what is left once what falls back has fallen).
 *
 * Kinds:
 * - `splash`: thrown up from the place struck, slower than escape, falling back within an orbit (only seen);
 * - `disk`: put into orbit by an oblique impact (a disk round the remnant, as the Moon's was made from: the
 *   pieces start near the place struck and spread into a ring as the inner ones go round faster);
 * - `stream`: faster than escape, about the star: a stream along the remnant's orbit;
 * - `tidal`: a world come within another's Roche limit, torn apart: its pieces on orbits about that body,
 *   spreading along the orbit into a ring.
 */

export type DebrisKind = 'splash' | 'disk' | 'stream' | 'tidal';
export const DEBRIS_KINDS: readonly DebrisKind[] = ['splash', 'disk', 'stream', 'tidal'];

export type Triple = [number, number, number];

/** A cloud of debris: everything its pieces are made from. */
export interface DebrisRecord {
  /** a number of its own */
  id: number;
  kind: DebrisKind;
  /** the body (by number) the pieces go round */
  center: number;
  /** when it was made (TDB Julian): the pieces' orbits are from this moment */
  jd: number;
  /** the seed of its pieces */
  seed: number;
  /** all of it (kg): what is told of it (what pulls is in the simulation) */
  mass: number;
  /** G × the center's mass (m³/s²) and the center's radius (m) at `jd` */
  gm: number;
  radius: number;
  /** where the pieces start, relative to the center (m), and the velocity they start with besides their own (m/s) */
  pos: Triple;
  vel: Triple;
  /** the outward normal at the place struck, and the way the projectile went along the surface (unit vectors; the torn world's: its way round) */
  up: Triple;
  along: Triple;
  /** the speed the pieces are thrown with is reckoned from (m/s): the remnant's escape velocity; a torn world's own */
  speed: number;
  /** the size the pieces start within (m): the remnant's radius; a torn world's */
  size: number;
  /** how many pieces are drawn */
  count: number;
  /** 1: molten at first (an impact); 0: cold (tides) */
  hot: number;
}

/** The pieces of a cloud as the GPU takes them (and `piecePosition` here). */
export interface DebrisPieces {
  n: number;
  /** per piece, 3 each: the unit vector to periapsis (P), and the one 90° on, the way it goes (Q) */
  P: Float32Array;
  Q: Float32Array;
  /** per piece, 4 each: a (m; negative: an open orbit), e, the mean anomaly at the record's moment (rad), the mean motion (rad/s) */
  orbit: Float32Array;
  /** per piece, 4 each: when it lands (s after the record's moment; -1: never), its size (m), a number in [0, 1) of its own, its heat at first (0-1) */
  extra: Float32Array;
  /** the same orbits to the last bit (the checks; the GPU has 32-bit floats) */
  exact: Float64Array;
}

/** the most pieces a cloud may have (and a link may hold) */
export const DEBRIS_PIECES_MOST = 6000;

/** A generator of numbers in [0, 1) from a seed (mulberry32): the same everywhere. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const v3 = (t: Triple) => new Vector3(t[0], t[1], t[2]);

/** Two unit vectors at right angles to `n` (and to each other). */
function across(n: Vector3): [Vector3, Vector3] {
  const t = Math.abs(n.x) < 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
  const a = t.cross(n).normalize();
  return [a, new Vector3().crossVectors(n, a).normalize()];
}

/** the clouds' pieces worked out lately, by what they are made from (the drawing and live physics both ask for the same ones) */
const made = new Map<string, DebrisPieces>();
const MADE_KEPT = 16;

/** The pieces of `rec` (worked out once for the same numbers: kept for the last few clouds asked for). */
export function debrisPieces(rec: DebrisRecord): DebrisPieces {
  const { id: _, ...numbers } = rec;
  const key = JSON.stringify(numbers);
  const kept = made.get(key);
  if (kept) {
    made.delete(key);
    made.set(key, kept);
    return kept;
  }
  const out = piecesOf(rec);
  made.set(key, out);
  if (made.size > MADE_KEPT) made.delete(made.keys().next().value!);
  return out;
}

/** The pieces kept are let go (the checks: what is worked out again is the same, to the last bit). */
export function forgetPieces(): void {
  made.clear();
}

function piecesOf(rec: DebrisRecord): DebrisPieces {
  const n = Math.max(0, Math.min(DEBRIS_PIECES_MOST, Math.floor(rec.count)));
  const out: DebrisPieces = {
    n, P: new Float32Array(3 * n), Q: new Float32Array(3 * n), orbit: new Float32Array(4 * n), extra: new Float32Array(4 * n), exact: new Float64Array(10 * n),
  };
  const rnd = seeded(rec.seed);
  const up = v3(rec.up).normalize(), along = v3(rec.along);
  // (along, at right angles to up; any if it was not)
  along.addScaledVector(up, -along.dot(up));
  if (along.lengthSq() < 1e-12) along.copy(across(up)[0]);
  along.normalize();
  const side = new Vector3().crossVectors(up, along);
  const at = v3(rec.pos), base = v3(rec.vel);
  const r = new Vector3(), v = new Vector3(), d = new Vector3();
  for (let k = 0; k < n; k++) {
    const u1 = rnd(), u2 = rnd(), u3 = rnd(), u4 = rnd(), u5 = rnd();
    switch (rec.kind) {
      case 'splash': {
        // from a patch round the place struck, upward in a cone leaning the way the projectile went, slower than escape
        const spread = 0.12 * rec.size * Math.sqrt(u1), phi = 2 * Math.PI * u2;
        r.copy(at).addScaledVector(along, spread * Math.cos(phi)).addScaledVector(side, spread * Math.sin(phi));
        r.setLength(rec.radius * 1.002);
        const tilt = (10 + 50 * u3) * (Math.PI / 180), turn = 2 * Math.PI * u4;
        d.copy(up).multiplyScalar(Math.cos(tilt)).addScaledVector(along, Math.sin(tilt) * (0.6 + 0.4 * Math.cos(turn))).addScaledVector(side, Math.sin(tilt) * 0.5 * Math.sin(turn)).normalize();
        v.copy(base).addScaledVector(d, rec.speed * (0.22 + 0.72 * Math.pow(u5, 0.8)));
        break;
      }
      case 'disk': {
        // on an orbit close to the place struck: from just over the surface out past the Roche limit, nearly circular, in the
        // plane of the hit, the way the projectile went; each starts at its periapsis, at most 40 degrees either side of the
        // place struck, never lower than just over the surface
        const a = rec.radius * (1.25 + 2.5 * Math.pow(u1, 1.6));
        const e = Math.min(0.15, Math.max(0, 1 - (1.05 * rec.radius) / a)) * u5;
        const lon = (u2 - 0.5) * (80 * Math.PI) / 180, tiltUp = (u3 - 0.5) * 0.12;
        d.copy(at).normalize().multiplyScalar(Math.cos(lon)).addScaledVector(along, Math.sin(lon)).normalize();
        r.copy(d).multiplyScalar(a * (1 - e));
        const way = new Vector3().crossVectors(side, d).normalize();
        if (way.dot(along) < 0) way.negate();
        way.addScaledVector(side, tiltUp).normalize();
        // (the periapsis speed of that ellipse; u4 is not needed)
        void u4;
        v.copy(base).addScaledVector(way, Math.sqrt((rec.gm * (1 + e)) / (a * (1 - e))));
        break;
      }
      case 'stream': {
        // faster than escape, the way the projectile went and outward: what is left of their speed once clear of the remnant, from a little way off
        const tilt = (u1 * 50) * (Math.PI / 180), turn = 2 * Math.PI * u2;
        d.copy(along).multiplyScalar(Math.cos(tilt)).addScaledVector(up, Math.sin(tilt) * (0.7 + 0.3 * Math.cos(turn))).addScaledVector(side, Math.sin(tilt) * 0.5 * Math.sin(turn)).normalize();
        // (up to 1.45 times escape: what is left of that once clear of an Earth is short of the Sun's escape, along its orbit or not)
        const fast = rec.speed * (1.02 + 0.43 * u3);
        const left = Math.sqrt(Math.max(0, fast * fast - rec.speed * rec.speed));
        r.copy(at).addScaledVector(d, rec.size * (3 + 4 * u4));
        v.copy(base).addScaledVector(d, left);
        break;
      }
      case 'tidal': {
        // from within the torn world, drawn out along the line to the center, each a little faster or slower along its way round
        const rr = rec.size * Math.cbrt(u1), th = Math.acos(2 * u2 - 1), ph = 2 * Math.PI * u3;
        const out = at.clone().normalize();
        const [ax, ay] = across(out);
        r.copy(at).addScaledVector(out, 1.5 * rr * Math.cos(th)).addScaledVector(ax, rr * Math.sin(th) * Math.cos(ph)).addScaledVector(ay, rr * Math.sin(th) * Math.sin(ph));
        // (never under the surface of what it goes round)
        if (r.length() < 1.02 * rec.radius) r.setLength(1.02 * rec.radius);
        v.copy(base).addScaledVector(along, rec.speed * 0.6 * (u4 - 0.5)).addScaledVector(out, rec.speed * 0.2 * (u5 - 0.5));
        break;
      }
    }
    piece(out, k, r, v, rec.gm, rec.kind === 'stream' ? 0 : rec.radius);
    const x = out.extra;
    // (sizes: most pieces small, a few large)
    x[4 * k + 1] = 500 * (1 + 40 * Math.pow(rnd(), 4));
    x[4 * k + 2] = rnd();
    x[4 * k + 3] = rec.hot * (0.7 + 0.3 * rnd());
  }
  return out;
}

/**
 * The orbit of a body at (r, v) about `mu` (m³/s²), as the GPU takes it: P, Q (unit vectors to periapsis and 90° on), a (m;
 * negative for an open orbit), e, the mean anomaly now (rad) and the mean motion (rad/s), and when it comes down to `land` (m;
 * 0: never looked for) in seconds from now, or -1.
 */
export function orbitOf(r: Vector3, v: Vector3, mu: number, land = 0): { exact: number[]; land: number } {
  const rl = r.length(), v2 = v.lengthSq();
  const h = new Vector3().crossVectors(r, v);
  const ev = new Vector3().crossVectors(v, h).divideScalar(mu).addScaledVector(r, -1 / rl);
  let e = ev.length();
  const a = 1 / (2 / rl - v2 / mu);
  const hn = h.clone().normalize();
  // (a circle has no periapsis: it is taken where the body is)
  const P = e > 1e-9 ? ev.clone().divideScalar(e) : r.clone().divideScalar(rl);
  if (e <= 1e-9) e = 0;
  const Q = new Vector3().crossVectors(hn, P).normalize();
  const nu = Math.atan2(r.dot(Q), r.dot(P));
  let M0: number, n: number;
  if (e < 1) {
    const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2), Math.sqrt(1 + e) * Math.cos(nu / 2));
    M0 = E - e * Math.sin(E);
    n = Math.sqrt(mu / (a * a * a));
  } else {
    const F = 2 * Math.atanh(Math.sqrt((e - 1) / (e + 1)) * Math.tan(nu / 2));
    M0 = e * Math.sinh(F) - F;
    n = Math.sqrt(mu / -(a * a * a));
  }
  const t = land > 0 ? timeToRadius(r.clone(), v.clone(), mu, land) : NaN;
  return { exact: [P.x, P.y, P.z, Q.x, Q.y, Q.z, a, e, M0, n], land: Number.isFinite(t) ? t : -1 };
}

/** A piece at (r, v) about `mu`, into `out` at `k`; when it comes down to `land` (m: 0 never). */
function piece(out: DebrisPieces, k: number, r: Vector3, v: Vector3, mu: number, land: number): void {
  const o = orbitOf(r, v, mu, land), x = o.exact;
  out.P.set([x[0], x[1], x[2]], 3 * k);
  out.Q.set([x[3], x[4], x[5]], 3 * k);
  out.orbit.set([x[6], x[7], x[8], x[9]], 4 * k);
  out.extra[4 * k] = o.land;
  out.exact.set(x, 10 * k);
}

/**
 * Where a body on `orbit` (orbitOf's `exact`, from index `o`) is `t` seconds on, relative to what it goes round (m), into `into`:
 * Kepler's equation solved as the GPU solves it (Newton's method, a fixed number of steps), here in doubles.
 */
export function positionAt(x: ArrayLike<number>, o: number, t: number, into: Vector3 = new Vector3()): Vector3 {
  const a = x[o + 6], e = x[o + 7], M0 = x[o + 8], n = x[o + 9];
  let X: number, Y: number;
  if (e < 1) {
    let M = M0 + n * t;
    M = M - 2 * Math.PI * Math.floor((M + Math.PI) / (2 * Math.PI));
    let E = e < 0.8 ? M : Math.PI * Math.sign(M || 1);
    for (let i = 0; i < 12; i++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    X = a * (Math.cos(E) - e);
    Y = a * Math.sqrt(1 - e * e) * Math.sin(E);
  } else {
    const M = M0 + n * t, A = -a;
    // (a start to the right of the root, from which Newton's method comes down to it steadily, near a parabola too: asinh(M/e)
    // there threw the first step far off)
    let F = Math.sign(M) * Math.log((2 * Math.abs(M)) / e + 1.8);
    for (let i = 0; i < 12; i++) F -= (e * Math.sinh(F) - F - M) / (e * Math.cosh(F) - 1);
    X = A * (e - Math.cosh(F));
    Y = A * Math.sqrt(e * e - 1) * Math.sinh(F);
  }
  return into.set(X * x[o] + Y * x[o + 3], X * x[o + 1] + Y * x[o + 4], X * x[o + 2] + Y * x[o + 5]);
}

/** Where piece `k` of `p` is `t` seconds after its record's moment, relative to the record's center (m); NaN once it has landed. */
export function piecePosition(p: DebrisPieces, k: number, t: number, into: Vector3 = new Vector3()): Vector3 {
  const land = p.extra[4 * k];
  if (land >= 0 && t >= land) return into.set(NaN, NaN, NaN);
  return positionAt(p.exact, 10 * k, t, into);
}
