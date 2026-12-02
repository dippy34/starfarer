import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { GalaxyGod } from '../src/app/GalaxyGod';
import { GalaxyLive } from '../src/app/GalaxyLive';
import { KPC, PC } from '../src/core/units';
import { UPos } from '../src/core/upos';
import { GalaxyModel, lookFor } from '../src/render/GalaxiesLayer';
import { noise3D } from '../src/render/Noise3D';
import { haloOfStars } from '../src/sim/GalaxyDynamics';
import { Galaxy, type GalaxyData } from '../src/universe/Galaxies';
import { type MassEntry, weigh } from '../src/universe/GalaxyMass';
import { halfLightRadius, MADE_KINDS, MADE_STARS, madeGalaxyData, madeMass, madeName, madeRadius } from '../src/universe/MadeGalaxy';
import { MilkyWay } from '../src/universe/MilkyWay';

const data = join(__dirname, '..', 'public', 'data');
const catalogue = () => (JSON.parse(readFileSync(join(data, 'galaxies.json'), 'utf8')) as { galaxies: GalaxyData[] }).galaxies.map((d, i) => new Galaxy(d, i));
const massTable = () => new Map((JSON.parse(readFileSync(join(data, 'galaxy-masses.json'), 'utf8')) as { galaxies: MassEntry[] }).galaxies.map((g) => [g.name, g]));
const noise = noise3D().data;

describe('a galaxy of your own: its size and its weight', () => {
  it("is as big as real galaxies with as many stars (Shen et al. 2003): late types slow to grow below M0, steeper above; early types as their eq. 33", () => {
    // (their eq. 33, the bulges' and early types' relation: log Re = 0.56 log M - 5.54)
    for (const m of [1e10, 1e11, 3e11]) expect(halfLightRadius(true, m)).toBeCloseTo(10 ** (0.56 * Math.log10(m) - 5.54), 6);
    // (late types: R ∝ M^0.14 well below M0 = 3.98e10, ∝ M^0.39 well above)
    const slope = (m: number) => Math.log10(halfLightRadius(false, m * 1.01) / halfLightRadius(false, m)) / Math.log10(1.01);
    expect(slope(1e8)).toBeCloseTo(0.14, 2);
    expect(slope(1e13)).toBeCloseTo(0.39, 1);
    // (a spiral of 5e10 stars has half its light within 3.9 kpc, an elliptical of 1e11 within 4.2)
    expect(halfLightRadius(false, 5e10)).toBeCloseTo(3.86, 2);
    expect(halfLightRadius(true, 1e11)).toBeCloseTo(4.17, 2);
  });

  it('is drawn as big as that: its look holds half its light within the half-light radius of its stars', () => {
    const at = new Vector3(1, 0.5, 0.2).normalize().multiplyScalar(800e3 * PC);
    for (const kind of MADE_KINDS) {
      const g = new Galaxy(madeGalaxyData(kind, 1, at), 0);
      const look = lookFor(g);
      const R = g.radius / KPC;
      const half = kind === 'elliptical' ? look.bulgeRe * R : 1.678 * look.hr * R;
      expect(half / halfLightRadius(kind === 'elliptical', MADE_STARS[kind]), kind).toBeCloseTo(1, 6);
      expect(R).toBeCloseTo(madeRadius(kind, MADE_STARS[kind]), 6);
    }
  });

  it('is where it is made, of the kind it is made, named as made, and its card says so', () => {
    const at = new Vector3(-0.4, 0.8, 0.3).normalize().multiplyScalar(650e3 * PC);
    const shapes = { spiral: 'barred', elliptical: 'elliptical', dwarf: 'irregular' } as const;
    MADE_KINDS.forEach((kind, k) => {
      const d = madeGalaxyData(kind, k + 1, at);
      const g = new Galaxy(d, 0);
      expect(g.upos.toVector3(new Vector3()).distanceTo(at) / at.length()).toBeLessThan(1e-9);
      expect(g.shape).toBe(shapes[kind]);
      expect(d.made).toBe(kind);
      expect(g.name).toBe(madeName(k + 1));
      const rows = Object.fromEntries(g.info());
      expect(rows.Made).toMatch(/^by you/);
      expect(rows.Catalogue).toBeUndefined();
    });
    expect([madeName(1), madeName(2)]).toEqual(['New galaxy', 'New galaxy 2']);
  });

  it('a disc made to face a way faces it (discFrame turned back: its position angle and axis ratio as seen from the Sun)', () => {
    const at = new Vector3(0.3, -0.7, 0.5).normalize().multiplyScalar(900e3 * PC);
    for (const want of [new Vector3(1, 0, 0), new Vector3(0.2, 0.9, -0.3).normalize(), new Vector3(-0.5, 0.1, 0.8).normalize()]) {
      for (const kind of ['spiral', 'dwarf'] as const) {
        const g = new Galaxy(madeGalaxyData(kind, 1, at, MADE_STARS[kind], want), 0);
        expect(Math.abs(g.normal.dot(want)), `${kind} ${want.toArray()}`).toBeGreaterThan(0.9995);
      }
    }
  });

  it("is weighed by the stars it is made with, its dark halo from Moster et al. (2013) as any galaxy weighed by its stars", () => {
    const at = new Vector3(0, 1, 0).multiplyScalar(700e3 * PC);
    const g = new Galaxy(madeGalaxyData('spiral', 1, at), 0);
    const model = new GalaxyModel(g, lookFor(g), noise);
    const w = weigh(madeMass(g.name, 5e10), { spheroid: model.frac[0], rd: model.look.hr * (g.radius / KPC), re: model.look.bulgeRe * (g.radius / KPC) });
    expect(w.from).toBe('made');
    expect(w.stars).toBe(5e10);
    expect(w.mVir).toBeCloseTo(haloOfStars(5e10).mVir, -6);
    expect(w.vel).toBe(null);
  });
});

