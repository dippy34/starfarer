import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { debrisPieces, type DebrisRecord, forgetPieces, orbitOf, piecePosition, positionAt, seeded } from '../src/sim/Debris';
import { propagateKepler } from '../src/sim/Kepler';

const GM_EARTH = 3.986004418e14, R_EARTH = 6.371e6, GM_SUN = 1.32712440018e20, AU = 1.495978707e11;
const VESC = Math.sqrt((2 * GM_EARTH) / R_EARTH);

function record(over: Partial<DebrisRecord>): DebrisRecord {
  return {
    id: 1, kind: 'splash', center: 399, jd: 2461315, seed: 1234, mass: 1e22, gm: GM_EARTH, radius: R_EARTH,
    pos: [R_EARTH, 0, 0], vel: [0, 0, 0], up: [1, 0, 0], along: [0, 1, 0], speed: VESC, size: R_EARTH, count: 800, hot: 1, ...over,
  };
}

describe('debris', () => {
  it('a body is where Kepler has it: the same as the exact two-body motion, on closed orbits and open ones', () => {
    const rnd = seeded(7);
    for (let k = 0; k < 200; k++) {
      const r = new Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).setLength(R_EARTH * (1.1 + 5 * rnd()));
      const circ = Math.sqrt(GM_EARTH / r.length());
      // (from a slow fall to well past escape)
      const v = new Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).setLength(circ * (0.3 + 1.6 * rnd()));
      const o = orbitOf(r, v, GM_EARTH);
      for (const t of [0, 600, 5000, 40_000]) {
        const want = r.clone(), vel = v.clone();
        propagateKepler(want, vel, GM_EARTH, t);
        const got = positionAt(o.exact, 0, t);
        expect(got.distanceTo(want) / want.length()).toBeLessThan(1e-6);
      }
    }
  });

  it('a cloud is made again from its numbers alone, to the last bit', () => {
    const a = debrisPieces(record({ kind: 'disk' }));
    // (worked out again, not the one kept: the same to the last bit; and kept, the same object is handed back)
    forgetPieces();
    const b = debrisPieces(record({ kind: 'disk' }));
    expect(b).not.toBe(a);
    expect(debrisPieces(record({ kind: 'disk', id: 7 }))).toBe(b);
    expect([...a.exact]).toEqual([...b.exact]);
    expect([...a.extra]).toEqual([...b.extra]);
    const c = debrisPieces(record({ kind: 'disk', seed: 99 }));
    expect([...c.exact]).not.toEqual([...a.exact]);
  });

  it('a splash rises from the place struck and every piece falls back onto the remnant within an orbit, where it lands', () => {
    const p = debrisPieces(record({ kind: 'splash' }));
    const at = new Vector3();
    for (let k = 0; k < p.n; k++) {
      const land = p.extra[4 * k];
      expect(land).toBeGreaterThan(0);
      // (within its own orbit's period, and within a day: thrown at 0.94 of escape, a piece rises some 3 radii and is down in 12 hours)
      const a = p.exact[10 * k + 6], n = p.exact[10 * k + 9];
      expect(p.exact[10 * k + 7]).toBeLessThan(1);
      expect(a).toBeGreaterThan(0);
      expect(land).toBeLessThan((2 * Math.PI) / n);
      expect(land).toBeLessThan(86_400);
      piecePosition(p, k, 0, at);
      expect(at.distanceTo(new Vector3(R_EARTH, 0, 0))).toBeLessThan(0.2 * R_EARTH);
      positionAt(p.exact, 10 * k, land - 1, at);
      expect(Math.abs(at.length() - R_EARTH)).toBeLessThan(20_000);
      expect(Number.isNaN(piecePosition(p, k, land + 1).x)).toBe(true);
    }
  });

  it('a disk stays up: no piece comes down, and within ten days the pieces, started near the place struck, are spread all round', () => {
    const p = debrisPieces(record({ kind: 'disk', count: 1500 }));
    const angles: number[] = [];
    const at = new Vector3();
    for (let k = 0; k < p.n; k++) {
      expect(p.extra[4 * k]).toBe(-1);
      const a = p.exact[10 * k + 6], e = p.exact[10 * k + 7];
      expect(a * (1 - e)).toBeGreaterThan(R_EARTH);
      piecePosition(p, k, 0, at);
      angles.push(Math.atan2(at.y, at.x));
    }
    // (at first within ±45 degrees of the place struck)
    expect(Math.max(...angles.map(Math.abs))).toBeLessThan((50 * Math.PI) / 180);
    const later = new Set<number>();
    for (let k = 0; k < p.n; k++) {
      piecePosition(p, k, 10 * 86_400, at);
      later.add(Math.floor(((Math.atan2(at.y, at.x) + Math.PI) / (2 * Math.PI)) * 36));
    }
    // (all 36 sectors of ten degrees hold pieces)
    expect(later.size).toBe(36);
  });

  it('a stream goes round the star near the remnant, faster than escape, and never lands', () => {
    const p = debrisPieces(record({ kind: 'stream', gm: GM_SUN, radius: 6.96e8, pos: [AU, 0, 0], vel: [0, 29_780, 0], center: 10 }));
    const at = new Vector3();
    for (let k = 0; k < p.n; k++) {
      expect(p.extra[4 * k]).toBe(-1);
      piecePosition(p, k, 0, at);
      expect(at.distanceTo(new Vector3(AU, 0, 0))).toBeLessThan(10 * R_EARTH);
      // (bound to the Sun: about the Earth's orbit, a little out of it)
      expect(p.exact[10 * k + 7]).toBeLessThan(1);
    }
  });

  it('a world torn by tides is spread along its way round: its pieces start within it and, in a few orbits, are all round its planet', () => {
    const d = 9e6, circ = Math.sqrt(GM_EARTH / d), size = 1.737e6;
    const p = debrisPieces(record({ kind: 'tidal', pos: [d, 0, 0], vel: [0, circ, 0], up: [1, 0, 0], along: [0, 1, 0], speed: 2380, size, hot: 0, count: 2000 }));
    const at = new Vector3();
    for (let k = 0; k < p.n; k++) {
      piecePosition(p, k, 0, at);
      expect(at.distanceTo(new Vector3(d, 0, 0))).toBeLessThan(2.2 * size);
      expect(p.extra[4 * k + 3]).toBe(0);
    }
    const sectors = new Set<number>();
    const period = 2 * Math.PI * Math.sqrt(d ** 3 / GM_EARTH);
    for (let k = 0; k < p.n; k++) {
      piecePosition(p, k, 30 * period, at);
      if (!Number.isNaN(at.x)) sectors.add(Math.floor(((Math.atan2(at.y, at.x) + Math.PI) / (2 * Math.PI)) * 36));
    }
    expect(sectors.size).toBe(36);
  });
});
