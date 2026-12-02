import { describe, expect, it } from 'vitest';
import { Vector3, Vector4 } from 'three';
import { GROUP, MeshBuilder, PATTERN, roundedPolygon, smoothPath } from '../src/game/shipGeometry';
import { canopyFrame } from '../src/game/cockpitDesign';
import { buildShip } from '../src/game/shipDesign';
import { ViewMask } from '../src/render/ViewMask';
import { floodsWanted, starStrength, worldShine } from '../src/game/ShipLight';
import { ShipModel } from '../src/game/ShipModel';
import { FLOODS, type Flood, setFloods, SHIP_LIGHT } from '../src/game/shipShader';
import { buildStation, PORT, RING } from '../src/game/stationDesign';
import { Station } from '../src/game/Station';
import { UPos } from '../src/core/upos';
import { layoutLabels, type LabelCandidate } from '../src/render/Labels';

/** Share of triangles whose winding turns them the way their vertices' normals point (degenerate ones left out). */
function agreement(b: MeshBuilder): { agree: number; total: number; nan: number } {
  let agree = 0, total = 0, nan = 0;
  const p = (i: number) => new Vector3(b.pos[i * 3], b.pos[i * 3 + 1], b.pos[i * 3 + 2]);
  const n = (i: number) => new Vector3(b.nrm[i * 3], b.nrm[i * 3 + 1], b.nrm[i * 3 + 2]);
  for (const v of b.pos) if (!Number.isFinite(v)) nan++;
  for (const v of b.nrm) if (!Number.isFinite(v)) nan++;
  for (let t = 0; t < b.idx.length; t += 3) {
    const [i, j, k] = [b.idx[t], b.idx[t + 1], b.idx[t + 2]];
    const face = new Vector3().subVectors(p(j), p(i)).cross(new Vector3().subVectors(p(k), p(i)));
    if (face.lengthSq() < 1e-14) continue;
    total++;
    if (face.dot(n(i).add(n(j)).add(n(k))) > 0) agree++;
  }
  return { agree, total, nan };
}

/**
 * Where a beam first meets a mesh: the distance along the ray from `from` (direction `dir`, a unit
 * vector) to the nearest triangle it crosses (Möller and Trumbore 1997), or Infinity.
 */
function firstHit(b: MeshBuilder, from: Vector3, dir: Vector3): number {
  const p = (i: number) => new Vector3(b.pos[i * 3], b.pos[i * 3 + 1], b.pos[i * 3 + 2]);
  let best = Infinity;
  const e1 = new Vector3(), e2 = new Vector3(), h = new Vector3(), s = new Vector3(), q = new Vector3();
  for (let t = 0; t < b.idx.length; t += 3) {
    const a = p(b.idx[t]);
    e1.subVectors(p(b.idx[t + 1]), a);
    e2.subVectors(p(b.idx[t + 2]), a);
    h.crossVectors(dir, e2);
    const det = e1.dot(h);
    if (Math.abs(det) < 1e-12) continue;
    s.subVectors(from, a);
    const u = s.dot(h) / det;
    if (u < 0 || u > 1) continue;
    q.crossVectors(s, e1);
    const v = dir.dot(q) / det;
    if (v < 0 || u + v > 1) continue;
    const d = e2.dot(q) / det;
    if (d > 1e-6 && d < best) best = d;
  }
  return best;
}

/** each flood's beam, from just past its own lamp, meets the mesh where it is aimed (within `tol` metres): the misses */
function floodsOff(b: MeshBuilder, floods: Flood[], tol: number): { at: number; hit: number }[] {
  const misses: { at: number; hit: number }[] = [];
  for (const f of floods) {
    const d = f.dir.clone().normalize(), aim = f.dir.length();
    // (from a metre out, past its own housing and lens)
    const hit = firstHit(b, f.pos.clone().addScaledVector(d, 1), d) + 1;
    if (!(Math.abs(hit - aim) < tol)) misses.push({ at: +aim.toFixed(2), hit: +hit.toFixed(2) });
  }
  return misses;
}

