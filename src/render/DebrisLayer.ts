import { AdditiveBlending, BufferAttribute, BufferGeometry, DynamicDrawUsage, Group, Points, ShaderMaterial, Vector3, Vector4 } from 'three';
import { blackbodySurface } from '../astro/photometry';
import { AU, SUN_RADIUS } from '../core/units';
import type { UPos } from '../core/upos';
import { type DebrisPieces, type DebrisRecord, debrisPieces, positionAt } from '../sim/Debris';
import { PSF_FRAGMENT, PSF_UNIFORMS, PSF_VERTEX } from './shaders/psf';
import { FIX_LOGDEPTH, OUTPUT_FRAGMENT, POINT_CLIP, PROJECT_PARS, QUALITY_LEVEL } from './shaders/xr';

/**
 * Debris, drawn: each cloud (src/sim/Debris.ts) as points, every piece put where its own Kepler orbit
 * about the cloud's centre has it, worked out on the graphics chip each frame (Kepler's equation by
 * Newton's method, as `positionAt` does it here). A piece that has come down on its body is no longer
 * drawn. Each is a point of light like a star or an asteroid (render/shaders/psf.ts), with the light of
 * its share of the cloud:
 *
 * - the cloud's cross-section is that of rock (`ROCK`) in pieces `SEEN_SIZE` across, which the many small
 *   ones dominate (an assumption: the sizes drawn are the large ones), but no more than the cloud covers
 *   (`spread`): a dense cloud is opaque, and shines with the light of its surface, no more;
 * - each piece has its share by its size squared, and shows at most `OMEGA_MOST` pixels' worth of its
 *   surface (a piece close by would cover the screen: drawn as a point, it is as bright as its surface);
 * - sunlight, reflected by rock of albedo `ALBEDO` (a Lambert sphere's phase), unless the cloud's centre
 *   body is in the way;
 * - its own glow while hot: a blackbody at the temperature a cloud of molten rock cools to by radiating
 *   from its surface (Stefan–Boltzmann, a heat capacity with the latent heat of freezing in it), from
 *   `T_HOT`; each piece at its own share of it.
 */

/** the size of the pieces that most of a cloud's cross-section is in (m), and their density (kg/m³) */
const SEEN_SIZE = 100, ROCK = 3000;
/** rock's albedo, and its colour in sunlight (linear) */
const ALBEDO = 0.15, ROCK_COLOR = new Vector3(0.6, 0.53, 0.46);
/** the most a piece's light is, in CSS pixels of its surface */
const OMEGA_MOST = 12;
/** molten rock at first (K), its heat capacity with the latent heat of freezing spread over it (J/kg/K) */
const T_HOT = 2500, HEAT_CAPACITY = 1600;
const SIGMA = 5.670374419e-8;
/** the glow table: temperatures from GLOW_FROM in GLOW_STEP steps (K) */
const GLOW_N = 16, GLOW_FROM = 600, GLOW_STEP = 160;
/** how many pieces' places are worked out here each frame to see how far the cloud has spread */
const SAMPLE = 48;

const VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
${PROJECT_PARS}
${PSF_UNIFORMS}
attribute vec3 aQ;
attribute vec4 aOrb;   // a (m; negative: an open orbit), e, the mean motion (rad/s), when it lands (s after the cloud was made; -1 never)
attribute float aM;    // the mean anomaly at the last rebase (rad)
attribute vec4 aX;     // its size (m), a number of its own, its heat at first (0-1), -
uniform vec3 uCenter;  // the centre body, from the eye (m)
uniform float uDT;     // seconds since the last rebase
uniform float uT;      // seconds since the cloud was made
uniform vec3 uSun;     // the light, from the eye (m)
uniform float uSunL;   // its irradiance at a metre (irradiance units x m²)
uniform float uShadowR;// the centre body's radius, whose shadow falls on the pieces (0: none)
uniform float uAreaPer;// a piece's cross-section per its size squared
uniform float uTemp;   // the temperature of the hottest pieces now (K)
uniform vec4 uGlow[${GLOW_N}];
uniform float uOmegaMost;
uniform vec3 uRock;
varying vec3 vColor; varying float vEnergy; varying float vRadius;
${PSF_VERTEX}
void main() {
  float land = aOrb.w;
  if (land >= 0.0 && uT >= land) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; return; }
  float a = aOrb.x, e = aOrb.y;
  float M = aM + aOrb.z * uDT;
  vec2 pf;
  if (e < 1.0) {
    M -= 6.2831853 * floor((M + 3.14159265) / 6.2831853);
    float E = e < 0.8 ? M : (M < 0.0 ? -3.14159265 : 3.14159265);
    for (int k = 0; k < 10; k++) E -= (E - e * sin(E) - M) / (1.0 - e * cos(E));
    pf = vec2(a * (cos(E) - e), a * sqrt(max(1.0 - e * e, 0.0)) * sin(E));
  } else {
    float F = sign(M) * log(2.0 * abs(M) / e + 1.8);
    for (int k = 0; k < 10; k++) F -= (e * sinh(F) - F - M) / (e * cosh(F) - 1.0);
    pf = vec2(-a * (e - cosh(F)), -a * sqrt(e * e - 1.0) * sinh(F));
  }
  vec3 local = pf.x * position + pf.y * aQ;
  vec3 rel = uCenter + local;
  float d2 = max(dot(rel, rel), 1.0);
  // its share of the cloud's light: a solid angle, at most so many pixels of its surface
  float omega = min(uAreaPer * aX.x * aX.x / d2, uOmegaMost * uPixelSA);
  // sunlight, unless the centre body is between it and the light
  vec3 toSun = uSun - rel;
  float s2 = max(dot(toSun, toSun), 1.0);
  vec3 sd = toSun * inversesqrt(s2);
  float t = dot(-local, sd);
  float lit = 1.0;
  if (uShadowR > 0.0 && t > 0.0) lit = smoothstep(0.97 * uShadowR, 1.03 * uShadowR, length(-local - t * sd));
  float cosA = clamp(dot(sd, -rel) * inversesqrt(d2), -1.0, 1.0), al = acos(cosA);
  float phase = (sin(al) + (3.14159265 - al) * cosA) / 3.14159265;
  float sunE = lit * (uSunL / s2) * ${ALBEDO.toFixed(3)} * phase / 3.14159265 * omega;
  // its own glow while hot: radiance from the table, by its temperature
  float glowE = 0.0;
  vec3 glowC = vec3(1.0, 0.4, 0.1);
  float T = uTemp * aX.z;
  if (T > ${GLOW_FROM.toFixed(1)}) {
    float x = clamp((T - ${GLOW_FROM.toFixed(1)}) / ${GLOW_STEP.toFixed(1)}, 0.0, ${(GLOW_N - 1).toFixed(1)});
    int i = int(floor(x));
    int j = min(i + 1, ${GLOW_N - 1});
    vec4 g = mix(uGlow[i], uGlow[j], x - float(i));
    glowE = exp(g.w) * omega;
    glowC = g.rgb;
  }
  float irr = sunE + glowE;
  float energy;
  float radius = irr > 0.0 ? psfSetup(irr, energy) : 0.0;
  if (radius <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; return; }
  gl_Position = projectView(viewMatrix * vec4(rel, 1.0));
  #include <logdepthbuf_vertex>
${FIX_LOGDEPTH}
${POINT_CLIP}
  gl_PointSize = 2.0 * radius * uDpr;
  vRadius = radius; vEnergy = energy;
  vColor = (sunE * uRock + glowE * glowC) / irr;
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

/** The glow of rock at each temperature of the table: its colour (luminance 1) and the logarithm of its radiance (radiance units: 1 is white paper in the Sun at 1 AU). */
function glowTable(): Vector4[] {
  // (the Sun's surface: its light at 1 AU, π, over the solid angle of its disk there)
  const sunSurface = (AU / SUN_RADIUS) ** 2;
  return Array.from({ length: GLOW_N }, (_, k) => {
    const T = GLOW_FROM + GLOW_STEP * k, b = blackbodySurface(T);
    return new Vector4(b.rgb[0], b.rgb[1], b.rgb[2], Math.log(Math.max(b.relY * sunSurface, 1e-30)));
  });
}

/** The temperature (K) of a cloud's hottest pieces `t` seconds after it was made: radiating from `area` (m²), `kg` of rock cooling from T_HOT. */
export function cloudTemperature(t: number, kg: number, area: number): number {
  if (!(t > 0)) return T_HOT;
  const tau = (kg * HEAT_CAPACITY) / (3 * SIGMA * area * T_HOT ** 3);
  return T_HOT / Math.cbrt(1 + t / tau);
}

/** The cross-section (m²) of `kg` of rock in pieces SEEN_SIZE across. */
export function cloudArea(kg: number): number {
  return (3 * kg) / (4 * ROCK * (SEEN_SIZE / 2));
}

