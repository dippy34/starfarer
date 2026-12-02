import { Matrix4, Vector3 } from 'three';
import { type Finish, GROUP, MeshBuilder, PATTERN, roundedPolygon } from './shipGeometry';
import { floodFixture, type GlowSpec } from './shipDesign';
import type { Flood } from './shipShader';

/**
 * The game's space station (fictional, original), designed here as the ship is: in the ship's own
 * materials (`shipShader.ts`), lit by the star and the world nearby and, where they fail, by its
 * floodlights. Its axis is z, the docking port at +z:
 *  - a habitat ring 300 m across turning for gravity (1 g on its floor): sixteen pressurised
 *    modules joined by narrower collars, decks of windows along both sides, red beacons on its rim,
 *    held by four spokes from a drum that turns with it;
 *  - the hub, which does not turn: a forward module, a cone narrowing to the docking tunnel and its
 *    collar (guide lights: green to starboard, red to port, white above, a ring of white lights
 *    round the hatch, a lit cross on it), floodlights on the forward module's shoulder on the cone,
 *    the tunnel and the collar; behind the
 *    drum a service module wrapped in gold foil, a truss with two white radiators (floodlit) and
 *    the solar wings (`arrays`, turned to the star by `Station`), strobes on their tips; at the
 *    back the power module and a dish.
 * Pure geometry (no three.js objects but its maths): `Station` makes the meshes.
 */
export interface StationDesign {
  /** the parts that do not turn */
  hub: MeshBuilder;
  /** the ring, its spokes and drum: they turn about z */
  ring: MeshBuilder;
  /** the solar wings: they turn about x, to the star, through (0, 0, arraysAt) (their geometry about that point) */
  arrays: MeshBuilder;
  arraysAt: number;
  hubGlows: GlowSpec[];
  ringGlows: GlowSpec[];
  /** the hub's floodlights */
  floods: Flood[];
  /** the ring's radius to the middle of its modules, and how far it reaches (m) */
  ringRadius: number;
  reach: number;
  /** the docking port's distance from the centre along +z (m) */
  port: number;
}

/** The ring's middle radius, the modules' half-depth (radial) and half-height (along z), their corners' radius (m). */
export const RING = { r: 150, hr: 9, hz: 10, rc: 3.5, modules: 16, gap: 1.6 };
/** The docking port's face, along +z (m). */
export const PORT = 75;
/** where along the truss the solar wings turn (z, m) */
const ARRAYS_AT = -60;

// finishes: white paint on the modules (the look's hull colour), a blue trim, dark joints
const PAINT: Finish = { color: [1, 1, 1], rough: 0.45, metal: 0, pattern: PATTERN.paint, group: GROUP.hull };
const PAINT_GREY: Finish = { color: [0.55, 0.56, 0.58], rough: 0.5, metal: 0, pattern: PATTERN.paint, group: GROUP.hull };
const WINDOWS: Finish = { color: [1, 1, 1], rough: 0.45, metal: 0, pattern: PATTERN.windows, group: GROUP.hull };
const TRIM: Finish = { color: [1, 1, 1], rough: 0.45, metal: 0, pattern: PATTERN.plain, group: GROUP.trim };
const DARK_METAL: Finish = { color: [0.12, 0.12, 0.13], rough: 0.45, metal: 1, pattern: PATTERN.dark };
const STEEL: Finish = { color: [0.55, 0.56, 0.58], rough: 0.38, metal: 1, pattern: PATTERN.brushed };
const GOLD: Finish = { color: [1.0, 0.72, 0.32], rough: 0.3, metal: 1, pattern: PATTERN.foil };
const SILVER_FOIL: Finish = { color: [0.8, 0.8, 0.82], rough: 0.3, metal: 1, pattern: PATTERN.foil };
const RADIATOR: Finish = { color: [0.86, 0.87, 0.88], rough: 0.5, metal: 0, pattern: PATTERN.radiator };
const SOLAR: Finish = { color: [0.03, 0.05, 0.13], rough: 0.12, metal: 0, pattern: PATTERN.solar };
const PANEL_BACK: Finish = { color: [0.5, 0.5, 0.52], rough: 0.6, metal: 0, pattern: PATTERN.plain };
const HATCH: Finish = { color: [0.2, 0.21, 0.23], rough: 0.5, metal: 0, pattern: PATTERN.plain };
const lamp = (color: [number, number, number], group: number): Finish => ({ color, rough: 0.3, metal: 0, pattern: PATTERN.emit, group });

