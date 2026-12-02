import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Ephemeris } from '../src/astro/ephemeris';
import { SolarSystem } from '../src/universe/SolarSystem';

const data = JSON.parse(readFileSync(new URL('../public/data/solar/system.json', import.meta.url), 'utf8'));
const index = JSON.parse(readFileSync(new URL('../public/data/ephem/index.json', import.meta.url), 'utf8'));

describe('Pluto where the ephemeris does not reach', () => {
  it('stays put: no place known yet, it is not there, frame after frame (it used to creep 1,400 km a frame and then show)', () => {
    const eph = new Ephemeris(index, '/data/ephem', data.approxElements);
    eph.request = () => null;
    eph.isLoaded = () => false;
    const system = new SolarSystem(data, eph);
    const pluto = system.bodies.find((b) => b.name === 'Pluto')!;
    system.update(2461376.5);
    const first = pluto.pos.clone();
    for (let i = 0; i < 20; i++) system.update(2461376.5);
    expect(pluto.valid).toBe(false);
    expect(pluto.pos.equals(first)).toBe(true);
    // (the planets, from JPL's approximate elements, are there all along)
    expect(system.bodies.find((b) => b.name === 'Neptune')!.valid).toBe(true);
  });
});