/** Where the cloud's centre body and its light are, as whoever draws it has them (null: it is not there, and the cloud is not drawn). */
export interface DebrisPlace {
  /** the centre body, and its radius (m) */
  upos: UPos;
  radius: number;
  /** the star that lights it: where, and its light (the Sun's 1), or null in the dark; `self`: the centre is that star */
  light: { upos: UPos; lum: number; self: boolean } | null;
}

interface View {
  rec: DebrisRecord;
  pieces: DebrisPieces;
  points: Points;
  mat: ShaderMaterial;
  aM: BufferAttribute;
  /** seconds after the cloud was made that the mean anomalies are of; the fastest mean motion */
  base: number;
  nMost: number;
  /** a piece's size squared, all of them together */
  sizes: number;
  /** what it covered when made (m²), for its cooling */
  area0: number;
}

export class DebrisLayer {
  readonly group = new Group();
  private views = new Map<number, View>();
  private glow = glowTable();
  private tmp = new Vector3();
  private at = new Vector3();

  constructor(private psf: Record<string, { value: number }>) {
    this.group.name = 'debris';
    this.group.frustumCulled = false;
  }

  /** How many clouds are drawn, and how many pieces in all. */
  get counts(): { clouds: number; pieces: number } {
    let pieces = 0;
    for (const v of this.views.values()) pieces += v.pieces.n;
    return { clouds: this.views.size, pieces };
  }

  /**
   * Each frame: the clouds `records` (those not drawn yet are made, those gone are let go), each put where its pieces are at `jd`
   * (TDB) as seen from `cam`; `place` says where each cloud's centre is and what lights it.
   */
  update(records: readonly DebrisRecord[], jd: number, cam: UPos, place: (id: number) => DebrisPlace | null): void {
    // (a record is the same cloud while its number, kind, moment and seed are: Undo hands back copies of the same ones)
    const want = new Map(records.map((r) => [r.id, r]));
    for (const [id, v] of [...this.views]) {
      const r = want.get(id);
      if (!r || r.kind !== v.rec.kind || r.jd !== v.rec.jd || r.seed !== v.rec.seed || r.center !== v.rec.center) this.drop(id, v);
    }
    // (one new cloud a frame: a hit makes three at once, each some milliseconds of work on a phone)
    const fresh = records.find((r) => !this.views.has(r.id));
    if (fresh) this.make(fresh);
    const quality = QUALITY_LEVEL.uQuality.value;
    for (const v of this.views.values()) {
      const p = place(v.rec.center);
      const t = (jd - v.rec.jd) * 86_400;
      v.points.visible = !!p && t >= 0;
      if (!p || t < 0) continue;
      const u = v.mat.uniforms;
      // the mean anomalies rebased while the fastest piece has gone round a radian since, or time ran back past them
      if (t < v.base || (t - v.base) * v.nMost > 1) this.rebase(v, t);
      u.uDT.value = t - v.base;
      u.uT.value = t;
      (u.uCenter.value as Vector3).copy(p.upos.sub(cam, this.tmp));
      if (p.light) {
        (u.uSun.value as Vector3).copy(p.light.upos.sub(cam, this.tmp));
        u.uSunL.value = Math.PI * p.light.lum * AU * AU;
      } else u.uSunL.value = 0;
      u.uShadowR.value = p.light && !p.light.self ? p.radius : 0;
      // its light: what it covers now, at most the cross-section of its pieces; fewer pieces drawn at the lower qualities, each brighter
      const share = quality >= 2 ? 0.5 : 1;
      v.points.geometry.setDrawRange(0, Math.max(1, Math.floor(v.pieces.n * share)));
      const area = Math.min(cloudArea(v.rec.mass), this.spread(v, t));
      u.uAreaPer.value = area / (v.sizes * share);
      u.uTemp.value = v.rec.hot > 0 ? cloudTemperature(t, v.rec.mass, v.area0) : 0;
      u.uOmegaMost.value = OMEGA_MOST;
    }
  }

  /** What a cloud covers now (m²): twice the disk of the mean distance of a sample of its pieces from their middle. */
  private spread(v: View, t: number): number {
    const n = v.pieces.n, step = Math.max(1, Math.floor(n / SAMPLE));
    const mid = new Vector3(), at = this.at, pts: Vector3[] = [];
    for (let k = 0; k < n; k += step) {
      const land = v.pieces.extra[4 * k];
      if (land >= 0 && t >= land) continue;
      positionAt(v.pieces.exact, 10 * k, t, at);
      pts.push(at.clone());
      mid.add(at);
    }
    if (!pts.length) return 1;
    mid.divideScalar(pts.length);
    let s = 0;
    for (const q of pts) s += q.distanceToSquared(mid);
    return Math.max(2 * Math.PI * (s / pts.length), Math.PI * v.rec.size * v.rec.size * 0.01);
  }

