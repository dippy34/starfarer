import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { GalaxyGod } from '../src/app/GalaxyGod';
import { GalaxyLive } from '../src/app/GalaxyLive';
import { decodeGalaxies, encodeGalaxies, type GalaxyScene } from '../src/app/GalaxyScene';
import { decodeLink, encodeLink, type SceneView } from '../src/app/SceneLink';
import { fromBase64Url, toBase64Url, WorldError } from '../src/app/SceneWorld';
import { UPos } from '../src/core/upos';
import { GalaxyModel, lookFor } from '../src/render/GalaxiesLayer';
import { noise3D } from '../src/render/Noise3D';
import { Galaxy, type GalaxyData } from '../src/universe/Galaxies';
import type { MassEntry } from '../src/universe/GalaxyMass';
import { MilkyWay } from '../src/universe/MilkyWay';

const data = join(__dirname, '..', 'public', 'data');
const noise = noise3D().data;

/** the app as god mode at the galaxies sees it, without a page (as tests/madegalaxy.test.ts): a fresh one each time, as a page opening a link is */
function god() {
  const galaxies = (JSON.parse(readFileSync(join(data, 'galaxies.json'), 'utf8')) as { galaxies: GalaxyData[] }).galaxies.map((d, i) => new Galaxy(d, i));
  const masses = new Map((JSON.parse(readFileSync(join(data, 'galaxy-masses.json'), 'utf8')) as { galaxies: MassEntry[] }).galaxies.map((g) => [g.name, g]));
  const models = new Map<Galaxy, GalaxyModel>();
  const model = (g: Galaxy) => { let m = models.get(g); if (!m) { m = new GalaxyModel(g, lookFor(g, galaxies), noise); models.set(g, m); } return m; };
  const milkyWay = new MilkyWay();
  const andromeda = galaxies.find((g) => g.name === 'Andromeda Galaxy')!;
  const eye = andromeda.upos.toVector3(new Vector3()).multiplyScalar(1.4);
  const look = new Quaternion().setFromUnitVectors(new Vector3(0, 0, -1), andromeda.upos.toVector3(new Vector3()).sub(eye).normalize());
  const view = { pixelRatio: 1, pixelAngle: 1e-3, quat: look, fovY: 60, aspect: 390 / 844, width: 390, height: 844 };
  const t = Math.tan(Math.PI / 6);
  const app = {
    galaxyLive: new GalaxyLive({ galaxies, milkyWay, masses, model }),
    swarm: { build: () => undefined, clear: () => undefined },
    galaxies: { modelOf: model },
    milkyWay, lean: true,
    rig: { upos: UPos.from(eye.x, eye.y, eye.z), ray: (x: number, y: number) => new Vector3((x / view.width - 0.5) * 2 * t * view.aspect, -(y / view.height - 0.5) * 2 * t, -1).normalize().applyQuaternion(view.quat) },
    hud: { toast: () => undefined },
    project: (rel: Vector3) => {
      const v = rel.clone().applyQuaternion(view.quat.clone().invert());
      return v.z >= 0 ? null : { x: ((v.x / -v.z / (t * view.aspect)) * 0.5 + 0.5) * view.width, y: (-(v.y / -v.z / t) * 0.5 + 0.5) * view.height };
    },
    view, clearBox: () => ({ l: 0, t: 60, r: 390, b: 560 }),
    addGalaxy: (d: GalaxyData) => { const g = new Galaxy(d, galaxies.length); galaxies.push(g); return g; },
  };
  return { gg: new GalaxyGod(app as never), app, galaxies, andromeda: galaxies.find((g) => g.name === 'Andromeda Galaxy')! };
}

/** a scene with everything in it: Andromeda twice as heavy, a spiral made beside it and a dwarf beside that, M33 taken away, a Gyr watched */
function busy() {
  const g = god();
  const m33 = g.galaxies.find((x) => x.name === 'Triangulum Galaxy')!;
  g.gg.setMass(g.andromeda, 2);
  const spiral = g.gg.make('spiral', g.andromeda)!;
  g.gg.watch();
  for (let k = 0; k < 12; k++) g.gg.frame(0.25, Infinity);
  g.gg.make('dwarf', spiral);
  g.gg.remove(m33);
  g.gg.watch();
  for (let k = 0; k < 12; k++) g.gg.frame(0.25, Infinity);
  return g;
}

