import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LivePhysics } from '../src/app/LivePhysics';
import { decodeWorld, encodeWorld } from '../src/app/SceneWorld';
import { isPiece } from '../src/app/WhatIf';
import { SimClock } from '../src/core/time';
import { fluidRoche } from '../src/sim/Breakup';
import { G } from '../src/sim/physics';
import { SolarSystem } from '../src/universe/SolarSystem';

// The Solar System as the app has it, read from public/ as the browser fetches it (as tests/livephysics.test.ts does).
const PUBLIC = join(fileURLToPath(new URL('..', import.meta.url)), 'public');
globalThis.fetch = (async (url: string | URL) => new Response(readFileSync(join(PUBLIC, String(url).replace(/^\//, ''))))) as typeof fetch;

const JD = 2461300.5;

async function setup(jd = JD) {
  const sys = await SolarSystem.load('/data');
  await sys.ephemeris.request(jd);
  sys.update(jd);
  const left: [string, string | null][] = [];
  const physics = new LivePhysics(sys, { left: (b, into) => left.push([b.name, into?.name ?? null]), dropped: () => {} });
  let n = 0;
  physics.newId = () => 900_000_500 + n++;
  const clock = new SimClock(jd);
  const named = (name: string) => sys.bodies.find((b) => b.name === name)!;
  const run = (to: number, step = 0.01) => {
    for (let k = 0; to - clock.jdTdb > 1e-9 && k < 1e6; k++) {
      clock.jdTdb = Math.min(to, clock.jdTdb + step);
      physics.follow(clock, 1);
      sys.update(clock.jdTdb);
      physics.place(clock.jdTdb);
    }
  };
  return { sys, physics, clock, named, run, left };
}

/** Mars thrown at the Earth from 100,000 km at `speed` (m/s), `off` (m) to one side of a head-on hit. */
function throwMars(s: Awaited<ReturnType<typeof setup>>, speed: number, off: number) {
  const earth = s.named('Earth'), mars = s.named('Mars');
  const to = earth.pos.clone().sub(s.sys.sun.pos).normalize();
  const side = to.clone().cross(earth.vel).normalize();
  const at = earth.pos.clone().addScaledVector(to, 1e8).addScaledVector(side, off);
  s.physics.move(mars, at.toArray(), earth.vel.clone().addScaledVector(to, -speed).toArray(), JD);
}

describe('breaking apart, in the Solar System', () => {
  it('Mars thrown at the Earth fast: the Earth grows, pieces fly off as worlds of their own, debris is drawn; told in plain words', async () => {
    const s = await setup();
    const earth = s.named('Earth'), mars = s.named('Mars');
    const mE = earth.gm / G, mM = mars.gm / G;
    throwMars(s, 14_000, 2e6);
    s.run(JD + 0.2);
    const hits = s.physics.takeHits();
    expect(hits.length).toBe(1);
    const h = hits[0];
    expect(h.broke).toBeDefined();
    const o = h.broke!.outcome;
    expect(o.regime).toBe('partial');
    // the Earth heavier, Mars gone into it, the pieces made worlds of their own going round the Sun
    expect(earth.gm / G).toBeGreaterThan(mE);
    expect(s.sys.isGone(mars)).toBe(true);
    const pieces = s.physics.made.filter(isPiece);
    expect(pieces.length).toBe(2);
    for (const p of pieces) {
      expect(p.name).toMatch(/^Piece of Earth( 2)?$/);
      expect(s.physics.simulated(p)).toBe(true);
      expect(p.pos.distanceTo(earth.pos)).toBeGreaterThan(earth.radius + p.radius);
    }
    // all of the mass is there, but the stream that flew off (and Phobos and Deimos, which rode on Mars: their mass was with it)
    const total = (earth.gm + pieces.reduce((g, p) => g + p.gm, 0)) / G;
    expect((total + h.broke!.stream) / (mE + mM)).toBeCloseTo(1, 8);
    // the clouds: a splash, a disk, a stream round the Sun
    const kinds = s.physics.debris.map((c) => c.kind);
    expect(kinds).toContain('stream');
    expect(s.physics.debris.find((c) => c.kind === 'stream')!.center).toBe(10);
    expect(h.told).toMatch(/^Mars hit Earth at 1\d(\.\d)? km\/s\. Earth took in most of Mars and is [\d.]+% heavier\./);
    expect(h.told).toContain('2 pieces broke off');
    expect(h.told).toMatch(/of the two flew off as debris round the Sun\./);
  }, 60_000);

  it('...and Undo brings it all back: Mars, the Earth as it was, no pieces and no debris', async () => {
    const s = await setup();
    const earth = s.named('Earth'), gm = earth.gm;
    throwMars(s, 14_000, 2e6);
    const cp = s.physics.checkpoint(s.clock.jdTdb);
    s.run(JD + 0.2);
    expect(s.physics.debris.length).toBeGreaterThan(0);
    s.physics.restore(cp);
    s.clock.jdTdb = cp.jd;
    expect(s.physics.debris.length).toBe(0);
    expect(s.physics.made.filter(isPiece).length).toBe(0);
    expect(earth.gm).toBe(gm);
    expect(s.sys.isGone(s.named('Mars'))).toBe(false);
    // and the same again: a replay breaks the same way
    s.run(JD + 0.2);
    expect(s.physics.made.filter(isPiece).length).toBe(2);
  }, 60_000);

  it('a save of it, opened on another device, has the same pieces and clouds', async () => {
    const s = await setup();
    throwMars(s, 14_000, 2e6);
    s.run(JD + 0.2);
    const saved = s.physics.world()!;
    // (the look's seed is kept as the app keeps it: App.sceneView)
    for (const m of saved.made) m.seed = (s.sys.byId.get(m.id)!.meta.madeAs as { seed?: number }).seed ?? 0;
    const w = decodeWorld(encodeWorld(saved));
    expect(w.made.filter((m) => m.piece).length).toBe(2);
    expect(w.debris!.length).toBe(s.physics.debris.length);
    const t = await setup();
    t.physics.adoptWorld(w, (m) => ({
      id: m.id, name: m.name, type: 'planet', parent: m.home || null, made: true, radii: [m.radius / 1e3, m.radius / 1e3, m.radius / 1e3], gm: m.gm / 1e9,
      albedo: 0.1, color: [0.5, 0.4, 0.3], ephem: { kind: 'placed' }, madeAs: { kind: m.kind, kg: m.kg, icy: m.icy, seed: m.seed ?? 0 },
    }));
    expect(t.physics.made.filter(isPiece).map((b) => b.name).sort()).toEqual(s.physics.made.filter(isPiece).map((b) => b.name).sort());
    expect(t.physics.debris.map((c) => [c.kind, c.center, c.jd, c.seed])).toEqual(s.physics.debris.map((c) => [c.kind, c.center, c.jd, c.seed]));
  }, 60_000);

  it('a grazing throw: a hit and run, Mars flies on lighter', async () => {
    const s = await setup();
    const mars = s.named('Mars'), mM = mars.gm / G;
    // (8,500 km to one side: its edge passes 1,300 km inside the Earth's)
    throwMars(s, 20_000, 8.5e6);
    s.run(JD + 0.2);
    const h = s.physics.takeHits()[0];
    expect(h.broke!.outcome.regime).toBe('hit-and-run');
    expect(s.sys.isGone(mars)).toBe(false);
    expect(mars.gm / G).toBeLessThan(mM);
    expect(h.told).toMatch(/^Mars grazed Earth at /);
  }, 60_000);

  it('the Moon put inside the Earth\'s Roche limit is torn apart into a ring round the Earth, its mass counted with the Earth\'s', async () => {
    const s = await setup();
    const earth = s.named('Earth'), moon = s.named('Moon');
    const mass = (earth.gm + moon.gm) / G;
    const limit = fluidRoche(moon.radius, moon.gm / G, earth.gm / G);
    // (at 0.8 of the limit, on a circle)
    const out = moon.pos.clone().sub(earth.pos).normalize(), d = 0.8 * limit;
    const way = out.clone().cross(earth.vel).cross(out).normalize();
    s.physics.move(moon, earth.pos.clone().addScaledVector(out, d).toArray(), earth.vel.clone().addScaledVector(way, Math.sqrt((earth.gm + moon.gm) / d)).toArray(), JD);
    s.run(JD + 0.05);
    expect(s.sys.isGone(moon)).toBe(true);
    expect(s.left.map(([b, into]) => `${b}>${into}`)).toContain('Moon>Earth');
    const ring = s.physics.debris.find((c) => c.kind === 'tidal')!;
    expect(ring.center).toBe(earth.id);
    expect(ring.hot).toBe(0);
    expect(earth.gm / G / mass).toBeCloseTo(1, 12);
    expect(s.physics.takeNews().join(' ')).toMatch(/The Moon came within [\d,]+ km of Earth, inside its Roche limit, and was torn apart by its tides/);
  }, 60_000);

  it('a glancing blow slower than escape leaves a disk round the Earth, which in about three months gathers into a new moon there', async () => {
    const s = await setup();
    const earth = s.named('Earth'), mars = s.named('Mars');
    const mass = (earth.gm + mars.gm) / G;
    // (Mars sent at the Earth from 100,000 km at 2 km/s, aimed 32,000 km to one side of its centre: the Earth's pull bends its path
    // in, and it meets it a little slower than their escape velocity, at about 45°, as the Moon-forming impact is thought to have)
    throwMars(s, 2_000, 3.2e7);
    s.run(JD + 0.5, 0.01);
    const h = s.physics.takeHits()[0];
    expect(h.broke!.outcome.regime).toBe('merge');
    const b = h.broke!.impact;
    expect(b).toBeGreaterThan(0.6);
    expect(b).toBeLessThan(0.8);
    const disk = s.physics.debris.find((c) => c.kind === 'disk')!;
    expect(disk).toBeDefined();
    // (a disk of 0.3 b² of Mars: about one and a half Moons; Mars with Phobos and Deimos, which ride on it, as the simulation has it)
    expect(h.broke!.disk / (0.3 * b * b * (mars.gm / G))).toBeCloseTo(1, 6);
    // (three months on, the moon has gathered, and the disk is gone)
    s.run(JD + 100, 0.5);
    const moon = s.physics.made.find((b) => b.name === "Earth's new moon")!;
    expect(moon).toBeDefined();
    expect(moon.kind).toBe('moon');
    expect(s.physics.debris.some((c) => c.kind === 'disk')).toBe(false);
    const said = s.physics.takeNews().join(' ');
    expect(said).toMatch(/The debris round Earth has gathered into a moon: Earth's new moon, [\d.]+ Moons?, [\d,]+ km from its centre\./);
    // its mass taken from the Earth's, with which the disk's was counted: none lost
    expect(((earth.gm + moon.gm) / G) / mass).toBeCloseTo(1, 8);
    expect(moon.gm / G).toBeLessThan(h.broke!.disk);
    // about 1.3 Roche limits out (Salmon & Canup 2012), going round the Earth
    const aR = 2.44 * earth.radius * Math.cbrt((earth.gm / G / ((4 / 3) * Math.PI * earth.radius ** 3)) / 3300);
    const d = moon.pos.distanceTo(earth.pos) / aR;
    expect(d).toBeGreaterThan(1.1);
    expect(d).toBeLessThan(1.6);
    expect(moon.parent).toBe(earth);
    expect(s.physics.simulated(moon)).toBe(true);
  }, 120_000);

  it('a world already within a Roche limit when the simulation begins is left whole', async () => {
    const s = await setup();
    // (nothing in the Solar System is: the first change leaves the pairs it found, none)
    s.physics.setMass(s.named('Jupiter'), s.named('Jupiter').gm, JD);
    expect(s.physics.checkpoint(JD).exempt).toEqual([]);
  }, 60_000);
});
