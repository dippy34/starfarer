/**
 * Plain words for lists and cards that every part of the app can use (src/app/destinations.ts, the
 * card's src/app/plainWords.ts, the catalogue's search lines in src/universe/Catalog.ts): distances
 * in kilometres or light years, never AU or parsecs, and a star's kind from its colour and the size
 * its spectrum gives ("red supergiant", "orange giant", "red dwarf", "white star"). Nothing here is
 * rounded into something else: these are the catalogue's own numbers and classes, in other words.
 */
import { LY } from './units';

/** three figures, as people read them ("5.07", "1.71", "384") */
function sig(x: number): string {
  return Number(x.toPrecision(3)).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

/**
 * A distance anyone reads: metres and kilometres nearby, millions or billions of kilometres in a
 * planetary system, light years beyond it (from a hundredth of a light year, 630 AU).
 */
export function distanceWords(m: number): string {
  if (m >= 0.01 * LY) return lightYears(m);
  if (m < 1e3) return `${Math.round(m).toLocaleString('en-US')} m`;
  if (m < 1e9) return `${Math.round(m / 1e3).toLocaleString('en-US')} km`;
  if (m < 1e12) return `${sig(m / 1e9)} million km`;
  return `${sig(m / 1e12)} billion km`;
}

/** a distance in light years, in words a list can show */
function lightYears(m: number): string {
  const ly = m / LY;
  if (ly >= 1e9) return `${(ly / 1e9).toFixed(ly < 1e10 ? 1 : 0)} billion light years`;
  if (ly >= 1e6) return `${(ly / 1e6).toFixed(ly < 1e7 ? 1 : 0)} million light years`;
  if (ly >= 1e4) return `${Math.round(ly / 1000).toLocaleString('en-US')} thousand light years`;
  if (ly >= 100) return `${Math.round(ly).toLocaleString('en-US')} light years`;
  return `${ly.toFixed(ly < 10 ? 2 : 1)} light years`;
}

/** A star's colour, from its surface temperature (K): "Blue-white" to "Red". */
export function starColour(teff: number): string {
  return teff >= 10_000 ? 'Blue-white' : teff >= 7_500 ? 'White' : teff >= 6_000 ? 'Yellow-white' : teff >= 5_200 ? 'Yellow' : teff >= 3_700 ? 'Orange' : 'Red';
}

/** the temperature a spectral letter stands for, where a star's own is not known (K, the middle of each class) */
const LETTER_TEFF: Record<string, number> = { O: 35_000, B: 15_000, A: 8_500, F: 6_500, G: 5_600, K: 4_500, M: 3_200 };

/**
 * A star's kind in a few words, lower case: its colour (from `teff`, or where that is not known from
 * its spectral letter) and the size its spectrum's luminosity class gives: I a supergiant, II and III
 * a giant, a red or orange V a dwarf (the names people know: "red dwarf"), else a star. A white dwarf
 * (D…) and a brown dwarf (L, T, Y) say so. With no class known, "<colour> star".
 */
export function starKind(teff: number, spect = ''): string {
  const sp = spect.trim();
  if (/^(D[ABOQZCX]?|wd)/.test(sp)) return 'white dwarf';
  if (/^[LTY]\s*\d/.test(sp)) return 'brown dwarf';
  const t = teff > 0 ? teff : LETTER_TEFF[sp.charAt(0)] ?? 0;
  if (!t) return 'star';
  const colour = starColour(t).toLowerCase();
  // (the luminosity class, after the letter and its number and any range: "M1-M2Ia-Iab" → "Ia-Iab", "K5+III" → "III")
  const cls = sp.replace(/^(W[NCO]|[A-Z])\s*[\d.+]*(\s*[-/]\s*[A-Z]?\s*[\d.+]+)*\s*\(?/, '');
  if (/^(0|I(?![IV])|Ia|Ib)/.test(cls)) return `${colour} supergiant`;
  if (/^II/.test(cls)) return `${colour} giant`;
  if (/^V(?!I)/.test(cls) && (colour === 'red' || colour === 'orange')) return `${colour} dwarf`;
  return `${colour} star`;
}