const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
const DEG = Math.PI / 180;

/**
 * A surface of revolution about z over angles a0..a1 only (rad), `segs` steps: `profile` points
 * (radius, z) in order, counter-clockwise in (r, z) for faces turning outwards (as `lathe`).
 */
function arc(b: MeshBuilder, profile: [number, number][], a0: number, a1: number, segs: number, f: Finish): void {
  const rings = profile.map(([r, z]) => Array.from({ length: segs + 1 }, (_, j) => {
    const a = a0 + ((a1 - a0) * j) / segs;
    return V(r * Math.cos(a), r * Math.sin(a), z);
  }));
  b.grid(rings, f, false, true);
}

/** a quarter circle (centre, radius) from angle `from` (degrees) on, counter-clockwise: n + 1 points */
function quarter(cr: number, cz: number, rad: number, from: number, n = 3): [number, number][] {
  return Array.from({ length: n + 1 }, (_, k) => {
    const a = (from + (90 * k) / n) * DEG;
    return [cr + rad * Math.cos(a), cz + rad * Math.sin(a)] as [number, number];
  });
}

/** a rounded rectangle about (r0, 0) in (r, z), counter-clockwise from the middle of its outer side, closed (the first point again at the end) */
function roundedRect(r0: number, hr: number, hz: number, rc: number): [number, number][] {
  const o = r0 + hr, i = r0 - hr;
  const pts: [number, number][] = [[o, 0], ...quarter(o - rc, hz - rc, rc, 0), ...quarter(i + rc, hz - rc, rc, 90), ...quarter(i + rc, -hz + rc, rc, 180), ...quarter(o - rc, -hz + rc, rc, 270)];
  pts.push([o, 0]);
  return pts;
}

