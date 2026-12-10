import { describe, expect, it } from 'vitest';
import { AU, LY, PC } from '../src/core/units';
import {
  NEBULA_SPEED, NEBULA_YEARS, PLATEAU, REMNANT_YEARS, SUPERNOVA_ENERGY, SUPERNOVA_PEAK, blastRadius, ejectaSpeed, fireball, planetaryNebula,
  remnantRadius, shellReach, supernovaRemnant,
} from '../src/sim/StarShell';

const YEAR = 3.15576e7, M_SUN = 1.98847e30;

describe('what a dying star throws off', () => {
  it('a planetary nebula spreads at 25 km/s from the star it was: glowing within its first half year as it lifts off, fading from 3,000 years to nothing at 25,000', () => {
    const r0 = 0.5 * AU;
    for (const age of [10, 1000, 20000]) expect(planetaryNebula(age, r0).radius).toBeCloseTo(r0 + NEBULA_SPEED * age * YEAR, -3);
    // (a thousand years on: 5,300 AU from its star)
    expect(planetaryNebula(1000, 0).radius / AU).toBeCloseTo(5275, -1);
    for (const age of [0, 0.01, 0.02]) expect(planetaryNebula(age, r0).glow).toBe(0);
    expect(planetaryNebula(0.1, r0).glow).toBeCloseTo(0.5, 6);
    for (const age of [0.5, 50, 300, 1000, 3000]) expect(planetaryNebula(age, r0).glow).toBe(1);
    // (the fade even in the logarithm of its age: half way between 3,000 and 25,000 years in it, half its light)
    expect(planetaryNebula(Math.sqrt(3000 * NEBULA_YEARS), r0).glow).toBeCloseTo(0.5, 6);
    expect(planetaryNebula(NEBULA_YEARS, r0).glow).toBe(0);
    expect(planetaryNebula(1e6, r0).glow).toBe(0);
    expect(planetaryNebula(500, r0).kind).toBe('planetary');
  });

  it('a supernova remnant coasts at the speed of its ejecta, then slows as a blast wave: 12.5 pc at 10,000 years, as the textbooks have it', () => {
    // (the edge of a uniform sphere of ejecta: E = 3/10 M v²)
    const m = 13 * M_SUN, v = ejectaSpeed(m);
    expect((0.3 * m * v * v) / SUPERNOVA_ENERGY).toBeCloseTo(1, 12);
    expect(v / 1e3).toBeGreaterThan(3500);
    expect(v / 1e3).toBeLessThan(3700);
    // (Sedov-Taylor, E = 10⁵¹ erg in one hydrogen atom per cm³: R = 12.5 pc (t / 10⁴ yr)^⅖)
    expect(blastRadius(1e4 * YEAR) / PC).toBeCloseTo(12.5, 1);
    expect(blastRadius(4e4 * YEAR) / blastRadius(1e4 * YEAR)).toBeCloseTo(4 ** 0.4, 12);
    // coasting in its first year (within 1 %), a blast wave by its 30,000th (within 1 %), within a quarter of either where they cross
    expect(remnantRadius(1, m) / (v * YEAR)).toBeGreaterThan(0.99);
    expect(remnantRadius(REMNANT_YEARS, m) / blastRadius(REMNANT_YEARS * YEAR)).toBeGreaterThan(0.99);
    let cross = 1;
    while (v * cross * YEAR < blastRadius(cross * YEAR)) cross *= 1.01;
    expect(remnantRadius(cross, m) / (v * cross * YEAR)).toBeGreaterThan(0.75);
    // only ever growing
    let last = 0;
    for (let a = 0.01; a < REMNANT_YEARS; a *= 1.1) {
      const r = remnantRadius(a, m);
      expect(r).toBeGreaterThan(last);
      last = r;
    }
    // (some 90 light years across at 12,000 years)
    expect((2 * remnantRadius(12000, m)) / LY).toBeGreaterThan(80);
    expect((2 * remnantRadius(12000, m)) / LY).toBeLessThan(95);
  });

  it("a remnant's ejecta are dark in its first day, glowing within weeks (round the fireball), fading from 5,000 years to a quarter at 30,000", () => {
    const m = 13 * M_SUN;
    for (const age of [0, 0.001, 0.003]) expect(supernovaRemnant(age, m).glow).toBe(0);
    expect(supernovaRemnant(Math.sqrt(0.003 * 0.05), m).glow).toBeCloseTo(0.5, 6);
    for (const age of [0.05, 1, 1000, 5000]) expect(supernovaRemnant(age, m).glow).toBe(1);
    expect(supernovaRemnant(Math.sqrt(5000 * REMNANT_YEARS), m).glow).toBeCloseTo(0.625, 6);
    expect(supernovaRemnant(REMNANT_YEARS, m).glow).toBeCloseTo(0.25, 12);
    expect(supernovaRemnant(100, m).kind).toBe('remnant');
  });

  it('is drawn to reach past its shell: a nebula half as far again along its axis, a remnant its shock ahead of it', () => {
    const pn = planetaryNebula(1000, 0), snr = supernovaRemnant(1000, 13 * M_SUN);
    expect(shellReach(pn) / pn.radius).toBeCloseTo(1.6, 12);
    expect(shellReach(snr) / snr.radius).toBeCloseTo(1.35, 12);
  });

  it("a supernova's fireball: blue-white and a billion Suns as it breaks out, swelling with the ejecta and cooling to 5,500 K through its plateau, then receding and gone within months", () => {
    const r0 = 1400 * 6.957e8, v = ejectaSpeed(8 * M_SUN);
    const at = (age: number) => fireball(age, r0, v)!;
    // breaking out (a day on): just bigger than the star, at the peak, some 20,000 K
    expect(at(1 / 365.25).r / r0).toBeGreaterThan(1);
    expect(at(1 / 365.25).r / r0).toBeLessThan(1.5);
    expect(at(1 / 365.25).l).toBe(SUPERNOVA_PEAK);
    expect(at(0).teff).toBe(20000);
    // its plateau's end (a hundred days on): 0.6 of the ejecta's edge out, 5,500 K, a few times 10⁸ Suns
    const p = at(PLATEAU);
    expect(p.r).toBeCloseTo(r0 + 0.6 * v * PLATEAU * YEAR, -3);
    expect(p.teff).toBeCloseTo(5500, 0);
    expect(p.l).toBeGreaterThan(2e8);
    expect(p.l).toBeLessThan(5e8);
    // never bigger than the ejecta round it (the remnant's edge, from the star's surface)
    for (const age of [0.003, 0.03, 0.1, PLATEAU, 0.5]) expect(at(age).r).toBeLessThan(r0 + remnantRadius(age, 8 * M_SUN));
    // then receding and fading: half way back by 0.47 years, under a tenth of its light; gone from 0.81
    expect(at(1.75 * PLATEAU).r / p.r).toBeCloseTo(0.5, 6);
    expect(at(1.75 * PLATEAU).l / p.l).toBeLessThan(0.1);
    expect(fireball(3 * PLATEAU, r0, v)).toBeNull();
    // (only ever fainter after its first week)
    let last = Infinity;
    for (let age = 0.02; age < 3 * PLATEAU; age *= 1.1) { expect(at(age).l).toBeLessThanOrEqual(last); last = at(age).l; }
  });
});