  /** The mean anomalies, `t` seconds after the cloud was made, worked out to the last bit here and given to the graphics chip. */
  private rebase(v: View, t: number): void {
    const x = v.pieces.exact, m = v.aM.array as Float32Array;
    for (let k = 0; k < v.pieces.n; k++) {
      const e = x[10 * k + 7];
      let M = x[10 * k + 8] + x[10 * k + 9] * t;
      if (e < 1) M -= 2 * Math.PI * Math.floor((M + Math.PI) / (2 * Math.PI));
      m[k] = M;
    }
    v.aM.needsUpdate = true;
    v.base = t;
  }

  private make(rec: DebrisRecord): void {
    const pieces = debrisPieces(rec), n = pieces.n;
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pieces.P, 3));
    geo.setAttribute('aQ', new BufferAttribute(pieces.Q, 3));
    // (a, e, n, land: the orbit as the GPU takes it, its mean anomaly apart)
    const orb = new Float32Array(4 * n);
    let nMost = 0, sizes = 0;
    for (let k = 0; k < n; k++) {
      orb[4 * k] = pieces.orbit[4 * k];
      orb[4 * k + 1] = pieces.orbit[4 * k + 1];
      orb[4 * k + 2] = pieces.orbit[4 * k + 3];
      orb[4 * k + 3] = pieces.extra[4 * k];
      nMost = Math.max(nMost, pieces.exact[10 * k + 9]);
      sizes += pieces.extra[4 * k + 1] ** 2;
    }
    geo.setAttribute('aOrb', new BufferAttribute(orb, 4));
    const aM = new BufferAttribute(new Float32Array(n), 1).setUsage(DynamicDrawUsage);
    geo.setAttribute('aM', aM);
    // (size, a number of its own, heat at first: what `extra` has after its landing time)
    const ex = new Float32Array(4 * n);
    for (let k = 0; k < n; k++) for (let c = 0; c < 3; c++) ex[4 * k + c] = pieces.extra[4 * k + 1 + c];
    geo.setAttribute('aX', new BufferAttribute(ex, 4));
    const mat = new ShaderMaterial({
      name: 'debris', vertexShader: VERT, fragmentShader: FRAG,
      uniforms: {
        // (a faint halo: thousands of sparks, not thousands of stars)
        ...this.psf, uHalo: { value: 0.08 },
        uCenter: { value: new Vector3() }, uDT: { value: 0 }, uT: { value: 0 }, uSun: { value: new Vector3() }, uSunL: { value: 0 },
        uShadowR: { value: 0 }, uAreaPer: { value: 0 }, uTemp: { value: 0 }, uGlow: { value: this.glow }, uOmegaMost: { value: OMEGA_MOST },
        uRock: { value: ROCK_COLOR },
      },
      transparent: true, depthWrite: false, blending: AdditiveBlending,
    });
    const points = new Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = 9;
    points.name = `debris:${rec.kind}`;
    this.group.add(points);
    const v: View = { rec, pieces, points, mat, aM, base: 0, nMost, sizes: Math.max(sizes, 1e-30), area0: 1 };
    v.area0 = Math.min(cloudArea(rec.mass), this.spread(v, 0));
    this.rebase(v, 0);
    this.views.set(rec.id, v);
  }

  private drop(id: number, v: View): void {
    this.group.remove(v.points);
    v.points.geometry.dispose();
    v.mat.dispose();
    this.views.delete(id);
  }

  /** Everything let go. */
  clear(): void {
    for (const [id, v] of [...this.views]) this.drop(id, v);
  }

  /** For warming the shaders up: a cloud of one piece, never shown. */
  warmupObjects(): Points[] {
    const rec: DebrisRecord = {
      id: -1, kind: 'disk', center: -1, jd: 0, seed: 1, mass: 1, gm: 1, radius: 1, pos: [1, 0, 0], vel: [0, 0, 0], up: [1, 0, 0], along: [0, 1, 0], speed: 1, size: 1, count: 1, hot: 1,
    };
    if (!this.warm) {
      this.make(rec);
      this.warm = this.views.get(-1)!.points;
      this.views.delete(-1);
      this.group.remove(this.warm);
    }
    return [this.warm];
  }
  private warm: Points | null = null;
}
