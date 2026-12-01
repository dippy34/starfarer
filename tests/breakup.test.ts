import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { breakup, type Breakup, CLOUD_LEAST, contact, diskRoche, fluidRoche, MOON_LOST, moonMass, moonTime, PIECE_LEAST, tornApart } from '../src/sim/Breakup';
import { propagateKepler } from '../src/sim/Kepler';
import { type Meeting, NBody } from '../src/sim/NBody';
import { G } from '../src/sim/physics';

const M_EARTH = 5.972e24, R_EARTH = 6.371e6, M_MARS = 6.417e23, R_MARS = 3.39e6;
const GM_SUN = 1.32712440018e20, AU = 1.495978707e11;

/** Two worlds meeting at `speed` (m/s, as they touch) with impact parameter `b`, the target at 1 AU from a sun (body 10) going round it. */
function meeting(mT: number, rT: number, mP: number, rP: number, speed: number, b: number, around = 10): Meeting {
  const touch = rT + rP, mu = G * (mT + mP);
  // (the projectile at three times touching, on the way in, on the orbit that brings it to touch at `speed` with that b)
  const h = b * touch * speed, en = 0.5 * speed * speed - mu / touch;
  const d = 3 * touch, vd = Math.sqrt(2 * (en + mu / d)), vt = h / d, vr = -Math.sqrt(Math.max(0, vd * vd - vt * vt));
  const earthV = [0, 29_780, 0];
  return {
    time: 1000, touch, speed, around,
    a: { id: 399, gm: G * mT, radius: rT, pos: [AU, 0, 0], vel: [earthV[0], earthV[1], earthV[2]] },
    b: { id: 499, gm: G * mP, radius: rP, pos: [AU + d, 0, 0], vel: [vr, earthV[1] + vt, 0] },
    at: (id) => (id === 10 ? { pos: [0, 0, 0], vel: [0, 0, 0], gm: GM_SUN, radius: 6.96e8 } : null),
  };
}

let next = 900_000_100;
const room = (pieces = 12) => ({ newId: () => next++, pieces });

/** Mass and momentum of the simulation's bodies after, with the stream counted as moving with the two's centre of mass. */
function accounts(m: Meeting, p: { bodies: { gm: number; pos: ArrayLike<number>; vel: ArrayLike<number> }[]; info: Breakup }) {
  const mBefore = (m.a.gm + m.b.gm) / G;
  const pBefore = new Vector3(...m.a.vel).multiplyScalar(m.a.gm / G).addScaledVector(new Vector3(...m.b.vel), m.b.gm / G);
  const xBefore = new Vector3(...m.a.pos).multiplyScalar(m.a.gm / G).addScaledVector(new Vector3(...m.b.pos), m.b.gm / G);
  let mAfter = 0;
  const pAfter = new Vector3(), xAfter = new Vector3();
  for (const q of p.bodies) {
    const kg = q.gm / G;
    mAfter += kg;
    pAfter.addScaledVector(new Vector3(q.vel[0], q.vel[1], q.vel[2]), kg);
    xAfter.addScaledVector(new Vector3(q.pos[0], q.pos[1], q.pos[2]), kg);
  }
  const vcm = pBefore.clone().divideScalar(mBefore), xcm = xBefore.clone().divideScalar(mBefore);
  pAfter.addScaledVector(vcm, p.info.stream);
  xAfter.addScaledVector(xcm, p.info.stream);
  return { mBefore, mAfter: mAfter + p.info.stream, pBefore, pAfter, xBefore, xAfter };
}

