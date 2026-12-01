import { Matrix3, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  EYE_STAND, FLOAT_EYE, G_NEWTON, GroundMarks, MAX_DIVE, STEP_UP, STICK_DEAD, STICK_TURN, SWIM_SPEED, TOUCHDOWN_SPEED, airDrag, JUMP_SPEED, SLOPE_LIMIT, WALK_SPEED, WalkBody,
  cadence, cannotWalkReason, descentPlan, descentSeconds, escapeSpeed, gravityAt, gravityWords, jumpSpeed, runSpeed, spring, stickIntent,
  summitNear, type GroundFn, type WalkIntent,
} from '../src/app/Walk';

const MOON = { gm: 4.9028e12, r: 1737.4e3 };
const MARS = { gm: 4.282837e13, r: 3389.5e3 };
const EARTH = { gm: 3.986004418e14, r: 6371.0e3 };
const MIMAS = { gm: 2.503e9, r: 198.2e3 };

const sphere = (R: number): GroundFn => () => R;

function intent(over: Partial<WalkIntent> = {}): WalkIntent {
  return { wish: new Vector3(), run: false, crouch: false, jump: false, ...over };
}

function walker(w: { gm: number; r: number }, ground: GroundFn = sphere(w.r)): WalkBody {
  const b = new WalkBody();
  b.gm = w.gm;
  b.placeOn(new Vector3(0, 0, 1), ground);
  return b;
}

/** Jump straight up and return the flight time and apex. */
function jump(w: { gm: number; r: number }, dt = 1 / 90): { t: number; apex: number; steps: number } {
  const ground = sphere(w.r);
  const b = walker(w, ground);
  b.step(dt, intent({ jump: true }), ground);
  let t = dt, steps = 1;
  while (!b.onGround && steps < 1e6) { b.step(dt, intent(), ground); t += dt; steps++; }
  return { t, apex: b.apex, steps };
}

describe('gravity', () => {
  it('matches the surface gravity of the Moon, Mars and Earth', () => {
    expect(gravityAt(MOON.gm, MOON.r)).toBeCloseTo(1.62, 2);
    expect(gravityAt(MARS.gm, MARS.r)).toBeCloseTo(3.73, 1);
    expect(gravityAt(EARTH.gm, EARTH.r)).toBeCloseTo(9.82, 1);
  });
  it('follows GM/r² for a generated planet from its mass', () => {
    const m = 2 * 5.972e24, r = 1.3 * 6371e3;
    expect(gravityAt(G_NEWTON * m, r)).toBeCloseTo((9.82 * 2) / 1.69, 1);
  });
});

describe('jumps', () => {
  it('a 2.5 m/s jump on the Moon rises ~1.9 m and lasts ~3 s', () => {
    const { t, apex } = jump(MOON);
    expect(apex).toBeGreaterThan(1.85);
    expect(apex).toBeLessThan(1.98);
    expect(t).toBeGreaterThan(3.0);
    expect(t).toBeLessThan(3.15);
  });
  it('is a true ballistic arc (apex = v²/2g, time = 2v/g) on Mars and Earth', () => {
    for (const w of [MARS, EARTH]) {
      const g = gravityAt(w.gm, w.r);
      const { t, apex } = jump(w);
      expect(apex).toBeCloseTo((JUMP_SPEED * JUMP_SPEED) / (2 * g), 2);
      expect(Math.abs(t - (2 * JUMP_SPEED) / g)).toBeLessThan(0.025);
    }
  });
  it('never launches anyone into orbit, even on a small moon', () => {
    const g = gravityAt(MIMAS.gm, MIMAS.r);
    expect(jumpSpeed(g)).toBeLessThan(0.05 * escapeSpeed(MIMAS.gm, MIMAS.r));
    const { apex } = jump(MIMAS, 1 / 30);
    expect(apex).toBeLessThan(26);
  });
  it('is independent of the frame rate', () => {
    const a = jump(MOON, 1 / 120), b = jump(MOON, 1 / 30);
    expect(Math.abs(a.apex - b.apex)).toBeLessThan(0.02);
    expect(Math.abs(a.t - b.t)).toBeLessThan(1 / 30 + 1e-9);
  });
});

