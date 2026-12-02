/**
 * Double stars whose two stars the app has by name, each pair on its measured orbit (public/data/stars/binaries.json, from the
 * Sixth Catalog of Orbits of Visual Binary Stars, ORB6: pipeline/build_binaries.py). A star of such a pair has its partner as a
 * companion in its system for live physics (src/app/Systems.ts sandbox): the partner goes round it on the published orbit, and
 * pulls on what is made there.
 *
 * The orbit is the one the catalogue gives: the partner's place about the star seen on the sky (Campbell's elements through the
 * Thiele-Innes constants), its separation in arcseconds made metres by the star's distance. Along the line of sight an orbit seen
 * from Earth alone cannot tell which way round it goes unless the stars' speeds towards us were measured (ORB6 marks the node
 * that is known to be the ascending one): where it is not known, the partner may be in front where it is drawn behind, the mirror
 * image of the true orbit through the sky's plane. Its shape, size, period and the pull are the same either way.
 */
import { Vector3 } from 'three';
import { AU } from '../core/units';

export interface BinaryOrbit {
  /** the two stars, by their first names in the app's list of named stars (public/data/stars/named.json) */
  readonly primary: string;
  readonly secondary: string;
  readonly wds: string;
  /** period (years), semi-major axis (arcseconds), inclination, ascending node, argument of periastron (degrees) */
  readonly P: number;
  readonly a: number;
  readonly i: number;
  readonly node: number;
  readonly omega: number;
  /** whether the node is known to be the ascending one (else it may be the other: see above) */
  readonly ascending: boolean;
  /** the time of periastron (Julian date), the eccentricity, ORB6's grade (1 definitive to 3 reliable), and the reference */
  readonly T: number;
  readonly e: number;
  readonly grade: number;
  readonly ref: string;
}

const DEG = Math.PI / 180;
const YEAR_DAYS = 365.25;

/** The pairs as the app has them: each star's pair by its first name (both stars of each). */
export async function loadBinaries(base: string): Promise<Map<string, BinaryOrbit>> {
  const res = await fetch(`${base}/stars/binaries.json`);
  if (!res.ok) throw new Error(`double stars: HTTP ${res.status}`);
  const js = (await res.json()) as { pairs: BinaryOrbit[] };
  return pairsByStar(js.pairs);
}

/** Each star of each pair by its name (a star in two pairs keeps the first: the better graded, as the pipeline sorts them). */
export function pairsByStar(pairs: readonly BinaryOrbit[]): Map<string, BinaryOrbit> {
  const out = new Map<string, BinaryOrbit>();
  for (const p of pairs) {
    if (!out.has(p.primary)) out.set(p.primary, p);
    if (!out.has(p.secondary)) out.set(p.secondary, p);
  }
  return out;
}

/** The partner's offset from its star on the sky at `jd`: north and east (arcseconds), and away from the Sun along the line of sight. */
export interface SkyOffset { north: number; east: number; away: number; dNorth: number; dEast: number; dAway: number }

/**
 * The secondary's place about the primary at `jd` (Julian date), and how fast it moves there (arcseconds a day), from the orbit's
 * Thiele-Innes constants: the secondary's position angle is atan2(east, north), its separation √(north² + east²).
 */
export function skyOffset(o: BinaryOrbit, jd: number, out: SkyOffset = { north: 0, east: 0, away: 0, dNorth: 0, dEast: 0, dAway: 0 }): SkyOffset {
  const w = o.omega * DEG, W = o.node * DEG, inc = o.i * DEG;
  const cw = Math.cos(w), sw = Math.sin(w), cW = Math.cos(W), sW = Math.sin(W), ci = Math.cos(inc), si = Math.sin(inc);
  const A = o.a * (cw * cW - sw * sW * ci), B = o.a * (cw * sW + sw * cW * ci);
  const F = o.a * (-sw * cW - cw * sW * ci), G = o.a * (-sw * sW + cw * cW * ci);
  const C = o.a * sw * si, H = o.a * cw * si;
  const n = (2 * Math.PI) / (o.P * YEAR_DAYS);
  let M = (n * (jd - o.T)) % (2 * Math.PI);
  if (M < 0) M += 2 * Math.PI;
  let E = o.e < 0.8 ? M : Math.PI;
  for (let k = 0; k < 50; k++) {
    const dE = (E - o.e * Math.sin(E) - M) / (1 - o.e * Math.cos(E));
    E -= dE;
    if (Math.abs(dE) < 1e-14) break;
  }
  const r = Math.sqrt(1 - o.e * o.e), dEdt = n / (1 - o.e * Math.cos(E));
  const X = Math.cos(E) - o.e, Y = r * Math.sin(E), dX = -Math.sin(E) * dEdt, dY = r * Math.cos(E) * dEdt;
  out.north = A * X + F * Y;
  out.east = B * X + G * Y;
  out.away = C * X + H * Y;
  out.dNorth = A * dX + F * dY;
  out.dEast = B * dX + G * dY;
  out.dAway = C * dX + H * dY;
  return out;
}

/**
 * Where `partner` is about `star` at `jd`, in metres in the ICRF's axes, and its velocity (m/s): the pair's orbit, its arcseconds
 * made lengths by the star's distance `distPc` (an arcsecond at a parsec is an AU), seen from the Sun in the direction `dir`
 * (a unit vector to the pair). `star` the pair's secondary: the primary's place about it, the other way.
 */
export function partnerState(o: BinaryOrbit, starIsPrimary: boolean, dir: Vector3, distPc: number, jd: number, pos: Vector3, vel: Vector3): void {
  const s = skyOffset(o, jd);
  // (north and east on the sky at the pair: east is the pole crossed with the line of sight, north the line of sight crossed back)
  const east = new Vector3(0, 0, 1).cross(dir);
  if (east.lengthSq() < 1e-24) east.set(0, 1, 0);
  east.normalize();
  const north = dir.clone().cross(east).normalize();
  const k = (starIsPrimary ? 1 : -1) * distPc * AU;
  pos.set(0, 0, 0).addScaledVector(north, s.north * k).addScaledVector(east, s.east * k).addScaledVector(dir, s.away * k);
  const kv = k / 86_400;
  vel.set(0, 0, 0).addScaledVector(north, s.dNorth * kv).addScaledVector(east, s.dEast * kv).addScaledVector(dir, s.dAway * kv);
}

/**
 * The pair's total mass (kg) by Kepler's third law from its orbit, with `G` the simulation's: 4π² a³ / (G P²), its semi-major axis
 * a in metres from the arcseconds and the distance. With the simulation's own G the partner keeps to the orbit it is drawn on.
 */
export function pairMassKg(o: BinaryOrbit, distPc: number, G: number): number {
  const a = o.a * distPc * AU, P = o.P * YEAR_DAYS * 86_400;
  return (4 * Math.PI ** 2 * a ** 3) / (G * P * P);
}

/** a pair's semi-major axis in AU, at a distance (pc): an arcsecond at a parsec is an AU */
export function pairAU(o: BinaryOrbit, distPc: number): number {
  return o.a * distPc;
}
