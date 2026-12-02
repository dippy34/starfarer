import {
  AdditiveBlending, BufferAttribute, BufferGeometry, DynamicDrawUsage, Group, HalfFloatType, LinearFilter, LinearMipmapLinearFilter,
  Line, LineBasicMaterial, Matrix3, Matrix4, Mesh, OrthographicCamera, PlaneGeometry, Points, Quaternion, RingGeometry, Scene, ShaderMaterial,
  SphereGeometry, Vector3, WebGLCubeRenderTarget, type WebGLRenderer,
} from 'three';
import { blackbodyRGB, luminance, magToIrradiance } from '../astro/photometry';
import { PC } from '../core/units';
import type { UPos } from '../core/upos';
import { type ExoPlanet, hashKey, type PlanetarySystem, rng } from '../universe/Planets';
import { SPRITE_FRAG, SPRITE_VERT } from './NearStars';
import { BODY_VERT } from './shaders/body';
import { EXO_BAKE_FRAG, EXO_FRAG } from './shaders/planet';
import { LITE } from './shaders/xr';
import { ExoPlanet as ExoPlanetClass, PlanetarySystem as SystemClass } from '../universe/Planets';
import { CatalogStar, shownAbsMag } from '../universe/Stars';
import { ExoGround, ROCKY_TYPES } from '../universe/ExoTerrain';
import { generatedLook, lightRing, type LookSpec, lookUniforms, ringMaterial } from './PlanetLook';
import { earthLikeAtmosphere, type AtmosphereSpec, type ExoAtmosphere } from './Atmospheres';
import { TerrainPatch, type TerrainCandidate } from './TerrainPatch';
import { BIG_FILL, BIG_LEAST_RADIUS, BIG_PX, BIG_ROOM, bigShare, JUPITER_RADIUS, smoothstep } from './Bodies';

interface PlanetDraw { mesh: Mesh; ring: Mesh | null; orbit: Line; orient: Matrix4; ground: ExoGround | null; air: AtmosphereSpec | null; albedo: number; exposure: { value: number } }

/** texels per cube face of a baked height field (EXO_BAKE_FRAG) */
const BAKE_SIZE = 512;
/** planets whose height field stays baked at once (the least recently used one is released) */
const BAKE_KEEP = 2;
/** baked once the planet's radius on screen exceeds this many pixels (smaller disks are cheap anyway) */
const BAKE_MIN_PX = 24;