describe('ship geometry', () => {
  it('primitives wind their faces the way their normals point, outwards', () => {
    const f = { color: [1, 1, 1] as [number, number, number], rough: 0.5, metal: 0, pattern: PATTERN.paint };
    const cases: [string, (b: MeshBuilder) => void][] = [
      ['box', (b) => b.box(0, 0, 0, 1, 2, 3, f)],
      ['bevelled box', (b) => b.box(0, 0, 0, 1, 2, 3, f, 0.2)],
      ['lathe', (b) => b.lathe([[0.5, 0], [1, 1], [0.8, 2]], 16, f)],
      ['torus', (b) => b.torus(2, 0.3, 24, 8, f)],
      ['sweep', (b) => b.sweep([new Vector3(0, 0, 0), new Vector3(1, 1, 0), new Vector3(2, 1, 1)], roundedPolygon([[0.1, -0.1], [0.1, 0.1], [-0.1, 0.1], [-0.1, -0.1]], 0.03, 2), f)],
      ['loft', (b) => b.loft([{ z: 0, outline: roundedPolygon([[1, -1], [1, 1], [-1, 1], [-1, -1]], 0.3, 2) }, { z: 2, outline: roundedPolygon([[1, -1], [1, 1], [-1, 1], [-1, -1]], 0.3, 2), sx: 0.5 }], f, true)],
    ];
    for (const [name, make] of cases) {
      const b = new MeshBuilder();
      make(b);
      const a = agreement(b);
      expect(a.nan, name).toBe(0);
      expect(a.agree / a.total, name).toBeGreaterThan(0.99);
      // outwards: the normals point away from the part's middle (all these are convex or nearly;
      // a torus's from the circle through its tube)
      const c = b.bounds().centre;
      let out = 0;
      for (let v = 0; v < b.vertexCount; v++) {
        const p = new Vector3(b.pos[v * 3], b.pos[v * 3 + 1], b.pos[v * 3 + 2]);
        const mid = name === 'torus' ? new Vector3(p.x, p.y, 0).setLength(2) : c;
        if (p.sub(mid).dot(new Vector3(b.nrm[v * 3], b.nrm[v * 3 + 1], b.nrm[v * 3 + 2])) > 0) out++;
      }
      if (name !== 'sweep') expect(out / b.vertexCount, name).toBeGreaterThan(0.9);
    }
  });

  it('a lathe closed on its axis turns its faces outwards there too (the point on the axis faces along it)', () => {
    const f = { color: [1, 1, 1] as [number, number, number], rough: 0.5, metal: 0, pattern: PATTERN.paint };
    const b = new MeshBuilder();
    // (a closed can: its bottom on the axis at z = -1, its top at z = 1)
    b.lathe([[0, -1], [1, -1], [1, 1], [0, 1]], 12, f);
    let n = 0;
    for (let v = 0; v < b.vertexCount; v++) {
      if (Math.hypot(b.pos[v * 3], b.pos[v * 3 + 1]) > 1e-9) continue;
      n++;
      expect(b.nrm[v * 3 + 2]).toBeCloseTo(Math.sign(b.pos[v * 3 + 2]), 6);
    }
    expect(n).toBe(24);
    expect(agreement(b).agree / agreement(b).total).toBeGreaterThan(0.99);
  });

  it('the ship is modest in triangles, sound, and turns its faces outwards', () => {
    const d = buildShip();
    const a = agreement(d.hull);
    expect(a.nan).toBe(0);
    expect(a.agree / a.total).toBeGreaterThan(0.995);
    expect(d.hull.triangleCount).toBeLessThan(30000);
    expect(d.hull.vertexCount).toBeLessThan(40000);
    const bb = d.hull.bounds();
    // about 18 m long, 16 m across the radiators, nose towards -z
    expect(bb.max.z - bb.min.z).toBeGreaterThan(16);
    expect(bb.max.z - bb.min.z).toBeLessThan(21);
    expect(bb.max.x - bb.min.x).toBeGreaterThan(13);
    expect(bb.min.z).toBeLessThan(-8);
    // left and right alike: the port lamp red, the starboard green
    expect(d.lamps[0].x).toBeLessThan(0);
    expect(d.lamps[1].x).toBeGreaterThan(0);
    expect(Math.abs(d.lamps[0].x + d.lamps[1].x)).toBeLessThan(1e-6);
  });
});

