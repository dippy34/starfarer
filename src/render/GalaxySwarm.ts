import { AdditiveBlending, BufferAttribute, BufferGeometry, DynamicDrawUsage, Matrix4, Points, ShaderMaterial, Vector3 } from 'three';
import type { GalaxyLive } from '../app/GalaxyLive';
import { KPC, PC } from '../core/units';
import type { UPos } from '../core/upos';
import { GALAXY } from '../universe/Galaxy';
import { Galaxy } from '../universe/Galaxies';
import type { GalaxyModel } from './GalaxiesLayer';
import { FIX_LOGDEPTH, GLOBALS, OUTPUT_FRAGMENT, POINT_CLIP, PROJECT_PARS } from './shaders/xr';

/**
 * The galaxies of god mode drawn as stars (src/app/GalaxyLive.ts): each point a share of its galaxy's
 * light, a soft sprite of a fixed size in space (its surface brightness the same from any distance), as
 * the near galaxy's star clouds are drawn (src/render/GalaxiesLayer.ts, CLOUD_VERT): below a pixel, its
 * light is spread over the smallest sprite. Sprites right around the eye fade out.
 *
 * Their light is in the units the galaxies' volumes are (the layer's gain): a galaxy's whole is its
 * model's brightness times its radius² (src/render/GalaxiesLayer.ts, GalaxyModel.bright: what its
 * volume shows), shared equally among its points. The Milky Way, which has no such model, takes the
 * same brightness for its light as M31 has for its (`brightPerLight`): the volumes' brightness goes as
 * a galaxy's light. Its points are shown only from outside it, as its own volume is (MilkyWayVolume.weight).
 *
 * Each sprite is as wide as the stars about it are apart (`SIZE_CELL`: counted in cells of space every
 * few frames), so that a crowded middle stays sharp and the thin outskirts and tails come out as a smooth
 * glow, not a scatter of dots: a galaxy as a picture of it shows it, its light no different.
 *
 * Positions are kpc from the Milky Way's centre where it was, in galactocentric axes; the points' frame
 * scales them to metres and turns them into the app's (ICRF) axes.
 */
const VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
${PROJECT_PARS}
attribute vec4 aLook;     // colour x light (the volumes' units x kpc²), the least sprite radius (kpc)
attribute float aSize;    // sprite radius (kpc): as far as the stars about it are apart
attribute float aWho;     // 0: the Milky Way's, 1: another galaxy's; below 0: not shown
uniform float uPixelSA;   // solid angle of one CSS pixel
uniform float uDpr;
uniform float uGain;
uniform float uMaxPx;
uniform float uClipScale;
uniform float uKpc;       // a kpc in metres
uniform vec2 uFade;       // the Milky Way's points, the others'
varying vec3 vCol;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float d = length(mv.xyz * (1.0 / uKpc));
  float w0 = max(aSize, aLook.w);
  float px = w0 / max(d, 1e-9) / sqrt(uPixelSA);
  float pxd = max(px, 1.0);
  float sb = 1.0 / (0.77 * w0 * w0) * (px / pxd) * (px / pxd);
  float big = 1.0 - smoothstep(uMaxPx * 0.4, uMaxPx, px);
  float w = aWho < 0.0 ? 0.0 : aWho < 0.5 ? uFade.x : uFade.y;
  if (big <= 0.0 || mv.z > 0.0 || w <= 0.0) { vCol = vec3(0.0); gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; return; }
  vCol = aLook.rgb * sb * uGain * w * big;
  gl_Position = projectView(mv);
  #include <logdepthbuf_vertex>
${FIX_LOGDEPTH}
${POINT_CLIP}
  gl_PointSize = 2.0 * pxd * uDpr;
}`;
const FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vCol;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(q, q);
  if (r2 > 1.0) discard;
  gl_FragColor = vec4(vCol * exp(-4.0 * r2), 1.0);
${OUTPUT_FRAGMENT}
  #include <logdepthbuf_fragment>
}`;