const bytesOf = (s: GalaxyScene) => encodeGalaxies(s);

/** a link's simulation gone through again to its end, a frame at a time as the app's frames go (the frames it took) */
function replayed(g: ReturnType<typeof god>): number {
  let frames = 0;
  while (g.gg.replaying && frames < 100_000) { g.gg.frame(0.016, 8); frames++; }
  return frames;
}

/**
 * What was changed, as a sender makes it: a spiral made beside Andromeda (it begins the simulation), Andromeda twice
 * as heavy; 0.6 Gyr on, the spiral taken by a finger and moved across the view, a dwarf made beside it, M33 taken
 * away; 0.5 Gyr more. Its stars are set going by then, and flung out.
 */
function sent() {
  const a = god();
  const la = a.app.galaxyLive;
  const spiral = a.gg.make('spiral', a.andromeda)!;
  a.gg.setMass(a.andromeda, 2);
  la.advance(0.6);
  la.place();
  const t1 = la.t;
  a.gg.toggleMove(spiral);
  const at = a.app.project(spiral.upos.toVector3(new Vector3()).sub(a.app.rig.upos.toVector3(new Vector3())))!;
  const hold = a.gg.grab(at.x, at.y, true, 0)!;
  hold.move(at.x + 25, at.y + 10, 0.2);
  hold.end(at.x + 25, at.y + 10, 1.5, false);
  const dwarf = a.gg.make('dwarf', spiral)!;
  a.gg.remove(a.galaxies.find((x) => x.name === 'Triangulum Galaxy')!);
  la.advance(0.5);
  return { a, la, t1, spiral, dwarf, s: a.gg.scene()! };
}

/** how far a galaxy's stars reach from its centre: the distance within which nine in ten of them are (kpc), by name, for those set going */
function reach(l: GalaxyLive): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of l.members) {
    if (!m.stars?.awake) continue;
    const d: number[] = [];
    for (let i = m.stars.from; i < m.stars.to; i++) d.push(Math.hypot(l.pos[3 * i] - m.centre.pos[0], l.pos[3 * i + 1] - m.centre.pos[1], l.pos[3 * i + 2] - m.centre.pos[2]));
    d.sort((x, y) => x - y);
    out[m.name] = d[Math.floor(d.length * 0.9)];
  }
  return out;
}