describe('the names mask', () => {
  it('a point under a member or inside the dashboard is covered; a name across a member overlaps it', () => {
    const m = new ViewMask();
    expect(m.empty).toBe(true);
    m.capsules.push({ ax: 100, ay: 0, bx: 100, by: 400, r: 5 });
    m.polys.push({ pts: [0, 700, 390, 700, 390, 900, 0, 900] });
    expect(m.covers(103, 200)).toBe(true);
    expect(m.covers(107, 200)).toBe(false);
    expect(m.covers(200, 750)).toBe(true);
    expect(m.covers(200, 650)).toBe(false);
    // a label's box: across the member, beside it, overlapping the dashboard
    expect(m.overlapsRect(80, 190, 40, 14)).toBe(true);
    expect(m.overlapsRect(110, 190, 40, 14)).toBe(false);
    expect(m.overlapsRect(200, 690, 40, 14)).toBe(true);
    // a member crossing a box with no corner of either inside the other
    const k = new ViewMask();
    k.capsules.push({ ax: 0, ay: 0, bx: 400, by: 400, r: 0.5 });
    expect(k.overlapsRect(150, 190, 100, 14)).toBe(true);
  });
});

describe('the cockpit\'s frame', () => {
  /** The frame's members on a screen (CSS px): what share they cover, and where. */
  const onScreen = (w: number, h: number, fovY: number) => {
    const t = Math.tan((fovY * Math.PI) / 360), aspect = w / h, px = (2 * t) / h;
    const mask = new ViewMask(), sill = new ViewMask();
    for (const m of canopyFrame()) {
      const path = smoothPath(m.pts, m.per ?? 6);
      for (let i = 0; i + 1 < path.length; i++) {
        const [a, b] = [path[i], path[i + 1]];
        if (a.z >= -0.01 || b.z >= -0.01) continue;
        const s = (p: Vector3) => [(p.x / -p.z / (t * aspect)) * 0.5 * w + w / 2, h / 2 - (p.y / -p.z / t) * 0.5 * h];
        const [ax, ay] = s(a), [bx, by] = s(b);
        (m.sill ? sill : mask).capsules.push({ ax, ay, bx, by, r: m.half / Math.min(a.length(), b.length()) / px });
      }
    }
    let n = 0, hit = 0, sillTop = Infinity;
    for (let y = 1; y < h; y += 3) {
      for (let x = 1; x < w; x += 3) {
        n++;
        if (mask.covers(x, y)) hit++;
        if (sill.covers(x, y) && x > w * 0.2 && x < w * 0.8) sillTop = Math.min(sillTop, y);
      }
    }
    return { share: hit / n, mask, sillTop };
  };

  it('takes little of a phone\'s view: a line under an upright phone\'s instruments, pillars near a sideways one\'s edges', () => {
    // the cockpit's field (72 degrees wide, opened up to 95 upright, as CameraRig.verticalFov does)
    const up = onScreen(390, 844, 95.1), side = onScreen(844, 390, 72);
    // the members above the sill
    expect(up.share).toBeGreaterThan(0.002);
    expect(up.share).toBeLessThan(0.015);
    expect(side.share).toBeLessThan(0.04);
    // the sill (the dashboard's edge) low: in the bottom fifth upright (under the card and the tabs),
    // the bottom tenth sideways
    expect(up.sillTop).toBeGreaterThan(844 * 0.8);
    expect(side.sillTop).toBeGreaterThan(390 * 0.9);
    // upright: the middle of the view is clear from just under the instruments (200 px) down
    for (let y = 215; y < 600; y += 5) for (let x = 20; x < 370; x += 10) expect(up.mask.covers(x, y), `${x},${y}`).toBe(false);
    // sideways: the middle half of the view is clear from top to bottom but the bow's line
    for (let y = 60; y < 360; y += 5) for (let x = 211; x < 633; x += 10) expect(side.mask.covers(x, y), `${x},${y}`).toBe(false);
  });
});

