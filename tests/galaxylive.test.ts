import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { galactocentric, GalaxyLive, type GalaxyWorld, GROUP_REACH, RIDE_REACH } from '../src/app/GalaxyLive';
import { GalaxyModel, lookFor } from '../src/render/GalaxiesLayer';
import { noise3D } from '../src/render/Noise3D';
import { KMS, StarPull } from '../src/sim/GalaxyDynamics';
import { Galaxy, type GalaxyData } from '../src/universe/Galaxies';
import type { MassEntry } from '../src/universe/GalaxyMass';
import { MilkyWay } from '../src/universe/MilkyWay';

const data = join(__dirname, '..', 'public', 'data');
const galaxies = (JSON.parse(readFileSync(join(data, 'galaxies.json'), 'utf8')) as { galaxies: GalaxyData[] }).galaxies.map((d, i) => new Galaxy(d, i));
const masses = new Map((JSON.parse(readFileSync(join(data, 'galaxy-masses.json'), 'utf8')) as { galaxies: MassEntry[] }).galaxies.map((g) => [g.name, g]));
const models = new Map<Galaxy, GalaxyModel>();
const world = (): GalaxyWorld => ({
  galaxies, milkyWay: new MilkyWay(), masses,
  model: (g) => { let m = models.get(g); if (!m) { m = new GalaxyModel(g, lookFor(g, galaxies), noise3D().data); models.set(g, m); } return m; },
});
const named = (n: string) => galaxies.find((g) => g.name === n)!;
const kpc = (a: Vector3, b: Vector3) => a.distanceTo(b) / 3.0856775814913673e19;