/** the colours of a galaxy's parts as GalaxiesLayer numbers them (bulge, old disc, thick disc, young disc, knots, bar, giant region) */
const COLOURS: readonly (readonly [number, number, number])[] = [
  [1.0, 0.79, 0.57], [1.0, 0.84, 0.67], [1.0, 0.84, 0.67], [0.58, 0.73, 1.0], [1.0, 0.38, 0.55], [1.0, 0.84, 0.67], [1.0, 0.38, 0.55],
];
/** a point's least sprite radius, as a share of its galaxy's radius: a disc's, a spheroid's (smaller: they crowd) */
const SPRITE = 0.006, SPRITE_SPHEROID = 0.004;
/** the cells the stars are counted in (kpc), the sprite's radius as a share of the stars' spacing there, its most (kpc), and how often (frames) */
const SIZE_CELL = 1.5, SIZE_SPACING = 1.2, SIZE_MOST = 4, SIZE_EVERY = 6;

export class GalaxySwarm {
  readonly points: Points;
  private readonly mat: ShaderMaterial;
  private n = 0;
  private places = new Float32Array(0);
  private seen = new Uint8Array(0);
  private sizes = new Float32Array(0);
  private sizeIn = 0;
  private readonly cells = new Map<number, number>();
  private readonly near = new Map<number, number>();
  /** the gain of the galaxies' volumes (shared) */
  constructor(gain: { value: number }, psf?: Record<string, { value: number }>, vr = false) {
    this.mat = new ShaderMaterial({
      name: 'galaxy-swarm', vertexShader: VERT, fragmentShader: FRAG,
      uniforms: {
        uPixelSA: psf?.uPixelSA ?? { value: 1e-6 }, uDpr: psf?.uDpr ?? { value: 1 }, uGain: gain, uMaxPx: { value: vr ? 48 : 160 },
        uClipScale: { value: 1 }, uKpc: { value: KPC }, uFade: { value: [1, 1] }, uPullIn: GLOBALS.uPullIn, uDepthK: GLOBALS.uDepthK,
      },
      transparent: true, depthWrite: false, blending: AdditiveBlending,
    });
    this.points = new Points(new BufferGeometry(), this.mat);
    this.points.matrixAutoUpdate = false;
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.renderOrder = -1;
    this.points.name = 'galaxy swarm';
  }

  /**
   * Its points for a galaxy simulation just begun: each member's light shared among its stars.
   * `model` gives a galaxy's look (its brightness).
   */
  build(live: GalaxyLive, model: (g: Galaxy) => GalaxyModel): void {
    const n = live.kind.length;
    this.n = n;
    const geo = new BufferGeometry();
    this.places = new Float32Array(3 * n);
    this.seen = new Uint8Array(n);
    const look = new Float32Array(4 * n), who = new Float32Array(n);
    // (the volumes' brightness per unit of light: from M31's, or the first galaxy drawn)
    const per = brightPerLight(live, model);
    live.members.forEach((m, k) => {
      const s = m.stars;
      if (!s) return;
      const R = m.obj.radius / KPC;
      const whole = m.obj instanceof Galaxy ? model(m.obj).bright * R * R : per * live.light[k];
      const each = whole / Math.max(1, s.to - s.from);
      for (let i = s.from; i < s.to; i++) {
        const c = COLOURS[live.part[i]] ?? COLOURS[1];
        look[4 * i] = c[0] * each; look[4 * i + 1] = c[1] * each; look[4 * i + 2] = c[2] * each;
        look[4 * i + 3] = R * (live.kind[i] === 1 ? SPRITE_SPHEROID : SPRITE);
        who[i] = m.obj instanceof Galaxy ? 1 : 0;
      }
    });
    geo.setAttribute('position', new BufferAttribute(this.places, 3).setUsage(DynamicDrawUsage));
    geo.setAttribute('aLook', new BufferAttribute(look, 4));
    this.sizes = new Float32Array(n);
    this.sizeIn = 0;
    geo.setAttribute('aSize', new BufferAttribute(this.sizes, 1).setUsage(DynamicDrawUsage));
    geo.setAttribute('aWho', new BufferAttribute(who, 1).setUsage(DynamicDrawUsage));
    this.points.geometry.dispose();
    this.points.geometry = geo;
    this.points.visible = n > 0;
  }

