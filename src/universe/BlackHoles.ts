import { Vector3 } from 'three';
import { PC, SUN_RADIUS } from '../core/units';
import { G as G_SIM } from '../sim/physics';
import { UPos } from '../core/upos';
import type { SpaceObject } from './Body';
import { absMagForRadius } from './StarRadii';
import { CatalogStar } from './Stars';

const G = 6.674e-11;
const MSUN = 1.98892e30;
const C = 299_792_458;
const DAY = 86_400;

interface CompanionData { spType: string; teff: number; massSun: number; radiusM: number; periodDays: number; sepM: number; incDeg: number }
export interface BlackHoleData {
  name: string; aliases: string[]; kind: 'stellar' | 'supermassive'; raDeg: number; decDeg: number; distPc: number;
  massSun: number; companion?: CompanionData; diskOuterM?: number; ref: string;
}

/** The Schwarzschild radius (m) of a hole of `massSun` Suns: 2GM/c², the event horizon of one that does not turn. */
export function schwarzschildOf(massSun: number): number {
  return (2 * G * massSun * MSUN) / (C * C);
}

/** The explorer may give a real hole a tenth of its measured mass up to ten times it (the card's Mass slider, a link's `h`). */
export const HOLE_FACTOR: readonly [number, number] = [0.1, 10];

/**
 * A real black hole (pipeline/build_blackholes.py: BlackCAT, SIMBAD, published masses).
 * `radius` is the Schwarzschild radius, so flight speed, picking and arrival scale with it.
 */
export class BlackHole implements SpaceObject {
  readonly kind = 'black hole';
  readonly key: string;
  readonly name: string;
  readonly upos: UPos;
  /** (set again only for a hole the explorer made, whose mass grows: `setMassSun`) */
  radius: number;
  readonly parentObject = null;
  massSun: number;
  readonly supermassive: boolean;
  /** unit normal of the accretion disk / binary orbit plane (world frame) */
  readonly diskNormal: Vector3;
  /** accretion disk outer radius (m); 0 = no disk (dormant). Set in radii of the horizon (600, a supermassive hole's illustrative disk) it follows a changed mass; set in metres by the data it does not. */
  diskOuter: number;
  /** accretion disk inner edge (m): the innermost stable circular orbit of a non-spinning hole, 3 rs */
  diskInner: number;
  /** peak disk temperature (K) */
  readonly diskTmax: number;
  /** accretion state shown */
  readonly diskState: 'outburst' | 'persistent' | 'quiescent' | 'illustrative' | 'none';
  /** relativistic jets: seen in visible light (M87), only in radio (microquasars), or none */
  readonly jet: 'optical' | 'radio' | null;
  /** look of the disk's gas: seed, spiral arms (tidal spiral shocks in binaries), streak scales */
  readonly diskLook: { seed: number; spiral: number; arms: number; streakFreq: number; angFreq: number; warp: number };
  readonly companion: CatalogStar | null = null;
  readonly data: BlackHoleData;
  private orbitE1 = new Vector3();
  private orbitE2 = new Vector3();
  private sepCompanion = 0; // companion distance from the BH (m)