describe('walking', () => {
  it('reaches walking and running speed and stays on the ground', () => {
    const ground = sphere(EARTH.r);
    const b = walker(EARTH, ground);
    b.lope = false;
    const wish = new Vector3(1, 0, 0);
    for (let i = 0; i < 180; i++) b.step(1 / 60, intent({ wish }), ground);
    expect(b.groundSpeed).toBeCloseTo(WALK_SPEED, 3);
    expect(b.onGround).toBe(true);
    expect(Math.abs(b.height(ground))).toBeLessThan(1e-6);
    for (let i = 0; i < 180; i++) b.step(1 / 60, intent({ wish, run: true }), ground);
    expect(b.groundSpeed).toBeCloseTo(runSpeed(9.82), 1);
    expect(b.groundSpeed).toBeGreaterThan(3);
    expect(b.groundSpeed).toBeLessThanOrEqual(4);
  });
  it('accelerates more slowly in low gravity (less traction)', () => {
    const speedAfter = (w: { gm: number; r: number }) => {
      const ground = sphere(w.r);
      const b = walker(w, ground);
      for (let i = 0; i < 15; i++) b.step(1 / 60, intent({ wish: new Vector3(1, 0, 0) }), ground);
      return b.groundSpeed;
    };
    expect(speedAfter(MOON)).toBeLessThan(speedAfter(EARTH));
  });
  it('running on the Moon becomes a bounding lope', () => {
    const ground = sphere(MOON.r);
    const b = walker(MOON, ground);
    let air = 0, hops = 0;
    for (let i = 0; i < 60 * 10; i++) {
      const was = b.onGround;
      b.step(1 / 60, intent({ wish: new Vector3(0, 1, 0), run: true }), ground);
      if (!b.onGround) air += 1 / 60;
      if (was && !b.onGround) hops++;
    }
    expect(hops).toBeGreaterThan(4);
    expect(air).toBeGreaterThan(4);
    expect(b.groundSpeed).toBeGreaterThan(2.5);
  });
  it('follows rolling ground without leaving it at walking speed', () => {
    const R = MOON.r;
    // gentle hills: 3 m high, 60 m apart
    const hills: GroundFn = (n) => R + 3 * Math.sin((Math.atan2(n.y, n.x) * R) / 60 * 2 * Math.PI);
    const b = new WalkBody();
    b.gm = MOON.gm;
    b.placeOn(new Vector3(1, 0, 0), hills);
    const wish = new Vector3(0, 1, 0);
    let maxH = 0;
    for (let i = 0; i < 60 * 30; i++) {
      b.step(1 / 60, intent({ wish: wish.copy(b.pos).normalize().cross(new Vector3(0, 0, 1)).negate() }), hills);
      maxH = Math.max(maxH, Math.abs(b.height(hills)));
      expect(Number.isFinite(b.pos.x)).toBe(true);
    }
    expect(maxH).toBeLessThan(0.05);
    expect(b.groundSpeed).toBeGreaterThan(1);
  });
});

describe('slopes', () => {
  /** a plane tilted by `deg` along x near the point (R, 0, 0): ground radius rises with y */
  const tilted = (R: number, deg: number): GroundFn => (n) => R + Math.tan((deg * Math.PI) / 180) * (Math.atan2(n.y, n.x) * R);
  it('walks up a 25° slope', () => {
    const g = tilted(EARTH.r, 25);
    const b = new WalkBody();
    b.gm = EARTH.gm;
    b.placeOn(new Vector3(1, 0, 0), g);
    const r0 = b.radius;
    for (let i = 0; i < 300; i++) b.step(1 / 60, intent({ wish: new Vector3(0, 1, 0) }), g);
    expect((b.slope * 180) / Math.PI).toBeCloseTo(25, 0);
    expect(b.radius - r0).toBeGreaterThan(2);
  });
  it('slides down ground steeper than the limit and cannot climb it', () => {
    const g = tilted(EARTH.r, 45);
    const b = new WalkBody();
    b.gm = EARTH.gm;
    b.placeOn(new Vector3(1, 0, 0), g);
    const r0 = b.radius;
    for (let i = 0; i < 120; i++) b.step(1 / 60, intent({ wish: new Vector3(0, 1, 0) }), g);
    expect(b.slope).toBeGreaterThan(SLOPE_LIMIT);
    expect(b.radius).toBeLessThan(r0 - 1);
  });
});