describe("the galaxies' simulation in a link (src/app/GalaxyScene.ts)", () => {
  it('reads back what was written, to the last bit: what began it, the galaxies made, the clock, every centre, what happened', () => {
    const { gg } = busy();
    const s = gg.scene()!;
    expect(s.made.map((m) => [m.kind, m.n, m.near])).toEqual([['spiral', 1, 'name:Andromeda Galaxy'], ['dwarf', 2, 'made:0']]);
    expect(s.centres.some((c) => c.key === 'name:Triangulum Galaxy' && !c.on)).toBe(true);
    expect(s.centres.some((c) => c.key === 'name:Andromeda Galaxy' && c.scale === 2)).toBe(true);
    expect(s.t).toBeGreaterThan(0);
    // (every pair watched, some closing in)
    const n = s.centres.length;
    expect(s.pairs.length).toBe((n * (n - 1)) / 2);
    expect(s.pairs.some((p) => p?.closing)).toBe(true);
    const back = decodeGalaxies(bytesOf(s));
    expect(back).toEqual(s);
  });

  it('opened on a fresh page, the same galaxies where they were, moving as they were; and from there they go on as on the sender\'s', () => {
    const a = busy();
    const s = a.gg.scene()!;
    const b = god();
    b.gg.adopt(decodeGalaxies(bytesOf(s)));
    // (its stars were set going: it is gone through again first, then stands at the moment it was shared)
    expect(b.gg.replaying).toBe(true);
    expect(replayed(b)).toBeGreaterThan(1);
    expect(b.gg.on).toBe(true);
    expect(b.gg.offered).toBe(true);
    expect(b.gg.canUndo).toBe(false);
    const la = a.app.galaxyLive, lb = b.app.galaxyLive;
    expect(lb.members.map((m) => m.name)).toEqual(la.members.map((m) => m.name));
    expect(lb.t).toBe(la.t);
    for (const [k, m] of lb.members.entries()) {
      const o = la.members[k];
      expect([...m.centre.pos, ...m.centre.vel, m.scale, m.centre.on]).toEqual([...o.centre.pos, ...o.centre.vel, o.scale, o.centre.on]);
      expect([!!m.stars, !!m.stars?.awake]).toEqual([!!o.stars, !!o.stars?.awake]);
    }
    expect(lb.log).toEqual(la.log);
    // (each galaxy drawn where its centre is from the moment it is opened, as on the sender's after a frame: a link's camera is put from it)
    la.place();
    const at = (o: { upos: { xh: number; xl: number; yh: number; yl: number; zh: number; zl: number } }) => [o.upos.xh, o.upos.xl, o.upos.yh, o.upos.yl, o.upos.zh, o.upos.zl];
    for (const [k, m] of lb.members.entries()) expect(at(m.obj)).toEqual(at(la.members[k].obj));
    // (the galaxies made, made again: their names, kinds, places and looks)
    const made = (x: { galaxies: Galaxy[] }) => x.galaxies.filter((g) => g.data.made).map((g) => ({ ...g.data }));
    expect(made(b)).toEqual(made(a));
    // (and on: the centres feel only one another, so they go on bit for bit)
    a.gg.stop(); b.gg.stop();
    la.advance(0.3); lb.advance(0.3);
    for (const [k, m] of lb.members.entries()) expect([...m.centre.pos]).toEqual([...la.members[k].centre.pos]);
    expect(lb.log).toEqual(la.log);
  }, 60_000);

  it('shared while two galaxies are merging: what happens next is told on the page that opens it as on the sender\'s, the merger when it comes and nothing else', () => {
    const a = god();
    a.gg.setMass(a.andromeda, 2);
    const spiral = a.gg.make('spiral', a.andromeda)!;
    const la = a.app.galaxyLive;
    la.advance(0.3);
    // (setup: the one made put 3 kpc from Andromeda's centre, moving with it, as Move could: they merge, van der Marel et al.'s
    // way, after a Gyr within 5 kpc; shared 0.4 Gyr into that)
    const m31 = la.member(a.andromeda)!, sp = la.member(spiral)!;
    sp.centre.pos = [m31.centre.pos[0] + 3, m31.centre.pos[1], m31.centre.pos[2]];
    sp.centre.vel = [...m31.centre.vel];
    la.advance(0.4);
    const s = a.gg.scene()!;
    const k = (i: number, j: number) => { const n = s.centres.length; return i * n - (i * (i + 1)) / 2 + (j - i - 1); };
    const [i, j] = [la.members.indexOf(m31), la.members.indexOf(sp)].sort((x, y) => x - y);
    expect(s.pairs[k(i, j)]).toMatchObject({ merged: false, lastApart: 0.3 });
    const b = god();
    b.gg.adopt(decodeGalaxies(bytesOf(s)));
    replayed(b);
    const lb = b.app.galaxyLive;
    la.advance(1.2); lb.advance(1.2);
    expect(la.log.some((e) => e.text === `merged:${i}:${j}` && e.t === 0.3)).toBe(true);
    expect(lb.log).toEqual(la.log);
  }, 60_000);

  it('a page with galaxies of its own lets them go for the link\'s; another galaxy made after is numbered after the link\'s', () => {
    const a = busy();
    const s = a.gg.scene()!;
    const b = god();
    const mine = b.gg.make('elliptical', b.andromeda)!;
    b.gg.adopt(decodeGalaxies(bytesOf(s)));
    expect(b.gg.unmade.has(mine)).toBe(true);
    const next = b.gg.make('spiral', b.andromeda)!;
    expect(next.name).toBe('New galaxy 3');
  });

  it('is refused, in a few plain words, when it is not one or is damaged: never another error, never a number out of range', () => {
    const { gg } = busy();
    const good = bytesOf(gg.scene()!);
    const refuse = (b: Uint8Array) => expect(() => decodeGalaxies(b)).toThrow(WorldError);
    refuse(new Uint8Array(0));
    refuse(good.slice(0, good.length - 3));
    refuse(new Uint8Array([...good, 0, 0, 0, 0, 0, 0, 0, 0]));
    const v2 = good.slice(); v2[0] = 2; refuse(v2);
    const s = gg.scene()!;
    const bad = (change: (x: GalaxyScene) => void) => { const x = structuredClone(s); change(x); refuse(bytesOf(x)); };
    bad((x) => { x.centres[0].scale = 11; });
    bad((x) => { x.centres[0].vel = [4e5, 0, 0]; });
    bad((x) => { x.centres[0].pos = [2e5, 0, 0]; });
    bad((x) => { x.t = 200; });
    bad((x) => { x.made[0].dec = 91; });
    bad((x) => { x.made[0].near = 'made:7'; });
    bad((x) => { x.acted = 'name:Nowhere'; });
    bad((x) => { x.centres[1].key = x.centres[0].key; });
    bad((x) => { x.centres[0].key = 'gx:3'; });
    bad((x) => { x.centres[0].stars = false; x.centres[0].awake = true; });
    bad((x) => { x.centres.push({ ...x.centres[0], key: 'made:9' }); });
    bad((x) => { x.log.push({ t: 0.1, i: 0, j: x.centres.length, r: 10 }); });
    bad((x) => { x.log.push({ t: x.t + 1, i: 0, j: 1, r: 10 }); });
    bad((x) => { x.pairs[0] = { closing: false, merged: false, last: 5e5, lastApart: 0 }; });
    bad((x) => { x.pairs[0] = { closing: false, merged: false, last: 1, lastApart: x.t + 1 }; });
    bad((x) => { x.journal![0].changed[0].i = x.centres.length; });
    bad((x) => { x.journal![0].t = x.t + 1; });
    bad((x) => { x.journal!.push({ t: 0, changed: [{ ...x.journal![0].changed[0] }] }); });
    bad((x) => { x.journal![0].changed[0].scale = 20; });
    bad((x) => { const k = x.centres.findIndex((c) => !c.key.startsWith('made:')); x.journal!.push({ t: x.t, changed: [{ ...x.journal![0].changed[0], i: k, joined: true }] }); });
    bad((x) => { const k = x.centres.findIndex((c) => c.key.startsWith('made:')); x.journal!.push({ t: x.t, changed: [{ ...x.journal![0].changed[0], i: k, joined: true }] }, { t: x.t, changed: [{ ...x.journal![0].changed[0], i: k, joined: true }] }); });
    // (damaged at random: refused, or read whole and in range; nothing else)
    let read = 0;
    for (let k = 0; k < 2000; k++) {
      const b = good.slice();
      const flips = 1 + (k % 4);
      for (let f = 0; f < flips; f++) b[(k * 7919 + f * 104729) % b.length] ^= 1 << ((k + f) % 8);
      try { decodeGalaxies(b); read++; } catch (e) { expect(e).toBeInstanceOf(WorldError); }
    }
    expect(read).toBeLessThan(2000);
  });

  it('made again only as it was: a galaxy it names that this app does not have, or members that do not come out as named, refuse it', () => {
    const { gg } = busy();
    const s = gg.scene()!;
    const b = god();
    const strange = structuredClone(s);
    strange.centres.find((c) => c.key === 'name:Triangulum Galaxy')!.key = 'name:Nowhere Galaxy';
    expect(() => b.gg.adopt(decodeGalaxies(bytesOf(strange)))).toThrow(WorldError);
    expect(b.gg.on).toBe(false);
    const fewer = structuredClone(s);
    fewer.centres = fewer.centres.filter((c) => c.key !== 'name:Triangulum Galaxy');
    expect(() => b.gg.adopt(decodeGalaxies(bytesOf(fewer)))).toThrow(WorldError);
    expect(b.gg.on).toBe(false);
  });
});