/** the app as god mode at the galaxies sees it, without a page (as tests/galaxygod.test.ts), able to put a made galaxy among the catalogue's */
function god() {
  const galaxies = catalogue();
  const masses = massTable();
  const models = new Map<Galaxy, GalaxyModel>();
  const model = (g: Galaxy) => { let m = models.get(g); if (!m) { m = new GalaxyModel(g, lookFor(g, galaxies), noise); models.set(g, m); } return m; };
  const milkyWay = new MilkyWay();
  const toasts: string[] = [];
  const builds: number[] = [];
  const andromeda = galaxies.find((g) => g.name === 'Andromeda Galaxy')!;
  // (the eye 1 Mpc from Andromeda, on the side away from us, looking at it)
  const eye = andromeda.upos.toVector3(new Vector3()).multiplyScalar(1.4);
  const look = new Quaternion().setFromUnitVectors(new Vector3(0, 0, -1), andromeda.upos.toVector3(new Vector3()).sub(eye).normalize());
  // (an upright phone's view, 390 by 844 CSS px, 60° high; the interface leaves clear the part from 60 px down to the card's top at 560)
  const view = { pixelRatio: 1, pixelAngle: 1e-3, quat: look, fovY: 60, aspect: 390 / 844, width: 390, height: 844 };
  const t = Math.tan(Math.PI / 6);
  const project = (rel: Vector3) => {
    const v = rel.clone().applyQuaternion(view.quat.clone().invert());
    if (v.z >= 0) return null;
    return { x: ((v.x / -v.z / (t * view.aspect)) * 0.5 + 0.5) * view.width, y: (-(v.y / -v.z / t) * 0.5 + 0.5) * view.height };
  };
  const ray = (x: number, y: number) => new Vector3((x / view.width - 0.5) * 2 * t * view.aspect, -(y / view.height - 0.5) * 2 * t, -1).normalize().applyQuaternion(view.quat);
  const clear = { l: 0, t: 60, r: 390, b: 560 };
  const app = {
    galaxyLive: new GalaxyLive({ galaxies, milkyWay, masses, model }),
    swarm: { build: (live: GalaxyLive) => { builds.push(live.kind.length); }, clear: () => undefined },
    galaxies: { modelOf: model },
    milkyWay, lean: true,
    rig: { upos: UPos.from(eye.x, eye.y, eye.z), ray },
    hud: { toast: (text: string) => { toasts.push(text); } },
    project, view, clearBox: () => clear,
    addGalaxy: (d: GalaxyData) => { const g = new Galaxy(d, galaxies.length); galaxies.push(g); return g; },
  };
  return { gg: new GalaxyGod(app as never), app, galaxies, andromeda, toasts, builds, project, clear };
}

const kpcBetween = (a: Galaxy, b: Galaxy) => a.upos.toVector3(new Vector3()).distanceTo(b.upos.toVector3(new Vector3())) / KPC;

