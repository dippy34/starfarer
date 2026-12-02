import { Vector3 } from 'three';
import { solveKeplerElliptic } from '../astro/kepler';
import { AU, DAY, J2000_JD, PC, SUN_ABS_MAG, SUN_RADIUS, SUN_TEFF } from '../core/units';
import { UPos } from '../core/upos';
import type { SpaceObject } from './Body';
import type { BlackHole } from './BlackHoles';
import type { CatalogStar } from './Stars';
import { bolometricCorrection } from './StarRadii';

/**
 * Planetary systems around other stars: the confirmed exoplanets (NASA Exoplanet Archive, see
 * pipeline/build_exoplanets.py) and, for every other star, a system generated from the star's own
 * seed with planet occurrence rates in the spirit of the Kepler/radial-velocity statistics:
 * small planets are common (most Sun-like and M dwarf stars have several within ~1 AU), giants
 * rarer and mostly beyond the snow line, hot Jupiters about 1 %. A star always gets the same planets.
 */
const G = 6.674e-11;
const MSUN = 1.98892e30;
const MEARTH = 5.9722e24;
export const REARTH = 6.371e6;

export type PlanetType = 'lava' | 'hot' | 'desert' | 'terran' | 'ocean' | 'ice' | 'subneptune' | 'icegiant' | 'giant' | 'hotgiant';

export interface PlanetSpec {
  name: string;
  /** confirmed exoplanet (true) or generated */
  real: boolean;
  /** fields estimated rather than measured (real planets) */
  est: string[];
  aM: number;
  e: number;
  /** orbit orientation relative to the system frame (rad) */
  inc: number;
  node: number;
  omega: number;
  /** mean anomaly at J2000 (rad) */
  M0: number;
  periodS: number;
  radiusM: number;
  massKg: number;
  teqK: number;
  type: PlanetType;
  albedo: number;
  rings: boolean;
  seed: number;
  /** rotation period (s); equal to the orbital period when tidally locked */
  rotS: number;
  method?: string;
  year?: number;
}