describe('robustness', () => {
  it('lands on ground that rises under it and absorbs the impact', () => {
    let R = MOON.r;
    const ground: GroundFn = () => R;
    const b = walker(MOON, ground);
    b.step(1 / 60, intent({ jump: true }), ground);
    for (let i = 0; i < 30; i++) b.step(1 / 60, intent(), ground);
    R += 5; // a terrain rebuild puts the ground above the feet
    b.step(1 / 60, intent(), ground);
    expect(b.onGround).toBe(true);
    expect(Math.abs(b.height(ground))).toBeLessThan(1e-6);
  });
  it('recovers from bad numbers', () => {
    const ground = sphere(MOON.r);
    const b = walker(MOON, ground);
    b.vel.set(NaN, 0, 0);
    expect(b.sanitize(new Vector3(0, 0, 1), ground)).toBe(false);
    expect(b.height(ground)).toBeCloseTo(0, 6);
  });
  it('eye height constant is a standing adult', () => {
    expect(EYE_STAND).toBeCloseTo(1.7, 5);
  });
  it('explains why gas giants and stars cannot be walked on', () => {
    expect(cannotWalkReason(null)).toMatch(/Nothing to stand on/);
  });
});

describe('bootprints and dust', () => {
  it('dust kicked up on the Moon flies ballistically and settles', () => {
    const marks = new GroundMarks();
    const R = MOON.r, g = gravityAt(MOON.gm, R);
    const up = new Vector3(0, 0, 1);
    const feet = up.clone().multiplyScalar(R);
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    marks.kick(feet, up, 40, 1.5, new Vector3(), rnd);
    expect(marks.dustCount).toBe(40);
    const cam = feet.clone().addScaledVector(up, 1.7);
    let t = 0;
    // a grain thrown up at <= 1.5 * 1.2 m/s is back on the ground within 2 * 1.8 / 1.62 s
    while (t < 2.4) { marks.update(1 / 60, g, airDrag(null), up, R, new Matrix3(), cam, true); t += 1 / 60; }
    expect(marks.dustCount).toBeGreaterThan(0); // settled grains fade for a moment
    for (let i = 0; i < 60; i++) marks.update(1 / 60, g, 0, up, R, new Matrix3(), cam, true);
    expect(marks.dustCount).toBe(0);
  });
  it('keeps a bounded number of prints', () => {
    const marks = new GroundMarks();
    const up = new Vector3(0, 0, 1);
    for (let i = 0; i < 2000; i++) marks.addPrint(new Vector3(i * 0.7, 0, MOON.r), new Vector3(1, 0, 0), up);
    expect(marks.printCount).toBe(500);
  });
});

