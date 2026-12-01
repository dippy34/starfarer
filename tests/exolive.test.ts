import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { LivePhysics } from '../src/app/LivePhysics';
import { workedOut } from '../src/app/Worked';
import { decodeWorld, encodeWorld, fromBase64Url, SYSTEM_KEY, toBase64Url, WORLD_FORMAT, WORLD_FORMAT_SYSTEM, WorldError } from '../src/app/SceneWorld';
import { powersFor, type PowerTable } from '../src/app/powersFor';
import { hostMassOf, Systems } from '../src/app/Systems';
import { MADE_FIRST_ID, MADE_MOST, madeAgain, newHole, newMoon, newWorld, SUN_ZONES, zonesOf } from '../src/app/WhatIf';
import { SimClock } from '../src/core/time';
import { G, luminosity, M_SUN, num, R_EARTH } from '../src/sim/physics';
import { Body } from '../src/universe/Body';
import { liveDate } from '../src/sim/SystemSim';
import { lightMass, type ExoPlanet as ExoPlanetT, type PlanetarySystem } from '../src/universe/Planets';
import { GuestBody, PlanetarySim } from '../src/universe/PlanetarySim';
import type { GuestLight } from '../src/universe/SolarSystem';
import { CatalogStar } from '../src/universe/Stars';

