import {
  AdditiveBlending, BufferAttribute, BufferGeometry, DynamicDrawUsage, Group, InterleavedBuffer, InterleavedBufferAttribute,
  Matrix3, Points, ShaderMaterial, Vector3,
} from 'three';
import type { CometRow } from '../astro/comet';
import { OBLIQUITY_J2000 } from '../core/frames';
import { AU } from '../core/units';

const DEG = Math.PI / 180;
import { UPos } from '../core/upos';
import type { SpaceObject } from '../universe/Body';
import type { SolarSystem } from '../universe/SolarSystem';
import { PSF_FRAGMENT, PSF_UNIFORMS, PSF_VERTEX } from './shaders/psf';
import { FIX_LOGDEPTH, OUTPUT_FRAGMENT, PROJECT_PARS, POINT_CLIP } from './shaders/xr';

const ASTEROID_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
${PROJECT_PARS}
${PSF_UNIFORMS}
attribute vec4 aOrb0;   // a (AU), e, i (deg), node (deg)
attribute vec4 aOrb1;   // peri (deg), M at reference epoch (deg), H, class
uniform float uDt;      // days since reference epoch
uniform vec3 uSunRel;   // camera-relative Sun position (m)
uniform mat3 uEclToEqu;
uniform float uBoost;
varying vec3 vColor; varying float vEnergy; varying float vRadius;
${PSF_VERTEX}
const float AU_M = 149597870700.0;
void main() {
  float a = aOrb0.x, e = aOrb0.y;
  float inc = radians(aOrb0.z), node = radians(aOrb0.w), peri = radians(aOrb1.x);
  float n = 0.98560766 / (a * sqrt(a));                  // deg/day (Gauss)
  float M = radians(mod(aOrb1.y + n * uDt, 360.0));
  if (M > PI) M -= 2.0 * PI;
  float E = M + e * sin(M);
  for (int k = 0; k < 6; k++) E -= (E - e * sin(E) - M) / (1.0 - e * cos(E));
  vec2 pf = vec2(a * (cos(E) - e), a * sqrt(1.0 - e * e) * sin(E));
  float cO = cos(node), sO = sin(node), ci = cos(inc), si = sin(inc), cw = cos(peri), sw = sin(peri);
  vec3 ecl = vec3(
    (cO * cw - sO * sw * ci) * pf.x + (-cO * sw - sO * cw * ci) * pf.y,
    (sO * cw + cO * sw * ci) * pf.x + (-sO * sw + cO * cw * ci) * pf.y,
    (sw * si) * pf.x + (cw * si) * pf.y);
  vec3 helio = uEclToEqu * ecl;                           // AU
  vec3 rel = uSunRel + helio * AU_M;
  float r = length(helio);
  float delta = length(rel) / AU_M;
  float cosA = dot(helio, rel / AU_M) / max(r * delta, 1e-12);
  float alpha = acos(clamp(cosA, -1.0, 1.0));
  // IAU H,G magnitude system (G = 0.15)
  float t = tan(alpha * 0.5);
  float phi = 0.85 * exp(-3.33 * pow(t, 0.63)) + 0.15 * exp(-1.87 * pow(t, 1.22));
  float V = aOrb1.z + 5.0 * log2(r * max(delta, 1e-9)) * 0.30103 - 2.5 * log2(max(phi, 1e-6)) * 0.30103;
  float energy;
  // Artistic boost only for distant asteroids (belt structure); physical within ~0.05 AU.
  float boost = mix(1.0, uBoost, smoothstep(0.05, 0.5, delta));
  float radius = psfSetup(magToIrradiance(V) * boost, energy);
  if (radius <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; return; }
  gl_Position = projectView(viewMatrix * vec4(rel, 1.0));
  #include <logdepthbuf_vertex>
${FIX_LOGDEPTH}
${POINT_CLIP}
  gl_PointSize = 2.0 * radius * uDpr;
  vRadius = radius; vEnergy = energy;
  vColor = aOrb1.w > 9.5 ? vec3(0.95, 0.9, 1.0) : vec3(1.0, 0.93, 0.82);
}`;

const COMET_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
${PROJECT_PARS}
${PSF_UNIFORMS}
attribute float aMag;
uniform vec3 uSunRel;
uniform float uBoost;
varying vec3 vColor; varying float vEnergy; varying float vRadius;
${PSF_VERTEX}
const float AU_M = 149597870700.0;
void main() {
  vec3 rel = uSunRel + position * AU_M;
  float energy;
  float radius = aMag > 90.0 ? 0.0 : psfSetup(magToIrradiance(aMag) * uBoost, energy);
  if (radius <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; return; }
  gl_Position = projectView(viewMatrix * vec4(rel, 1.0));
  #include <logdepthbuf_vertex>
${FIX_LOGDEPTH}
${POINT_CLIP}
  gl_PointSize = 2.0 * radius * uDpr;
  vRadius = radius; vEnergy = energy; vColor = vec3(0.75, 0.95, 1.0);
}`;

const FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${PSF_UNIFORMS}
varying vec3 vColor; varying float vEnergy; varying float vRadius;
${PSF_FRAGMENT}
void main() {
  gl_FragColor = vec4(psfShade(gl_PointCoord, vRadius, vEnergy, vColor), 1.0);
${OUTPUT_FRAGMENT}
  #include <logdepthbuf_fragment>
}`;


/** A comet as a selectable object (position from the latest worker result). */
export class Comet implements SpaceObject {
  readonly kind = 'comet';
  readonly upos = new UPos();
  readonly radius: number;
  readonly parentObject = null;
  apparentMag = 99;
  /**
   * Its velocity from the Sun (m/s) while the simulation carries it (live physics: it was moved or
   * thrown), so that its tail lags behind where it goes; null on its recorded path (its own orbit gives it).
   */
  carriedVelocity: Vector3 | null = null;
  constructor(readonly key: string, readonly name: string, readonly row: CometRow) {
    this.radius = row[10] ? (row[10] * 1e3) / 2 : 0;
  }
  info(): [string, string][] {
    const [, prefix, e, q, i] = this.row;
    const kinds: Record<string, string> = { P: 'Periodic comet', C: 'Non-periodic comet', D: 'Defunct comet', I: 'Interstellar object', X: 'Comet (uncertain orbit)', A: 'Comet-like asteroid' };
    const rows: [string, string][] = [['Type', kinds[prefix] ?? 'Comet']];
    rows.push(['Perihelion distance', `${q.toFixed(4)} AU`], ['Eccentricity', e.toFixed(6)], ['Inclination', `${i.toFixed(3)}°`]);
    if (e < 1) rows.push(['Period', `${(Math.pow(q / (1 - e), 1.5)).toFixed(2)} yr`]);
    if (this.row[10]) rows.push(['Nucleus diameter', `${this.row[10]} km (shape generated)`]);
    else rows.push(['Nucleus', 'size unknown: drawn 4 km across, shape generated']);
    if (this.apparentMag < 90) rows.push(['Total magnitude (est.)', this.apparentMag.toFixed(1)]);
    return rows;
  }
}

/** The small bodies as downloaded: eight numbers of orbit per asteroid, a row per comet. */
export interface SmallBodyData { refEpochJd: number; orbits: Float32Array; comets: CometRow[] }

export class SmallBodiesLayer {
  readonly group = new Group();
  asteroids: Points | null = null;
  comets: Points | null = null;
  readonly cometObjects: Comet[] = [];
  /** artistic brightness multiplier for distant asteroids so belts read like SpaceEngine (1 = physical) */
  boost = 3e5;
  /** the belt's orbits as downloaded (eight numbers each: src/universe/Belt.ts), and the date their mean anomalies are for */
  orbits: Float32Array | null = null;
  refEpoch = 0;
  /** the boost the belt is drawn with now (from `boost`, by where the eye is: update) */
  private boostNow = 1;
  /** the asteroids not drawn as points (each is a world of its own now: src/universe/Belt.ts), with their own brightness H */
  private hidden = new Map<number, number>();
  private worker: Worker | null = null;
  private busy = false;
  private cometPos: Float32Array | null = null;
  private cometMag: Float32Array | null = null;
  private eclToEqu = new Matrix3().set(1, 0, 0, 0, Math.cos(OBLIQUITY_J2000), -Math.sin(OBLIQUITY_J2000), 0, Math.sin(OBLIQUITY_J2000), Math.cos(OBLIQUITY_J2000));

  constructor(private system: SolarSystem, private psf: Record<string, { value: number }>) {
    this.group.name = 'small-bodies';
  }

  /** Download the asteroids' and comets' orbits (build() makes them drawable). */
  static async fetch(base: string): Promise<SmallBodyData> {
    const get = async (file: string) => {
      const res = await fetch(`${base}/solar/${file}`);
      if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
      return res;
    };
    const [meta, bin, comets] = await Promise.all([
      get('asteroids.json').then((r) => r.json()) as Promise<{ refEpochJd: number }>,
      get('asteroids.bin').then((r) => r.arrayBuffer()),
      get('comets.json').then((r) => r.json()) as Promise<{ comets: CometRow[] }>,
    ]);
    return { refEpochJd: meta.refEpochJd, orbits: new Float32Array(bin), comets: comets.comets };
  }

  build({ refEpochJd, orbits: data, comets: rows }: SmallBodyData): void {
    this.refEpoch = refEpochJd;
    this.orbits = data;
    const ib = new InterleavedBuffer(data, 8);
    const geo = new BufferGeometry();
    geo.setAttribute('aOrb0', new InterleavedBufferAttribute(ib, 4, 0));
    geo.setAttribute('aOrb1', new InterleavedBufferAttribute(ib, 4, 4));
    geo.setAttribute('position', new InterleavedBufferAttribute(ib, 3, 0));
    const mat = new ShaderMaterial({
      vertexShader: ASTEROID_VERT, fragmentShader: FRAG,
      uniforms: { ...this.psf, uHalo: { value: 0.2 }, uDt: { value: 0 }, uSunRel: { value: new Vector3() }, uEclToEqu: { value: this.eclToEqu }, uBoost: { value: this.boost } },
      transparent: true, depthWrite: false, blending: AdditiveBlending,
    });
    this.asteroids = new Points(geo, mat);
    this.asteroids.frustumCulled = false;
    this.asteroids.renderOrder = 9;
    this.asteroids.name = 'asteroids';
    this.group.add(this.asteroids);

    rows.forEach((r) => this.cometObjects.push(new Comet(`comet:${r[11]}`, r[0], r)));
    this.cometIndex = new Map(this.cometObjects.map((c, i) => [c, i]));
    const cgeo = new BufferGeometry();
    cgeo.setAttribute('position', new BufferAttribute(new Float32Array(rows.length * 3), 3).setUsage(DynamicDrawUsage));
    cgeo.setAttribute('aMag', new BufferAttribute(new Float32Array(rows.length).fill(99), 1).setUsage(DynamicDrawUsage));
    const cmat = new ShaderMaterial({
      vertexShader: COMET_VERT, fragmentShader: FRAG,
      uniforms: { ...this.psf, uHalo: { value: 0.2 }, uSunRel: { value: new Vector3() }, uBoost: { value: 1 } },
      transparent: true, depthWrite: false, blending: AdditiveBlending,
    });
    this.comets = new Points(cgeo, cmat);
    this.comets.frustumCulled = false;
    this.comets.renderOrder = 9;
    this.comets.name = 'comets';
    this.group.add(this.comets);

    this.worker = new Worker(new URL('../workers/comets.worker.ts', import.meta.url), { type: 'module' });
    this.worker.postMessage({ type: 'init', comets: rows });
    this.worker.onmessage = (ev) => {
      if (ev.data.type !== 'result') return;
      this.busy = false;
      this.cometPos = ev.data.pos;
      this.cometMag = ev.data.mag;
      const g = this.comets!.geometry;
      (g.attributes.position as BufferAttribute).copyArray(this.cometPos!);
      this.syncCometObjects();
    };
  }

  private syncCometObjects(): void {
    const sun = this.system.sun;
    const p = this.cometPos!, m = this.cometMag!;
    for (let i = 0; i < this.cometObjects.length; i++) {
      const c = this.cometObjects[i];
      if (this.carried.has(c)) continue;
      c.upos.copy(sun.upos).addXYZ(p[i * 3] * AU, p[i * 3 + 1] * AU, p[i * 3 + 2] * AU);
      c.apparentMag = this.shown && !this.away.has(c) ? m[i] : 99;
    }
    // (a comet taken away is too faint to be drawn, and has no tail)
    const mag = this.comets!.geometry.attributes.aMag as BufferAttribute;
    mag.copyArray(m);
    for (let i = 0; i < this.cometObjects.length; i++) if (this.away.has(this.cometObjects[i])) mag.setX(i, 99);
    // (a comet the simulation carries is where it has it, not where the worker's recorded path does)
    this.writeCarried();
    mag.needsUpdate = true;
    this.comets!.geometry.attributes.position.needsUpdate = true;
  }

  /**
   * The comets the simulation carries (live physics: moved or thrown) are where it has them, each
   * frame: its point, its brightness (the catalogue's M1 and K1, from where it is now) and what its
   * tail needs (the way it goes) follow the stand-in of no mass that stands for it. Those that were
   * carried and are not now (Undo, Replay, Back to reality) go back to their recorded paths.
   */
  carry(carried: ReadonlyMap<SpaceObject, { upos: UPos; vel: Vector3 }>, cam: UPos, sun: { upos: UPos; vel: Vector3 }): void {
    for (const c of this.carried) if (!carried.has(c)) { c.carriedVelocity = null; this.carried.delete(c); }
    if (!carried.size && !this.carriedMag.size) return;
    this.carriedMag.clear();
    const tmp = new Vector3();
    for (const [o, b] of carried) {
      const c = o as Comet;
      this.carried.add(c);
      c.upos.copy(b.upos);
      (c.carriedVelocity ??= new Vector3()).copy(b.vel).sub(sun.vel);
      const m1 = c.row[8], k1 = c.row[9] ?? 10;
      const r = c.upos.sub(sun.upos, tmp).length() / AU, delta = c.upos.sub(cam, tmp).length() / AU;
      const mag = this.shown && !this.away.has(c) && m1 !== null ? m1 + 5 * Math.log10(Math.max(delta, 1e-9)) + k1 * Math.log10(Math.max(r, 1e-6)) : 99;
      c.apparentMag = mag;
      this.carriedMag.set(c, mag);
    }
    if (this.comets) this.writeCarried();
  }
  private carried = new Set<Comet>();
  private carriedMag = new Map<Comet, number>();
  private cometIndex = new Map<Comet, number>();

  private writeCarried(): void {
    if (!this.comets) return;
    const g = this.comets.geometry, pos = g.attributes.position as BufferAttribute, mag = g.attributes.aMag as BufferAttribute;
    const sun = this.system.sun.upos, tmp = new Vector3();
    for (const c of this.carried) {
      const i = this.cometIndex.get(c);
      if (i === undefined) continue;
      c.upos.sub(sun, tmp);
      pos.setXYZ(i, tmp.x / AU, tmp.y / AU, tmp.z / AU);
      mag.setX(i, this.carriedMag.get(c) ?? 99);
    }
    pos.needsUpdate = true;
    mag.needsUpdate = true;
  }

  /** The comets taken away (live physics: LivePhysics.away) are not drawn, and cannot be picked. */
  hide(away: ReadonlySet<SpaceObject>): void {
    if (away.size === this.away.size && [...away].every((o) => this.away.has(o))) return;
    this.away = new Set(away);
    if (this.cometPos) this.syncCometObjects();
  }
  private away: ReadonlySet<SpaceObject> = new Set();

  /**
   * The belt's asteroids and the comets go round the Sun on their catalogued paths, each worked
   * out from its orbit alone. With the Sun changed or taken away (live physics) those are paths
   * round something that is no longer there: they are left out, the comets too faint to be found.
   */
  get present(): boolean {
    return this.shown;
  }
  set present(on: boolean) {
    if (on === this.shown) return;
    this.shown = on;
    this.group.visible = on;
    if (this.cometPos) this.syncCometObjects();
  }
  private shown = true;

  /**
   * Asteroid `i`'s point is drawn (`hidden` false) or not (true: it is a world of its own now, src/universe/Belt.ts): its H is
   * set out of sight in the buffer the graphics chip moves the belt from, and put back.
   */
  hideAsteroid(i: number, hidden: boolean): void {
    const data = this.orbits, pts = this.asteroids;
    if (!data || !pts || hidden === this.hidden.has(i)) return;
    const k = i * 8 + 6;
    if (hidden) { this.hidden.set(i, data[k]); data[k] = 99; } else { data[k] = this.hidden.get(i)!; this.hidden.delete(i); }
    const ib = (pts.geometry.getAttribute('aOrb0') as InterleavedBufferAttribute).data;
    ib.addUpdateRange(i * 8, 8);
    ib.needsUpdate = true;
  }

  /** Asteroid `i`'s own H (its brightness at 1 AU from the Sun and the eye), drawn or not. */
  ownH(i: number): number {
    return this.hidden.get(i) ?? this.orbits![i * 8 + 6];
  }

  /**
   * Where asteroid `i` is at `jd` (TDB), from the Sun, in AU, in the ICRF's axes: worked out as the graphics chip works out its
   * point (ASTEROID_VERT: its mean anomaly at the reference epoch, the Gaussian mean motion, Kepler's equation), so that what is
   * tapped is what is drawn.
   */
  asteroidAt(i: number, jd: number, out: Vector3): Vector3 {
    const d = this.orbits!, o = i * 8;
    const a = d[o], e = d[o + 1], inc = d[o + 2] * DEG, node = d[o + 3] * DEG, peri = d[o + 4] * DEG;
    const n = 0.98560766 / (a * Math.sqrt(a));
    let M = (((d[o + 5] + n * (jd - this.refEpoch)) % 360) + 360) % 360 * DEG;
    if (M > Math.PI) M -= 2 * Math.PI;
    let E = M + e * Math.sin(M);
    for (let k = 0; k < 6; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    const px = a * (Math.cos(E) - e), py = a * Math.sqrt(1 - e * e) * Math.sin(E);
    const cO = Math.cos(node), sO = Math.sin(node), ci = Math.cos(inc), si = Math.sin(inc), cw = Math.cos(peri), sw = Math.sin(peri);
    out.set(
      (cO * cw - sO * sw * ci) * px + (-cO * sw - sO * cw * ci) * py,
      (sO * cw + cO * sw * ci) * px + (-sO * sw + cO * cw * ci) * py,
      sw * si * px + cw * si * py,
    );
    return out.applyMatrix3(this.eclToEqu);
  }

  /**
   * The asteroid whose point is nearest a place on the screen, of those drawn bright enough to be seen there (`mLim`: the
   * faintest magnitude drawn; the far belt is drawn brighter than it is, by the boost, and is picked as drawn): `project`
   * takes a camera-relative place (m) to the screen (null: behind or off it), `reach` how far from the place a point is found
   * (px; a fainter one nearer). Its index, and its score as the stars' (distance on the screen + 0.4 × its magnitude), or null.
   */
  pickAsteroid(cam: UPos, jd: number, mLim: number, cx: number, cy: number, reach: (m: number) => number,
    project: (rel: Vector3) => { x: number; y: number } | null): { index: number; score: number } | null {
    const d = this.orbits;
    if (!d || !this.asteroids || !this.shown) return null;
    const sunRel = this.system.sun.upos.sub(cam, new Vector3());
    const helio = new Vector3(), rel = new Vector3();
    let best: { index: number; score: number } | null = null;
    const count = d.length / 8;
    for (let i = 0; i < count; i++) {
      if (this.hidden.has(i)) continue;
      this.asteroidAt(i, jd, helio);
      rel.copy(helio).multiplyScalar(AU).add(sunRel);
      const r = helio.length(), delta = rel.length() / AU;
      const cosA = helio.dot(rel) / AU / Math.max(r * delta, 1e-12);
      const t = Math.tan(Math.acos(Math.min(1, Math.max(-1, cosA))) / 2);
      const phi = 0.85 * Math.exp(-3.33 * t ** 0.63) + 0.15 * Math.exp(-1.87 * t ** 1.22);
      const s = Math.min(1, Math.max(0, (delta - 0.05) / 0.45)), boost = 1 + (this.boostNow - 1) * s * s * (3 - 2 * s);
      const m = d[i * 8 + 6] + 5 * Math.log10(r * Math.max(delta, 1e-9)) - 2.5 * Math.log10(Math.max(phi, 1e-6)) - 2.5 * Math.log10(boost);
      if (m > mLim) continue;
      const p = project(rel);
      if (!p) continue;
      const ds = Math.hypot(p.x - cx, p.y - cy);
      if (ds > reach(m)) continue;
      const score = ds + 0.4 * m;
      if (!best || score < best.score) best = { index: i, score };
    }
    return best;
  }

  update(cam: UPos, jd: number): void {
    if (!this.shown) return;
    const sunRel = this.system.sun.upos.sub(cam, new Vector3());
    if (this.asteroids) {
      const u = (this.asteroids.material as ShaderMaterial).uniforms;
      u.uDt.value = jd - this.refEpoch;
      u.uSunRel.value.copy(sunRel);
      // the boost shows the belt as a structure from afar (outside it, or high above the planets'
      // plane); from inside the inner system the asteroids are part of the sky, and boosted they
      // would cover it with a grain of false stars: physical there (most are far below the eye's limit)
      const rc = sunRel.length() / AU, zc = Math.abs(sunRel.clone().applyMatrix3(this.eclToEqu.clone().transpose()).z) / AU;
      const t = Math.min(1, Math.max(0, (Math.max(rc, 3 * zc) - 1.6) / 2.4));
      u.uBoost.value = this.boostNow = Math.pow(this.boost, t * t * (3 - 2 * t));
    }
    if (this.comets) {
      const u = (this.comets.material as ShaderMaterial).uniforms;
      u.uSunRel.value.copy(sunRel);
    }
    if (this.worker && !this.busy) {
      this.busy = true;
      const obs = sunRel.clone().negate();
      this.worker.postMessage({ type: 'compute', jd, observer: [obs.x, obs.y, obs.z] });
    }
  }
}