/** small deterministic RNG */
export function rng(seed: number): () => number {
  let a = (seed * 4294967296) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashKey(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

/** Equilibrium temperature (K) of a planet at `aM` from a star of luminosity `lumSun`, Bond albedo `A`. */
export function eqTemp(lumSun: number, aM: number, A = 0.3): number {
  return 278.6 * lumSun ** 0.25 * (1 - A) ** 0.25 / Math.sqrt(aM / AU);
}

/** Surface type from size and temperature. */
export function classify(radiusEarth: number, teq: number, r: () => number): PlanetType {
  if (radiusEarth > 8) return teq > 1000 ? 'hotgiant' : 'giant';
  if (radiusEarth > 3.6) return 'icegiant';
  if (radiusEarth > 1.75) return 'subneptune';
  if (teq > 900) return 'lava';
  if (teq > 380) return 'hot';
  // with an Earth-like greenhouse (+33 K) the surface is temperate for Teq ~225-285 K (Earth: 255 K)
  if (teq > 285) return r() < 0.55 ? 'desert' : 'ocean';
  if (teq > 225) { const u = r(); return u < 0.4 ? 'ocean' : u < 0.85 ? 'terran' : 'desert'; }
  if (teq > 190) { const u = r(); return u < 0.3 ? 'terran' : u < 0.6 ? 'desert' : 'ice'; }
  return 'ice';
}

export const ALBEDO: Record<PlanetType, number> = {
  lava: 0.1, hot: 0.12, desert: 0.3, terran: 0.3, ocean: 0.3, ice: 0.65, subneptune: 0.4, icegiant: 0.45, giant: 0.5, hotgiant: 0.08,
};

/** Rough mass from radius (Chen & Kipping 2017 mean relation), Earth units. */
export function massFromRadius(r: number): number {
  if (r < 1.23) return r ** (1 / 0.279);
  if (r < 11) return (r / (1.008 * 2.04 ** (0.279 - 0.589))) ** (1 / 0.589);
  return 318 * (0.5 + Math.min(r / 11, 3));
}

/** Star properties the generator needs, from what a catalogue star carries. */
export function starProps(s: { absMag: number; teff: number; radius: number }): { lum: number; mass: number; kind: 'dwarf' | 'giant' | 'wd' } {
  const lum = 10 ** (-0.4 * (s.absMag - SUN_ABS_MAG)) * (s.teff > 9000 || s.teff < 3800 ? 1.6 : 1); // rough bolometric correction
  const R = s.radius / SUN_RADIUS;
  if (R < 0.05) return { lum, mass: 0.6, kind: 'wd' };
  if (R > 4) return { lum, mass: 1.3, kind: 'giant' };
  return { lum, mass: Math.min(20, Math.max(0.08, (s.teff / SUN_TEFF) ** 1.7)), kind: 'dwarf' };
}

/**
 * A star's mass (in Suns) estimated from its light and its spectral type, for a star with no measured mass and no planets to weigh
 * it by: a neutron star (a pulsar: no bigger than a city) 1.4, as most measured neutron stars weigh; a white dwarf 0.6, as most
 * weigh; a brown dwarf (class L, T or Y) 0.05, about fifty Jupiters, within the 13 to 80 they weigh; a cool giant (G, K or M of
 * luminosity class III, or more than four Suns across with no class given, and fainter than a thousand Suns) 1.5, the middle of
 * what such giants weigh (Arcturus 1.1, Pollux 1.9, Capella's 2.5); any other (the main sequence, a subgiant, a hot giant, a
 * supergiant, whose light changes little as it ages) by the mass–luminosity relation of the main sequence, L = 0.23 M^2.3 below
 * 0.43 Suns, M^4 to 2, 1.4 M^3.5 above (Duric 2004; Salaris & Cassisi 2005), at most 150 Suns, from its whole light
 * (src/universe/StarRadii.ts: bolometricCorrection). An estimate, said with its Mass: Sirius comes out at 2.3 Suns (measured
 * 2.06), Rigil Kentaurus 1.1 (1.08), Altair 1.8 (1.9), Proxima Centauri 0.09 (0.12), Vega 2.9 (2.1: seen pole on, a fast spinner
 * looks brighter than it is), Betelgeuse 20 (15 to 20); a supergiant's or a bright giant's is the least sure, too heavy by up to
 * twice (Canopus 13, Antares 27), for such a star is brighter than one of the main sequence of its mass.
 */
export function lightMass(s: { absMag: number; teff: number; radius: number; spect?: string }): number {
  const { kind } = starProps(s);
  // (its whole light: the visual magnitude brought to the bolometric by the correction the radii are worked out with, Torres 2010)
  const lum = 10 ** (-0.4 * (s.absMag + bolometricCorrection(s.teff) - SUN_ABS_MAG - bolometricCorrection(SUN_TEFF)));
  const spect = s.spect ?? '';
  if (s.radius < 1e5) return 1.4;
  if (kind === 'wd' || /^\s*(D[ABOQZC]?|wd)/.test(spect)) return 0.6;
  if (/^\s*[LTY]\s*\d/.test(spect)) return 0.05;
  // (the luminosity class follows the temperature class, which may be a range: "K1.5IIIFe-0.5", "G8/K0 III", "K0II-III", "B5/7 (III)",
  // "M1-M2Ia-Iab", "A1V"; none at all: "K0")
  const cls = spect.replace(/^\s*(W[NCO]|[A-Z])\s*[\d.]*(\s*[-/]\s*[A-Z]?\s*[\d.]+)*\s*\(?/, '');
  const giant = /^(III|II\s*[-/]\s*III)/.test(cls) || (!/^[IV]/.test(cls) && kind === 'giant' && lum < 1000);
  if (giant && s.teff < 6000) return 1.5;
  if (lum < 0.23 * 0.43 ** 2.3) return Math.max(0.08, (lum / 0.23) ** (1 / 2.3));
  if (lum < 16) return lum ** 0.25;
  return Math.min(150, (lum / 1.4) ** (1 / 3.5));
}

/** A deterministic system for a star without known planets. */
export function generatePlanets(star: { key: string; name: string; absMag: number; teff: number; radius: number }): PlanetSpec[] {
  const r = rng(hashKey(star.key + '/planets'));
  const { lum, mass, kind } = starProps(star);
  const T = star.teff;
  // mean number of (detectable-size) planets: compact multi-planet systems are common around
  // Sun-like and M dwarfs; hot, massive stars have fewer close-in small planets
  const mean = kind === 'wd' ? 0.3 : kind === 'giant' ? 1.6 : T > 10000 ? 1.4 : T > 7300 ? 2.6 : T < 3900 ? 3.2 : 4.4;
  if (r() < (kind === 'dwarf' ? 0.1 : 0.3)) return [];
  let n = 0;
  for (let p = Math.exp(-mean), u = r(), c = p; u > c && n < 10; ) { n++; p *= mean / n; c += p; }
  n = Math.max(1, Math.min(n, 8));
  const snow = 2.7 * Math.sqrt(lum) * AU;
  // innermost orbit: near the dust-sublimation radius (scales with the star's luminosity), and
  // outside an evolved star's envelope
  let a = Math.max(star.radius * (kind === 'giant' ? 8 : 3), (0.02 + 0.07 * r()) * lum ** 0.35 * AU);
  const giantRate = T < 3900 ? 0.08 : T > 7300 ? 0.25 : 0.2;
  const specs: { a: number; rad: number }[] = [];
  for (let i = 0; i < n; i++) {
    let rad: number;
    const beyond = a > snow;
    const u = r();
    if (!beyond && i === 0 && r() < (T > 5000 && T < 6500 ? 0.012 : 0.004)) rad = 11 + 7 * r(); // hot Jupiter
    else if (beyond && u < giantRate) rad = 9 + 4 * r();
    else if (beyond && u < giantRate + 0.25) rad = 3.6 + 2.5 * r();
    else rad = r() < 0.55 ? 0.5 + 1.2 * r() : 1.75 + 2 * r();
    specs.push({ a, rad });
    a *= 1.35 + 0.85 * r();
    if (a > 60 * AU * Math.sqrt(Math.max(mass, 0.2))) break;
  }
  // cold giants beyond the snow line (about one Sun-like star in five has one, fewer M dwarfs)
  const coldRate = kind === 'wd' ? 0.05 : T < 3900 ? 0.07 : T > 7300 ? 0.35 : 0.22;
  if (r() < coldRate) {
    let ag = Math.max(a, snow * (1 + 2.5 * r()));
    const count = 1 + (r() < 0.4 ? 1 : 0) + (r() < 0.25 ? 1 : 0);
    for (let k = 0; k < count && specs.length < 10; k++) {
      specs.push({ a: ag, rad: r() < 0.7 ? 9 + 4 * r() : 3.6 + 2.5 * r() });
      ag *= 1.6 + 1.4 * r();
    }
  }
  const out: PlanetSpec[] = [];
  const letters = 'bcdefghijk';
  specs.forEach(({ a: aM, rad }, i) => {
    const typeR = rng(hashKey(`${star.key}/${i}`));
    const teq = eqTemp(lum, aM, 0.3);
    const type = classify(rad, teq, typeR);
    const M = massFromRadius(rad);
    const P = 2 * Math.PI * Math.sqrt(aM ** 3 / (G * mass * MSUN));
    const e = Math.min(0.6, Math.abs((rad > 8 ? 0.15 : 0.04) * Math.sqrt(-2 * Math.log(Math.max(r(), 1e-9))) * Math.cos(2 * Math.PI * r())));
    const locked = aM < 0.12 * AU * Math.cbrt(mass);
    out.push({
      name: `${star.name} ${letters[i]}`, real: false, est: [],
      aM, e, inc: ((r() - 0.5) * 4 * Math.PI) / 180, node: r() * 2 * Math.PI, omega: r() * 2 * Math.PI, M0: r() * 2 * Math.PI,
      periodS: P, radiusM: rad * REARTH, massKg: M * MEARTH, teqK: teq, type, albedo: ALBEDO[type],
      rings: (type === 'giant' || type === 'icegiant') && r() < 0.35, seed: r() * 1000,
      rotS: locked ? P : (8 + 40 * r()) * 3600,
    });
  });
  return out;
}

/** One planet as a selectable, flyable object. */
export class ExoPlanet implements SpaceObject {
  readonly kind = 'planet';
  readonly key: string;
  readonly upos = new UPos();
  /** its radius (m): the spec's, unless live physics has given it another (src/universe/PlanetarySim.ts) */
  radius: number;
  /** position relative to the host star (m), updated with the system */
  readonly rel = new Vector3();

  constructor(readonly spec: PlanetSpec, readonly system: PlanetarySystem, index: number) {
    this.key = `exo:${system.host.key}:${index}`;
    this.radius = spec.radiusM;
  }

  get name(): string { return this.spec.name; }
  get parentObject(): SpaceObject { return this.system.host; }

  /** Hill-sphere radius (m), at least 20 planet radii: inside it the camera rides along with the planet */
  get hill(): number {
    // (a planet is of a star's system: a black hole's has none)
    const M = starProps(this.system.host as CatalogStar).mass * MSUN;
    return Math.max(this.spec.aM * Math.cbrt(this.spec.massKg / (3 * M)), this.radius * 20);
  }

  info(): [string, string][] {
    const s = this.spec;
    const re = s.radiusM / REARTH, me = s.massKg / MEARTH;
    const typeName: Record<PlanetType, string> = {
      lava: 'lava world', hot: 'hot rocky planet', desert: 'desert world', terran: 'temperate rocky planet', ocean: 'ocean world',
      ice: 'frozen world', subneptune: 'sub-Neptune', icegiant: 'ice giant', giant: 'gas giant', hotgiant: 'hot Jupiter',
    };
    const est = (f: string) => (s.est.includes(f) ? ' (estimated)' : '');
    const rows: [string, string][] = [
      ['Type', s.real ? `Exoplanet: ${typeName[s.type]}${s.year ? `, found ${s.year} (${s.method})` : ''}` : `Generated planet: ${typeName[s.type]}`],
      ['Star', this.system.host.name],
      ['Radius', `${re.toFixed(re < 3 ? 2 : 1)} Earth radii${est('radius')}`],
      // (a least mass, from the star's wobble alone, is said to be one: the archive's "Msini")
      ['Mass', `${s.est.includes('massMin') ? 'at least ' : ''}${me > 100 ? `${(me / 317.8).toFixed(2)} Jupiter masses` : `${me.toFixed(me < 3 ? 2 : 1)} Earth masses`}${est('mass')}`],
      ['Orbit', `${(s.aM / AU).toPrecision(3)} AU${est('a')}, ${s.periodS / DAY < 400 ? `${(s.periodS / DAY).toFixed(s.periodS / DAY < 10 ? 2 : 1)} days` : `${(s.periodS / DAY / 365.25).toFixed(1)} years`}`],
      ['Eccentricity', `${s.e.toFixed(2)}${est('e')}`],
      ['Temperature', `~${Math.round(s.teqK)} K (equilibrium)`],
    ];
    if (s.rotS === s.periodS) rows.push(['Rotation', 'tidally locked (one side always faces the star)']);
    if (!s.real) rows.push(['Origin', 'procedural: generated from the star, not observed']);
    return rows;
  }
}

/**
 * What a host star's mass is known from: the archive's measurement (`measured`); Kepler's third
 * law from a planet whose orbit's size and period the archive both measured (`orbits`, where it
 * gives no mass for the star); the app's own estimate from the star's light and colour, which a
 * generated system's periods were made with (`generated`); or nothing (`unknown`: its planets
 * cannot be simulated). `disagree`: the archive gives a mass (kg, as `measured` or `orbits` would),
 * but a planet whose orbit it measured says the star weighs more than a quarter more or a fifth
 * less: live physics from such numbers would fling that planet off the orbit drawn, so its planets
 * are not simulated either.
 */
export type StarMassSource = 'measured' | 'orbits' | 'reweighed' | 'generated' | 'light' | 'pair' | 'unknown' | 'disagree';

/** A host star's mass (kg; 0 when unknown) and what it is known from. */
/**
 * A star that goes round the centre of a system on the orbit it is drawn on, simulated with it under live physics: a black hole's
 * companion (src/universe/BlackHoles.ts). `state`: where it is from the centre (m) and how it moves (m/s) at a Julian date.
 */
export interface Companion {
  readonly star: CatalogStar;
  readonly massKg: number;
  /** how its mass is known, for its card (measured unless said: 'pair', a double star's, from the pair's orbit: src/universe/Binaries.ts) */
  readonly known?: StarMassSource;
  /**
   * drawn on its orbit about the host while the system is in use (`update`; `rest` puts it back): a double star's partner, whose
   * catalogue place comes from another parallax than its star's, thousands of AU off along the line of sight. (A black hole's
   * companion is drawn on its orbit by the hole.)
   */
  readonly onOrbit?: boolean;
  state(jd: number, pos: Vector3, vel: Vector3): void;
}

/** `archiveKg`: for a star weighed by its planets' orbits ('reweighed'), the archive's mass, which disagrees with them */
export interface HostMass { readonly kg: number; readonly from: StarMassSource; readonly archiveKg?: number }

/**
 * While live physics runs a planetary system (src/universe/PlanetarySim.ts): where the simulation
 * has its star and planets, in place of the Kepler rails, and which of them are gone.
 */
export interface LiveDraw {
  /** put the host star and each planet where the simulation has them (their `upos`, `rel` and `radius`) */
  place(): void;
  /** taken away, or become one with another */
  gone(o: SpaceObject): boolean;
  /**
   * The orbit a planet is on now, as `count` points (x, y, z: metres from its star) into `out`;
   * false where it goes round nothing or is on an open path (no line is drawn then).
   */
  orbit(p: ExoPlanet, out: Float32Array, count: number): boolean;
}

/** A star's planets; positions follow Kepler orbits in the system's own plane. */
export class PlanetarySystem {
  readonly planets: ExoPlanet[];
  /** orbital plane basis (world): e1, e2 in the plane, n the normal */
  readonly e1 = new Vector3();
  readonly e2 = new Vector3();
  readonly n = new Vector3();
  /** the host star's mass, and what it is known from */
  readonly hostMass: HostMass;
  /** set while live physics runs this system: its star and planets are where the simulation has them */
  live: LiveDraw | null = null;
  /**
   * While its star's life is watched (src/app/LifeShow.ts): its planets `lifeSpread` times as far out (slow mass loss,
   * as SolarSystem.spread), and those swallowed not there.
   */
  lifeSpread = 1;
  readonly lifeGone = new Set<ExoPlanet>();

  /**
   * `host`: a star, or a black hole (a system for god mode round it: src/app/Systems.ts holeSystem); `companions`: stars that go round
   * it on fixed orbits as drawn (a black hole's companion), simulated with it under live physics.
   */
  constructor(readonly host: CatalogStar | BlackHole, specs: PlanetSpec[], readonly real: boolean, normal: Vector3, hostMass?: HostMass, readonly companions: readonly Companion[] = []) {
    this.n.copy(normal).normalize();
    const ref = Math.abs(this.n.z) < 0.9 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
    this.e1.crossVectors(this.n, ref).normalize();
    this.e2.crossVectors(this.n, this.e1);
    this.planets = specs.map((s, i) => new ExoPlanet(s, this, i));
    // (a generated system's periods were made with the generator's mass for its star: src/universe/Planets.ts generatePlanets)
    // (a black hole's is always given: Systems.holeSystem)
    this.hostMass = hostMass ?? (real ? { kg: 0, from: 'unknown' } : { kg: starProps(host as CatalogStar).mass * MSUN, from: 'generated' });
  }

  /** Planet position relative to the star (m) at Julian date `jd` (widened while its star's life is watched: `lifeSpread`). */
  position(s: PlanetSpec, jd: number, out: Vector3): Vector3 {
    this.state(s, jd, out);
    return this.lifeSpread === 1 ? out : out.multiplyScalar(this.lifeSpread);
  }

  /**
   * Planet position (m) and, if `vel` is given, velocity (m/s) relative to the star at Julian date
   * `jd`, on its rail: the Kepler orbit of its period. The velocity is that orbit's own, the time
   * derivative of the position (dE/dt = n / (1 − e cos E)).
   */
  state(s: PlanetSpec, jd: number, out: Vector3, vel?: Vector3): Vector3 {
    const n = (2 * Math.PI) / s.periodS;
    const E = solveKeplerElliptic(s.M0 + n * (jd - J2000_JD) * DAY, s.e);
    const cE = Math.cos(E), sE = Math.sin(E), b = Math.sqrt(1 - s.e * s.e);
    this.toPlane(s, s.aM * (cE - s.e), s.aM * b * sE, out);
    if (vel) {
      const dE = n / (1 - s.e * cE);
      this.toPlane(s, -s.aM * sE * dE, s.aM * b * cE * dE, vel);
    }
    return out;
  }

  /** perifocal (x, y) to the world, through the plane frame (argument of periapsis, node, small inclination about the node line) */
  private toPlane(s: PlanetSpec, x: number, y: number, out: Vector3): Vector3 {
    const cw = Math.cos(s.omega), sw = Math.sin(s.omega);
    const xp = x * cw - y * sw, yp = x * sw + y * cw;
    const cn = Math.cos(s.node), sn = Math.sin(s.node), ci = Math.cos(s.inc), si = Math.sin(s.inc);
    const px = xp * cn - yp * ci * sn, py = xp * sn + yp * ci * cn, pz = yp * si;
    return out.copy(this.e1).multiplyScalar(px).addScaledVector(this.e2, py).addScaledVector(this.n, pz);
  }

  update(jd: number): void {
    if (this.live) { this.live.place(); return; }
    for (const p of this.planets) {
      this.position(p.spec, jd, p.rel);
      p.upos.copy(this.host.upos).addVec(p.rel);
    }
    for (const c of this.companions) {
      // (not before its catalogue place is final: the app moves an explorer parked by a star along with that last correction,
      // App.getStar, and a partner put on its orbit beside the explorer took it the thousands of AU back to that place)
      if (!c.onOrbit || !c.star.exact) continue;
      c.state(jd, ON_ORBIT, ON_ORBIT_VEL);
      c.star.upos.copy(this.host.upos).addVec(ON_ORBIT);
    }
  }

  /** A double star's partner back at its catalogue place, once its system is no longer in use (see Companion.onOrbit). */
  rest(): void {
    for (const c of this.companions) if (c.onOrbit) c.star.upos.set(c.star.posPc.x * PC, c.star.posPc.y * PC, c.star.posPc.z * PC);
  }
}

const ON_ORBIT = new Vector3(), ON_ORBIT_VEL = new Vector3();

/** Light from the host at distance d (m): irradiance in engine units (Sun at 1 AU = π). */
export function hostIrradiance(absMag: number, dM: number): number {
  return Math.PI * 10 ** (-0.4 * (absMag - SUN_ABS_MAG)) * (AU / dM) ** 2;
}

export const PC_M = PC;
