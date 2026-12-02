import { type BufferGeometry, Group, Matrix4, Mesh, Quaternion, type ShaderMaterial, Vector3 } from 'three';
import { formatDistance } from '../core/units';
import { UPos } from '../core/upos';
import type { Body, SpaceObject } from '../universe/Body';
import { glowGeometry } from './ShipModel';
import { buildStation, type StationDesign } from './stationDesign';
import { glowMaterial, SHIP_LIGHT, shipMaterial } from './shipShader';

const NAMES = ['Gateway', 'Haven', 'Tiangong Ring', 'Daedalus', 'Meridian Hub', 'Arcadia', 'Lagrange House', 'Odyssey', 'Harbor', 'Polaris'];

/** the station's paint: warm white plates, a deep blue trim */
const PAINT = { hull: [0.78, 0.78, 0.76] as [number, number, number], trim: [0.05, 0.2, 0.55] as [number, number, number] };
/** its lights' levels (the hull shader's channels): 0 windows and white lights, 1 red, 2 green, 3 strobes, 6 beacons, 7 the floods' lenses */
const LEVELS = [2.2, 6, 6, 9, 0, 0, 5, 4];
const GLOW_LEVELS = [1.2, 1.6, 1.6, 2.6, 0, 0, 1.4, 0];

let shared: { d: StationDesign; hub: BufferGeometry; ring: BufferGeometry; arrays: BufferGeometry; hubGlows: BufferGeometry; ringGlows: BufferGeometry } | null = null;
/** the design and its geometry, built once (one station is about at a time; they share it) */
function design() {
  if (!shared) {
    const d = buildStation();
    shared = { d, hub: d.hub.geometry(), ring: d.ring.geometry(), arrays: d.arrays.geometry(), hubGlows: glowGeometry(d.hubGlows), ringGlows: glowGeometry(d.ringGlows) };
  }
  return shared;
}

let phaseSeed = 0;
const _sun = new Vector3();
const _inv = new Quaternion();

/**
 * A fictional rotating space station (game mode) in orbit around a world (`stationDesign.ts`): a
 * 300 m ring turning for gravity on four spokes, a hub with a docking port at the front, solar wings
 * that turn to the star, in the ship's own materials: lit by the star and the world nearby, its
 * windows lit, and where the star's light fails its floodlights on. The hub axis stays fixed in
 * space (perpendicular to the orbit).
 */
export class Station implements SpaceObject {
  readonly kind = 'station';
  readonly key: string;
  readonly name: string;
  readonly upos = new UPos();
  readonly radius = 160;
  readonly vel = new Vector3();
  readonly group = new Group();
  /** hub axis (world): the docking port is at +axis */
  readonly axis = new Vector3();
  private ring = new Group();
  private arrays = new Group();
  private quat = new Quaternion();
  private mats: ShaderMaterial[] = [];
  /** distance from the centre to the docking port (m) */
  readonly portOffset: number;

  constructor(readonly body: Body, private r: number, private a: Vector3, private b: Vector3, private phase: number, private period: number, index: number) {
    this.name = `${NAMES[index % NAMES.length]} Station`;
    this.key = `station:${body.id}:${index}`;
    this.axis.crossVectors(a, b).normalize();
    this.quat.setFromRotationMatrix(new Matrix4().makeBasis(a, b, this.axis));
    const { d, hub, ring, arrays, hubGlows, ringGlows } = design();
    this.portOffset = d.port;
    // (three materials: the hub's floods are in its own frame; the ring and the wings turn under them, unlit by them)
    const hubMat = shipMaterial({ ...PAINT, marks: false, floods: d.floods });
    const ringMat = shipMaterial({ ...PAINT, marks: false });
    const arrayMat = shipMaterial({ ...PAINT, marks: false });
    const glowHub = glowMaterial(2), glowRing = glowMaterial(2);
    // (two stations' strobes never flash together)
    const blink = (phaseSeed++ * 0.618) % 1 * 1.9;
    this.mats = [hubMat, ringMat, arrayMat];
    for (const m of this.mats) {
      (m.uniforms.uCh.value as number[]).splice(0, 8, ...LEVELS);
      m.uniforms.uPhase.value = blink;
    }
    for (const m of [glowHub, glowRing]) {
      (m.uniforms.uCh.value as number[]).splice(0, 8, ...GLOW_LEVELS);
      m.uniforms.uPhase.value = blink;
    }
    const mesh = (geo: BufferGeometry, mat: ShaderMaterial, parent: Group, order = 0) => {
      const m = new Mesh(geo, mat);
      m.frustumCulled = false;
      m.renderOrder = order;
      parent.add(m);
      return m;
    };
    mesh(hub, hubMat, this.group);
    mesh(hubGlows, glowHub, this.group, 12);
    mesh(ring, ringMat, this.ring);
    mesh(ringGlows, glowRing, this.ring, 12);
    mesh(arrays, arrayMat, this.arrays);
    this.arrays.position.set(0, 0, d.arraysAt);
    this.group.add(this.ring, this.arrays);
    this.group.matrixAutoUpdate = false;
    this.group.name = this.name;
  }

  get parentObject(): SpaceObject { return this.body; }

  /** World position of the docking port. */
  port(out = new UPos()): UPos {
    return out.copy(this.upos).addVec(this.axis, this.portOffset);
  }

  update(jd: number, time: number): void {
    const th = this.phase + (2 * Math.PI * (jd * 86400)) / this.period;
    const p = this.a.clone().multiplyScalar(Math.cos(th) * this.r).addScaledVector(this.b, Math.sin(th) * this.r);
    this.vel.copy(this.a).multiplyScalar(-Math.sin(th)).addScaledVector(this.b, Math.cos(th)).multiplyScalar((2 * Math.PI * this.r) / this.period);
    this.upos.copy(this.body.upos).addVec(p);
    this.ring.rotation.z = time * 0.2557; // sqrt(g / r): 1 g on the rim
    // the wings turn about their axis (the station's x) to face the star (their cells on +y)
    _sun.copy(SHIP_LIGHT.uSunDir.value).applyQuaternion(_inv.copy(this.quat).invert());
    if (_sun.y * _sun.y + _sun.z * _sun.z > 1e-6) this.arrays.rotation.x = Math.atan2(_sun.z, _sun.y);
  }

  place(cam: UPos): void {
    const rel = this.upos.sub(cam, new Vector3());
    this.group.visible = rel.length() < 5e5;
    if (this.group.visible) {
      this.group.matrix.compose(rel, this.quat, new Vector3(1, 1, 1));
      this.group.matrixWorldNeedsUpdate = true;
    }
  }

  info(): [string, string][] {
    const alt = this.upos.sub(this.body.upos, new Vector3()).length() - this.body.radius;
    return [
      ['Type', 'Space station (fictional, game mode)'],
      ['Orbiting', this.body.name],
      ['Altitude', formatDistance(alt)],
      ['Ring', '300 m across, turning every 25 s: 1 g on its floor'],
      ['Docking', 'approach the front of the hub along its axis: the docking computer takes over within 400 m'],
    ];
  }
}