describe('rocks', () => {
  const R = MOON.r;
  const flat = sphere(R);
  /** a rock whose sphere has radius `r`, centred `ahead` metres along +y from the walker and `h` above the ground */
  const rock = (ahead: number, r: number, h: number) => ({ centre: new Vector3(0, ahead, R + h), radius: r });
  function walkInto(rocks: { centre: Vector3; radius: number }[], wish: Vector3, seconds: number, gm = MOON.gm) {
    const b = new WalkBody();
    b.gm = gm;
    b.lope = false;
    b.rocks = rocks;
    b.placeOn(new Vector3(0, 0, 1), flat);
    let maxRise = 0, blocked = false;
    for (let i = 0; i < seconds * 60; i++) {
      b.step(1 / 60, intent({ wish: wish.clone() }), flat);
      blocked ||= b.blocked;
      maxRise = Math.max(maxRise, b.radius - R);
      expect(Number.isFinite(b.pos.x)).toBe(true);
    }
    return { b, maxRise, blocked };
  }
  it('a boulder blocks the way: you stop at it, not inside it or on top of it', () => {
    const boulder = rock(3, 1.2, 0.4); // 1.6 m high, its face 1.8 m ahead
    const { b, maxRise, blocked } = walkInto([boulder], new Vector3(0, 1, 0), 6);
    const toCentre = Math.hypot(b.pos.x - boulder.centre.x, b.pos.y - boulder.centre.y);
    expect(toCentre).toBeGreaterThan(boulder.radius * 0.6);
    expect(b.pos.y).toBeLessThan(boulder.centre.y);
    expect(maxRise).toBeLessThan(STEP_UP + 0.1);
    expect(blocked).toBe(true);
  });
  it('a dome-shaped boulder (most of it buried) cannot be walked up in small steps', () => {
    const dome = rock(3, 0.99, -0.18); // 0.81 m high, gentle on top but steep at its foot
    const { b, maxRise, blocked } = walkInto([dome], new Vector3(0, 1, 0), 8);
    expect(blocked).toBe(true);
    expect(maxRise).toBeLessThan(0.05);
    expect(b.pos.y).toBeLessThan(3 - 0.9);
  });
  it('walking at a boulder at an angle slides you along it and past', () => {
    const boulder = rock(3, 1.2, 0.4);
    const dir = new Vector3(0.35, 1, 0).normalize();
    const { b, maxRise } = walkInto([boulder], dir, 10);
    expect(b.pos.y).toBeGreaterThan(boulder.centre.y + 1); // got round it
    expect(maxRise).toBeLessThan(STEP_UP + 0.1);
  });
  it('a low rock is stepped onto and off again', () => {
    const low = rock(2, 0.35, -0.1); // its top 0.25 m above the ground
    let onTop = 0;
    const b = new WalkBody();
    b.gm = MOON.gm; b.lope = false; b.rocks = [low];
    b.placeOn(new Vector3(0, 0, 1), flat);
    for (let i = 0; i < 6 * 60; i++) {
      b.step(1 / 60, intent({ wish: new Vector3(0, 1, 0) }), flat);
      onTop = Math.max(onTop, b.radius - R);
    }
    expect(onTop).toBeGreaterThan(0.15);
    expect(onTop).toBeLessThan(0.3);
    expect(b.pos.y).toBeGreaterThan(low.centre.y + 1);
    expect(Math.abs(b.radius - R)).toBeLessThan(0.02);
  });
  it('jumping into the side of a tall boulder drops you back to the ground in front of it', () => {
    const tall = rock(2.2, 1.5, 0.6); // 2.1 m high (its foot 0.83 m ahead), too high to jump onto on Earth
    const b = new WalkBody();
    b.gm = EARTH.gm; b.lope = false; b.rocks = [tall];
    const flatE = sphere(EARTH.r);
    tall.centre.z = EARTH.r + 0.6;
    b.placeOn(new Vector3(0, 0, 1), flatE);
    b.vel.set(0, 1.4, 0);
    b.step(1 / 60, intent({ jump: true, wish: new Vector3(0, 1, 0) }), flatE);
    let maxH = 0;
    for (let i = 0; i < 3 * 60; i++) { b.step(1 / 60, intent({ wish: new Vector3(0, 1, 0) }), flatE); maxH = Math.max(maxH, b.radius - EARTH.r); }
    expect(maxH).toBeLessThan(0.4); // a 2.5 m/s jump on Earth: 0.32 m, no climbing up the face
    expect(b.onGround).toBe(true);
    expect(b.radius - EARTH.r).toBeLessThan(0.01);
    expect(b.pos.y).toBeLessThan(tall.centre.y);
  });
  it('a jump lands on top of a boulder; standing there you are on the rock', () => {
    const boulder = rock(1.2, 0.8, 0.1); // 0.9 m high, right ahead
    const b = new WalkBody();
    b.gm = MOON.gm; b.lope = false; b.rocks = [boulder];
    b.placeOn(new Vector3(0, -0.3, R).normalize(), flat);
    b.vel.set(0, 0.5, 0); // a slow walking start: the arc carries over the rock and comes down on it
    b.step(1 / 60, intent({ jump: true, wish: new Vector3(0, 1, 0) }), flat);
    let landedHigh = false;
    for (let i = 0; i < 6 * 60; i++) {
      b.step(1 / 60, intent(), flat);
      if (b.landed && b.radius - R > 0.6) landedHigh = true;
    }
    expect(landedHigh).toBe(true);
    expect(b.onGround).toBe(true);
    expect(Math.abs(b.height(flat))).toBeLessThan(1e-6);
  });
});