/** The ring: modules, collars, the spokes and the drum, the beacons on the rim. */
function buildRing(b: MeshBuilder, glows: GlowSpec[]): void {
  const { r, hr, hz, rc, modules, gap } = RING;
  const o = r + hr, i = r - hr;
  const step = 360 / modules;
  for (let k = 0; k < modules; k++) {
    // (a module centred on k steps: the spokes at 0, 90, 180 and 270 degrees meet modules' middles)
    const a0 = (k * step - step / 2 + gap / 2) * DEG, a1 = (k * step + step / 2 - gap / 2) * DEG;
    // its outer side and corners (painted), its sides (decks of windows), its floor's underside (inner)
    arc(b, [...quarter(o - rc, -hz + rc, rc, 270), ...quarter(o - rc, hz - rc, rc, 0)], a0, a1, 8, PAINT);
    arc(b, [[o - rc, hz], [i + rc, hz]], a0, a1, 8, WINDOWS);
    arc(b, [...quarter(i + rc, hz - rc, rc, 90), ...quarter(i + rc, -hz + rc, rc, 180)], a0, a1, 8, PAINT);
    arc(b, [[i + rc, -hz], [o - rc, -hz]], a0, a1, 8, WINDOWS);
    // its ends, where the collars join it
    for (const [a, s] of [[a0, -1], [a1, 1]] as [number, number][]) {
      const sec = roundedRect(r, hr, hz, rc).slice(0, -1).map(([rr, z]) => V(rr * Math.cos(a), rr * Math.sin(a), z));
      b.cap(sec, V(-Math.sin(a) * s, Math.cos(a) * s, 0), PAINT_GREY);
    }
    // a blue band round its middle, on the outer side
    const am = k * step * DEG, w = 2.2 / o;
    arc(b, [[o + 0.05, -hz + rc + 0.5], [o + 0.05, hz - rc - 0.5]], am - w, am + w, 1, TRIM);
    // the collar to the next module: narrower, dark, ribbed
    const c0 = (k * step + step / 2 - gap / 2 - 0.4) * DEG, c1 = (k * step + step / 2 + gap / 2 + 0.4) * DEG;
    arc(b, roundedRect(r, hr * 0.62, hz * 0.62, rc * 0.6), c0, c1, 2, DARK_METAL);
    arc(b, roundedRect(r, hr * 0.7, hz * 0.7, rc * 0.65), (k * step + step / 2 - 0.25) * DEG, (k * step + step / 2 + 0.25) * DEG, 1, STEEL);
  }
  // red beacons on the rim, between the spokes (they pulse: the beacon channel)
  for (let k = 0; k < 4; k++) {
    const a = (45 + k * 90) * DEG;
    const p = V((o + 0.6) * Math.cos(a), (o + 0.6) * Math.sin(a), 0);
    b.box(0, 0, 0, 1.4, 1.4, 1.4, lamp([1.0, 0.07, 0.03], GROUP.beacon), 0.3, new Matrix4().makeRotationZ(a).premultiply(new Matrix4().makeTranslation(p.x, p.y, p.z)));
    glows.push({ at: [(o + 1.2) * Math.cos(a), (o + 1.2) * Math.sin(a), 0], color: [1.0, 0.08, 0.04], size: 6, channel: 6, shape: 0 });
  }
  // the drum the spokes stand on: it turns with the ring, round the hub (the hub's spine runs through it)
  b.lathe([[12.5, -8.5], [22, -8.5], [24, -6.5], [24, 6.5], [22, 8.5], [12.5, 8.5]], 48, PAINT);
  // the spokes: tubes from the drum to the ring's floor, collars along them
  const tube = roundedPolygon([[2.6, -2.6], [2.6, 2.6], [-2.6, 2.6], [-2.6, -2.6]], 2.2, 3);
  const collar = roundedPolygon([[3.4, -3.4], [3.4, 3.4], [-3.4, 3.4], [-3.4, -3.4]], 2.8, 3);
  for (let k = 0; k < 4; k++) {
    const a = k * 90 * DEG, c = Math.cos(a), s = Math.sin(a);
    const at = (d: number) => V(d * c, d * s, 0);
    b.sweep([at(23.5), at(i + 0.5)], tube, PAINT_GREY, V(0, 0, 1));
    for (const d of [30, 60, 90, 120, i - 3]) b.sweep([at(d - 1.2), at(d + 1.2)], collar, DARK_METAL, V(0, 0, 1));
  }
}