describe('breaking apart', () => {
  it('the moment two bodies touched is on their orbit about each other: where it is run back to from where they were found', () => {
    const mu = G * (M_EARTH + M_MARS), touch = R_EARTH + R_MARS;
    const r = new Vector3(touch * 0.9, touch * 0.2, 0), v = new Vector3(-11_000, -3000, 500);
    const speed = Math.sqrt(v.lengthSq() + 2 * mu * (1 / touch - 1 / r.length()));
    const c = contact(r, v, mu, touch, speed);
    expect(c.r.length()).toBeCloseTo(touch, 0);
    expect(c.v.length()).toBeCloseTo(speed, 6);
    // (on the way in) and the same orbit: running the found state back reaches the contact point
    expect(c.r.dot(c.v)).toBeLessThan(0);
    const h0 = new Vector3().crossVectors(r, v), h1 = new Vector3().crossVectors(c.r, c.v);
    expect(h1.distanceTo(h0) / h0.length()).toBeLessThan(1e-9);
    const back = c.r.clone(), bv = c.v.clone();
    // (the energy is the same, so the found place is on it: from the contact on, it comes to r's distance)
    const en0 = 0.5 * v.lengthSq() - mu / r.length(), en1 = 0.5 * c.v.lengthSq() - mu / touch;
    expect(Math.abs(en1 - en0) / Math.abs(en0)).toBeLessThan(1e-9);
    propagateKepler(back, bv, mu, 1);
    expect(back.length()).toBeLessThan(touch);
  });

  it('a Mars striking the Earth faster than escape: the Earth grows, two pieces fly off faster than escape, the rest a stream round the Sun; mass and momentum kept', () => {
    const m = meeting(M_EARTH, R_EARTH, M_MARS, R_MARS, 13_000, 0.4);
    const p = breakup(m, room());
    const o = p.info.outcome;
    expect(o.regime).toBe('partial');
    expect(p.info.remnant.kg).toBeGreaterThan(M_EARTH);
    expect(p.info.pieces.length).toBe(2);
    for (const q of p.info.pieces) expect(q.kg).toBeGreaterThanOrEqual(PIECE_LEAST);
    const a = accounts(m, p);
    expect(a.mAfter / a.mBefore).toBeCloseTo(1, 12);
    expect(a.pAfter.distanceTo(a.pBefore) / a.pBefore.length()).toBeLessThan(1e-12);
    expect(a.xAfter.distanceTo(a.xBefore) / a.xBefore.length()).toBeLessThan(1e-12);
    // each piece clear of the remnant and leaving it
    const rem = p.bodies[0];
    for (const q of p.bodies.slice(1)) {
      const d = new Vector3(q.pos[0] - rem.pos[0], q.pos[1] - rem.pos[1], q.pos[2] - rem.pos[2]);
      const w = new Vector3(q.vel[0] - rem.vel[0], q.vel[1] - rem.vel[1], q.vel[2] - rem.vel[2]);
      expect(d.length()).toBeGreaterThan(rem.radius + q.radius);
      expect(d.dot(w)).toBeGreaterThan(0);
      expect(0.5 * w.lengthSq() - (rem.gm + q.gm) / d.length()).toBeGreaterThan(0);
    }
    // the clouds: a splash and a disk on the Earth, a stream round the Sun near it
    const kinds = p.info.clouds.map((c) => c.kind);
    expect(kinds).toEqual(['splash', 'disk', 'stream']);
    const s = p.info.clouds[2];
    expect(s.center).toBe(10);
    expect(Math.hypot(...s.pos) / AU).toBeCloseTo(1, 3);
    for (const c of p.info.clouds) expect(c.mass).toBeGreaterThanOrEqual(CLOUD_LEAST);
  });

  it('with no room for more bodies the pieces are part of the stream: the mass is the same', () => {
    const m = meeting(M_EARTH, R_EARTH, M_MARS, R_MARS, 13_000, 0.4);
    const full = breakup(m, room(0)), roomy = breakup(m, room());
    expect(full.info.pieces.length).toBe(0);
    expect(full.bodies.length).toBe(1);
    expect(full.info.stream).toBeCloseTo(roomy.info.stream + 2 * roomy.info.outcome.mSlr, -10);
    const a = accounts(m, full);
    expect(a.mAfter / a.mBefore).toBeCloseTo(1, 12);
  });

  it('two Earths head on at 40 km/s: shattered, a twentieth left, no disk', () => {
    const m = meeting(M_EARTH, R_EARTH, M_EARTH, R_EARTH, 40_000, 0);
    const p = breakup(m, room());
    expect(p.info.outcome.regime).toBe('super');
    expect(p.info.remnant.kg / (2 * M_EARTH)).toBeLessThan(0.06);
    expect(p.info.disk).toBe(0);
    expect(p.info.clouds.map((c) => c.kind)).toEqual(['splash', 'stream']);
    const a = accounts(m, p);
    expect(a.mAfter / a.mBefore).toBeCloseTo(1, 12);
    expect(a.pAfter.distanceTo(a.pBefore) / a.pBefore.length()).toBeLessThan(1e-12);
  });

  it('an oblique hit slower than escape: one body, with a disk of debris round it whose mass is counted with it', () => {
    const m = meeting(M_EARTH, R_EARTH, M_MARS, R_MARS, 9_000, 0.5);
    const p = breakup(m, room());
    expect(p.info.outcome.regime).toBe('merge');
    expect(p.bodies.length).toBe(1);
    expect(p.info.disk).toBeCloseTo(0.3 * 0.25 * M_MARS, -15);
    expect(p.bodies[0].gm / G).toBeCloseTo(M_EARTH + M_MARS, -12);
    // (its body is smaller than the two together by the disk's share)
    expect(p.bodies[0].radius).toBeLessThan(Math.cbrt(R_EARTH ** 3 + R_MARS ** 3));
    expect(p.info.clouds.map((c) => c.kind)).toEqual(['splash', 'disk']);
  });

  it('a grazing hit and run: both fly on, clear of each other and parting, the projectile lighter; mass and momentum kept', () => {
    const m = meeting(M_EARTH, R_EARTH, M_MARS, R_MARS, 15_000, 0.9);
    const p = breakup(m, room());
    expect(p.info.outcome.regime).toBe('hit-and-run');
    expect(p.bodies.map((q) => q.id)).toEqual([399, 499]);
    const [t, r] = p.bodies;
    expect(t.gm / G).toBe(M_EARTH);
    expect(r.gm / G).toBeLessThanOrEqual(M_MARS);
    const d = new Vector3(r.pos[0] - t.pos[0], r.pos[1] - t.pos[1], r.pos[2] - t.pos[2]);
    const w = new Vector3(r.vel[0] - t.vel[0], r.vel[1] - t.vel[1], r.vel[2] - t.vel[2]);
    expect(d.length()).toBeGreaterThan(R_EARTH + R_MARS);
    expect(d.dot(w)).toBeGreaterThan(0);
    expect(w.length()).toBeCloseTo(0.8 * 15_000, 0);
    const a = accounts(m, p);
    expect(a.mAfter / a.mBefore).toBeCloseTo(1, 12);
    expect(a.pAfter.distanceTo(a.pBefore) / a.pBefore.length()).toBeLessThan(1e-12);
    expect(a.xAfter.distanceTo(a.xBefore) / a.xBefore.length()).toBeLessThan(1e-12);
  });

  it('the same meeting breaks the same way, to the last bit', () => {
    const one = breakup(meeting(M_EARTH, R_EARTH, M_MARS, R_MARS, 13_000, 0.4), { newId: () => 7, pieces: 1 });
    const two = breakup(meeting(M_EARTH, R_EARTH, M_MARS, R_MARS, 13_000, 0.4), { newId: () => 7, pieces: 1 });
    expect(JSON.stringify(two)).toBe(JSON.stringify(one));
  });

  it('in the simulation: two worlds thrown together part as the breaker says, the pieces are simulated, and nothing meets again at once', () => {
    const sim = new NBody();
    sim.add({ id: 10, gm: GM_SUN, radius: 6.96e8, pos: [0, 0, 0], vel: [0, 0, 0] });
    const vc = Math.sqrt(GM_SUN / AU);
    sim.add({ id: 399, gm: G * M_EARTH, radius: R_EARTH, pos: [AU, 0, 0], vel: [0, vc, 0] });
    // (Mars-sized, 200,000 km out, coming in at 12 km/s a little off centre)
    sim.add({ id: 499, gm: G * M_MARS, radius: R_MARS, pos: [AU + 2e8, 2e6, 0], vel: [-12_000, vc, 0] });
    const said: Breakup[] = [];
    sim.breaker = (m) => {
      const p = breakup(m, room());
      said.push(p.info);
      return p;
    };
    const before = sim.bodies();
    const mBefore = before.gm.reduce((s, g) => s + g, 0) / G;
    sim.advance(6 * 3600);
    const ev = sim.takeEvents().filter((e) => e.kind === 'collision');
    expect(ev.length).toBe(1);
    const e = ev[0] as Extract<typeof ev[number], { kind: 'collision' }>;
    expect(e.parts).toBeDefined();
    expect(said.length).toBe(1);
    const info = said[0];
    expect(e.info).toBe(info);
    expect(e.parts).toEqual([399, ...info.pieces.map((q) => q.id), ...(info.runner ? [499] : [])]);
    // the simulation has what it said, and the mass less the stream
    sim.read();
    expect(sim.indexOf(499) >= 0).toBe(!!info.runner);
    for (const q of info.pieces) expect(sim.indexOf(q.id)).toBeGreaterThanOrEqual(0);
    const mAfter = sim.gm.reduce((s, g) => s + g, 0) / G;
    expect((mAfter + info.stream) / mBefore).toBeCloseTo(1, 10);
    // a day on, nothing has met again (the pieces are leaving)
    sim.advance(86_400);
    expect(sim.takeEvents().filter((x) => x.kind === 'collision').length).toBe(0);
  });

  it('a disk gathers into a moon: round the Earth its Roche limit is 2.9 of its radii, the moon gathers in about three months, as the fit to N-body simulations says', () => {
    const gm = G * M_EARTH;
    // (Salmon & Canup 2012: "aR≈2.9R⊕")
    expect(diskRoche(gm, R_EARTH) / R_EARTH).toBeCloseTo(2.9, 1);
    // (300 orbits at the Roche limit, 7 hours each)
    expect(moonTime(gm, R_EARTH) / 86_400).toBeGreaterThan(80);
    expect(moonTime(gm, R_EARTH) / 86_400).toBeLessThan(95);
    // Kokubo, Makino & Ida 2000 (as Wada, Kokubo & Makino 2006, eq. 6, give it): M_s / M_disk = 1.9 j / √(G M a_R) − 1.1 − 1.9 M_esc / M_disk
    const aR = diskRoche(gm, R_EARTH), mass = 1e23;
    const circles = (a: number, n: number) => Array.from({ length: 10 * n }, (_, i) => (i % 10 === 6 ? a : 0));
    // (all of it on circles at the Roche limit: j = √(G M a_R))
    expect(moonMass(circles(aR, 50), 50, mass, gm, aR) / mass).toBeCloseTo(1.9 - 1.1 - 1.9 * MOON_LOST, 12);
    // (all of it at a third of the way out: too little to gather, everything falls back)
    expect(moonMass(circles(aR / 3, 50), 50, mass, gm, aR)).toBe(0);
    // (never more than the disk)
    expect(moonMass(circles(4 * aR, 50), 50, mass, gm, aR)).toBe(mass);
  });

  it('tides: the fluid Roche limit, and a world torn apart spreads round what tore it, cold', () => {
    // (the Moon about the Earth: 2.44 R_moon (M_earth / M_moon)^⅓ = 18,400 km)
    expect(fluidRoche(1.737e6, 7.342e22, M_EARTH) / 1e3).toBeCloseTo(18_380, -2);
    const d = 1.5e7, vc = Math.sqrt((G * M_EARTH) / d);
    const c = tornApart({ id: 301, gm: G * 7.342e22, radius: 1.737e6, pos: [d, 0, 0], vel: [0, vc, 0] }, { id: 399, gm: G * M_EARTH, radius: R_EARTH, pos: [0, 0, 0], vel: [0, 0, 0] }, 5);
    expect(c.kind).toBe('tidal');
    expect(c.center).toBe(399);
    expect(c.hot).toBe(0);
    expect(c.along).toEqual([0, 1, 0]);
    expect(c.mass).toBeCloseTo(7.342e22, -15);
  });
});