describe('names in the ship', () => {
  it('a name whose object is behind the frame goes; one across a member moves to the other side, or goes', () => {
    const cand = (key: string, x: number, y: number): LabelCandidate => ({ key, text: key, x, y, radius: 0, priority: 1, cls: 'star' });
    const m = new ViewMask();
    // a pillar down the screen at x = 300, 8 px wide
    m.capsules.push({ ax: 300, ay: 0, bx: 300, by: 844, r: 4 });
    const shown = layoutLabels([cand('behind', 300, 200), cand('across', 280, 400), cand('clear', 100, 600)], 390, 844, m);
    const by = new Map(shown.map((s) => [s.c.key, s]));
    expect(by.has('behind')).toBe(false);
    expect(by.has('clear')).toBe(true);
    // 'across' would have run over the pillar to its right: it stands left of its point instead
    const across = by.get('across')!;
    expect(across.x + across.w).toBeLessThanOrEqual(280);
    for (const s of shown) expect(m.overlapsRect(s.x, s.y, s.w, s.h)).toBe(false);
    // with no mask (outside the ship) every one is named where it always was
    expect(layoutLabels([cand('behind', 300, 200)], 390, 844, new ViewMask()).length).toBe(1);
  });
});

describe('the ship\'s light', () => {
  it('the star\'s strength: 1 at the Earth\'s distance from the Sun, half by Saturn\'s, none in the dark', () => {
    expect(starStrength(Math.PI)).toBeCloseTo(1, 6);
    expect(starStrength(Math.PI / 9.5 ** 2)).toBeCloseTo(0.511, 2);
    expect(starStrength(1e-12)).toBe(0);
  });

  it('a world lights the side turned to it by its albedo and phase, and hides the star in its shadow', () => {
    const AU = 1.496e11, R = 6.371e6;
    const toSun = new Vector3(AU, 0, 0);
    const lum = (v: Vector3) => 0.2126 * v.x + 0.7152 * v.y + 0.0722 * v.z;
    // day side, 4 radii out, the world straight below the Sun-ward ship: full phase
    const day = worldShine(new Vector3(-4 * R, 0, 0), R, toSun, 6.96e8, 0.367, [0.68, 0.8, 1.15], 1);
    expect(day.sin).toBeCloseTo(0.25, 6);
    expect(day.sunSeen).toBe(1);
    expect(lum(day.radiance)).toBeCloseTo(0.367 * 1.4, 3);
    expect(day.radiance.z).toBeGreaterThan(day.radiance.x);
    // a quarter of the way round: half lit (Lambert's phase at 90 degrees is 1/pi)
    const side = worldShine(new Vector3(0, 4 * R, 0), R, toSun.clone().sub(new Vector3(0, 4 * R, 0)), 6.96e8, 0.367, [1, 1, 1], 1);
    expect(lum(side.radiance)).toBeCloseTo((0.367 * 1.4) / Math.PI, 2);
    expect(side.sunSeen).toBe(1);
    // behind the world, in its shadow: the star hidden, the world's face dark
    const night = worldShine(new Vector3(4 * R, 0, 0), R, toSun, 6.96e8, 0.367, [1, 1, 1], 1);
    expect(night.sunSeen).toBe(0);
    expect(lum(night.radiance)).toBeLessThan(1e-6);
  });
});