/** The hub: the forward module, the docking tunnel and collar, the service module, the truss with the radiators, the power module and dish. */
function buildHub(b: MeshBuilder, glows: GlowSpec[], floods: Flood[]): void {
  // the spine through the drum, and the bearings either side of it
  b.lathe([[12, -12], [12, 12]], 40, PAINT_GREY);
  for (const z of [-9.3, 9.3]) b.torus(17, 1.1, 48, 8, STEEL, new Matrix4().makeTranslation(0, 0, z));
  // the forward module, its shoulder, the cone narrowing to the tunnel; the collar, the hatch's face
  b.lathe([[12, 12], [15, 13], [16, 15.5], [16, 15.5], [16, 40], [16, 40], [15.4, 43], [13.5, 45.5], [13.5, 45.5], [7, 54], [5, 56.5], [5, 56.5], [5, 70.5]], 48, PAINT);
  // (a band of windows round the forward module: its control room)
  b.lathe([[16.03, 25], [16.03, 29]], 64, WINDOWS);
  // trim: blue bands fore and aft on the forward module
  for (const z of [17, 37.5]) b.lathe([[16.04, z], [16.04, z + 1.2]], 64, TRIM);
  b.lathe([[5, 70.5], [6.8, 71], [6.8, 71], [6.8, 74.4], [6.4, PORT], [6.4, PORT]], 40, STEEL);
  b.lathe([[6.4, PORT], [4.6, PORT], [4.6, PORT], [4.6, PORT + 0.1], [0, PORT + 0.1]], 40, HATCH);
  // the docking target on the hatch: a cross, upright (+y up), lit from within (a pale blue, steady:
  // the windows' channel), so that a pilot sees it in the dark
  const target = lamp([0.12, 0.2, 0.3], GROUP.cabin);
  b.box(0, 0, PORT + 0.15, 0.5, 7.6, 0.1, target);
  b.box(0, 0, PORT + 0.15, 7.6, 0.5, 0.1, target);
  // a ring of white lights round the hatch (steady: the cabin channel, as the windows)
  for (let k = 0; k < 12; k++) {
    const a = ((k + 0.5) / 12) * Math.PI * 2;
    b.box(5.5 * Math.cos(a), 5.5 * Math.sin(a), PORT + 0.12, 0.35, 0.35, 0.16, lamp([1, 0.95, 0.86], GROUP.cabin), 0.08);
  }
  // guide lights at the collar: green to starboard (+x), red to port (-x), white above (+y)
  const guide: [number, number, number, [number, number, number], number][] = [
    [9, 0, PORT, [0.15, 1.0, 0.35], GROUP.starboard], [-9, 0, PORT, [1.0, 0.07, 0.03], GROUP.port], [0, 9, PORT, [1, 1, 1], GROUP.cabin],
  ];
  for (const [x, y, z, col, g] of guide) {
    // (each on a short arm out from the collar)
    const arm = V(x, y, 0).normalize();
    b.sweep([arm.clone().multiplyScalar(6.6).setZ(z - 1.6), V(x, y, z - 1.6)], roundedPolygon([[0.2, -0.2], [0.2, 0.2], [-0.2, 0.2], [-0.2, -0.2]], 0.1, 1), DARK_METAL, V(0, 0, 1));
    b.box(x, y, z - 1.6, 0.9, 0.9, 0.9, DARK_METAL, 0.15);
    b.box(x, y, z - 1.05, 0.7, 0.7, 0.3, lamp(col, g), 0.12);
    glows.push({ at: [x, y, z - 0.7], color: col, size: 2.4, channel: g - 10, shape: 0 });
  }
  // floodlights on the forward module's shoulder, on the cone, the tunnel and the collar
  for (let k = 0; k < 4; k++) {
    const a = (45 + k * 90) * DEG, c = Math.cos(a), s = Math.sin(a);
    const pos = V(14.6 * c, 14.6 * s, 44.4);
    const dir = V(4.6 * c, 4.6 * s, 66).sub(pos);
    floodFixture(b, pos, dir, 0.9, DARK_METAL);
    floods.push({ pos, dir, cone: 24, level: 0.7, at: dir.length() });
  }
  // behind the drum: the service module in gold foil, its ends painted
  b.lathe([[10, -31.5], [11, -31.5], [13, -30], [13, -30], [13, -13], [13, -13], [12, -12]], 40, PAINT);
  b.lathe([[13.06, -27.5], [13.06, -15]], 40, GOLD);
  // the truss: four longerons and frames, from the service module to the power module
  const truss = roundedPolygon([[0.5, -0.5], [0.5, 0.5], [-0.5, 0.5], [-0.5, -0.5]], 0.2, 1);
  for (const [x, y] of [[4, 4], [-4, 4], [-4, -4], [4, -4]]) b.sweep([V(x, y, -31.5), V(x, y, -86)], truss, STEEL, V(1, 0, 0));
  for (let z = -36; z >= -84; z -= 8) {
    for (const [p, q] of [[[4, 4], [-4, 4]], [[-4, 4], [-4, -4]], [[-4, -4], [4, -4]], [[4, -4], [4, 4]]] as [number, number][][]) {
      b.sweep([V(p[0], p[1], z), V(q[0], q[1], z)], truss, STEEL, V(0, 0, 1));
    }
  }
  // the radiators, white, out along ±y from the truss (their faces turned to ±x), each floodlit from
  // an arm off the truss (on its +x face for the one above, its -x face for the one below)
  for (const sgn of [1, -1]) {
    b.box(0, sgn * 27, -45, 0.5, 44, 18, RADIATOR, 0.2);
    b.box(0, sgn * 4.5, -45, 1.4, 1.4, 18, STEEL, 0.4);
    const pos = V(sgn * 10, sgn * 5.5, -34);
    b.sweep([V(sgn * 4, sgn * 4, -34), pos.clone().sub(V(sgn * 0.5, sgn * 0.1, 0))], truss, STEEL, V(0, 0, 1));
    const dir = V(0, sgn * 24, -46).sub(pos);
    floodFixture(b, pos, dir, 0.8, DARK_METAL);
    floods.push({ pos, dir, cone: 40, level: 0.55, at: dir.length() });
  }
  // the power module at the back, wrapped in silver foil, and the dish looking aft
  b.lathe([[0, -86], [8, -86], [8, -86], [9, -88], [9, -100], [9, -100], [7, -102], [0, -102]].reverse() as [number, number][], 40, SILVER_FOIL);
  b.sweep([V(0, 0, -102), V(0, 0, -106)], roundedPolygon([[0.6, -0.6], [0.6, 0.6], [-0.6, 0.6], [-0.6, -0.6]], 0.4, 2), STEEL, V(1, 0, 0));
  // (its hollow faces aft; the profile runs out along the hollow and back along the dish's back)
  b.lathe([[0, -106.8], [3, -107.3], [5.6, -108.7], [7.7, -110.6], [8, -110.6], [8, -110.6], [5.8, -108.4], [3, -106.9], [0, -106.4]], 40, PAINT);
  // the strobes on the wings' tips are the arrays'; their glows are the hub's (the wings turn about x, through them)
  for (const sgn of [1, -1]) glows.push({ at: [sgn * 112.3, 0, ARRAYS_AT], color: [1, 1, 1], size: 5, channel: 3, shape: 0 });
}