  /** Each frame: the stars where the simulation has them, seen from `cam`; `fadeMW`, `fadeOthers`: how much of the Milky Way's points and the others' to show. */
  update(live: GalaxyLive, cam: UPos, fadeMW: number, fadeOthers: number): void {
    if (!this.n || !live.on) { this.points.visible = false; return; }
    live.starPlaces(this.places, this.seen);
    const geo = this.points.geometry;
    const who = geo.attributes.aWho as BufferAttribute;
    const w = who.array as Float32Array;
    let changed = false;
    for (let i = 0; i < this.n; i++) {
      const want = this.seen[i] ? (w[i] < 0 ? -w[i] - 1 : w[i]) : (w[i] < 0 ? w[i] : -w[i] - 1);
      if (want !== w[i]) { w[i] = want; changed = true; }
    }
    if (changed) who.needsUpdate = true;
    (geo.attributes.position as BufferAttribute).needsUpdate = true;
    if (this.sizeIn-- <= 0) {
      this.spread();
      (geo.attributes.aSize as BufferAttribute).needsUpdate = true;
      this.sizeIn = SIZE_EVERY;
    }
    // (kpc from the Milky Way's centre, galactocentric axes, to metres from the eye in the app's axes)
    const a = GALAXY.axes.elements;
    const origin = GALAXY.centre.clone().multiplyScalar(PC);
    const rel = origin.sub(cam.toVector3(new Vector3()));
    const m = new Matrix4().makeBasis(
      new Vector3(a[0], a[1], a[2]).multiplyScalar(KPC),
      new Vector3(a[3], a[4], a[5]).multiplyScalar(KPC),
      new Vector3(a[6], a[7], a[8]).multiplyScalar(KPC),
    ).setPosition(rel);
    this.points.matrix.copy(m);
    this.points.matrixWorldNeedsUpdate = true;
    const u = this.mat.uniforms;
    u.uClipScale.value = 1 / Math.max(rel.length(), 30 * KPC);
    (u.uFade.value as number[])[0] = fadeMW;
    (u.uFade.value as number[])[1] = fadeOthers;
    this.points.visible = fadeMW > 0.001 || fadeOthers > 0.001;
  }

  /**
   * Each star's sprite as wide as the stars are apart where it is: counted in cells of SIZE_CELL, each cell's
   * count the mean of the 27 about it (so that neighbouring cells differ little, and no squares show in a
   * thin glow), or a quarter of its own where it is far denser than its neighbours (a bright middle kept sharp).
   */
  private spread(): void {
    const c = this.cells, near = this.near, p = this.places, k = 1 / SIZE_CELL;
    c.clear();
    near.clear();
    const S = 8192, H = 4096;
    const key = (i: number) => ((Math.floor(p[3 * i] * k) + H) * S + (Math.floor(p[3 * i + 1] * k) + H)) * S + (Math.floor(p[3 * i + 2] * k) + H);
    for (let i = 0; i < this.n; i++) if (this.seen[i]) { const q = key(i); c.set(q, (c.get(q) ?? 0) + 1); }
    for (const [q, own] of c) {
      let sum = 0;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) sum += c.get(q + (dx * S + dy) * S + dz) ?? 0;
      near.set(q, Math.max(sum / 27, own / 4));
    }
    for (let i = 0; i < this.n; i++) {
      const count = Math.max(near.get(key(i)) ?? 1, 0.05);
      this.sizes[i] = Math.min(SIZE_MOST, (SIZE_SPACING * SIZE_CELL) / Math.cbrt(count));
    }
  }

  /** nothing drawn (Back to reality) */
  clear(): void {
    this.n = 0;
    this.points.visible = false;
  }
}

/**
 * The galaxies' volumes' brightness for a unit of light (brightness × radius² per L☉): from M31's model
 * and catalogued light, else from the first member of the simulation drawn from a model.
 */
export function brightPerLight(live: GalaxyLive, model: (g: Galaxy) => GalaxyModel): number {
  const byName = live.world.galaxies.find((g) => g.name === 'Andromeda Galaxy');
  const ref = byName ?? live.members.map((m) => m.obj).find((o): o is Galaxy => o instanceof Galaxy);
  if (!ref) return 0;
  const R = ref.radius / KPC;
  const L = ref.data.vmag === null ? 0 : 10 ** (-0.4 * (ref.data.vmag - 5 * Math.log10(ref.data.distPc / 10) - 4.83));
  return L > 0 ? (model(ref).bright * R * R) / L : 0;
}
