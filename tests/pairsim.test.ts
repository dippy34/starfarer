import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { LivePhysics } from '../src/app/LivePhysics';
import { Systems } from '../src/app/Systems';
import { SimClock } from '../src/core/time';
import { G, M_SUN } from '../src/sim/physics';
import { pairMassKg, partnerState } from '../src/universe/Binaries';
import { lightMass, type PlanetarySystem } from '../src/universe/Planets';
import { PlanetarySim, type SimBody } from '../src/universe/PlanetarySim';
import { CatalogStar } from '../src/universe/Stars';

// the data as the app has it, read from public/data (as tests/exolive.test.ts does)
globalThis.fetch = (async (url: string) => {
  const t = readFileSync(join(process.cwd(), 'public/data', url.replace(/^disk:\/\/data\//, '')), 'utf8');
  return { ok: true, text: async () => t, json: async () => JSON.parse(t) as unknown };
}) as unknown as typeof fetch;

const JD = 2461300.5;
const named = JSON.parse(readFileSync(join(process.cwd(), 'public/data/stars/named.json'), 'utf8')) as { layout: string[]; stars: unknown[][] };
/** the app's star of a name, as App.getStar makes it (one object a star) */
const made = new Map<string, CatalogStar>();
const star = (name: string): CatalogStar | null => {
  if (made.has(name)) return made.get(name)!;
  const L = named.layout, row = named.stars.find((r) => (r[L.indexOf('names')] as string[])[0] === name);
  if (!row) return null;
  const at = (k: string) => row[L.indexOf(k)] as number;
  const s = new CatalogStar(`star:athyg:${at('node')}:${at('slot')}`, new Vector3(at('x_pc'), at('y_pc'), at('z_pc')), at('absMag'), at('teff'), row[L.indexOf('spect')] as string, row[L.indexOf('names')] as string[], null);
  made.set(name, s);
  return s;
};

const systems = new Systems();
beforeAll(async () => {
  await systems.load('disk://data');
  systems.starNamed = star;
});

function setup(sys: PlanetarySystem, jd = JD) {
  const source = new PlanetarySim(sys);
  source.update(jd);
  const physics = new LivePhysics(source, { left: () => undefined, dropped: () => undefined });
  const clock = new SimClock(jd);
  const run = (to: number, step: number) => {
    for (let n = 0; to - clock.jdTdb > 1e-9 && n < 1e7; n++) {
      clock.jdTdb = Math.min(to, clock.jdTdb + step);
      physics.follow(clock, 1);
      source.update(clock.jdTdb);
      physics.place(clock.jdTdb);
      source.place();
    }
  };
  return { source, physics, run };
}

describe('a double star, one system for its two stars (src/app/Systems.ts pairOf)', () => {
  it('Sirius and Sirius B: the same system from either, Sirius at its centre, B going round it, the pair weighed by its orbit', () => {
    const a = star('Sirius')!, b = star('Sirius B')!, sys = systems.sandbox(a)!;
    expect(systems.sandbox(b)).toBe(sys);
    expect([sys.host, sys.planets.length, sys.companions.length, sys.companions[0].star, sys.hostMass.from, sys.companions[0].known]).toEqual([a, 0, 1, b, 'pair', 'pair']);
    // (the pair's mass by Kepler's law at Sirius's distance, shared as their light shares it)
    const total = pairMassKg(systems.binaries.get('Sirius')!, a.posPc.length(), G), lA = lightMass(a), lB = lightMass(b);
    expect((sys.hostMass.kg + sys.companions[0].massKg) / total).toBeCloseTo(1, 12);
    expect(sys.hostMass.kg / total).toBeCloseTo(lA / (lA + lB), 12);
    expect(total / M_SUN).toBeGreaterThan(3);
    // (Rigil Kentaurus and Toliman too)
    const rk = systems.sandbox(star('Rigil Kentaurus')!)!;
    expect([rk.host.name, rk.companions[0].star.name]).toEqual(['Rigil Kentaurus', 'Toliman']);
    expect(systems.sandbox(star('Toliman')!)).toBe(rk);
  });

  it('B is drawn on its orbit while the system is in use (once its catalogue place is final), and back at that place after', () => {
    const a = star('Sirius')!, b = star('Sirius B')!, sys = systems.sandbox(a)!;
    const catalogue = b.upos.sub(a.upos, new Vector3()).length();
    // (not while its catalogue place may still be corrected: the app moves an explorer parked by it along with that, App.getStar)
    sys.update(JD);
    expect(b.upos.sub(a.upos, new Vector3()).length() / catalogue).toBeCloseTo(1, 9);
    b.exact = true;
    sys.update(JD);
    const want = new Vector3(), v = new Vector3();
    partnerState(systems.binaries.get('Sirius')!, true, a.posPc.clone().normalize(), a.posPc.length(), JD, want, v);
    expect(b.upos.sub(a.upos, new Vector3()).distanceTo(want)).toBeLessThan(1e3);
    // (its catalogue place is another parallax's, thousands of AU off; its orbit's, some 20 AU)
    expect(catalogue / 1.495978707e11).toBeGreaterThan(1000);
    expect(want.length() / 1.495978707e11).toBeLessThan(40);
    sys.rest();
    expect(b.upos.sub(a.upos, new Vector3()).length() / catalogue).toBeCloseTo(1, 9);
  });

  it('turning live physics on moves nothing; an orbit on (50 years), Sirius B is where its measured orbit has it', () => {
    const a = star('Sirius')!, sys = systems.sandbox(a)!;
    const { source, physics, run } = setup(sys);
    const rel = () => { const [c, s] = source.bodies as SimBody[]; return s.pos.clone().sub(c.pos); };
    const o = systems.binaries.get('Sirius')!, dir = a.posPc.clone().normalize(), d = a.posPc.length();
    const want = new Vector3(), v = new Vector3();
    partnerState(o, true, dir, d, JD, want, v);
    expect(rel().distanceTo(want) / want.length()).toBeLessThan(1e-9);
    physics.setMass(source.sun, source.sun.gm, JD);
    source.attach();
    run(JD + o.P * 365.25, 2);
    partnerState(o, true, dir, d, JD + o.P * 365.25, want, v);
    // (the two-body orbit its mass was worked out for: the same ellipse, at the same phase, a whole period on)
    expect(rel().distanceTo(want) / want.length()).toBeLessThan(1e-5);
  });
});