/**
 * The solar wings, about their own axis (x, through the origin: the station puts it at z =
 * ARRAYS_AT): out along ±x from the truss, each a mast and three panels (cells on +y, the back
 * grey), a strobe on its tip.
 */
function buildArrays(b: MeshBuilder): void {
  for (const sgn of [1, -1]) {
    // the mast and the root joint
    b.sweep([V(sgn * 4.5, 0, 0), V(sgn * 111, 0, 0)], roundedPolygon([[0.7, -0.7], [0.7, 0.7], [-0.7, 0.7], [-0.7, -0.7]], 0.3, 1), STEEL, V(0, 1, 0));
    b.box(sgn * 6, 0, 0, 2.4, 2.4, 3.2, DARK_METAL, 0.4);
    for (let k = 0; k < 3; k++) {
      const x0 = sgn * (12 + k * 33), x1 = sgn * (12 + k * 33 + 30);
      const z0 = -15, z1 = 15, y = 0.9;
      // (the cells' face up, the back down; wound so each faces its side)
      const [a, c] = sgn > 0 ? [x0, x1] : [x1, x0];
      b.quad(V(a, y, z1), V(c, y, z1), V(c, y, z0), V(a, y, z0), SOLAR);
      b.quad(V(a, y - 0.2, z0), V(c, y - 0.2, z0), V(c, y - 0.2, z1), V(a, y - 0.2, z1), PANEL_BACK);
      // its frame
      b.box((x0 + x1) / 2, y - 0.1, z0, 30.4, 0.5, 0.4, STEEL);
      b.box((x0 + x1) / 2, y - 0.1, z1, 30.4, 0.5, 0.4, STEEL);
    }
    // the strobe on the tip
    b.box(sgn * 111.6, 0, 0, 1.0, 1.0, 1.0, lamp([1, 1, 1], GROUP.strobe), 0.2);
  }
}

export function buildStation(): StationDesign {
  const hub = new MeshBuilder(), ring = new MeshBuilder(), arrays = new MeshBuilder();
  // (a station is twenty times the ship's size: its plates four times larger)
  hub.uvScale = ring.uvScale = arrays.uvScale = 0.25;
  const hubGlows: GlowSpec[] = [], ringGlows: GlowSpec[] = [], floods: Flood[] = [];
  buildRing(ring, ringGlows);
  buildHub(hub, hubGlows, floods);
  buildArrays(arrays);
  return { hub, ring, arrays, arraysAt: ARRAYS_AT, hubGlows, ringGlows, floods, ringRadius: RING.r, reach: RING.r + RING.hr, port: PORT };
}