  constructor(index: number, d: BlackHoleData) {
    this.data = d;
    this.key = `bh:${index}`;
    this.name = d.name;
    this.massSun = d.massSun;
    this.supermassive = d.kind === 'supermassive';
    this.radius = schwarzschildOf(d.massSun);
    const ra = (d.raDeg * Math.PI) / 180, dec = (d.decDeg * Math.PI) / 180;
    const dir = new Vector3(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec));
    const posPc = dir.clone().multiplyScalar(d.distPc);
    this.upos = UPos.from(posPc.x * PC, posPc.y * PC, posPc.z * PC);
    // Orbit / disk plane: inclined by i to the line of sight from the Sun (node unknown: fixed by name)
    const inc = ((d.companion?.incDeg ?? (this.supermassive ? (d.name.startsWith('M87') ? 17 : 30) : 60)) * Math.PI) / 180;
    const los = dir.clone();
    const ref = Math.abs(los.z) < 0.9 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
    const u = new Vector3().crossVectors(los, ref).normalize();
    const node = hash(d.name) * Math.PI * 2;
    u.applyAxisAngle(los, node);
    this.diskNormal = los.clone().multiplyScalar(Math.cos(inc)).addScaledVector(u, Math.sin(inc)).normalize();
    this.orbitE1.crossVectors(this.diskNormal, los).normalize();
    this.orbitE2.crossVectors(this.diskNormal, this.orbitE1).normalize();
    this.diskOuter = d.diskOuterM ?? (this.supermassive ? this.radius * 600 : 0);
    this.diskInner = this.radius * 3;
    // X-ray binaries in outburst: inner disk ~1 keV (~1e7 K). The supermassive holes accrete through
    // faint, hot flows that glow mainly in radio; their thin disk here is illustrative and cool.
    // Persistent sources accrete near their Eddington limit (inner disk ~1-2e7 K); the other
    // X-ray transients spend most of their time in quiescence with cool, faint disks. Each
    // quiescent disk gets its own temperature (about 6,000-12,000 K) from its mass and a seed.
    const persistent = d.name === 'Cygnus X-1' || d.name === 'GRS 1915+105';
    const h = (k: string) => hash(d.name + k);
    this.diskState = this.diskOuter === 0 ? 'none' : this.supermassive ? 'illustrative' : persistent ? 'persistent' : 'quiescent';
    this.diskTmax = this.supermassive ? (d.name.startsWith('M87') ? 5200 : 6200)
      : persistent ? (d.name === 'GRS 1915+105' ? 1.6e7 : 1.0e7)
      : 9000 * (8 / d.massSun) ** 0.25 * (0.7 + 0.6 * h('T'));
    this.jet = d.name.startsWith('M87') ? 'optical' : persistent ? 'radio' : null;
    const binary = !!d.companion && !this.supermassive;
    this.diskLook = {
      seed: h('s') * 100,
      // tidal two-armed spiral shocks in binary disks; looser, random structure around the giants
      spiral: binary ? 0.35 + 0.45 * h('sp') : 0.15 * h('sp'),
      arms: binary ? 2 : 1 + Math.floor(3 * h('a')),
      streakFreq: 6 + 10 * h('f'),
      angFreq: 1.4 + 2.6 * h('g'),
      warp: 0.2 + 0.8 * h('w'),
    };
    if (d.companion) {
      const c = d.companion;
      // V absolute magnitude consistent with the engine's radius estimate: R = Rsun (Tsun/T)^2 10^(-0.2 (M - Msun))
      const absMag = absMagForRadius(c.radiusM / SUN_RADIUS, c.teff);
      const name = `${d.name} companion`;
      this.companion = new CatalogStar(`${this.key}:c`, posPc.clone(), absMag, c.teff, c.spType, [name, ...d.aliases], null);
      this.companion.exact = true;
      // the BH and its companion orbit their barycentre; the BH is kept at the catalogue position. (The orbit's size from its
      // period by Kepler's third law, with the constant of gravity live physics has, so that it keeps the companion on this circle:
      // the data's own, worked out with 6.674e-11, set it going 0.009 % fast, a turn behind in eleven thousand, src/app/Systems.ts holeSystem)
      this.sepCompanion = Math.cbrt((G_SIM * (d.massSun + c.massSun) * MSUN * (c.periodDays * DAY) ** 2) / (4 * Math.PI ** 2));
    }
  }

  /**
   * A hole the explorer made (src/app/WhatIf.ts): of `massSun` Suns, dormant (no disk, no jets, no companion), drawn by the
   * layer that draws the catalogue's holes (its place is the simulation's: the app sets `upos` each frame).
   */
  static made(index: number, name: string, massSun: number): BlackHole {
    return new BlackHole(index, { name, aliases: [], kind: 'stellar', raDeg: 0, decDeg: 0, distPc: 1, massSun, ref: 'made by you' });
  }

  /**
   * What the explorer made of a real hole's mass: `factor` times the measured one (`setFactor`; 1 is the measured mass).
   * Everything that follows from the mass is worked out afresh from it: the event horizon, 2GM/c², and with it the inner
   * edge of the disk (3 radii) and a supermassive hole's illustrative disk (600 radii); a disk the data gives in metres stays.
   */
  get factor(): number {
    return this.massSun / this.data.massSun;
  }

  setFactor(factor: number): void {
    if (!(factor > 0) || !Number.isFinite(factor)) return;
    this.massSun = this.data.massSun * factor;
    this.radius = schwarzschildOf(this.massSun);
    this.diskInner = this.radius * 3;
    if (this.data.diskOuterM === undefined && this.supermassive) this.diskOuter = this.radius * 600;
  }

  /** A hole the explorer made has `massSun` Suns now and an event horizon of `radius` m (the app's own, from the body that has it in the simulation). */
  follow(massSun: number, radius: number): void {
    this.massSun = massSun;
    this.radius = radius;
    this.diskInner = radius * 3;
  }

  /** Place the companion on its circular orbit for Julian date `jd`. */
  update(jd: number): void {
    if (!this.companion) return;
    const off = new Vector3();
    if (this.companionState(jd, off, new Vector3())) this.companion.upos.copy(this.upos).addVec(off);
  }

  /**
   * Where the companion is from the hole (m), and how it moves (m/s), at Julian date `jd`: on the circular orbit it is drawn on
   * (`update`), at the period the data gives, whose size the data worked out from it by Kepler's third law (with both masses: so
   * live physics keeps it on that circle, src/app/Systems.ts holeSystem). False for a hole with none.
   */
  companionState(jd: number, pos: Vector3, vel: Vector3): boolean {
    const c = this.data.companion;
    if (!c || !this.companion) return false;
    const w = (2 * Math.PI) / (c.periodDays * DAY), a = this.sepCompanion;
    const phase = (jd - 2451545.0) * DAY * w + hash(this.name + 'p') * Math.PI * 2;
    const cp = Math.cos(phase), sp = Math.sin(phase);
    pos.copy(this.orbitE1).multiplyScalar(cp * a).addScaledVector(this.orbitE2, sp * a);
    vel.copy(this.orbitE1).multiplyScalar(-sp * a * w).addScaledVector(this.orbitE2, cp * a * w);
    return true;
  }

  /**
   * Direction (unit, from the hole) to arrive from when coming from `from`: the nearest
   * direction 30-45 degrees above or below the disk plane, so the disk is seen from above at a slant,
   * the shadow round in its middle and the far side lensed over it. (It was 6-14 degrees, the disk
   * nearly edge-on: its bright inner edge squeezed the shadow into a tilted oval, and the owner,
   * 28 Nov 2026, wants black holes round.)
   */
  approachDir(from: Vector3): Vector3 {
    const f = from.clone().normalize();
    const n = this.diskNormal;
    const s = f.dot(n);
    const side = s < 0 ? -1 : 1;
    const elev = Math.asin(Math.min(1, Math.abs(s)));
    const want = Math.min(Math.max(elev, (30 * Math.PI) / 180), (45 * Math.PI) / 180);
    let inPlane = f.clone().addScaledVector(n, -s);
    if (inPlane.lengthSq() < 1e-12) inPlane = this.orbitE1.clone();
    inPlane.normalize();
    return inPlane.multiplyScalar(Math.cos(want)).addScaledVector(n, side * Math.sin(want)).normalize();
  }

  info(): [string, string][] {
    const d = this.data;
    const rows: [string, string][] = [
      ['Type', this.supermassive ? 'Supermassive black hole' : d.companion ? 'Stellar black hole (binary)' : 'Stellar black hole'],
      ['Mass', this.massSun >= 1e5 ? `${(this.massSun / 1e6).toLocaleString(undefined, { maximumFractionDigits: 3 })} million Suns` : `${this.massSun.toFixed(1)} Suns`],
      ['Event horizon', `${(this.radius / 1e3).toLocaleString(undefined, { maximumSignificantDigits: 4 })} km radius`],
      ['Distance from Sun', d.distPc > 1e5 ? `${(d.distPc / 1e6).toFixed(1)} Mpc` : `${Math.round(d.distPc * 3.2616).toLocaleString()} light years`],
    ];
    if (d.companion) {
      rows.push(['Companion', `${d.companion.spType || 'star'}, ${d.companion.massSun.toFixed(2)} Suns`]);
      rows.push(['Orbital period', d.companion.periodDays < 100 ? `${d.companion.periodDays.toFixed(2)} days` : `${(d.companion.periodDays / 365.25).toFixed(2)} years`]);
    }
    rows.push(['Accretion disk', this.diskOuter === 0 ? 'none (dormant: the companion is too far to feed it)'
      : this.supermassive ? 'illustrative (the real flow is faint, hot gas seen mainly in radio)'
      : this.diskState === 'persistent'
        ? `bright, near its Eddington limit: inner edge ~${(this.diskTmax / 1e6).toFixed(0)} million K, ${((2 * this.diskOuter) / 1e9).toPrecision(2)} million km across`
        : `quiet (between outbursts): ~${Math.round(this.diskTmax / 100) * 100} K at its hottest, ${((2 * this.diskOuter) / 1e9).toPrecision(2)} million km across`]);
    if (this.jet) rows.push(['Jets', this.jet === 'optical' ? 'relativistic jets, visible light (synchrotron); the one whose gas comes towards the eye is the brighter (from Earth the other is too faint to see)'
      : 'relativistic radio jets (drawn faintly: invisible to the eye)']);
    // shown without SIMBAD's identifier prefixes and padding ("NAME Sgr A*" -> "Sgr A*", "M  87" -> "M 87")
    if (d.aliases.length) rows.push(['Also known as', d.aliases.map((a) => a.replace(/^NAME\s+/, '').replace(/\s+/g, ' ')).join(', ')]);
    rows.push(['Data', d.ref]);
    return rows;
  }
}

export async function loadBlackHoles(base: string): Promise<BlackHole[]> {
  const j = await fetch(`${base}/blackholes.json`).then((r) => r.json()) as { blackholes: BlackHoleData[] };
  return j.blackholes.map((d, i) => new BlackHole(i, d));
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 100000) / 100000;
}
