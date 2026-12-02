import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { G, M_SUN } from '../src/sim/physics';
import { type BinaryOrbit, pairAU, pairMassKg, pairsByStar, partnerState, skyOffset } from '../src/universe/Binaries';

const file = JSON.parse(readFileSync(join(__dirname, '..', 'public', 'data', 'stars', 'binaries.json'), 'utf8')) as { pairs: BinaryOrbit[] };
const pairs = pairsByStar(file.pairs);
const pair = (name: string) => pairs.get(name)!;
const named = JSON.parse(readFileSync(join(__dirname, '..', 'public', 'data', 'stars', 'named.json'), 'utf8')) as { layout: string[]; stars: unknown[][] };
/** a named star's direction from the Sun (the app's catalogue place, in the ICRF's axes) and its distance (pc) */
const where = (name: string) => {
  const L = named.layout, row = named.stars.find((r) => (r[L.indexOf('names')] as string[])[0] === name)!;
  const p = new Vector3(row[L.indexOf('x_pc')] as number, row[L.indexOf('y_pc')] as number, row[L.indexOf('z_pc')] as number);
  return { dir: p.clone().normalize(), pc: p.length() };
};
/** the Julian date of a Julian epoch, as ORB6's ephemerides are dated (a Besselian one, 0.7 days off, misses their last figure) */
const julian = (y: number) => 2451545 + (y - 2000) * 365.25;

describe('double stars on their measured orbits (ORB6)', () => {
  it('has the famous pairs, both stars of each by name, with good orbits', () => {
    expect(pair('Sirius').secondary).toBe('Sirius B');
    expect(pair('Sirius B').primary).toBe('Sirius');
    expect(pair('Rigil Kentaurus').secondary).toBe('Toliman');
    expect(pair('Procyon').secondary).toBe('Procyon B');
    for (const p of file.pairs) {
      expect(p.grade).toBeGreaterThanOrEqual(1);
      expect(p.grade).toBeLessThanOrEqual(3);
      expect(p.e).toBeGreaterThanOrEqual(0);
      expect(p.e).toBeLessThan(1);
      expect(p.P).toBeGreaterThan(0);
    }
    expect(file.pairs.length).toBeGreaterThan(50);
  });

  it('puts each partner where ORB6\'s own ephemeris has it, 2026.0 and 2028.0 (to its last figure)', () => {
    // (ORB6's ephemerides, orb6ephem.txt: position angle (degrees, to 0.1) and separation (arcseconds, to 0.001))
    const ephemeris: [string, number, number, number][] = [
      ['Sirius', 2026, 57.1, 11.163], ['Sirius', 2028, 53.3, 10.861],
      ['Rigil Kentaurus', 2026, 11.9, 9.294], ['Rigil Kentaurus', 2028, 16.5, 10.121],
      ['Procyon', 2026, 353.7, 5.101], ['Procyon', 2028, 3.4, 5.135],
    ];
    for (const [star, year, theta, rho] of ephemeris) {
      const s = skyOffset(pair(star), julian(year));
      // (the ephemeris' angles are from the north of their own date's equinox, the orbit's node from 2000's: the precession
      // of a position angle, 0.0056° sin α sec δ a year)
      const { dir } = where(star), ra = Math.atan2(dir.y, dir.x), dec = Math.asin(dir.z);
      const precess = (0.00557 * Math.sin(ra) / Math.cos(dec)) * (year - 2000);
      const pa = ((Math.atan2(s.east, s.north) * 180) / Math.PI + precess + 360) % 360;
      const sep = Math.hypot(s.north, s.east);
      // (to the ephemeris' own rounding: half its last figure, 0.05° and 0.0005″)
      expect(Math.abs(((pa - theta + 540) % 360) - 180)).toBeLessThan(0.051);
      expect(Math.abs(sep - rho)).toBeLessThan(0.00051);
    }
  });

  it('weighs each pair by Kepler\'s third law, at the distance the app has for it: Sirius A and B, Alpha Centauri A and B', () => {
    const sirius = where('Sirius'), alpha = where('Rigil Kentaurus');
    // (each pair's total mass, by Kepler's law from its orbit at the distance the app has for it, 2.64 and 1.35 pc: the
    // semi-major axis grows with the distance taken, and the mass as its cube)
    expect(pairMassKg(pair('Sirius'), sirius.pc, G) / M_SUN).toBeCloseTo(3.074, 3);
    expect(pairMassKg(pair('Rigil Kentaurus'), alpha.pc, G) / M_SUN).toBeCloseTo(2.059, 3);
    expect(pairAU(pair('Sirius'), sirius.pc)).toBeCloseTo(19.77, 2);
  });

  it('in three dimensions: the partner about its star moves as the orbit says, and the star about its partner the other way', () => {
    const o = pair('Sirius'), dir = where('Sirius').dir, jd = julian(2026);
    const p = new Vector3(), v = new Vector3(), q = new Vector3(), w = new Vector3();
    partnerState(o, true, dir, 2.637, jd, p, v);
    partnerState(o, false, dir, 2.637, jd, q, w);
    expect(p.clone().add(q).length()).toBeLessThan(1e-3);
    expect(v.clone().add(w).length()).toBeLessThan(1e-9);
    // (its velocity is the change of its place: a day on, to a part in a million of the day's step)
    const p2 = new Vector3(), v2 = new Vector3(), p0 = new Vector3();
    partnerState(o, true, dir, 2.637, jd + 0.5, p2, v2);
    partnerState(o, true, dir, 2.637, jd - 0.5, p0, v2);
    const step = p2.sub(p0).divideScalar(86_400);
    expect(step.distanceTo(v) / v.length()).toBeLessThan(1e-6);
    // (and its speed is the one Kepler's law gives for that distance, with the mass the orbit gives: vis-viva)
    const gm = G * pairMassKg(o, 2.637, G), a = pairAU(o, 2.637) * 1.495978707e11;
    expect(v.lengthSq() / (gm * (2 / p.length() - 1 / a))).toBeCloseTo(1, 6);
  });
});