// Systems fetches the archive itself: read the real file from public/data instead
globalThis.fetch = (async (url: string) => {
  const t = readFileSync(join(process.cwd(), 'public/data', url.replace(/^disk:\/\/data\//, '')), 'utf8');
  return { ok: true, text: async () => t, json: async () => JSON.parse(t) as unknown };
}) as unknown as typeof fetch;

const DAY = 86_400, AU = 149_597_870_700, M_EARTH = 5.9722e24;
const JD = 2461300.5; // 2026-09-17 0h TDB: 16 September, 23:58 UTC

const systems = new Systems();
let trappist: PlanetarySystem;
beforeAll(async () => {
  await systems.load('disk://data');
  trappist = systems.archiveSystem(systems.findHost('TRAPPIST-1')!)!;
});

/**
 * a generated system: Gl 9848's, as the catalogue has the star (56 pc away, magnitude 11 from Earth, no planet found:
 * the engine makes some up; a star people know gets none, src/app/Systems.ts wellStudied)
 */
function generated(): PlanetarySystem {
  const named = JSON.parse(readFileSync(join(process.cwd(), 'public', 'data', 'stars', 'named.json'), 'utf8'));
  const L: string[] = named.layout;
  const row = named.stars.find((r: unknown[]) => (r[L.indexOf('names')] as string[]).includes('Gl 9848'));
  const at = (k: string) => row[L.indexOf(k)];
  const gl = new CatalogStar(`star:athyg:${at('node')}:${at('slot')}`, new Vector3(at('x_pc'), at('y_pc'), at('z_pc')), at('absMag'), at('teff'), at('spect'), at('names'), null);
  const sys = systems.of(gl);
  if (!sys || sys.real) throw new Error('Gl 9848 has a generated system');
  return sys;
}

/** a star as the catalogue has it (public/data/stars/named.json), made as the app makes a named star (App.getStar) */
function catalogued(name: string): CatalogStar {
  const named = JSON.parse(readFileSync(join(process.cwd(), 'public', 'data', 'stars', 'named.json'), 'utf8'));
  const L: string[] = named.layout;
  const row = named.stars.find((r: unknown[]) => (r[L.indexOf('names')] as string[]).includes(name));
  const at = (k: string) => row[L.indexOf(k)];
  return new CatalogStar(`star:athyg:${at('node')}:${at('slot')}`, new Vector3(at('x_pc'), at('y_pc'), at('z_pc')), at('absMag'), at('teff'), at('spect'), at('names'), null);
}

/** live physics over one system, as the app runs it each frame: the clock advanced, the simulation followed, the bodies placed */
function setup(sys: PlanetarySystem, jd = JD, book: GuestBook | null = null) {
  const source = new PlanetarySim(sys, book);
  source.update(jd);
  const physics = new LivePhysics(source, { left: () => undefined, dropped: () => undefined });
  const clock = new SimClock(jd);
  const run = (to: number, step = 0.25) => {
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

/** where the bodies made round another star are drawn (the Solar System's guests, SolarSystem.addGuest): kept here to look at */
class GuestBook {
  readonly guests = new Map<Body, GuestLight>();
  addGuest(b: Body, light: GuestLight) { this.guests.set(b, light); }
  removeGuest(b: Body) { this.guests.delete(b); }
}

/** each planet's place and velocity about its star on the rail at `jd` */
function rails(sys: PlanetarySystem, jd: number): number[][] {
  return sys.planets.map((p) => {
    const r = new Vector3(), v = new Vector3();
    sys.state(p.spec, jd, r, v);
    return [...r.toArray(), ...v.toArray()];
  });
}

/** each planet's place and velocity about its star as the simulation has them now */
function about(source: PlanetarySim): number[][] {
  const s = source.sun;
  return source.bodies.filter((b) => b !== s).map((b) => [b.pos.x - s.pos.x, b.pos.y - s.pos.y, b.pos.z - s.pos.z, b.vel.x - s.vel.x, b.vel.y - s.vel.y, b.vel.z - s.vel.z]);
}

describe('another star\'s planets under live physics', () => {
  it('TRAPPIST-1 is taken from the archive: its star\'s measured mass, each planet\'s, and their measured sizes', () => {
    const source = new PlanetarySim(trappist);
    expect(trappist.real).toBe(true);
    expect(trappist.hostMass.from).toBe('measured');
    // the archive's 0.0898 solar masses
    expect(source.sun.gm / G / 1.98847e30).toBeCloseTo(0.0898 * (1.98892 / 1.98847), 6);
    expect(source.bodies.map((b) => b.name)).toEqual(['TRAPPIST-1', ...['b', 'c', 'd', 'e', 'f', 'g', 'h'].map((l) => `TRAPPIST-1 ${l}`)]);
    const e = source.bodies.find((b) => b.name === 'TRAPPIST-1 e')!;
    expect(e.gm / G / M_EARTH).toBeCloseTo(0.692, 10);
    expect(source.massKnown(e)).toBe('measured');
    expect(e.radiusEstimated).toBe(false);
    expect(source.simulable).toBe(true);
  });

  it('Proxima Centauri b: only its least mass is known (its star\'s wobble alone: the archive\'s "Msini") and its size was worked out, and the card and the Mass power say so', () => {
    // (the archive's own marks, read by pipeline/mark_estimates.py: before, the card gave both as measured)
    const proxima = systems.archiveSystem(systems.findHost('Proxima Cen')!)!;
    const b = proxima.planets.find((p) => p.spec.name === 'Proxima Cen b')!;
    expect(b.spec.est).toEqual(expect.arrayContaining(['massMin', 'radius']));
    expect(b.info().find(([k]) => k === 'Mass')![1]).toMatch(/^at least [\d.]+ Earth masses$/);
    expect(b.info().find(([k]) => k === 'Radius')![1]).toMatch(/\(estimated\)$/);
    const source = new PlanetarySim(proxima);
    const sb = source.bodies.find((x) => x.name === 'Proxima Cen b')!;
    expect(source.massKnown(sb)).toBe('least');
    expect(sb.radiusEstimated).toBe(true);
  });

  it('the archive\'s marks are all there: thousands of masses and sizes worked out, nearly a thousand least masses', () => {
    const d = JSON.parse(readFileSync(join(process.cwd(), 'public', 'data', 'exoplanets.json'), 'utf8')) as { systems: { planets: { est: string[] }[] | null }[] };
    const marks = (f: string) => d.systems.flatMap((x) => x.planets ?? []).filter((p) => p.est.includes(f)).length;
    expect(marks('mass')).toBeGreaterThan(2900);
    expect(marks('massMin')).toBeGreaterThan(900);
    expect(marks('radius')).toBeGreaterThan(1500);
  });

  for (const [label, sys] of [['TRAPPIST-1 (real)', () => trappist], ['a generated system', generated]] as const) {
    it(`${label}: turning live physics on moves nothing: each planet's place and velocity about its star are the rail's`, () => {
      const system = sys();
      const { source, physics } = setup(system);
      system.update(JD);
      const before = system.planets.map((p) => p.rel.clone());
      // (a change that changes nothing: the star given the mass it has)
      physics.setMass(source.sun, source.sun.gm, JD);
      expect(physics.on).toBe(true);
      source.attach();
      source.place();
      const want = rails(system, JD), got = about(source);
      for (let k = 0; k < want.length; k++) {
        const r = Math.hypot(want[k][0], want[k][1], want[k][2]), v = Math.hypot(want[k][3], want[k][4], want[k][5]);
        for (let c = 0; c < 3; c++) {
          expect(Math.abs(got[k][c] - want[k][c])).toBeLessThan(1e-12 * r);
          expect(Math.abs(got[k][3 + c] - want[k][3 + c])).toBeLessThan(1e-12 * v);
        }
        // and drawn where the rail has it
        expect(system.planets[k].rel.distanceTo(before[k])).toBeLessThan(1e-12 * r);
      }
      // the centre of mass is at rest: the star swings about it, and does not drift away
      let px = 0, py = 0, pz = 0;
      for (const b of source.bodies) { px += b.gm * b.vel.x; py += b.gm * b.vel.y; pz += b.gm * b.vel.z; }
      expect(Math.hypot(px, py, pz) / source.sun.gm).toBeLessThan(1e-9);
      source.detach(JD);
    });
  }

  it('a generated system is marked generated, its star\'s mass the generator\'s', () => {
    const source = new PlanetarySim(generated());
    expect(source.system.hostMass.from).toBe('generated');
    expect(source.massKnown(source.sun)).toBe('generated');
    for (const b of source.bodies) if (b !== source.sun) { expect(source.massKnown(b)).toBe('generated'); expect(b.radiusEstimated).toBe(true); }
  });

  it('a star the archive gives no mass for is weighed by a measured orbit (Kepler\'s third law), else not at all', () => {
    const planet = { aAU: 0.05, periodDays: 4.2, massEarth: 100, est: [] as string[] };
    const m = hostMassOf({ massSun: null, planets: [{ ...planet, est: ['a'] }, planet] as never });
    expect(m.from).toBe('orbits');
    const a = 0.05 * AU, P = 4.2 * DAY;
    expect(m.kg).toBeCloseTo((4 * Math.PI ** 2 * a ** 3) / (6.674e-11 * P * P) - 100 * M_EARTH, -20);
    expect(hostMassOf({ massSun: null, planets: [{ ...planet, est: ['period'] }] as never })).toEqual({ kg: 0, from: 'unknown' });
    expect(hostMassOf({ massSun: 0.5, planets: [] })).toEqual({ kg: 0.5 * 1.98892e30, from: 'measured' });
  });

  it('a star whose measured planets\' orbits disagree with its mass (beyond a fifth less or a quarter more) is weighed by them where they agree among themselves, the archive\'s mass said with it; else it is not simulated', () => {
    // a year's orbit at 1 AU says one Sun; at twice the period, a quarter of one
    const year = { aAU: 1, periodDays: 365.25, massEarth: 1, est: [] as string[] };
    expect(hostMassOf({ massSun: 1, planets: [year] as never }).from).toBe('measured');
    expect(hostMassOf({ massSun: 1.2, planets: [year] as never }).from).toBe('measured');
    const slow = { ...year, periodDays: 2 * 365.25 };
    const m = hostMassOf({ massSun: 1, planets: [year, slow] as never });
    expect(m).toEqual({ kg: 1.98892e30, from: 'disagree' });
    // an estimated period is the pipeline's, worked from the star's mass: it is not a measurement to disagree with
    expect(hostMassOf({ massSun: 1, planets: [year, { ...slow, est: ['period'] }] as never }).from).toBe('measured');
    // weighed by the innermost measured orbit, the next measured one is held to that weight
    expect(hostMassOf({ massSun: null, planets: [year, { ...slow, aAU: 1.6 }] as never }).from).toBe('orbits');
    expect(hostMassOf({ massSun: null, planets: [year, slow] as never }).from).toBe('disagree');
    // (the owner's fix list, #18: "291 star systems have contradictory numbers ... so god mode stays off there") a year's orbit at
    // 1 AU round a star the archive says weighs one and a half Suns: weighed by the orbit, one Sun, the archive's mass kept to say
    const oneSun = (4 * Math.PI ** 2 * AU ** 3) / (6.674e-11 * (365.25 * DAY) ** 2) - M_EARTH;
    expect(hostMassOf({ massSun: 1.5, planets: [year] as never })).toEqual({ kg: oneSun, from: 'reweighed', archiveKg: 1.5 * 1.98892e30 });
    // and with a second orbit that agrees with it (1.6 AU, its period by Kepler's law)
    const far = { ...year, aAU: 1.6, periodDays: 365.25 * 1.6 ** 1.5 };
    expect(hostMassOf({ massSun: 0.5, planets: [year, far] as never }).from).toBe('reweighed');
    // not where the orbits disagree among themselves, nor where they weigh it beyond three times the archive's mass, or a third
    expect(hostMassOf({ massSun: 1.5, planets: [year, slow] as never }).from).toBe('disagree');
    expect(hostMassOf({ massSun: 3.2, planets: [year] as never }).from).toBe('disagree');
    expect(hostMassOf({ massSun: 0.3, planets: [year] as never }).from).toBe('disagree');
  });

  it('of the archive\'s 291 systems whose star\'s mass disagrees with its planets\' orbits, 251 are weighed by the orbits, and 40 stay off', () => {
    const archive = JSON.parse(readFileSync(join(process.cwd(), 'public', 'data', 'exoplanets.json'), 'utf8')) as { systems: Parameters<typeof hostMassOf>[0][] };
    const from = archive.systems.map((s) => hostMassOf(s).from);
    const count = (f: string) => from.filter((x) => x === f).length;
    expect([count('reweighed'), count('disagree')]).toEqual([251, 40]);
    // (Kepler-186 stays off: its planets' orbits disagree among themselves too, b's weighing its star at 0.36 Suns, c's at 0.23)
    expect(hostMassOf(archive.systems.find((s) => (s as { host?: string }).host === 'Kepler-186')!).from).toBe('disagree');
  });

  it('HIP 57274, weighed by its planets\' orbits (the archive says 0.29 Suns, they say about 0.7), keeps its three planets on the orbits drawn under live physics', () => {
    const at = systems.findHost('HIP 57274')!, sys = systems.archiveSystem(at)!;
    expect(sys.hostMass.from).toBe('reweighed');
    expect(sys.hostMass.archiveKg! / 1.98892e30).toBeCloseTo(0.29, 2);
    expect(sys.hostMass.kg / 1.98892e30).toBeGreaterThan(0.65);
    expect(sys.hostMass.kg / 1.98892e30).toBeLessThan(0.75);
    const { source, physics, run } = setup(sys);
    expect(source.simulable).toBe(true);
    expect(source.massKnown(source.sun)).toBe('reweighed');
    physics.setMass(source.sun, source.sun.gm, JD);
    source.attach();
    // over a year (the outermost's orbit takes 432 days), each planet stays between its orbit's nearest and farthest from its
    // star as drawn (a (1 - e) and a (1 + e)), give or take a tenth: on the orbit drawn, not flung off it
    const near = sys.planets.map(() => Infinity), farthest = sys.planets.map(() => 0);
    for (let t = JD + 5; t <= JD + 365; t += 5) {
      run(t, 0.25);
      about(source).forEach((x, k) => { const d = Math.hypot(x[0], x[1], x[2]); near[k] = Math.min(near[k], d); farthest[k] = Math.max(farthest[k], d); });
    }
    sys.planets.forEach((p, k) => {
      expect(near[k]).toBeGreaterThan(0.9 * p.spec.aM * (1 - p.spec.e));
      expect(farthest[k]).toBeLessThan(1.1 * p.spec.aM * (1 + p.spec.e));
    });
    source.detach(JD + 365);
  });

  it('TRAPPIST-1 keeps its energy over a few orbits of its outermost planet (to a part in a million)', () => {
    const { source, physics, run } = setup(trappist);
    physics.setMass(source.sun, source.sun.gm, JD);
    const sim = physics.live!.sim;
    const e0 = sim.energy();
    // three of h's 18.8-day turns: 34 of b's
    run(JD + 3 * 18.77);
    expect(liveDate(physics.live!)).toBeCloseTo(JD + 3 * 18.77, 6);
    expect(Math.abs(sim.energy() / e0 - 1)).toBeLessThan(1e-6);
  });

  it('a Mass change pulls the planets another way, and its Undo brings back everything as it was, to the last bit', () => {
    const { source, physics, clock, run } = setup(trappist);
    const e = source.bodies.find((b) => b.name === 'TRAPPIST-1 e')!;
    const before = physics.checkpoint(clock.jdTdb);
    const real = e.gm;
    // (Mass on e: a thousand times its mass, as the slider's far end)
    physics.setMass(e, 1000 * real, clock.jdTdb);
    source.attach();
    expect(physics.on).toBe(true);
    expect(e.gm).toBe(1000 * real);
    expect(physics.realGm(e)).toBe(real);
    run(JD + 6);
    // its neighbours feel it: d and f are off the paths they would have had
    const changed = about(source);
    const undone = setup(trappist);
    undone.physics.setMass(undone.source.sun, undone.source.sun.gm, JD);
    undone.run(JD + 6);
    const plain = about(undone.source);
    const d = 2, f = 4;
    for (const k of [d, f]) expect(Math.hypot(changed[k][0] - plain[k][0], changed[k][1] - plain[k][1], changed[k][2] - plain[k][2])).toBeGreaterThan(1e5);
    // Undo: the real system, on its rails at the date it was changed
    physics.restore(before);
    clock.jdTdb = before.jd;
    source.detach(clock.jdTdb);
    expect(physics.on).toBe(false);
    expect(e.gm).toBe(real);
    trappist.update(JD);
    const r = rails(trappist, JD);
    trappist.planets.forEach((p, k) => expect(p.rel.toArray()).toEqual(r[k].slice(0, 3)));
    expect(trappist.host.upos.clone().sub(source.origin).length()).toBe(0);
  });

  it('Back to reality puts the star and its planets back on their rails, at the moment the first change was made', () => {
    const { source, physics, clock, run } = setup(trappist);
    const e = source.bodies.find((b) => b.name === 'TRAPPIST-1 e')!;
    // (Move: e put a tenth further out, its velocity kept; then the star made heavier, and time run on)
    physics.move(e, [1.1 * e.pos.x, 1.1 * e.pos.y, 1.1 * e.pos.z], e.vel.toArray(), JD);
    physics.setMass(source.sun, 2 * source.sun.gm, JD);
    source.attach();
    run(JD + 10);
    source.place();
    const moved = trappist.planets[3].rel.clone();
    trappist.update(JD + 10);
    expect(trappist.planets[3].rel.distanceTo(moved)).toBeLessThan(1e-9);
    const said = physics.backToReality(clock);
    source.detach(clock.jdTdb);
    expect(said).toBe('Back to reality, on 16 September 2026');
    expect(clock.jdTdb).toBe(JD);
    expect(physics.on).toBe(false);
    expect(source.sun.gm).toBe(G * trappist.hostMass.kg);
    expect(trappist.live).toBeNull();
    trappist.update(clock.jdTdb);
    const r = rails(trappist, JD);
    trappist.planets.forEach((p, k) => {
      expect(p.rel.toArray()).toEqual(r[k].slice(0, 3));
      expect(p.radius).toBe(p.spec.radiusM);
    });
  });

  it('Remove takes a planet out of the drawing and the simulation; Back to reality brings it back', () => {
    const { source, physics, clock } = setup(trappist);
    const h = source.bodies.find((b) => b.name === 'TRAPPIST-1 h')!;
    physics.remove(h, JD);
    source.attach();
    expect(source.gone(trappist.planets[6])).toBe(true);
    expect(physics.live!.sim.indexOf(h.id)).toBe(-1);
    expect(powersFor(trappist.planets[6], 0, { live: trappist }).mass.works).toBe(false);
    physics.backToReality(clock);
    source.detach(clock.jdTdb);
    expect(source.gone(trappist.planets[6])).toBe(false);
    expect(h.valid).toBe(true);
  });

  it('the one table says Mass, Size, Move, Add and Remove work on TRAPPIST-1 e, and Mass, Move, Add and Remove on its star', () => {
    const working = (t: PowerTable) => (['mass', 'size', 'move', 'add', 'remove'] as const).filter((k) => t[k].works);
    const e = trappist.planets.find((p) => p.name === 'TRAPPIST-1 e')!;
    // (Add round another star too since 29 Nov 2026, the owner: "When I was selected on a solar system before, it won't let me
    // place a black hole wherever I want")
    expect(working(powersFor(e))).toEqual(['mass', 'size', 'move', 'add', 'remove']);
    expect(working(powersFor(trappist.host, 0, { system: trappist }))).toEqual(['mass', 'move', 'add', 'remove']);
    expect(working(powersFor(generated().planets[0]))).toEqual(['mass', 'move', 'add', 'remove']);
    // Add stays off once the made worlds are as many as can be, saying so
    expect(powersFor(e, MADE_MOST).add).toEqual({ works: false, reason: expect.stringContaining(`${MADE_MOST} made worlds`) });
    // and none while live physics runs round the Sun
    expect(working(powersFor(e, 0, { live: 'solar' }))).toEqual([]);
  });

  it('Add round TRAPPIST-1: a black hole made there joins its simulation, is drawn with the Solar System\'s as a guest lit by TRAPPIST-1, and pulls its planets', () => {
    const book = new GuestBook();
    const u = setup(trappist, JD, book), plain = setup(trappist);
    const star = u.source.sun, L = luminosity(star.radius, star.teff).value, zones = zonesOf(L, star.gm / G / 1.98847e30);
    const plan = newHole(star, [0.05 * AU, 0.02 * AU, 0], 0, MADE_FIRST_ID, zones);
    const hole = u.physics.make(plan.json, star, plan.pos, plan.vel, JD, 'made');
    expect(hole).toBeInstanceOf(GuestBody);
    expect((hole as GuestBody).system).toBe(trappist);
    for (const x of [u.source.byId.get(hole.id), u.source.made[0], u.physics.made[0]]) expect(x).toBe(hole);
    expect(u.source.homeOf(hole)).toBe(star);
    expect(u.physics.live!.sim.indexOf(hole.id)).toBeGreaterThanOrEqual(0);
    // (ten Suns: TRAPPIST-1, a tenth of one, goes round it now)
    expect(star.parent).toBe(hole);
    // drawn and found with the Solar System's, lit by TRAPPIST-1 (not the Sun, 12 parsecs off)
    expect([...book.guests.keys()]).toEqual([hole]);
    expect(book.guests.get(hole)!(hole)).toBe(star);
    // the powers over it, while its system is the one live physics runs in; none while it runs round the Sun
    const working = (t: PowerTable) => (['mass', 'size', 'move', 'add', 'remove'] as const).filter((k) => t[k].works);
    expect(working(powersFor(hole, 1, { live: trappist }))).toEqual(['mass', 'move', 'add', 'remove']);
    expect(working(powersFor(hole, 1, { live: 'solar' }))).toEqual([]);
    // a month on, it is where the simulation has it (drawn there), and TRAPPIST-1 e is not where it would be without it
    u.source.attach(); plain.physics.setMass(plain.source.sun, plain.source.sun.gm, JD); plain.source.attach();
    u.run(JD + 30); plain.run(JD + 30);
    expect(hole.upos.sub(u.source.origin, new Vector3()).distanceTo(hole.pos)).toBeLessThan(1);
    const e = u.source.bodies.find((b) => b.name === 'TRAPPIST-1 e')!, e0 = plain.source.bodies.find((b) => b.name === 'TRAPPIST-1 e')!;
    expect(e.pos.clone().sub(u.source.sun.pos).distanceTo(e0.pos.clone().sub(plain.source.sun.pos))).toBeGreaterThan(1e6);
  });

  it('round TRAPPIST-1 worlds that hit break as round the Sun: the pieces are guests lit by TRAPPIST-1, the debris goes round it, and Undo takes them away', () => {
    const book = new GuestBook();
    const u = setup(trappist, JD, book);
    const star = u.source.sun, e = u.source.bodies.find((b) => b.name === 'TRAPPIST-1 e')!, f = u.source.bodies.find((b) => b.name === 'TRAPPIST-1 f')!;
    // (e sent at f from 50,000 km at 25 km/s, a little off centre: far faster than the two's escape velocity)
    const out = f.pos.clone().sub(star.pos).normalize(), side = out.clone().cross(f.vel.clone().sub(star.vel)).normalize();
    u.physics.move(e, f.pos.clone().addScaledVector(out, 5e7).addScaledVector(side, 3e6).toArray(), f.vel.clone().addScaledVector(out, -25e3).toArray(), JD);
    const cp = u.physics.checkpoint(JD);
    u.run(JD + 0.1, 0.005);
    const hits = u.physics.takeHits();
    expect(hits.length).toBe(1);
    expect(['disruption', 'super', 'erosion', 'partial']).toContain(hits[0].broke!.outcome.regime);
    const pieces = u.physics.made.filter((b) => (b.meta.madeAs as { piece?: boolean }).piece);
    expect(pieces.length).toBe(2);
    for (const p of pieces) {
      expect(p).toBeInstanceOf(GuestBody);
      expect(book.guests.get(p)!(p)).toBe(star);
      expect(u.physics.simulated(p)).toBe(true);
    }
    expect(u.physics.debris.find((c) => c.kind === 'stream')!.center).toBe(star.id);
    // Undo: no pieces, no debris, nothing drawn of them
    u.physics.restore(cp);
    expect(u.physics.made.length).toBe(0);
    expect(u.physics.debris.length).toBe(0);
    expect(book.guests.size).toBe(0);
  });

  it('round TRAPPIST-1 a moon made by a planet goes round that planet, a world by the star round the star; Undo takes them out of the simulation and the drawing, Back to reality too', () => {
    const book = new GuestBook();
    const { source, physics, clock } = setup(trappist, JD, book);
    const star = source.sun, e = source.bodies.find((b) => b.name === 'TRAPPIST-1 e')!;
    const zones = zonesOf(luminosity(star.radius, star.teff).value, star.gm / G / 1.98847e30);
    const before = physics.checkpoint(JD);
    const m = newMoon(e, [1e8, 0, 0], 0.03 * AU, 0, MADE_FIRST_ID, zones);
    const moon = physics.make(m.json, e, m.pos, m.vel, JD, 'made');
    const look = { albedo: 0.3, color: [0.5, 0.5, 0.5] as [number, number, number] };
    const w = newWorld('terran', star, [0.08 * AU, 0.01 * AU, 0], 0, MADE_FIRST_ID + 1, 7, look, zones);
    const world = physics.make(w.json, star, w.pos, w.vel, JD, 'made');
    for (const [b, p] of [[moon, e], [world, star]] as const) { expect(b.parent).toBe(p); expect(source.homeOf(b)).toBe(p); }
    // (the frost line of so faint a star is at 0.07 AU, round it: a moon 0.03 AU from it is made of rock)
    expect(m.json.madeAs?.icy).toBe(false);
    expect([...book.guests.keys()]).toEqual([moon, world]);
    const lit = book.guests.get(world)!;
    expect(lit(world)).toBe(star);
    // made again after its Undo, then let go: Undo takes both out (the last made first)
    const after = physics.checkpoint(JD);
    physics.restore(before);
    expect([source.byId.has(world.id), source.byId.has(moon.id), book.guests.size, physics.made.length, e.children.includes(moon)]).toEqual([false, false, 0, 0, false]);
    physics.restore(after);
    expect(source.byId.get(world.id)).toBe(world);
    expect(source.byId.get(moon.id)).toBe(moon);
    expect([...book.guests.keys()].map((b) => b.id)).toEqual([moon.id, world.id]);
    expect(physics.made.map((b) => b.id)).toEqual([moon.id, world.id]);
    expect(moon.parent).toBe(e);
    // the rails and the drawing take no notice of them (they have none of their own)
    source.update(JD);
    source.place();
    physics.backToReality(clock);
    source.detach(clock.jdTdb);
    expect([source.bodies.length, book.guests.size, source.made.length, world.valid, moon.valid]).toEqual([trappist.planets.length + 1, 0, 0, false, false]);
  });

});

describe('a changed system of another star, kept in a link or a save (src/app/SceneWorld.ts)', () => {
  /** TRAPPIST-1 changed: e twice as heavy and half as big again, f moved a tenth out, h taken away, and ten days run on */
  function changed() {
    const u = setup(trappist);
    const [e, f, h] = ['e', 'f', 'h'].map((l) => u.source.bodies.find((b) => b.name === `TRAPPIST-1 ${l}`)!);
    u.physics.setMass(e, 2 * e.gm, JD);
    u.physics.move(f, [1.1 * f.pos.x, 1.1 * f.pos.y, 1.1 * f.pos.z], f.vel.toArray(), JD);
    u.physics.remove(h, JD);
    u.physics.setSize(e, 1.5 * e.radius, JD);
    u.source.attach();
    u.run(JD + 10);
    return { ...u, e };
  }
  const bits = (sim: { read(): void; ids: ArrayLike<number>; pos: ArrayLike<number>; vel: ArrayLike<number> }) => { sim.read(); return [...Array.from(sim.ids)].map((id, i) => [id, ...[0, 1, 2].map((c) => sim.pos[3 * i + c]), ...[0, 1, 2].map((c) => sim.vel[3 * i + c])]); };

  it('is written with its star\'s key and read back the same to the last bit; a link is opened to the same system, changed in the same way, at the same moment', () => {
    const { source, physics, e } = changed();
    const key = trappist.host.key;
    expect(SYSTEM_KEY.test(key)).toBe(true);
    const world = physics.world()!;
    world.system = key;
    const raw = encodeWorld(world);
    expect(raw[0]).toBe(WORLD_FORMAT_SYSTEM);
    const back = decodeWorld(fromBase64Url(toBase64Url(raw))!);
    const blank = structuredClone(world);
    blank.asBody.forEach((f, i) => { if (f & 1) blank.sim.gm[i] = 0; if (f & 2) blank.sim.radius[i] = 0; });
    expect(back).toEqual(blank);
    expect(back.system).toBe(key);
    expect(back.changed.map(([id]) => id)).toEqual([e.id]);
    expect(back.gone).toEqual([source.bodies.find((b) => b.name === 'TRAPPIST-1 h')!.id]);
    // the sender's simulation goes on from what was written (App.share), and the receiver's is the same
    physics.rebase(back);
    source.detach(JD + 10);
    const there = new PlanetarySim(trappist), receiver = new LivePhysics(there, { left: () => undefined, dropped: () => undefined });
    receiver.adoptWorld(back, () => { throw new Error('nothing was made'); });
    expect(bits(receiver.live!.sim)).toEqual(bits(physics.live!.sim));
    const e2 = there.bodies.find((b) => b.name === 'TRAPPIST-1 e')!;
    expect([e2.gm, e2.radius]).toEqual([e.gm, e.radius]);
    expect(receiver.realGm(e2)).toBe(e2.gm / 2);
    expect(liveDate(receiver.live!)).toBe(liveDate(physics.live!));
    expect(there.isGone(there.bodies.find((b) => b.name === 'TRAPPIST-1 h')!)).toBe(true);
    // and it goes on bit for bit the same on both
    for (const l of [receiver, physics]) { const clock = new SimClock(liveDate(l.live!)); clock.jdTdb += 3; l.follow(clock, 1); }
    expect(bits(receiver.live!.sim)).toEqual(bits(physics.live!.sim));
  });

  it('a black hole made round TRAPPIST-1 is kept: written with the system, made again there by the one who opens it, and going on the same, bit for bit', () => {
    const u = setup(trappist, JD, new GuestBook());
    const star = u.source.sun, plan = newHole(star, [0.05 * AU, 0.02 * AU, 0], 0, MADE_FIRST_ID);
    const hole = u.physics.make(plan.json, star, plan.pos, plan.vel, JD, 'made');
    u.source.attach();
    u.run(JD + 5);
    const world = u.physics.world()!;
    world.system = trappist.host.key;
    expect(world.made.map((m) => [m.kind, m.home, m.id])).toEqual([['hole', star.id, hole.id]]);
    const back = decodeWorld(encodeWorld(world));
    u.physics.rebase(back);
    u.source.detach(JD + 5);
    const book = new GuestBook(), there = new PlanetarySim(trappist, book), receiver = new LivePhysics(there, { left: () => undefined, dropped: () => undefined });
    receiver.adoptWorld(back, (m) => madeAgain(m, there.byId.get(m.home)!, null, null, null));
    expect(bits(receiver.live!.sim)).toEqual(bits(u.physics.live!.sim));
    const again = there.byId.get(hole.id)!;
    expect([again instanceof GuestBody, again.gm, again.radius, [...book.guests.keys()][0] === again]).toEqual([true, hole.gm, hole.radius, true]);
    for (const l of [receiver, u.physics]) { const clock = new SimClock(liveDate(l.live!)); clock.jdTdb += 3; l.follow(clock, 1); }
    expect(bits(receiver.live!.sim)).toEqual(bits(u.physics.live!.sim));
  });

  it('older records read as ever: their bytes are unchanged, and a record without a system is of the first form', () => {
    const { physics } = changed();
    const world = physics.world()!;
    const plain = encodeWorld(world);
    expect(plain[0]).toBe(WORLD_FORMAT);
    expect(decodeWorld(plain).system).toBeUndefined();
    world.system = trappist.host.key;
    const named = encodeWorld(world);
    // (the same structure and numbers but for the form's byte and the key's text at the end of the structure)
    expect(named.length).toBeGreaterThan(plain.length);
    expect(named.slice(1, 40)).toEqual(plain.slice(1, 40));
  });

  it('a key that is not a star\'s cannot be written or read', () => {
    const { physics } = changed();
    const world = physics.world()!;
    world.system = 'exohost:../x';
    expect(() => encodeWorld(world)).toThrow();
    world.system = trappist.host.key;
    const bytes = encodeWorld(world);
    // (the key's text damaged to something else of the same length)
    const text = new TextEncoder().encode(trappist.host.key);
    const damaged = Uint8Array.from(bytes);
    // (the structure ends with the key; the doubles follow it)
    const i = damaged.findIndex((_, k) => text.every((c, j) => damaged[k + j] === c));
    expect(i).toBeGreaterThan(0);
    damaged[i] = '#'.charCodeAt(0);
    expect(() => decodeWorld(damaged)).toThrow(WorldError);
  });
});

describe('a star with no planets known: god mode round it all the same (src/app/Systems.ts sandbox)', () => {
  const working = (t: PowerTable) => (['mass', 'size', 'move', 'add', 'remove'] as const).filter((k) => t[k].works);
  const bits = (sim: { read(): void; ids: ArrayLike<number>; pos: ArrayLike<number>; vel: ArrayLike<number> }) => { sim.read(); return [...Array.from(sim.ids)].map((id, i) => [id, ...[0, 1, 2].map((c) => sim.pos[3 * i + c]), ...[0, 1, 2].map((c) => sim.vel[3 * i + c])]); };

  it('Sirius, Vega, Betelgeuse and Rigil Kentaurus have no planets, real or made up: each has a system of its own with none, its star weighed by its light', () => {
    for (const name of ['Sirius', 'Vega', 'Betelgeuse', 'Rigil Kentaurus']) {
      const star = catalogued(name);
      expect(systems.of(star)).toBeNull();
      const sys = systems.sandbox(star)!;
      expect([sys.host, sys.planets.length, sys.hostMass.from]).toEqual([star, 0, 'light']);
      expect(sys.hostMass.kg / (lightMass(star) * M_SUN)).toBeCloseTo(1, 3);
      // (the same each time it is asked for: the one live physics runs in stays the same, App.powerBody)
      expect(systems.sandbox(star)).toBe(sys);
    }
    // a star with planets has its own: Gl 9848's made-up ones
    const gl = generated();
    expect(systems.sandbox(gl.host as CatalogStar)).toBe(gl);
  });

  it('the one table gives Sirius Mass, Move, Add and Remove, its Size saying why not; none while live physics runs round the Sun', () => {
    const sirius = catalogued('Sirius'), sys = systems.sandbox(sirius)!;
    const t = powersFor(sirius, 0, { system: sys });
    expect(working(t)).toEqual(['mass', 'move', 'add', 'remove']);
    expect(t.size).toEqual({ works: false, reason: "A star's size is not changed separately here" });
    expect(working(powersFor(sirius, MADE_MOST, { system: sys }))).toEqual(['mass', 'move', 'remove']);
    expect(working(powersFor(sirius, 0, { system: sys, live: 'solar' }))).toEqual([]);
    // (its mass said to be worked out from its light)
    const source = new PlanetarySim(sys);
    expect(source.massKnown(source.sun)).toBe('light');
    expect(source.simulable).toBe(true);
  });

  it('a world made round Sirius goes round it as fast as Kepler\'s third law has it for the mass worked out from its light; Mass and Move work on Sirius; Undo takes it all back', () => {
    const sys = systems.sandbox(catalogued('Sirius'))!, book = new GuestBook();
    const u = setup(sys, JD, book);
    const star = u.source.sun, gm = star.gm;
    expect(gm).toBe(G * sys.hostMass.kg);
    const zones = zonesOf(luminosity(star.radius, star.teff).value, gm / G / M_SUN);
    const before = u.physics.checkpoint(JD);
    const w = newWorld('terran', star, [3 * AU, 0, 0], 0, MADE_FIRST_ID, 7, { albedo: 0.3, color: [0.5, 0.5, 0.5] }, zones);
    const world = u.physics.make(w.json, star, w.pos, w.vel, JD, 'made');
    expect(world).toBeInstanceOf(GuestBody);
    expect(book.guests.get(world)!(world)).toBe(star);
    expect(u.source.homeOf(world)).toBe(star);
    // a quarter of the way round in a quarter of its year, at the same distance
    const start = new Vector3(w.pos[0], w.pos[1], w.pos[2]), a = start.length();
    const year = (2 * Math.PI * Math.sqrt(a ** 3 / (gm + world.gm))) / DAY;
    u.run(JD + year / 4, year / 400);
    const r = world.pos.clone().sub(star.pos);
    expect(r.length() / a).toBeCloseTo(1, 3);
    expect(r.angleTo(start)).toBeCloseTo(Math.PI / 2, 2);
    // Sirius twice as heavy, then moved: both through the same live physics
    const t = u.clock.jdTdb;
    u.physics.setMass(star, 2 * gm, t);
    expect(star.gm).toBe(2 * gm);
    const to = star.pos.clone().addScalar(1e9);
    u.physics.move(star, to.toArray(), star.vel.toArray(), t);
    expect(star.pos.distanceTo(to)).toBeLessThan(1);
    // Undo: the world gone from the simulation and the drawing, Sirius as it was
    u.physics.restore(before);
    expect([u.physics.made.length, book.guests.size, u.source.byId.has(world.id), star.gm]).toEqual([0, 0, false, gm]);
  });

  it('a change round Sirius kept in a link is opened elsewhere to the same system, worked out again there the same to the last bit', async () => {
    const sys = systems.sandbox(catalogued('Sirius'))!;
    const u = setup(sys, JD, new GuestBook());
    const star = u.source.sun, plan = newHole(star, [2 * AU, 1 * AU, 0], 0, MADE_FIRST_ID);
    const hole = u.physics.make(plan.json, star, plan.pos, plan.vel, JD, 'made');
    u.source.attach();
    u.run(JD + 20, 0.5);
    const world = u.physics.world()!;
    world.system = sys.host.key;
    const back = decodeWorld(encodeWorld(world));
    u.physics.rebase(back);
    u.source.detach(JD + 20);
    // (another device: the archive read afresh, Sirius made again from the catalogue, its mass worked out again from its light)
    const elsewhere = new Systems();
    await elsewhere.load('disk://data');
    const sys2 = elsewhere.sandbox(catalogued('Sirius'))!;
    expect(sys2).not.toBe(sys);
    expect([sys2.hostMass, sys2.n.toArray()]).toEqual([sys.hostMass, sys.n.toArray()]);
    const book = new GuestBook(), there = new PlanetarySim(sys2, book), receiver = new LivePhysics(there, { left: () => undefined, dropped: () => undefined });
    receiver.adoptWorld(back, (m) => madeAgain(m, there.byId.get(m.home)!, null, null, null));
    expect(bits(receiver.live!.sim)).toEqual(bits(u.physics.live!.sim));
    expect(there.byId.get(hole.id)!.gm).toBe(hole.gm);
    for (const l of [receiver, u.physics]) { const clock = new SimClock(liveDate(l.live!)); clock.jdTdb += 3; l.follow(clock, 1); }
    expect(bits(receiver.live!.sim)).toEqual(bits(u.physics.live!.sim));
  });
});

describe('what is worked out for a planet of another star follows its mass and size now (src/app/Worked.ts)', () => {
  const planet = () => trappist.planets.find((p) => p.name === 'TRAPPIST-1 e')!;
  const row = (rows: ReturnType<typeof workedOut>, label: string) => rows.find((r) => r.label === label)!;

  it('as the archive has it, from the archive\'s mass and size; at twice its mass, from twice the mass, the working showing the new numbers', () => {
    const e = planet(), s = e.spec;
    const base = workedOut(e);
    expect(base.map((r) => r.label)).toEqual(['Surface gravity', 'Escape velocity', 'Mean density']);
    const g0 = (G * s.massKg) / s.radiusM ** 2;
    expect(Number(row(base, 'Surface gravity').text.split(' ')[0])).toBeCloseTo(g0, 1);
    // (as live physics gives the same: nothing changed, nothing new)
    expect(workedOut(e, null, { massKg: s.massKg, radiusM: s.radiusM })).toEqual(base);
    // twice the mass, its size as it was: twice the gravity, root two times the escape speed, twice the density
    const twice = workedOut(e, null, { massKg: 2 * s.massKg, radiusM: s.radiusM });
    expect(Number(row(twice, 'Surface gravity').text.split(' ')[0])).toBeCloseTo(2 * g0, 1);
    expect(row(twice, 'Surface gravity').math).not.toBe(row(base, 'Surface gravity').math);
    expect(row(twice, 'Surface gravity').math).toContain(`${num(2 * s.massKg)} kg`);
    const v = (rows: ReturnType<typeof workedOut>) => parseFloat(row(rows, 'Escape velocity').text);
    expect(v(twice) / v(base)).toBeCloseTo(Math.SQRT2, 2);
    const d = (rows: ReturnType<typeof workedOut>) => parseFloat(row(rows, 'Mean density').text);
    expect(d(twice) / d(base)).toBeCloseTo(2, 2);
    // and at half its size, four times the gravity
    const small = workedOut(e, null, { massKg: s.massKg, radiusM: s.radiusM / 2 });
    expect(Number(row(small, 'Surface gravity').text.split(' ')[0])).toBeCloseTo(4 * g0, 1);
  });

  it('a planet whose mass was only estimated (or whose size was) has no such lines until the explorer sets what is missing', () => {
    // (the archive estimates some planets' masses from their size, and some sizes from their mass)
    let est: ExoPlanetT | undefined;
    for (let i = 0; i < systems.archiveCount.systems && !est; i++) est = systems.archiveSystem(i)?.planets.find((p) => p.spec.real && p.spec.est.includes('mass') && !p.spec.est.includes('radius') && p.spec.radiusM > 0 && p.spec.massKg > 0);
    expect(est).toBeDefined();
    const e = est!, s = e.spec;
    expect(workedOut(e)).toEqual([]);
    // its mass set: its size is the archive's own, and the lines come
    expect(workedOut(e, null, { massKg: 2 * s.massKg, radiusM: s.radiusM }).map((r) => r.label)).toEqual(['Surface gravity', 'Escape velocity', 'Mean density']);
    // its size set alone: its mass is still an estimate (the archive's), and nothing is worked out
    expect(workedOut(e, null, { massKg: s.massKg, radiusM: 2 * s.radiusM })).toEqual([]);
  });
});

describe('the zones round a small star (src/app/WhatIf.ts: zonesOf)', () => {
  it('round the Sun they are as they were: the frost line at 3 AU, the nearest planet 0.1 AU, the nearest sun 0.3 AU, the farthest 60 AU', () => {
    expect(SUN_ZONES).toEqual({ frost: 3 * AU, nearestPlanet: 0.1 * AU, nearestSun: 0.3 * AU, farthest: 60 * AU });
    expect(zonesOf(1, 1)).toEqual(SUN_ZONES);
  });

  it('round TRAPPIST-1 they shrink with its light and mass: the frost line among its planets, not 3 AU out', () => {
    // the archive's TRAPPIST-1: 0.1192 of the Sun's radius, 2,566 K, 0.0898 of its mass; its light by Stefan and Boltzmann
    const L = luminosity(0.1192 * 695_700e3, 2566).value;
    expect(L).toBeGreaterThan(5e-4);
    expect(L).toBeLessThan(6e-4);
    const z = zonesOf(L, 0.0898);
    expect(z.frost / AU).toBeGreaterThan(0.06);
    expect(z.frost / AU).toBeLessThan(0.08);
    // nearer than its innermost planet (b, 0.0115 AU) a planet can still be made
    expect(z.nearestPlanet / AU).toBeLessThan(0.0115);
    expect(z.farthest / AU).toBeCloseTo(60 * Math.sqrt(0.0898), 10);
    // a moon made 0.1 AU from it is icy; 0.1 AU from the Sun it would be rock
    const world = new Body(1, 'Test world', 'planet');
    world.gm = G * 5.9722e24;
    world.radius = R_EARTH;
    world.radii = [R_EARTH, R_EARTH, R_EARTH];
    expect(newMoon(world, [10 * R_EARTH, 0, 0], 0.1 * AU, 0, 900_000_001, z).json.madeAs?.icy).toBe(true);
    expect(newMoon(world, [10 * R_EARTH, 0, 0], 0.1 * AU, 0, 900_000_001).json.madeAs?.icy).toBe(false);
  });
});