describe('a link of galaxies gone through again (src/app/GalaxyGod.ts: the replay)', () => {
  it('keeps what was changed and when, each change at its moment: the mass, the move, the galaxy made (joining), the one taken away', () => {
    const { s, t1 } = sent();
    const kept = s.journal!.map((e) => ({ t: e.t, what: e.changed.map((c) => `${s.centres[c.i].key}${c.joined ? ' joined' : ''}${c.on ? '' : ' away'} x${c.scale}`) }));
    expect(kept).toEqual([
      { t: 0, what: ['name:Andromeda Galaxy x2'] },
      { t: t1, what: ['made:0 x1'] },
      { t: t1, what: ['made:1 joined x1'] },
      { t: t1, what: ['name:Triangulum Galaxy away x1'] },
    ]);
    expect(decodeGalaxies(bytesOf(s))).toEqual(s);
  }, 60_000);

  it('opened on a fresh page, it is gone through again from its start: each change at its moment, the dwarf made only then; at its end every centre is the sender\'s to the bit, and the stars are where the sender\'s are', () => {
    const { a, la, s } = sent();
    const b = god();
    const lb = b.app.galaxyLive;
    b.gg.adopt(decodeGalaxies(bytesOf(s)));
    // (at its start: the spiral that began it there, the dwarf not yet made: waiting, not a member)
    expect(b.gg.replaying).toBe(true);
    expect(lb.t).toBe(0);
    const dwarf = b.galaxies.find((g) => g.name === 'New galaxy 2')!;
    expect(lb.waiting.has(dwarf)).toBe(true);
    expect(lb.member(dwarf)).toBeUndefined();
    expect(b.gg.replayWords()).toBe('0 of 1.1 billion years');
    // (a link written while it goes through again is the one it opened)
    expect(b.gg.scene()).toBe(b.gg.scene());
    expect(bytesOf(b.gg.scene()!)).toEqual(bytesOf(s));
    replayed(b);
    expect(b.gg.replaying).toBe(false);
    expect(b.gg.offered).toBe(true);
    expect(lb.waiting.size).toBe(0);
    expect(lb.members.map((m) => m.name)).toEqual(la.members.map((m) => m.name));
    expect(lb.t).toBe(la.t);
    for (const [k, m] of lb.members.entries()) {
      const o = la.members[k];
      expect([...m.centre.pos, ...m.centre.vel, m.scale, m.centre.on, !!m.stars, !!m.stars?.awake]).toEqual([...o.centre.pos, ...o.centre.vel, o.scale, o.centre.on, !!o.stars, !!o.stars?.awake]);
    }
    expect(lb.log).toEqual(la.log);
    // (the stars: drawn alike, they went through the same; nearly all are where the sender's are)
    expect(lb.kind.length).toBe(la.kind.length);
    const off: number[] = [];
    for (let i = 0; i < la.kind.length; i++) off.push(Math.hypot(la.pos[3 * i] - lb.pos[3 * i], la.pos[3 * i + 1] - lb.pos[3 * i + 1], la.pos[3 * i + 2] - lb.pos[3 * i + 2]));
    off.sort((x, y) => x - y);
    expect(off[off.length >> 1]).toBeLessThan(1e-6);
    expect(off[Math.floor(off.length * 0.98)]).toBeLessThan(0.05);
    // (and they reach as far out as the sender's: the spiral's tails a hundred kpc and more; laid out afresh, a few kpc)
    const there = reach(la), here = reach(lb);
    expect(Object.keys(here)).toEqual(Object.keys(there));
    for (const k of Object.keys(there)) expect(Math.abs(here[k] / there[k] - 1)).toBeLessThan(0.01);
    expect(there['New galaxy']).toBeGreaterThan(50);
    // (what was changed goes on in this page's own links)
    expect(b.gg.scene()!.journal).toEqual(s.journal);
    void a;
  }, 120_000);

  it('Skip goes straight to the moment it was shared, the stars laid out afresh there; a change made while it goes through skips it first', () => {
    const { la, s } = sent();
    const c = god();
    const lc = c.app.galaxyLive;
    c.gg.adopt(decodeGalaxies(bytesOf(s)));
    c.gg.frame(0.016, 8);
    expect(c.gg.replaying).toBe(true);
    c.gg.skipReplay();
    expect(c.gg.replaying).toBe(false);
    expect(lc.t).toBe(la.t);
    for (const [k, m] of lc.members.entries()) expect([...m.centre.pos, ...m.centre.vel, m.scale, m.centre.on, !!m.stars?.awake]).toEqual([...la.members[k].centre.pos, ...la.members[k].centre.vel, la.members[k].scale, la.members[k].centre.on, !!la.members[k].stars?.awake]);
    expect(reach(lc)['New galaxy']).toBeLessThan(0.5 * reach(la)['New galaxy']);
    expect(c.gg.scene()!.journal).toEqual(s.journal);
    // (a change while it goes through: Skip, then the change)
    const d = god();
    d.gg.adopt(decodeGalaxies(bytesOf(s)));
    d.gg.frame(0.016, 8);
    d.gg.setMass(d.andromeda, 3);
    expect(d.gg.replaying).toBe(false);
    const ld = d.app.galaxyLive;
    expect(ld.member(d.andromeda)!.scale).toBe(3);
    expect(ld.t).toBe(la.t);
    expect(ld.members.filter((m) => m.obj !== d.andromeda).map((m) => [...m.centre.pos])).toEqual(la.members.filter((m) => m.name !== 'Andromeda Galaxy').map((m) => [...m.centre.pos]));
    expect(d.gg.canUndo).toBe(true);
  }, 120_000);

  it('put at once where nothing was set going, or where the link keeps no journal (its own links then keep none, until Back to reality)', () => {
    const a = god();
    a.gg.setMass(a.andromeda, 2);
    a.app.galaxyLive.advance(0.02);
    const calm = a.gg.scene()!;
    expect(calm.centres.some((c) => c.awake)).toBe(false);
    const b = god();
    b.gg.adopt(decodeGalaxies(bytesOf(calm)));
    expect(b.gg.replaying).toBe(false);
    expect(b.app.galaxyLive.t).toBe(calm.t);
    const { s } = sent();
    const bare = structuredClone(s);
    bare.journal = null;
    const c = god();
    c.gg.adopt(decodeGalaxies(bytesOf(bare)));
    expect(c.gg.replaying).toBe(false);
    expect(c.gg.scene()!.journal).toBe(null);
    c.gg.setMass(c.andromeda, 3);
    c.app.galaxyLive.advance(0.01);
    expect(c.gg.scene()!.journal).toBe(null);
    c.gg.reality(true);
    c.gg.setMass(c.andromeda, 3);
    c.app.galaxyLive.advance(0.01);
    expect(c.gg.scene()!.journal!.length).toBe(1);
  }, 120_000);

  it('Undo takes its change out of what is kept; a change undone before time went on was never kept', () => {
    const a = god();
    const la = a.app.galaxyLive;
    a.gg.setMass(a.andromeda, 2);
    la.advance(0.05);
    a.gg.setMass(a.andromeda, 3);
    la.advance(0.05);
    expect(a.gg.scene()!.journal!.map((e) => e.changed[0].scale)).toEqual([2, 3]);
    a.gg.undo();
    expect(a.gg.scene()!.journal!.map((e) => e.changed[0].scale)).toEqual([2]);
    a.gg.setMass(a.andromeda, 5);
    expect(a.gg.scene()!.journal!.map((e) => e.changed[0].scale)).toEqual([2, 5]);
    a.gg.undo();
    la.advance(0.05);
    expect(a.gg.scene()!.journal!.map((e) => e.changed[0].scale)).toEqual([2]);
  }, 60_000);
});