describe("the ship's floodlights", () => {
  it("are wanted where the star's light fails: off by the Earth and by Jupiter, coming on past Saturn, full by Neptune, between the stars and in a world's shadow", () => {
    const at = (au: number) => floodsWanted(starStrength(Math.PI / au ** 2));
    expect(at(1)).toBe(0);
    expect(at(5.2)).toBe(0);
    expect(at(9.5)).toBeLessThan(0.1);
    expect(at(19.2)).toBeGreaterThan(0.4);
    expect(at(30)).toBeGreaterThan(0.9);
    expect(floodsWanted(0)).toBe(1);
  });

  it('are mounted on the hull, each beam meeting the hull where it is aimed; their lenses are part of it', () => {
    const d = buildShip();
    expect(d.floods.length).toBeGreaterThanOrEqual(4);
    expect(d.floods.length).toBeLessThanOrEqual(FLOODS);
    expect(floodsOff(d.hull, d.floods, 0.6)).toEqual([]);
    let lens = 0;
    for (let v = 0; v < d.hull.vertexCount; v++) if (d.hull.mat[v * 4 + 3] === GROUP.flood) lens++;
    expect(lens).toBeGreaterThan(0);
    // (left and right alike)
    const xs = d.floods.map((f) => f.pos.x).sort((a, b) => a - b);
    for (let i = 0; i < xs.length; i++) expect(xs[i]).toBeCloseTo(-xs[xs.length - 1 - i], 6);
  });

  it("go into a material's uniforms as their strength (the level times the distance squared) and their beam's edge (its cosine); the rest off", () => {
    const pos = Array.from({ length: FLOODS }, () => new Vector4()), dir = Array.from({ length: FLOODS }, () => new Vector4());
    setFloods(pos, dir, [{ pos: new Vector3(1, 2, 3), dir: new Vector3(0, 0, -2), cone: 60, level: 0.5, at: 4 }]);
    expect(pos[0].toArray()).toEqual([1, 2, 3, 8]);
    expect(dir[0].x).toBe(0);
    expect(dir[0].z).toBe(-1);
    expect(dir[0].w).toBeCloseTo(0.5, 9);
    for (let i = 1; i < FLOODS; i++) expect(pos[i].w).toBe(0);
    expect(() => setFloods(pos, dir, Array(FLOODS + 1).fill({ pos: new Vector3(), dir: new Vector3(0, 0, 1), cone: 10, level: 1, at: 1 }))).toThrow();
  });
});