describe('the water\'s edge, and swimming', () => {
  // (the sea is swum in since 28 Nov 2026, the owner: "I should be able to actually swim around in the ocean"; the shoreline
  // was a wall)
  const R = EARTH.r;
  const flat = sphere(R);
  // sea for x > 0 (a straight shoreline along y), dry land for x < 0
  const sea = (n: Vector3) => n.x > 0;
  function shoreWalker(x: number): WalkBody {
    const b = new WalkBody();
    b.gm = EARTH.gm;
    b.water = sea;
    b.placeOn(new Vector3(x / R, 0, 1).normalize(), flat);
    return b;
  }
  function swimmer(x: number, ground: GroundFn = flat): WalkBody {
    const b = shoreWalker(-50);
    b.floatOn(new Vector3(x / R, 0, 1).normalize(), ground);
    return b;
  }
  const xm = (b: WalkBody) => (b.pos.x / b.pos.length()) * R;
  it('walking at the sea goes into it: swimming, on its surface, floating with the eye just over the water', () => {
    const b = shoreWalker(-3);
    let splashed = false;
    for (let i = 0; i < 8 * 60; i++) { b.step(1 / 60, intent({ wish: new Vector3(1, 0, 0) }), flat); splashed ||= b.splashed; }
    expect(splashed).toBe(true);
    expect(b.swim).toBe(true);
    expect(b.onGround).toBe(false);
    expect(xm(b)).toBeGreaterThan(1);
    expect(Math.abs(b.radius - R)).toBeLessThan(1e-6);
    expect(b.depth).toBeCloseTo(-FLOAT_EYE, 9);
  });
  it('a swimmer goes at a swimmer\'s pace, slower than walking', () => {
    const b = swimmer(5);
    for (let i = 0; i < 3 * 60; i++) b.step(1 / 60, intent({ wish: new Vector3(1, 0, 0) }), flat);
    const x0 = xm(b);
    for (let i = 0; i < 10 * 60; i++) b.step(1 / 60, intent({ wish: new Vector3(1, 0, 0) }), flat);
    const v = (xm(b) - x0) / 10;
    expect(v).toBeGreaterThan(0.97 * SWIM_SPEED);
    expect(v).toBeLessThan(1.001 * SWIM_SPEED);
    expect(SWIM_SPEED).toBeLessThan(WALK_SPEED);
  });
  it('Dive goes down and Up comes up; left alone a swimmer comes back up to float; never deeper than MAX_DIVE', () => {
    const b = swimmer(5);
    for (let i = 0; i < 5 * 60; i++) b.step(1 / 60, intent({ dive: 1 }), flat);
    const deep = b.depth;
    expect(deep).toBeGreaterThan(4.5);
    for (let i = 0; i < 3 * 60; i++) b.step(1 / 60, intent({ dive: -1 }), flat);
    expect(b.depth).toBeLessThan(deep - 2);
    for (let i = 0; i < 30 * 60; i++) b.step(1 / 60, intent(), flat);
    expect(b.depth).toBeCloseTo(-FLOAT_EYE, 9);
    for (let i = 0; i < 60 * 60; i++) b.step(1 / 60, intent({ dive: 1 }), flat);
    expect(b.depth).toBe(MAX_DIVE);
    expect(b.swim).toBe(true);
    expect(Math.abs(b.radius - R)).toBeLessThan(1e-6);
  });
  it('a jump towards the sea lands in it, a little under the surface, swimming', () => {
    const b = shoreWalker(-0.3);
    b.vel.set(1.4, 0, 0);
    b.step(1 / 60, intent({ jump: true, wish: new Vector3(1, 0, 0) }), flat);
    let under = -1;
    for (let i = 0; i < 3 * 60; i++) { b.step(1 / 60, intent({ wish: new Vector3(1, 0, 0) }), flat); if (b.swim) under = Math.max(under, b.depth); }
    expect(b.swim).toBe(true);
    expect(xm(b)).toBeGreaterThan(0);
    expect(under).toBeGreaterThan(0);
  });
  it('swimming back to a gentle shore, the swimmer walks out onto it, standing', () => {
    const b = swimmer(3);
    for (let i = 0; i < 8 * 60; i++) b.step(1 / 60, intent({ wish: new Vector3(-1, 0, 0) }), flat);
    expect(b.swim).toBe(false);
    expect(b.onGround).toBe(true);
    expect(xm(b)).toBeLessThan(-1);
  });
  it('a cliff out of the sea is not climbed: the swimmer stops at it, still in the water', () => {
    const cliff: GroundFn = (n) => (n.x > 0 ? R : R + 5);
    const b = swimmer(3, cliff);
    let blocked = false;
    for (let i = 0; i < 8 * 60; i++) { b.step(1 / 60, intent({ wish: new Vector3(-1, 0, 0) }), cliff); blocked ||= b.blocked; }
    expect(blocked).toBe(true);
    expect(b.swim).toBe(true);
    expect(xm(b)).toBeGreaterThan(0);
  });
  it('someone already standing in the water can walk out of it', () => {
    const b = shoreWalker(2);
    for (let i = 0; i < 4 * 60; i++) b.step(1 / 60, intent({ wish: new Vector3(-1, 0, 0) }), flat);
    expect(xm(b)).toBeLessThan(-1);
  });
});