describe('the link of a scene with galaxies', () => {
  const view = (extra: Partial<SceneView>): SceneView => ({
    selected: { name: 'Andromeda Galaxy', id: null }, at: { name: 'Andromeda Galaxy', id: null }, camera: [1e21, 2e20, -3e20], turn: [0, 0, 0, 1], fov: 50,
    jd: 2461377.5, rate: 1, paused: false, world: null, ...extra,
  });
  it('carries them as `g`, read back as written; never beside a changed universe of worlds; a damaged `g` is refused', () => {
    const { gg } = busy();
    const g = toBase64Url(bytesOf(gg.scene()!));
    const link = encodeLink(view({ galaxies: g }));
    expect(link).toContain(`&g=${g}`);
    const d = decodeLink(link);
    expect(d.ok && d.view.galaxies).toBe(g);
    expect(decodeGalaxies(fromBase64Url((d as { view: SceneView }).view.galaxies!)!)).toEqual(gg.scene());
    expect(decodeLink(encodeLink(view({ galaxies: g, world: 'AAAA' }))).ok).toBe(false);
    expect(decodeLink(`${encodeLink(view({}))}&g=a%20b`).ok).toBe(false);
    // (a link without it: none runs)
    const plain = decodeLink(encodeLink(view({})));
    expect(plain.ok && plain.view.galaxies).toBe(undefined);
  });
});