describe('making a galaxy in god mode', () => {
  it("beside Andromeda, in view: it begins the simulation, a member drawn as stars, at rest; Watch and it falls in; Undo takes it away for good", () => {
    const { gg, app, andromeda, builds, project, clear } = god();
    const made = gg.make('spiral', andromeda)!;
    expect(made.name).toBe('New galaxy');
    expect(gg.on).toBe(true);
    const m = app.galaxyLive.member(made)!;
    expect(m.weighed.from).toBe('made');
    expect(m.stars).not.toBe(null);
    expect(builds.length).toBe(1);
    // (beside it, clear of it, and seen in the part of the view the interface leaves clear, above Andromeda)
    const apart = kpcBetween(made, andromeda);
    expect(apart).toBeGreaterThan(1.2 * (andromeda.radius + made.radius) / KPC);
    const eye = app.rig.upos.toVector3(new Vector3());
    const p = project(made.upos.toVector3(new Vector3()).sub(eye))!, q = project(andromeda.upos.toVector3(new Vector3()).sub(eye))!;
    expect(p.x).toBeGreaterThan(clear.l); expect(p.x).toBeLessThan(clear.r);
    expect(p.y).toBeGreaterThan(clear.t); expect(p.y).toBeLessThan(clear.b);
    expect(p.y).toBeLessThan(q.y);
    // (at rest in the galactocentric frame, as a galaxy of unmeasured motion starts; it falls towards Andromeda)
    expect(m.centre.vel).toEqual([0, 0, 0]);
    gg.watch();
    // (as they set off nothing is said to have come close: a pair first looked at was taken to be closing in, and a closest
    // approach of the two was told at the first step, 2 Dec 2026)
    gg.frame(0.25, Infinity);
    app.galaxyLive.place();
    expect(app.galaxyLive.log).toEqual([]);
    for (let k = 1; k < 40; k++) { gg.frame(0.25, Infinity); app.galaxyLive.place(); }
    expect(app.galaxyLive.t).toBeGreaterThan(0);
    expect(kpcBetween(made, andromeda)).toBeLessThan(apart);
    gg.undo();
    expect(gg.on).toBe(false);
    expect(gg.unmade.has(made)).toBe(true);
    expect(gg.madeNear(made)).toBe(andromeda);
  });

  it('while the galaxies are simulated: it joins them (its stars added), at rest beside Andromeda as it moves; Undo takes it and its stars away, the rest as they were', () => {
    const { gg, app, andromeda, builds } = god();
    const home = andromeda.upos.clone();
    gg.setMass(andromeda, 2);
    gg.watch();
    for (let k = 0; k < 10; k++) gg.frame(0.25, Infinity);
    const live = app.galaxyLive;
    const t = live.t, members = live.members.length, stars = live.kind.length;
    const vel31 = [...live.member(andromeda)!.centre.vel];
    const made = gg.make('dwarf', andromeda)!;
    const m = live.member(made)!;
    expect(live.members.length).toBe(members + 1);
    expect(live.kind.length).toBeGreaterThan(stars);
    expect(m.stars!.to).toBe(live.kind.length);
    expect(m.centre.vel).toEqual(vel31);
    expect(builds[builds.length - 1]).toBe(live.kind.length);
    // (time waits for Watch: the change is offered, as any)
    expect(gg.offered).toBe(true);
    expect(live.t).toBe(t);
    gg.watch();
    for (let k = 0; k < 10; k++) gg.frame(0.25, Infinity);
    gg.undo();
    expect(gg.on).toBe(true);
    expect(live.members.length).toBe(members);
    expect(live.kind.length).toBe(stars);
    expect(live.pos.length).toBe(3 * stars);
    expect(live.member(made)).toBeUndefined();
    expect(live.t).toBe(t);
    expect(gg.unmade.has(made)).toBe(true);
    expect(builds[builds.length - 1]).toBe(stars);
    // (Back to reality: every galaxy home, the made ones gone for good)
    const again = gg.make('elliptical', andromeda)!;
    expect(again.name).toBe('New galaxy 2');
    gg.reality(true);
    expect(gg.unmade.has(again)).toBe(true);
    expect([andromeda.upos.xh, andromeda.upos.xl, andromeda.upos.yh, andromeda.upos.yl, andromeda.upos.zh, andromeda.upos.zl]).toEqual([home.xh, home.xl, home.yh, home.yl, home.zh, home.zl]);
  });

  it('close to Andromeda, where there is no room beside it at its distance: made farther off, still in the frame and clear of it', () => {
    const { gg, app, andromeda, project, clear } = god();
    // (65 kpc from Andromeda's middle, as Go there leaves the eye; looking at it)
    const a = andromeda.upos.toVector3(new Vector3());
    const eye = a.clone().add(new Vector3(0.3, 0.2, 1).normalize().multiplyScalar(65 * KPC));
    app.rig.upos.set(eye.x, eye.y, eye.z);
    app.view.quat.setFromUnitVectors(new Vector3(0, 0, -1), a.clone().sub(eye).normalize());
    const made = gg.make('spiral', andromeda)!;
    expect(kpcBetween(made, andromeda)).toBeGreaterThan(3.5 * andromeda.radius / KPC);
    const p = project(made.upos.toVector3(new Vector3()).sub(eye))!;
    expect(p.x).toBeGreaterThan(clear.l); expect(p.x).toBeLessThan(clear.r);
    expect(p.y).toBeGreaterThan(clear.t); expect(p.y).toBeLessThan(clear.b);
  });

  it('not beside a galaxy with no measured mass, nor one taken away', () => {
    const { gg, galaxies } = god();
    const ngc = galaxies.find((g) => g.name === 'NGC 185');
    if (ngc) expect(gg.make('spiral', ngc)).toBe(null);
    const andromeda = galaxies.find((g) => g.name === 'Andromeda Galaxy')!;
    gg.remove(andromeda);
    expect(gg.make('spiral', andromeda)).toBe(null);
  });
});