describe('coming down to walk (one glide, the owner: "way smoother ... as human and realistic as possible")', () => {
  const sample = (c0: number, v0 = 0, n = 2000) => {
    const p = descentPlan(c0, v0);
    return { p, cs: Array.from({ length: n + 1 }, (_, i) => p.at((p.T * i) / n)) };
  };

  it('takes a moment for each tenfold of height: ~2.5 s from 20 m, ~5 s from 20 km, never more than 6', () => {
    expect(descentSeconds(20)).toBeGreaterThan(2.2);
    expect(descentSeconds(20)).toBeLessThan(2.8);
    expect(descentSeconds(20e3)).toBeGreaterThan(4.6);
    expect(descentSeconds(20e3)).toBeLessThan(5.4);
    expect(descentSeconds(1.6e6)).toBe(6);
    expect(descentSeconds(3.5e6)).toBe(6);
    expect(descentSeconds(0.5)).toBeGreaterThanOrEqual(1.6);
  });

  it('goes from the height it starts at to the ground, only ever down, never under it', () => {
    for (const [c0, v0] of [[18, 0], [1500, 0], [20e3, 0], [1.6e6, 0], [3e5, 4e5], [50, 400], [5e3, 1e6]]) {
      const { p, cs } = sample(c0, v0);
      expect(cs[0]).toBeCloseTo(c0, 6);
      expect(cs[cs.length - 1]).toBe(0);
      expect(p.at(p.T + 1)).toBe(0);
      for (let i = 1; i < cs.length; i++) {
        expect(cs[i]).toBeGreaterThanOrEqual(0);
        expect(cs[i]).toBeLessThanOrEqual(cs[i - 1] + 1e-9);
      }
    }
  });

  it('starts from rest gently: no jump from standing still to kilometres a second', () => {
    for (const c0 of [18, 1500, 20e3, 1.6e6]) {
      const p = descentPlan(c0);
      // the first twentieth of a second comes down less than a hundredth of the height (it was 7%: 1.5 per second)
      expect(c0 - p.at(0.05)).toBeLessThan(0.01 * c0);
    }
  });

  it('picks up the pace of the flight that brought the eye here', () => {
    const p = descentPlan(3e5, 2e5);
    const v = (p.at(0) - p.at(1e-4)) / 1e-4;
    expect(v / 2e5).toBeGreaterThan(0.97);
    expect(v / 2e5).toBeLessThan(1.03);
  });

  it('the feet come down at a step\'s pace, and the last metres are slow', () => {
    for (const c0 of [18, 1500, 20e3, 1.6e6]) {
      const p = descentPlan(c0);
      const vEnd = p.at(p.T - 1e-4) / 1e-4;
      expect(vEnd / TOUCHDOWN_SPEED).toBeGreaterThan(0.9);
      expect(vEnd / TOUCHDOWN_SPEED).toBeLessThan(1.1);
      // the last metre takes a third of a second or more (a step down's pace, not a drop)
      let t = p.T;
      while (t > 0 && p.at(t) < 1) t -= 1e-3;
      expect(p.T - t).toBeGreaterThan(0.33);
    }
  });
});

