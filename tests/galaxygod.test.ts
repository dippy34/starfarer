import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { futureWords, GalaxyGod, galaxyFarWords, galaxyMassWords, yearsWords } from '../src/app/GalaxyGod';
import { GalaxyLive } from '../src/app/GalaxyLive';
import { GalaxyModel, lookFor } from '../src/render/GalaxiesLayer';
import { noise3D } from '../src/render/Noise3D';
import { UPos } from '../src/core/upos';
import { Galaxy, type GalaxyData } from '../src/universe/Galaxies';
import type { MassEntry } from '../src/universe/GalaxyMass';
import { MilkyWay } from '../src/universe/MilkyWay';

const data = join(__dirname, '..', 'public', 'data');
const galaxies = (JSON.parse(readFileSync(join(data, 'galaxies.json'), 'utf8')) as { galaxies: GalaxyData[] }).galaxies.map((d, i) => new Galaxy(d, i));
const masses = new Map((JSON.parse(readFileSync(join(data, 'galaxy-masses.json'), 'utf8')) as { galaxies: MassEntry[] }).galaxies.map((g) => [g.name, g]));
const models = new Map<Galaxy, GalaxyModel>();
const model = (g: Galaxy) => { let m = models.get(g); if (!m) { m = new GalaxyModel(g, lookFor(g, galaxies), noise3D().data); models.set(g, m); } return m; };
const named = (n: string) => galaxies.find((g) => g.name === n)!;

/** the app as god mode at the galaxies sees it, without a page: the simulation, and stand-ins for what draws and what is said */
function god() {
  const milkyWay = new MilkyWay();
  const toasts: string[] = [];
  const app = {
    galaxyLive: new GalaxyLive({ galaxies, milkyWay, masses, model }),
    swarm: { build: () => undefined, clear: () => undefined },
    galaxies: { modelOf: model },
    milkyWay, lean: true,
    rig: { upos: UPos.from(0, 0, 0), ray: () => new Vector3(0, 0, -1) },
    hud: { toast: (t: string) => { toasts.push(t); } },
    project: () => null,
    view: { pixelRatio: 1, pixelAngle: 1e-3, quat: new Quaternion() },
  };
  return { gg: new GalaxyGod(app as never), app, toasts };
}
const bits = (g: Galaxy | MilkyWay) => { const u = g.upos; return [u.xh, u.xl, u.yh, u.yl, u.zh, u.zl].join(); };

describe("the galaxies' words", () => {
  it("say their time, mass and distances as people do", () => {
    expect(yearsWords(4.14)).toBe('4.1 billion years');
    expect(yearsWords(0.268)).toBe('268 million years');
    // (two figures below ten, three from ten up, as the app's other numbers: Powers.round)
    expect(yearsWords(0.0412)).toBe('41.2 million years');
    expect(yearsWords(0.0041)).toBe('4.1 million years');
    expect(galaxyMassWords(1.5e12)).toBe('1.5 trillion Suns');
    expect(galaxyMassWords(4.5e10)).toBe('45 billion Suns');
    // (41 kpc: 130,000 light years; 780 kpc: 2.5 million)
    expect(galaxyFarWords(41)).toBe('130,000 light years');
    expect(galaxyFarWords(780)).toBe('2.5 million light years');
  });

  it("say the big three's future as measured, and how sure it is; nothing for the others", () => {
    expect(futureWords('Andromeda Galaxy')).toMatch(/^Comes by the Milky Way in about 4 billion years.*as measured in 2012.*about as likely as not\)$/);
    expect(futureWords('Milky Way')).toMatch(/^Andromeda comes by/);
    expect(futureWords('Triangulum Galaxy')).toMatch(/^Goes round Andromeda/);
    expect(futureWords("Bode's Galaxy")).toBe(null);
  });
});

describe('god mode at the galaxies: changes, the watch and Undo', () => {
  it('a change begins the simulation and is offered to watch; time waits until Watch, then runs at the watch pace', () => {
    const { gg, app } = god();
    const m31 = named('Andromeda Galaxy');
    gg.setMass(m31, 2);
    expect(gg.on).toBe(true);
    expect(gg.offered).toBe(true);
    expect(gg.rate).toBe(0);
    gg.frame(0.5, Infinity);
    expect(app.galaxyLive.t).toBe(0);
    gg.watch();
    expect(gg.rate).toBeGreaterThan(0);
    gg.frame(0.5, Infinity);
    expect(app.galaxyLive.t).toBeGreaterThan(0);
    expect(gg.when()).toMatch(/years on$/);
  });

  it('Undo of the change that began it is Back to reality, every galaxy to the last bit of its place', () => {
    const { gg, app } = god();
    const m31 = named('Andromeda Galaxy'), m32 = named('M32');
    const before = [bits(m31), bits(m32)];
    gg.setMass(m31, 3);
    gg.watch();
    // (each frame the app puts the galaxies where the simulation has them: App.tickGalaxies)
    for (let k = 0; k < 20; k++) { gg.frame(0.25, Infinity); app.galaxyLive.place(); }
    expect(bits(m31)).not.toBe(before[0]);
    gg.undo();
    expect(gg.on).toBe(false);
    expect([bits(m31), bits(m32)]).toEqual(before);
  });

  it("Undo of a later change goes back to just before it, the simulation still on; Remove takes a galaxy away", () => {
    const { gg, app } = god();
    const m31 = named('Andromeda Galaxy');
    gg.watch(m31);
    for (let k = 0; k < 10; k++) gg.frame(0.25, Infinity);
    const t = app.galaxyLive.t;
    expect(t).toBeGreaterThan(0);
    gg.stop();
    gg.setMass(m31, 5);
    expect(app.galaxyLive.member(m31)!.scale).toBe(5);
    gg.undo();
    expect(gg.on).toBe(true);
    expect(app.galaxyLive.member(m31)!.scale).toBe(1);
    expect(app.galaxyLive.t).toBe(t);
    gg.remove(m31);
    expect(app.galaxyLive.gone(m31)).toBe(true);
    gg.undo();
    expect(app.galaxyLive.gone(m31)).toBe(false);
    gg.reality(true);
    expect(gg.on).toBe(false);
  });

  it('Move turned on and off with nothing moved leaves nothing simulated', () => {
    const { gg } = god();
    const m31 = named('Andromeda Galaxy');
    gg.toggleMove(m31);
    expect(gg.moving).toBe(m31);
    gg.toggleMove(m31);
    expect(gg.moving).toBe(null);
    expect(gg.on).toBe(false);
  });

  it('a galaxy far from the Local Group is another group: one at a time', () => {
    const { gg } = god();
    gg.setMass(named('Andromeda Galaxy'), 2);
    expect(gg.elsewhere(named("Bode's Galaxy"))).toBe(true);
    expect(gg.elsewhere(named('Triangulum Galaxy'))).toBe(false);
    // (M32 is not weighed: it rides with M31, in the group)
    expect(gg.elsewhere(named('M32'))).toBe(false);
  });
});
