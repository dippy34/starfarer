/**
 * A star's life (src/sim/StarLife.ts) in plain words: each phase's name, the line the watch chip shows while it is
 * watched, and a few sentences for its card: what it is doing now and for how long, how big it gets, and how it ends.
 */
import { yearsWords } from './GalaxyGod';
import { chapterOf } from '../sim/LifeTimeline';
import {
  BLACK_HOLE, CO_WD, EARLY_AGB, GAP, GIANT, HE_BURNING, HE_MS, HE_WD, LATE_AGB, MS, NEUTRON_STAR, NOTHING, ONE_WD,
  type LifePoint,
} from '../sim/StarLife';

/** from this starting mass a star is a supergiant and ends in a supernova (between M_up and M_ec, near enough) */
export const SUPERGIANT_MASS = 8;

/** a supergiant's colour from its temperature (K): red below 4,500, yellow to 7,500, blue above */
function supergiantColour(teff: number): string {
  return teff < 4500 ? 'Red' : teff < 7500 ? 'Yellow' : 'Blue';
}

/**
 * A phase's name, as the chip and the card say it; a supergiant's by its colour at `teff` (K) where given (stripped by its
 * winds near its end, one shrinks and heats: a red supergiant becomes a yellow or blue one), and one shrunk under 20 R☉
 * (`r`) by then no supergiant at all: its hot core laid bare.
 */
export function chapterName(kind: number, m0: number, teff?: number, r?: number): string {
  const big = m0 >= SUPERGIANT_MASS;
  const sg = r !== undefined && r < 20 ? 'Stripped to its hot core' : `${teff === undefined ? 'Red' : supergiantColour(teff)} supergiant`;
  switch (chapterOf(kind)) {
    case MS: return 'Burning hydrogen';
    case GAP: return big ? 'Swelling into a red supergiant' : 'Swelling';
    case GIANT: return big ? sg : 'Red giant';
    case HE_BURNING: return 'Burning helium';
    case EARLY_AGB: return big ? sg : 'Red giant again';
    case LATE_AGB: return 'Shedding its outer layers';
    case HE_MS: return 'Wolf-Rayet star';
    case HE_WD:
    case CO_WD:
    case ONE_WD: return 'White dwarf';
    case NEUTRON_STAR: return 'Neutron star';
    case BLACK_HOLE: return 'Black hole';
    default: return 'Nothing left';
  }
}

/** Myr in words, as people read them: "2.5 trillion years", "12 billion years", "650 million years", "780,000 years" */
export function lifeYears(myr: number): string {
  const y = Math.abs(myr) * 1e6;
  if (y >= 1e12) return `${Number((y / 1e12).toPrecision(2)).toLocaleString('en-US')} trillion years`;
  // (rounded first, so that 999,999 years reads "1 million years", not "1,000,000 years")
  const two = Number(y.toPrecision(2));
  if (two >= 1e6) return yearsWords(Math.max(y, 1e6) / 1e9);
  return `${two.toLocaleString('en-US')} years`;
}

/** what it is doing in a phase, after "Now": "burning hydrogen", "a red giant", "shedding its outer layers" */
export function doingWords(kind: number, m0: number): string {
  const big = m0 >= SUPERGIANT_MASS;
  switch (chapterOf(kind)) {
    case MS: return 'burning hydrogen';
    case GAP: return big ? 'swelling from a blue supergiant into a red one' : 'swelling into a giant';
    case GIANT: return big ? 'a red supergiant' : 'a red giant';
    case HE_BURNING: return 'burning helium';
    case EARLY_AGB: return big ? 'a red supergiant' : 'a red giant again';
    case LATE_AGB: return 'shedding its outer layers';
    case HE_MS: return 'a Wolf-Rayet star, its outer layers blown away';
    default: return chapterName(kind, m0).toLowerCase();
  }
}

/** the watch chip's line, counted from now: "Red giant, 7.8 billion years from now" */
export function chipLine(kind: number, m0: number, fromNow: number, teff?: number, r?: number, name?: string): string {
  return `${name ?? chapterName(kind, m0, teff, r)}, ${fromNow < 1e-9 ? 'now' : `${lifeYears(fromNow)} from now`}`;
}

/** what a star throws off at its end, as the chip names it while it is shown (src/sim/StarShell.ts) */
export function shellName(kind: 'planetary' | 'remnant'): string {
  return kind === 'planetary' ? 'Planetary nebula' : 'Supernova remnant';
}

/** what is left, in words: "a white dwarf of 0.52 Suns, the size of the Earth" */
export function remnantWords(p: LifePoint): string {
  const suns = `${Number(p.mt.toPrecision(2))} Suns`;
  if (p.kind === HE_WD || p.kind === CO_WD || p.kind === ONE_WD) return `a white dwarf of ${suns}, the size of the Earth`;
  if (p.kind === NEUTRON_STAR) return `a neutron star of ${suns}, 20 km across`;
  if (p.kind === BLACK_HOLE) return `a black hole of ${suns}`;
  return 'nothing at all';
}

/** "220 times", "nearly twice", "1.5 times" */
function timesWords(x: number): string {
  if (x >= 10) return `${Math.round(x).toLocaleString('en-US')} times`;
  if (x >= 1.9 && x < 2) return 'nearly twice';
  if (x >= 2 && x < 2.1) return 'twice';
  return `${Number(x.toPrecision(2))} times`;
}

/**
 * The card's few sentences for a life shown from its first point (where the star is now: see LifeTimeline's
 * `lifeFrom`): what it is doing and for how much longer; its biggest, against its size now; and its end, how long
 * from now. `onlyBurning`: a red dwarf's, whose life after its main sequence the formulae were not made for.
 */
export function lifeSummary(points: LifePoint[], m0: number, onlyBurning = false): string[] {
  const now = points[0];
  const chapter = chapterOf(now.kind);
  const next = points.findIndex((p) => chapterOf(p.kind) !== chapter);
  const lines: string[] = [];
  if (onlyBurning) {
    lines.push(`Now burning hydrogen, slowly: for ${lifeYears(points[points.length - 1].t - now.t)} more, far longer than the universe's 13.8 billion years so far.`);
    return lines;
  }
  if (next > 0) lines.push(`Now ${doingWords(now.kind, m0)}, for ${lifeYears(points[next].t - now.t)} more.`);
  const end = points.findIndex((p) => p.kind >= HE_WD);
  const burning = end > 0 ? points.slice(0, end) : points;
  const biggest = burning.reduce((a, p) => (p.r > a.r ? p : a), now);
  const giant = m0 >= SUPERGIANT_MASS ? 'red supergiant' : 'red giant';
  if (biggest.r > now.r * 1.5) lines.push(`At its biggest, a ${giant} ${timesWords(biggest.r / now.r)} its size now.`);
  if (end > 0) {
    const last = points[points.length - 1];
    const when = `In ${lifeYears(points[end].t - now.t)}`;
    if (last.kind === NEUTRON_STAR || last.kind === BLACK_HOLE) lines.push(`${when} it explodes, a supernova, and leaves ${remnantWords(last)}.`);
    else if (last.kind === NOTHING) lines.push(`${when} it blows itself apart, and nothing is left.`);
    else lines.push(`${when} it has blown its outer layers away, and what is left is ${remnantWords(last)}.`);
  }
  return lines;
}