describe('a person\'s steps', () => {
  it('about two steps a second at an easy walk on Earth, ~0.7 m long; under three running', () => {
    const g = 9.81;
    expect(cadence(1.4, g)).toBeGreaterThan(1.8);
    expect(cadence(1.4, g)).toBeLessThan(2.1);
    expect(1.4 / cadence(1.4, g)).toBeGreaterThan(0.65);
    expect(1.4 / cadence(1.4, g)).toBeLessThan(0.8);
    expect(cadence(3.8, g)).toBeGreaterThan(2.5);
    expect(cadence(3.8, g)).toBeLessThan(3);
    // faster always means quicker steps, with no jump between a walk and a run
    for (let v = 0.2; v < 5; v += 0.05) expect(cadence(v + 0.05, g)).toBeGreaterThan(cadence(v, g));
    expect(Math.abs(cadence(2.2 + 1e-6, g) - cadence(2.2 - 1e-6, g))).toBeLessThan(1e-4);
  });

  it('slower, longer strides on the Moon (over a metre at a walk)', () => {
    const gMoon = gravityAt(MOON.gm, MOON.r);
    expect(cadence(1.4, gMoon)).toBeLessThan(cadence(1.4, 9.81) * 0.75);
    expect(1.4 / cadence(1.4, gMoon)).toBeGreaterThan(1);
  });
});

