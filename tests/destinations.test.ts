import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import type { App } from '../src/app/App';
import { CATEGORIES, describe as describeObject, distanceText, EXOPLANETS, GALAXIES, HOLES, NEBULAE, PLANETS, STARS, starTint } from '../src/app/destinations';
import { AU, LY, PC, SUN_RADIUS } from '../src/core/units';
import { distanceWords, starKind } from '../src/core/plain';
import { UPos } from '../src/core/upos';
import { CatalogStar } from '../src/universe/Stars';

describe('distances in a list', () => {
  it('are kilometres nearby and light years beyond the Solar System, in plain words', () => {
    expect(distanceText(384_400e3)).toBe('384,400 km');
    expect(distanceText(4.2465 * LY)).toBe('4.25 light years');
    expect(distanceText(26.3 * LY)).toBe('26.3 light years');
    expect(distanceText(1344 * LY)).toBe('1,344 light years');
    expect(distanceText(163_000 * LY)).toBe('163 thousand light years');
    expect(distanceText(2.537e6 * LY)).toBe('2.5 million light years');
    expect(distanceText(53.5e6 * LY)).toBe('54 million light years');
    expect(distanceText(2.4e9 * LY)).toBe('2.4 billion light years');
  });
});

describe("a star's card, close by", () => {
  // (since 1 Dec 2026, "make it simple": never AU, and the star's kind in words, as its card says it; it was "star · 11.40 AU")
  it("says how far it is in the place chip's units, not \"0.00 light years\" nor AU, and what kind of star it is", () => {
    const star = new CatalogStar('t', new Vector3(1, 0, 0), 4.83, 5772, 'G2V', ['Test'], null);
    const at = (m: number) => ({ rig: { upos: UPos.from(PC + m, 0, 0), target: null, surface: 0 } }) as unknown as App;
    expect(describeObject(at(SUN_RADIUS + 5.066e9), star)).toBe('yellow star · 5.07 million km');
    expect(describeObject(at(SUN_RADIUS + 11.4 * AU), star)).toBe('yellow star · 1.71 billion km');
    expect(describeObject(at(4.25 * LY), star)).toBe('yellow star · 4.25 light years');
  });
});

describe('a star in a few words', () => {
  it('from its colour and the size its spectrum gives, the names people know', () => {
    expect(starKind(3600, 'M1-M2Ia-Iab')).toBe('red supergiant'); // Betelgeuse
    expect(starKind(4290, 'K1.5IIIFe-0.5')).toBe('orange giant'); // Arcturus
    expect(starKind(3900, 'K5+III')).toBe('orange giant'); // Aldebaran
    expect(starKind(3042, 'M5.5Ve')).toBe('red dwarf'); // Proxima Centauri
    expect(starKind(5772, 'G2V')).toBe('yellow star'); // the Sun
    expect(starKind(9940, 'A0mA1Va')).toBe('white star'); // Sirius
    expect(starKind(12100, 'B8Ia')).toBe('blue-white supergiant'); // Rigel
    expect(starKind(6500, 'F5IV-V')).toBe('yellow-white star');
    expect(starKind(25000, 'DA2')).toBe('white dwarf'); // Sirius B
    expect(starKind(1300, 'T6')).toBe('brown dwarf');
    // (no temperature known: the spectral letter's; nothing known at all: only "star")
    expect(starKind(0, 'K0III')).toBe('orange giant');
    expect(starKind(0, '')).toBe('star');
  });

  it('distances: never AU or parsecs', () => {
    expect(distanceWords(950)).toBe('950 m');
    expect(distanceWords(384_400e3)).toBe('384,400 km');
    expect(distanceWords(5.2 * AU)).toBe('778 million km');
    expect(distanceWords(30 * AU)).toBe('4.49 billion km');
    expect(distanceWords(0.4 * 1e3 * PC)).toBe('1,305 light years');
  });
});

describe('the lists of places', () => {
  it('have no section and no name twice', () => {
    const ids = CATEGORIES.map((c) => c[0]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const list of [PLANETS, STARS, EXOPLANETS, NEBULAE, GALAXIES, HOLES]) expect(new Set(list).size).toBe(list.length);
  });

  it('tint a star by its temperature: blue-white when hot, orange when cool, sun-like when unknown', () => {
    const blue = starTint(12000), cool = starTint(3200);
    expect(blue[2]).toBeGreaterThan(blue[0]);
    expect(cool[0]).toBeGreaterThan(cool[2]);
    expect(starTint(0)).toEqual(starTint(5800));
  });
});