describe('the station', () => {
  it('is sound, modest in triangles, and turns its faces outwards', () => {
    const d = buildStation();
    let tris = 0;
    for (const [name, b] of [['hub', d.hub], ['ring', d.ring], ['arrays', d.arrays]] as [string, MeshBuilder][]) {
      const a = agreement(b);
      expect(a.nan, name).toBe(0);
      expect(a.agree / a.total, name).toBeGreaterThan(0.99);
      tris += b.triangleCount;
    }
    expect(tris).toBeGreaterThan(3000);
    expect(tris).toBeLessThan(40000);
  });

  it("is the size the game has it: a ring 300 m across within its 160 m, the docking port's face 75 m out on its axis", () => {
    const d = buildStation();
    const ring = d.ring.bounds(), hub = d.hub.bounds();
    expect(RING.r).toBe(150);
    expect(Math.max(ring.max.x, -ring.min.x, ring.max.y, -ring.min.y)).toBeGreaterThan(155);
    expect(Math.max(ring.max.x, -ring.min.x, ring.max.y, -ring.min.y)).toBeLessThanOrEqual(160);
    expect(d.reach).toBeLessThanOrEqual(160);
    expect(d.port).toBe(PORT);
    expect(PORT).toBe(75);
    // (the hatch's face and the lit cross on it, a few centimetres proud)
    expect(hub.max.z).toBeGreaterThanOrEqual(PORT);
    expect(hub.max.z).toBeLessThan(PORT + 0.5);
    // (the wings reach out beyond the ring, behind it)
    const arrays = d.arrays.bounds();
    expect(arrays.max.x).toBeGreaterThan(100);
    expect(d.arraysAt + arrays.max.z).toBeLessThan(-RING.hz);
  });

  it('its floodlights light its hub: each beam meets it where it is aimed', () => {
    const d = buildStation();
    expect(d.floods.length).toBeLessThanOrEqual(FLOODS);
    expect(floodsOff(d.hub, d.floods, 1.5)).toEqual([]);
  });

  it('turns its ring for 1 g on its floor, and its wings to the star', () => {
    const body = { id: 'earth', name: 'Earth', upos: new UPos() } as never;
    const st = new Station(body, 7e6, new Vector3(1, 0, 0), new Vector3(0, 1, 0), 0, 5400, 3);
    expect(st.portOffset).toBe(75);
    const was = SHIP_LIGHT.uSunDir.value.clone();
    SHIP_LIGHT.uSunDir.value.set(0.3, -0.5, 0.8).normalize();
    st.update(2460000, 10);
    const g = st.group.children.find((c) => c.children.some((m) => (m as { geometry?: { attributes: { position: { count: number } } } }).geometry?.attributes.position.count === buildStation().ring.vertexCount))!;
    const w = g.rotation.z / 10;
    expect((w * w * RING.r) / 9.81).toBeCloseTo(1, 1);
    // (the wings' cells face +y in their own frame; the station's x is the orbit's a, here x)
    const wings = st.group.children.find((c) => c.position.z === buildStation().arraysAt)!;
    const n = new Vector3(0, 1, 0).applyEuler(wings.rotation);
    const sun = SHIP_LIGHT.uSunDir.value.clone().setX(0).normalize();
    expect(n.dot(sun)).toBeGreaterThan(0.9999);
    SHIP_LIGHT.uSunDir.value.copy(was);
  });
});

describe('the chase view', () => {
  it('frames the ship below the middle, its radiators a set share of the width, upright and sideways', () => {
    const fit = (w: number, h: number, fovY: number) => {
      const s = new ShipModel();
      s.group.position.set(0, -3.4, -22);
      s.frameChase(w / h, fovY);
      s.group.updateMatrixWorld(true);
      const t = Math.tan((fovY * Math.PI) / 360), aspect = w / h;
      const px = (p: Vector3) => ({ x: (p.x / -p.z / (t * aspect)) * 0.5 + 0.5, y: 0.5 - (p.y / -p.z / t) * 0.5 });
      const tips = s.cover.quads.map((q) => px(q[2].clone().applyMatrix4(s.body.matrixWorld)));
      const centre = px(new Vector3().applyMatrix4(s.body.matrixWorld));
      return { span: Math.abs(tips[0].x - tips[1].x), centre };
    };
    // an upright phone (the field opened up to 70 degrees), and the same held sideways (50)
    const up = fit(390, 844, 70), side = fit(844, 390, 50);
    expect(up.span).toBeGreaterThan(0.55);
    expect(up.span).toBeLessThan(0.8);
    expect(up.centre.y).toBeGreaterThan(0.55);
    expect(up.centre.y).toBeLessThan(0.7);
    expect(Math.abs(up.centre.x - 0.5)).toBeLessThan(0.01);
    expect(side.span).toBeGreaterThan(0.2);
    expect(side.span).toBeLessThan(0.4);
    // sideways it stands to the right of the middle, over the shoulder (the middle stays clear)
    expect(side.centre.x).toBeGreaterThan(0.6);
    expect(side.centre.x).toBeLessThan(0.8);
  });
});