describe('the touch stick', () => {
  it('a thumb resting in the middle does nothing', () => {
    expect(stickIntent(0.05, -0.08)).toEqual({ ahead: 0, turn: 0, pace: 0 });
    expect(stickIntent(STICK_DEAD * 0.99, 0).turn).toBe(0);
  });

  it('pushed up it walks ahead as fast as it is pushed: a walk at three quarters of the way, a run all the way', () => {
    const part = stickIntent(0, -0.6);
    expect(part.ahead).toBeGreaterThan(0.6);
    expect(part.ahead).toBeLessThan(0.8);
    expect(part.pace).toBe(0);
    expect(part.turn).toBeCloseTo(0, 12);
    expect(stickIntent(0, -(STICK_DEAD + 0.75 * (1 - STICK_DEAD))).ahead).toBeCloseTo(1, 6);
    expect(stickIntent(0, -1)).toEqual({ ahead: 1, turn: 0, pace: 1 });
    // more push, never slower
    let last = -1;
    for (let y = 0; y <= 1; y += 0.01) {
      const s = stickIntent(0, -y), v = s.ahead + s.pace;
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
  });

  it('to a side it turns that way (on the spot when pushed only sideways), gently near the middle', () => {
    const right = stickIntent(1, 0), left = stickIntent(-1, 0);
    expect(right.ahead).toBe(0);
    expect(right.turn).toBeCloseTo(-STICK_TURN, 9);
    expect(left.turn).toBeCloseTo(STICK_TURN, 9);
    expect(Math.abs(stickIntent(0.3, 0).turn)).toBeLessThan(0.1 * STICK_TURN);
    // up and to the right: ahead and turning right together, a curve
    const both = stickIntent(0.7, -0.7);
    expect(both.ahead).toBeGreaterThan(0.85);
    expect(both.turn).toBeLessThan(-0.6);
  });

  it('pulled down it steps back, at most at a slow walk, never a run', () => {
    const back = stickIntent(0, 1);
    expect(back.ahead).toBeCloseTo(-0.6, 9);
    expect(back.pace).toBe(0);
  });

  it('a pace between a walk and a run is that much of the way from the one speed to the other', () => {
    const ground = sphere(EARTH.r);
    const b = walker(EARTH, ground);
    b.lope = false;
    const wish = new Vector3(1, 0, 0);
    for (let i = 0; i < 240; i++) b.step(1 / 60, intent({ wish, run: true, pace: 0.5 }), ground);
    expect(b.groundSpeed).toBeCloseTo(WALK_SPEED + 0.5 * (runSpeed(9.82) - WALK_SPEED), 1);
    // and the stick's part way walk is that share of a walk
    for (let i = 0; i < 240; i++) b.step(1 / 60, intent({ wish: wish.clone().multiplyScalar(0.7), pace: 0 }), ground);
    expect(b.groundSpeed).toBeCloseTo(0.7 * WALK_SPEED, 3);
  });
});

describe('the head over the ground', () => {
  it('a critically damped spring: nine tenths of a step up in about a third of a second, never overshoots from rest, the same at any frame rate', () => {
    const run = (dt: number, T: number) => {
      let x = 0, v = 0, most = 0;
      for (let t = 0; t < T - 1e-9; t += dt) { [x, v] = spring(x, v, 0.3, 11, dt); most = Math.max(most, x); }
      return { x, most };
    };
    expect(run(1 / 60, 0.36).x).toBeGreaterThan(0.27);
    expect(run(1 / 60, 0.1).x).toBeLessThan(0.15);
    expect(run(1 / 60, 2).most).toBeLessThanOrEqual(0.3 + 1e-12);
    expect(run(1 / 60, 0.2).x).toBeCloseTo(run(1 / 10, 0.2).x, 9);
    // stepping onto a 0.3 m rock, the eye has not jumped there in the first frame
    expect(run(1 / 60, 1 / 60).x).toBeLessThan(0.05);
  });
});

describe('a world\'s gravity in plain words', () => {
  it('the Moon a sixth of the Earth\'s, Mars about two fifths, the Earth the Earth\'s, a heavy world times it', () => {
    expect(gravityWords(gravityAt(MOON.gm, MOON.r))).toBe("a sixth of the Earth's gravity");
    expect(gravityWords(gravityAt(EARTH.gm, EARTH.r))).toBe("the Earth's gravity");
    expect(gravityWords(gravityAt(MARS.gm, MARS.r))).toBe("38 % of the Earth's gravity");
    expect(gravityWords(9.80665 * 2.5)).toBe("2.5 times the Earth's gravity");
    expect(gravityWords(gravityAt(MIMAS.gm, MIMAS.r))).toMatch(/^0\.\d+ % of the Earth's gravity$/);
  });
});

describe('walking to a mountain\'s top (the owner\'s fix list, #11: "Everest stands a little low")', () => {
  // (a sharp peak 8,849 m high 60 m north and 35 m east of the point surveyed, on a world the Earth's size, falling 1 m in 1 m)
  const R = EARTH.r, surveyed = new Vector3(0, 0, 1);
  const peak = new Vector3(35, 60, R).normalize();
  const cone: GroundFn = (n) => R + 8849 - R * n.angleTo(peak);
  it('comes down on the highest ground near the surveyed point, not on its slope below it', () => {
    expect(cone(surveyed)).toBeLessThan(R + 8849 - 60);
    const coarse = summitNear(surveyed, 150, 5, cone);
    expect(R * coarse.angleTo(peak)).toBeLessThan(5);
    const fine = summitNear(coarse, 30, 1, cone);
    expect(R * fine.angleTo(peak)).toBeLessThan(1);
    expect(cone(fine)).toBeGreaterThan(R + 8849 - 1);
  });
  it('stays where it is where nothing near is higher, and looks no farther than it is asked', () => {
    expect(summitNear(peak, 150, 5, cone).distanceTo(peak)).toBeLessThan(1e-12);
    // (a peak 400 m away is beyond 150 m: the highest within reach is on the way to it, at the edge of the search)
    const far = new Vector3(0, 400, R).normalize(), farCone: GroundFn = (n) => R + 100 - R * n.angleTo(far);
    const got = summitNear(surveyed, 150, 5, farCone);
    expect(R * got.angleTo(surveyed)).toBeLessThan(151);
    expect(R * got.angleTo(far)).toBeGreaterThan(249);
  });
});