const BAKE_VERT = /* glsl */ `void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** A planet's height field baked into a cube map, one face per frame. */
interface Bake { rt: WebGLCubeRenderTarget; mat: ShaderMaterial; faces: number; used: number }

const G = 6.674e-11;

export interface ExoView {
  planet: ExoPlanet; rel: Vector3; dist: number; pixelRadius: number; radiance: number;
  /** how many times its size it is drawn (the big look, as BodiesLayer's: 1, as it is) */
  scale: number;
  /** drawn larger than it is, the most exposure it is shown with (App.updateExposure; Infinity: none of its own) */
  own: number;
}

/**
 * Draws the planets of the planetary systems near the explorer: a procedurally textured sphere once
 * a planet spans a pixel, a star-lit point before that, rings for some giants, and faint orbits.
 */
export class ExoPlanetLayer {
  readonly group = new Group();
  views: ExoView[] = [];
  /** the big look on (far planets drawn at a least size, as BodiesLayer.bigLook: the app sets both from Real size) */
  bigLook = true;
  /** render pixels to a CSS pixel (set by the app each frame) */
  pixelRatio = 1;
  showOrbits = true;
  private draws = new Map<ExoPlanet, PlanetDraw>();
  private sphere = new SphereGeometry(1, 128, 64);
  private ringGeo = new RingGeometry(1.15, 3.0, 256, 1);
  private sprites: Points;
  private sp = { pos: new Float32Array(64 * 3), irr: new Float32Array(64), col: new Float32Array(64 * 3) };
  /** the renderer, for baking height fields in the headset (set by the app) */
  gl: WebGLRenderer | null = null;
  private bakes = new Map<ExoPlanet, Bake>();
  private bakeScene = new Scene();
  private bakeQuad = new Mesh(new PlaneGeometry(2, 2));
  private bakeCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private frameNo = 0;

  constructor(psf: Record<string, { value: number }>, private exposure: { value: number }) {
    this.group.name = 'exoplanets';
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.sp.pos, 3).setUsage(DynamicDrawUsage));
    g.setAttribute('aIrr', new BufferAttribute(this.sp.irr, 1).setUsage(DynamicDrawUsage));
    g.setAttribute('aColor', new BufferAttribute(this.sp.col, 3).setUsage(DynamicDrawUsage));
    this.sprites = new Points(g, new ShaderMaterial({
      name: 'exoplanet-sprites', vertexShader: SPRITE_VERT, fragmentShader: SPRITE_FRAG, uniforms: { ...psf, uHalo: { value: 0.3 } },
      transparent: true, depthWrite: false, blending: AdditiveBlending,
    }));
    this.sprites.frustumCulled = false;
    this.sprites.renderOrder = 10;
    this.group.add(this.sprites);
  }

  private draw(p: ExoPlanet): PlanetDraw {
    let d = this.draws.get(p);
    if (d) return d;
    const spec: LookSpec = { key: p.key, name: p.name, type: p.spec.type, teqK: p.spec.teqK, seed: p.spec.seed, radius: p.radius, rings: p.spec.rings };
    const look = generatedLook(spec), pal = look.pal, albedo = look.albedo;
    // (its own exposure: the surfaces', or, drawn larger than it is, no more than its own: expose)
    const exposure = { value: this.exposure.value };
    const u = lookUniforms(spec, look, exposure);
    u.uFill = { value: 0 };
    const mesh = new Mesh(this.sphere, new ShaderMaterial({ name: 'exoplanet', vertexShader: BODY_VERT, fragmentShader: EXO_FRAG, uniforms: u }));
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    mesh.name = p.name;
    this.group.add(mesh);
    let ring: Mesh | null = null;
    if (p.spec.rings) {
      ring = new Mesh(this.ringGeo, ringMaterial(spec, look, 'exoplanet-ring'));
      ring.matrixAutoUpdate = false;
      ring.frustumCulled = false;
      ring.renderOrder = 3;
      this.group.add(ring);
    }
    const n = 160;
    const og = new BufferGeometry();
    og.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3));
    const orbit = new Line(og, new LineBasicMaterial({ color: 0x6f8fd0, transparent: true, opacity: 0.35, depthWrite: false }));
    orbit.frustumCulled = false;
    // (points relative to the star, filled once: the ellipse is fixed; the line is moved with the star)
    orbit.matrixAutoUpdate = false;
    orbit.userData.filled = false;
    orbit.renderOrder = 5;
    this.group.add(orbit);
    const type = look.typeId;
    const ground = ROCKY_TYPES.has(type)
      ? new ExoGround(p, type, look.seed, Number(pal.uSeaLevel ?? 0), Number(pal.uCraters ?? 0), Number(pal.uHMid), Number(pal.uHSpan)) : null;
    // temperate and ocean worlds get an Earth-like atmosphere (pressure varies from planet to planet)
    let air: AtmosphereSpec | null = null;
    if (type === 3 || type === 4) {
      const ra = rng(hashKey(p.key + '/air'));
      const g = (G * p.spec.massKg) / (p.radius * p.radius);
      air = earthLikeAtmosphere(0.6 + 1.2 * ra(), Math.min(400, Math.max(180, p.spec.teqK)), Math.max(2, g));
      // the shell draws the limb glow: keep only a little of the surface shader's own haze
      u.uAtmo.value = Number(u.uAtmo.value) * 0.3;
    }
    d = { mesh, ring, orbit, orient: new Matrix4(), ground, air, albedo, exposure };
    this.draws.set(p, d);
    return d;
  }

  private dummy: PlanetDraw | null = null;
  /** A hidden planet (with rings) whose materials the app compiles ahead of first use. */
  warmupObjects(): Mesh[] {
    if (!this.dummy) {
      const host = new CatalogStar('warmup', new Vector3(1e6, 0, 0), 5, 5800, 'G2V', ['warmup'], null);
      const sys = new SystemClass(host, [{
        name: 'warmup b', real: false, est: [], aM: 1.5e11, e: 0, inc: 0, node: 0, omega: 0, M0: 0, periodS: 3e7, radiusM: 7e7,
        massKg: 1e27, teqK: 120, type: 'giant', albedo: 0.5, rings: true, seed: 1, rotS: 4e4,
      }], false, new Vector3(0, 0, 1));
      this.dummy = this.draw(sys.planets[0] as ExoPlanetClass);
      this.draws.delete(sys.planets[0]);
      for (const o of [this.dummy.mesh, this.dummy.ring, this.dummy.orbit]) if (o) o.visible = false;
    }
    return [this.dummy.mesh, ...(this.dummy.ring ? [this.dummy.ring] : [])];
  }

  /** Atmospheres of the resolved planets that have one, placed for this frame. */
  atmospheres(): ExoAtmosphere[] {
    const out: ExoAtmosphere[] = [];
    for (const v of this.views) {
      const d = this.draws.get(v.planet);
      // (drawn larger than it is, far off, its air is a hair's breadth: none, as BodiesLayer's)
      if (!d?.air || !d.mesh.visible || v.pixelRadius < 2.5 || v.scale > 1) continue;
      const u = (d.mesh.material as ShaderMaterial).uniforms;
      out.push({ key: v.planet, name: v.planet.name, radius: v.planet.radius, spec: d.air, rel: v.rel, orient: d.orient,
        sunDir: u.uSunDir.value as Vector3, sunIrr: u.uSunIrr.value as number, sunColor: u.uSunColor.value as Vector3 });
    }
    return out;
  }

  /** The nearest generated rocky planet that could have landing terrain, if one is close. */
  terrainCandidate(): TerrainCandidate | null {
    let best: ExoView | null = null;
    for (const v of this.views) {
      const d = this.draws.get(v.planet);
      if (!d?.ground || !d.mesh.visible) continue;
      const alt = v.dist - v.planet.radius;
      if (alt < TerrainPatch.threshold(v.planet) * 1.2 && (!best || alt < best.dist - best.planet.radius)) best = v;
    }
    if (!best) return null;
    const d = this.draws.get(best.planet)!;
    const material = d.mesh.material as ShaderMaterial;
    d.ground!.lite = LITE.uLite.value > 0.5;
    const sunBF = (material.uniforms.uSunDir.value as Vector3).clone().applyMatrix3(new Matrix3().setFromMatrix4(d.orient).transpose());
    return { ground: d.ground!, material, upos: best.planet.upos, rel: best.rel.clone(), orient: d.orient, lonLeft: -180, sunBF, alt: best.dist - best.planet.radius };
  }

  /** Release drawables of planets no longer in `systems`. */
  private prune(active: Set<ExoPlanet>): void {
    for (const [p, d] of this.draws) {
      if (active.has(p)) continue;
      for (const o of [d.mesh, d.ring, d.orbit]) {
        if (!o) continue;
        this.group.remove(o);
        (o.material as ShaderMaterial).dispose();
        if (o === d.orbit) o.geometry.dispose();
      }
      this.draws.delete(p);
      this.unbake(p);
    }
  }

  private unbake(p: ExoPlanet): void {
    const b = this.bakes.get(p);
    if (!b) return;
    b.rt.dispose();
    b.mat.dispose();
    this.bakes.delete(p);
    const d = this.draws.get(p);
    if (d) { const u = (d.mesh.material as ShaderMaterial).uniforms; u.uBaked.value = 0; u.uTerrCube.value = null; }
  }

  /**
   * Headset only: bake the height field of the rocky planet largest on screen (one cube face per
   * frame; used once all six are done), so its sphere samples a texture instead of the noise.
   * The desktop's height field has finer octaves and is always evaluated per pixel.
   */
  private updateBakes(): void {
    this.frameNo++;
    const lite = LITE.uLite.value > 0.5;
    for (const [p, b] of this.bakes) {
      const d = this.draws.get(p);
      if (d) (d.mesh.material as ShaderMaterial).uniforms.uBaked.value = lite && b.faces >= 6 ? 1 : 0;
    }
    const gl = this.gl;
    if (!lite || !gl) return;
    let best: ExoView | null = null;
    for (const v of this.views) {
      const d = this.draws.get(v.planet);
      if (!d?.ground || !d.mesh.visible || v.pixelRadius < BAKE_MIN_PX) continue;
      if (!best || v.pixelRadius > best.pixelRadius) best = v;
    }
    if (!best) return;
    const p = best.planet;
    const d = this.draws.get(p)!;
    let b = this.bakes.get(p);
    if (!b) {
      while (this.bakes.size >= BAKE_KEEP) {
        let old: ExoPlanet | null = null, t = Infinity;
        for (const [q, x] of this.bakes) if (x.used < t) { t = x.used; old = q; }
        this.unbake(old!);
      }
      const rt = new WebGLCubeRenderTarget(BAKE_SIZE, {
        // (allocated with mipmap levels; they are built once, after the last face)
        type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, depthBuffer: false,
      });
      const mu = (d.mesh.material as ShaderMaterial).uniforms;
      const mat = new ShaderMaterial({
        name: 'exoplanet-bake', vertexShader: BAKE_VERT, fragmentShader: EXO_BAKE_FRAG,
        uniforms: { ...mu, uLite: { value: 1 }, uTerrCube: { value: null }, uFace: { value: 0 }, uSize: { value: BAKE_SIZE } },
        depthTest: false, depthWrite: false,
      });
      b = { rt, mat, faces: 0, used: 0 };
      this.bakes.set(p, b);
    }
    b.used = this.frameNo;
    if (b.faces >= 6) return;
    const face = b.faces++;
    b.mat.uniforms.uFace.value = face;
    b.rt.texture.generateMipmaps = face === 5;   // (three builds the mipmaps after the last face)
    this.bakeQuad.material = b.mat;
    if (this.bakeQuad.parent !== this.bakeScene) this.bakeScene.add(this.bakeQuad);
    const prevTarget = gl.getRenderTarget(), prevFace = gl.getActiveCubeFace(), prevMip = gl.getActiveMipmapLevel();
    const xrWas = gl.xr.enabled;
    gl.xr.enabled = false;
    gl.setRenderTarget(b.rt, face);
    gl.render(this.bakeScene, this.bakeCam);
    gl.xr.enabled = xrWas;
    gl.setRenderTarget(prevTarget, prevFace, prevMip);
    if (face === 5) {
      const u = (d.mesh.material as ShaderMaterial).uniforms;
      u.uTerrCube.value = b.rt.texture;
      u.uBaked.value = 1;
    }
  }

  /**
   * Each planet's exposure this frame, once the app has the surfaces' (`x`) and each view's `own`: the surfaces', and no more than
   * its own while it is drawn larger than it is (as BodiesLayer.expose).
   */
  expose(x: number): void {
    for (const v of this.views) {
      const d = this.draws.get(v.planet);
      if (d) d.exposure.value = v.scale > 1 ? Math.min(x, v.own) : x;
    }
  }

  /**
   * How many times its size a planet is drawn (the big look, as BodiesLayer.bigScale): at least BIG_PX in radius for a
   * Jupiter, as the quarter power of its radius for smaller ones, reaching at most BIG_ROOM of the way to its star
   * (`toStar`, m); from within a planet's Hill sphere (`home`) the others only as the eye leaves it. 1: as it is.
   */
  private bigScale(p: ExoPlanet, pixelRadius: number, toStar: number, home: { planet: ExoPlanet; out: number } | null): number {
    if (!this.bigLook || p.radius < BIG_LEAST_RADIUS) return 1;
    let least = BIG_PX * Math.pow(p.radius / JUPITER_RADIUS, 0.25) * this.pixelRatio;
    if (home && home.planet !== p) least *= home.out;
    if (pixelRadius >= least) return 1;
    return Math.max(1, Math.min(least / Math.max(pixelRadius, 1e-12), (BIG_ROOM * toStar) / p.radius));
  }

  update(cam: UPos, pixelAngle: number, systems: PlanetarySystem[], jd: number, time: number): void {
    this.views = [];
    const active = new Set<ExoPlanet>();
    let ns = 0;
    const rel = new Vector3(), starRel = new Vector3(), toStar = new Vector3(), tmp = new Vector3();
    // (the planet whose Hill sphere the eye is in, if any: its neighbours are drawn as they are until the eye leaves it)
    let home: { planet: ExoPlanet; out: number } | null = null;
    if (this.bigLook) {
      seek: for (const sys of systems) for (const p of sys.planets) {
        const d = p.upos.sub(cam, rel).length();
        if (d < p.hill) { home = { planet: p, out: smoothstep(0.3, 1, d / p.hill) }; break seek; }
      }
    }
    for (const sys of systems) {
      sys.update(jd);
      const host = sys.host;
      // (a black hole's system for god mode has no planets of its own to draw: its hole and companion are drawn as such)
      if (!(host instanceof CatalogStar)) continue;
      host.upos.sub(cam, starRel);
      const sc = blackbodyRGB(host.teff);
      const sl = luminance(sc);
      // (live physics: a planet taken away is not drawn; with its star taken away, nothing lights them)
      const live = sys.live, dark = !!live?.gone(host);
      for (const p of sys.planets) {
        active.add(p);
        const d = this.draw(p);
        if (live?.gone(p) || sys.lifeGone.has(p)) {
          for (const o of [d.mesh, d.ring, d.orbit]) if (o) o.visible = false;
          continue;
        }
        p.upos.sub(cam, rel);
        const dist = rel.length();
        const pr = Math.asin(Math.min(1, p.radius / Math.max(dist, p.radius * 1.0001))) / pixelAngle;
        toStar.copy(starRel).sub(rel);
        const ds = toStar.length();
        const E = dark ? 0 : magToIrradiance(shownAbsMag(host) + 5 * Math.log10(ds / PC) - 5);
        // the eye adapts to the disk as it is drawn (like Solar System bodies: 1.5 x the mean albedo,
        // dark worlds kept darker than mid-grey)
        const radiance = (Math.min(1, 1.5 * Math.max(d.albedo, 0.15)) * E) / Math.PI;
        const k = this.bigScale(p, pr, ds, home);
        this.views.push({ planet: p, rel: rel.clone(), dist, pixelRadius: pr, radiance, scale: k, own: Infinity });
        const resolved = pr * k > 0.8;
        d.mesh.visible = resolved;
        if (resolved) {
          // spin: tidally locked planets keep one face to the star
          const turns = (jd * 86400) / p.spec.rotS;
          const spin = (turns - Math.floor(turns)) * Math.PI * 2;
          const q = new Quaternion().setFromAxisAngle(sys.n, spin);
          const basis = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), sys.n);
          q.multiply(basis);
          d.mesh.matrix.compose(rel, q, new Vector3(p.radius * k, p.radius * k, p.radius * k));
          d.orient.makeRotationFromQuaternion(q);
          d.mesh.matrixWorldNeedsUpdate = true;
          const u = (d.mesh.material as ShaderMaterial).uniforms;
          (u.uSunDir.value as Vector3).copy(toStar).divideScalar(ds);
          (u.uSunColor.value as Vector3).set(sc[0] / sl, sc[1] / sl, sc[2] / sl);
          u.uSunIrr.value = E;
          u.uTime.value = time;
          u.uCamAlt.value = dist - p.radius;
          // (drawn larger than it is, far off: its night side dimly lit, as BodiesLayer's BIG_FILL)
          u.uFill.value = BIG_FILL * bigShare(k);
          (u.uBodyToWorld.value as Matrix3).setFromMatrix4(d.mesh.matrix.clone().makeRotationFromQuaternion(q));
        } else if (ns < 64) {
          // reflected light as a point: albedo * E * (R / d)^2 * phase
          const phase = 0.5 * (1 + tmp.copy(rel).negate().normalize().dot(toStar.clone().normalize()));
          this.sp.pos.set([rel.x, rel.y, rel.z], ns * 3);
          this.sp.irr[ns] = p.spec.albedo * E * (p.radius / dist) ** 2 * phase;
          this.sp.col.set([sc[0] / sl, sc[1] / sl, sc[2] / sl], ns * 3);
          ns++;
        }
        if (d.ring) {
          d.ring.visible = resolved;
          if (resolved) {
            const qr = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), sys.n);
            d.ring.matrix.compose(rel, qr, new Vector3(p.radius * k, p.radius * k, p.radius * k));
            d.ring.matrixWorldNeedsUpdate = true;
            const qi = qr.clone().invert();
            lightRing(d.ring, (E / Math.PI) * d.exposure.value, tmp.copy(toStar).divideScalar(ds).applyQuaternion(qi), rel.clone().negate().divideScalar(p.radius * k).applyQuaternion(qi));
          }
        }
        // orbit line relative to the camera: on its rail, or in live physics the orbit it is on now
        d.orbit.visible = this.showOrbits;
        if (this.showOrbits && live) {
          const a = d.orbit.geometry.attributes.position as BufferAttribute;
          d.orbit.visible = live.orbit(p, a.array as Float32Array, a.count);
          a.needsUpdate = true;
          // (the rail is drawn again once live physics is over)
          d.orbit.userData.filled = false;
          d.orbit.matrix.makeTranslation(starRel.x, starRel.y, starRel.z);
          d.orbit.matrixWorldNeedsUpdate = true;
        } else if (this.showOrbits) {
          // (drawn again as its star's life watched widens it: PlanetarySystem.lifeSpread)
          if (!d.orbit.userData.filled || d.orbit.userData.spread !== sys.lifeSpread) {
            d.orbit.userData.spread = sys.lifeSpread;
            const a = d.orbit.geometry.attributes.position as BufferAttribute;
            const per = p.spec.periodS / 86400;
            for (let i = 0; i < a.count; i++) {
              sys.position(p.spec, jd + (per * i) / (a.count - 1), tmp);
              a.setXYZ(i, tmp.x, tmp.y, tmp.z);
            }
            a.needsUpdate = true;
            d.orbit.userData.filled = true;
          }
          d.orbit.matrix.makeTranslation(starRel.x, starRel.y, starRel.z);
          d.orbit.matrixWorldNeedsUpdate = true;
        }
      }
    }
    this.sprites.geometry.setDrawRange(0, ns);
    for (const k of ['position', 'aIrr', 'aColor']) this.sprites.geometry.attributes[k].needsUpdate = true;
    this.prune(active);
    this.updateBakes();
  }
}