describe('god mode at the galaxies: the Local Group', () => {
  it('the stars step as they did when each step worked out every pull twice: the pulls a step ends with are kept for the next, to the last bit, and worked out again after any change', () => {
    type Stepping = { stepAwake: (before: unknown, h: number) => void; accFor: unknown };
    const run = (keep: boolean) => {
      const live = new GalaxyLive(world());
      if (!keep) {
        const step = (GalaxyLive.prototype as unknown as Stepping).stepAwake;
        (live as unknown as Stepping).stepAwake = function (this: Stepping, before: unknown, h: number) { this.accFor = null; step.call(this, before, h); };
      }
      const pull = StarPull.prototype.pull;
      let pulls = 0;
      StarPull.prototype.pull = function (this: StarPull, r: number) { pulls++; return pull.call(this, r); };
      try {
        live.begin(named('Andromeda Galaxy'), 3000);
        const m31 = live.member(named('Andromeda Galaxy'))!;
        live.wakeStars(m31);
        live.wakeStars(live.member(named('Triangulum Galaxy'))!);
        live.advance(0.2);
        // (changes between steps: a mass, a galaxy moved; what was kept is worked out again)
        live.setScale(m31, 2);
        live.advance(0.05);
        live.moveTo(m31, [m31.centre.pos[0] + 5, m31.centre.pos[1], m31.centre.pos[2]]);
        live.advance(0.05);
      } finally { StarPull.prototype.pull = pull; }
      return { pos: [...live.pos], vel: [...live.vel], pulls };
    };
    const kept = run(true), again = run(false);
    expect(kept.pos).toEqual(again.pos);
    expect(kept.vel).toEqual(again.vel);
    // (and half the work: one set of pulls a step where there were two)
    expect(kept.pulls / again.pulls).toBeLessThan(0.55);
    expect(kept.pulls / again.pulls).toBeGreaterThan(0.45);
  });

  it("a change to Andromeda brings in its group: the Milky Way, M31 and M33 as measured, the weighed ones near, and the small ones riding with them", () => {
    const w = world();
    const live = new GalaxyLive(w);
    live.begin(named('Andromeda Galaxy'), 3000);
    const names = live.members.map((m) => m.name);
    expect(names).toEqual(expect.arrayContaining(['Milky Way', 'Andromeda Galaxy', 'Triangulum Galaxy']));
    for (const m of live.members) expect(Math.hypot(...galactocentric(m.obj).map((x, k) => x - galactocentric(named('Andromeda Galaxy'))[k]))).toBeLessThanOrEqual(GROUP_REACH);
    // (M31 and M33 move as van der Marel et al. measured; the Milky Way is at rest)
    const m31 = live.member(named('Andromeda Galaxy'))!;
    expect(m31.centre.vel.map((v) => v / KMS)).toEqual([72.6, -69.7, 50.9].map((v) => expect.closeTo(v, 6)));
    expect(live.member(w.milkyWay)!.centre.vel).toEqual([0, 0, 0]);
    // (M32 rides with M31, the Large Magellanic Cloud with the Milky Way; none farther than RIDE_REACH)
    expect(live.riders.find((r) => r.obj.name === 'M32')?.host).toBe(m31);
    expect(live.riders.find((r) => r.obj.name === 'Large Magellanic Cloud')?.host.name).toBe('Milky Way');
    for (const r of live.riders) expect(Math.hypot(...r.offset)).toBeLessThanOrEqual(RIDE_REACH);
    // (the three heaviest in stars are drawn as stars, asleep)
    expect(live.members.filter((m) => m.stars).map((m) => m.name).sort()).toEqual(['Andromeda Galaxy', 'Milky Way', 'Triangulum Galaxy']);
    expect(live.members.every((m) => !m.stars?.awake)).toBe(true);
    // (M31's disc turns as measured: its spin 76° from the orbit's, as van der Marel et al. have it)
    expect(m31.spinMeasured).toBe(true);
  });

  it('left to itself, M31 comes by about four billion years on: their stars are set going, the small ones keep their places by them, and Back to reality puts all back', () => {
    const w = world();
    const live = new GalaxyLive(w);
    const m31g = named('Andromeda Galaxy'), m32 = named('M32');
    const home31 = m31g.upos.toVector3(new Vector3()), home32 = m32.upos.toVector3(new Vector3()), homeMW = w.milkyWay.upos.toVector3(new Vector3());
    const off = home32.clone().sub(home31);
    live.begin(m31g, 3000);
    const mw = live.member(w.milkyWay)!, m31 = live.member(m31g)!;
    let closest = Infinity, when = 0;
    while (live.t < 4.6) {
      live.advance(0.02);
      live.place();
      const d = kpc(m31g.upos.toVector3(new Vector3()), w.milkyWay.upos.toVector3(new Vector3()));
      if (d < closest) { closest = d; when = live.t; }
    }
    // (the app's M31 is at SIMBAD's 780 kpc, not van der Marel et al.'s 770: a little later and wider than their 3.9-4.1 Gyr and 31-44 kpc)
    expect(when).toBeGreaterThan(3.7);
    expect(when).toBeLessThan(4.6);
    expect(closest).toBeLessThan(80);
    expect(live.log.some((e) => e.text.startsWith('closest:'))).toBe(true);
    expect(mw.stars!.awake && m31.stars!.awake).toBe(true);
    // (seen from the Milky Way: it stays where it was)
    expect(kpc(w.milkyWay.upos.toVector3(new Vector3()), homeMW)).toBeLessThan(1e-6);
    // (M32 keeps its place by M31)
    expect(m32.upos.toVector3(new Vector3()).sub(m31g.upos.toVector3(new Vector3())).distanceTo(off) / 3.0856775814913673e19).toBeLessThan(1e-6);
    live.end();
    expect(kpc(m31g.upos.toVector3(new Vector3()), home31)).toBeLessThan(1e-9);
    expect(kpc(m32.upos.toVector3(new Vector3()), home32)).toBeLessThan(1e-9);
  });

  it('the stars of a galaxy set going keep to it: a billion years after they wake, most of the Milky Way is still within its disc', () => {
    const w = world();
    const live = new GalaxyLive(w);
    live.begin(w.milkyWay, 4000);
    const mw = live.member(w.milkyWay)!;
    live.wakeStars(mw);
    // (M31 is 780 kpc away: a billion years is quiet; the stars keep their disc)
    live.advance(1);
    const out = new Float32Array(live.pos.length), seen = new Uint8Array(live.kind.length);
    live.starPlaces(out, seen);
    const s = mw.stars!;
    let inside = 0;
    for (let i = s.from; i < s.to; i++) if (Math.hypot(out[3 * i], out[3 * i + 1]) < 20 && Math.abs(out[3 * i + 2]) < 3) inside++;
    expect(inside / (s.to - s.from)).toBeGreaterThan(0.9);
  });
});

describe("the galaxies' clock", () => {
  it('goes on by however little it is asked (a leftover of a ten-trillionth of a Gyr once stopped it for good)', () => {
    const live = new GalaxyLive(world());
    live.begin(named('Andromeda Galaxy'), 600);
    live.advance(0.5);
    const t = live.t;
    expect(live.advance(1e-14)).toBeGreaterThan(0);
    expect(live.t).toBeGreaterThan(t);
    // (a loop that asks for what is left until it gets there, gets there)
    let rounds = 0;
    while (live.t < 0.6 && rounds < 1e5) { live.advance(Math.min(0.02, 0.6 - live.t)); rounds++; }
    expect(live.t).toBeGreaterThanOrEqual(0.6);
  });
});
