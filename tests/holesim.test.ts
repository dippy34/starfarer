import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { LivePhysics } from '../src/app/LivePhysics';
import { Systems } from '../src/app/Systems';
import { MADE_FIRST_ID, newWorld } from '../src/app/WhatIf';
import { SimClock } from '../src/core/time';
import { G } from '../src/sim/physics';
import { type BlackHole, loadBlackHoles } from '../src/universe/BlackHoles';
import type { PlanetarySystem } from '../src/universe/Planets';
import { PlanetarySim, SimBody } from '../src/universe/PlanetarySim';

// the data as the app has it, read from public/data (as tests/exolive.test.ts does)
globalThis.fetch = (async (url: string) => {
  const t = readFileSync(join(process.cwd(), 'public/data', url.replace(/^disk:\/\/data\//, '')), 'utf8');
  return { ok: true, text: async () => t, json: async () => JSON.parse(t) as unknown };
}) as unknown as typeof fetch;

const DAY = 86_400, AU = 149_597_870_700, M_SUN = 1.98892e30;
const JD = 2461300.5;

const systems = new Systems();
let holes: BlackHole[];
beforeAll(async () => {
  await systems.load('disk://data');
  holes = await loadBlackHoles('disk://data');
});
const hole = (name: string) => holes.find((h) => h.name === name)!;

/** live physics over a black hole's system, as the app runs it each frame */
function setup(sys: PlanetarySystem, jd = JD) {
  const source = new PlanetarySim(sys);
  source.update(jd);
  const physics = new LivePhysics(source, { left: () => undefined, dropped: () => undefined });
  const clock = new SimClock(jd);
  const run = (to: number, step = 0.05) => {
    for (let n = 0; to - clock.jdTdb > 1e-9 && n < 1e6; n++) {
      clock.jdTdb = Math.min(to, clock.jdTdb + step);
      physics.follow(clock, 1);
      source.update(clock.jdTdb);
      physics.place(clock.jdTdb);
      source.place();
    }
  };
  return { source, physics, clock, run };
}

describe('a black hole of the catalogue, its own system for god mode (src/app/Systems.ts holeSystem)', () => {
  it('Cygnus X-1: the hole at the centre, of its measured mass, and its companion star going round it on the orbit drawn', () => {
    const h = hole('Cygnus X-1'), sys = systems.holeSystem(h);
    expect(systems.holeSystem(h)).toBe(sys);
    expect([sys.host, sys.planets.length, sys.companions.length, sys.hostMass.from]).toEqual([h, 0, 1, 'measured']);
    expect(sys.hostMass.kg / (21.2 * M_SUN)).toBeCloseTo(1, 12);
    const source = new PlanetarySim(sys);
    source.update(JD);
    const [centre, companion] = source.bodies as SimBody[];
    expect([centre.shows, companion.shows]).toEqual([h, h.companion]);
    expect(companion.gm / G / (40.6 * M_SUN)).toBeCloseTo(1, 12);
    expect(centre.absMag).toBe(Infinity);
    // (where it is from the hole, as drawn: BlackHole.update)
    h.update(JD);
    const drawn = h.companion!.upos.sub(h.upos, new Vector3());
    expect(companion.pos.clone().sub(centre.pos).distanceTo(drawn) / drawn.length()).toBeLessThan(1e-9);
  });

  it('turning live physics on moves nothing; ten of its orbits on, the companion is where the drawn orbit has it, round the hole', () => {
    const h = hole('Cygnus X-1'), sys = systems.holeSystem(h);
    const { source, physics, run } = setup(sys);
    const rel = () => { const [c, s] = source.bodies; return s.pos.clone().sub(c.pos); };
    const want = new Vector3(), v = new Vector3();
    h.companionState(JD, want, v);
    expect(rel().distanceTo(want) / want.length()).toBeLessThan(1e-9);
    physics.setMass(source.sun, source.sun.gm, JD);
    source.attach();
    const P = 5.599829;
    run(JD + 10 * P, P / 200);
    h.companionState(JD + 10 * P, want, v);
    // (the two-body orbit the data's separation was worked out for: still that circle, at that phase)
    expect(rel().distanceTo(want) / want.length()).toBeLessThan(1e-6);
    source.detach(JD + 10 * P);
  });

  it('Sagittarius A*: alone at its centre; a world made round it goes round it as Kepler\'s third law has it for four million Suns', () => {
    const h = hole('Sagittarius A*'), sys = systems.holeSystem(h);
    expect([sys.companions.length, sys.planets.length]).toEqual([0, 0]);
    const { source, physics, run } = setup(sys);
    const centre = source.sun, gm = centre.gm;
    expect(gm / G / (4.297e6 * M_SUN)).toBeCloseTo(1, 12);
    const look = { albedo: 0.3, color: [0.5, 0.5, 0.5] as [number, number, number] };
    const zones = { frost: 3 * AU, nearestPlanet: 0.1 * AU, nearestSun: 0.3 * AU, farthest: 1000 * AU };
    const w = newWorld('terran', centre, [200 * AU, 0, 0], 0, MADE_FIRST_ID, 7, look, zones as never);
    const world = physics.make(w.json, centre, w.pos, w.vel, JD, 'made');
    const start = new Vector3(w.pos[0], w.pos[1], w.pos[2]), a = start.length();
    const year = (2 * Math.PI * Math.sqrt(a ** 3 / (gm + world.gm))) / DAY;
    run(JD + year / 4, year / 400);
    const r = world.pos.clone().sub(centre.pos);
    expect(r.length() / a).toBeCloseTo(1, 3);
    expect(r.angleTo(start)).toBeCloseTo(Math.PI / 2, 2);
  });

  it('a world dropped towards Cygnus X-1 is swallowed: gone, the hole heavier by its mass, told in plain words; Undo brings it back', () => {
    const h = hole('Cygnus X-1'), sys = systems.holeSystem(h);
    const { source, physics, run } = setup(sys);
    const centre = source.sun, gm = centre.gm;
    expect(centre.hole).toBe(true);
    const before = physics.checkpoint(JD);
    const look = { albedo: 0.3, color: [0.5, 0.5, 0.5] as [number, number, number] };
    const w = newWorld('terran', centre, [1, 0, 0], 0, MADE_FIRST_ID, 7, look);
    // (let go at rest beside the hole, 2 million km out, where its companion's tides hardly reach: it falls straight in, within
    // its Roche limit in half an hour or so)
    const at = centre.pos.clone().add(new Vector3(2e9, 0, 0));
    const world = physics.make(w.json, centre, at.toArray(), centre.vel.toArray(), JD, 'made');
    run(JD + 0.2, 0.002);
    expect(source.byId.has(world.id) && !source.isGone(world)).toBe(false);
    // (to the rounding of a world's mass added to 21 Suns': a part in a billion)
    expect((centre.gm - gm) / world.gm).toBeCloseTo(1, 6);
    expect(physics.takeNews().join(' ')).toMatch(/swallowed/i);
    physics.restore(before);
    expect([centre.gm, physics.made.length]).toEqual([gm, 0]);
  });
});
