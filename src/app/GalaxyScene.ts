/**
 * God mode at the galaxies in a link or a save (src/app/SceneLink.ts, its `g`): what a galaxy simulation
 * is, as bytes. What began it (the galaxy acted on), the galaxies made in it (src/universe/MadeGalaxy.ts:
 * their kind, catalogue entry and stars), the galaxies' clock, and each member's centre: where it is, how
 * it moves, its mass as a multiple of its own, whether it is there, whether its stars are drawn and set going;
 * what has happened (the live sheet's log), and how each pair is watched for what happens next (so that it is
 * told as it would have been); and what was changed and when (the journal), so that the page that opens it
 * can go through it all again, its stars with it (src/app/GalaxyGod.ts, adopt: a replay). Not each star.
 *
 * Bytes as the changed universe's (src/app/SceneWorld.ts: its Writer and Reader), the form's version first.
 * Read as a stranger's: every count and length capped, every number finite and in range, every name and key
 * of a known form; anything else throws WorldError with a few plain words.
 */
import { HOLE_FACTOR } from '../universe/BlackHoles';
import { MADE_KINDS, type MadeKind } from '../universe/MadeGalaxy';
import type { JournalEntry, PairWatch } from './GalaxyLive';
import { bad, Reader, Writer } from './SceneWorld';

export const GALAXY_FORMAT = 1;

/** a member's key: the Milky Way, a catalogued galaxy by its name, a galaxy made by its place among those made */
export const MEMBER_KEY = /^(mw|name:[^\u0000-\u001f\u007f-\u009f]{1,80}|made:\d{1,2})$/;

/** what a reading may hold at most: galaxies made, members, lines of the log, changes in the journal (more: none kept, and no replay) */
export const GALAXY_LIMITS = { made: 16, members: 64, log: 32, journal: 64 } as const;

/** A galaxy made, as it is made again: its kind, its number among those ever made (its name), beside which galaxy, its catalogue entry, its stars. */
export interface MadeScene {
  kind: MadeKind;
  n: number;
  near: string;
  ra: number; dec: number; distPc: number;
  majArcmin: number; minArcmin: number; paDeg: number;
  stars: number;
}

/** A member's centre as the simulation has it (galactocentric kpc and kpc/Gyr). */
export interface CentreScene {
  key: string;
  on: boolean;
  /** drawn as stars; `awake`: they have been set going */
  stars: boolean;
  awake: boolean;
  scale: number;
  pos: [number, number, number];
  vel: [number, number, number];
}

export interface GalaxyScene {
  /** the galaxy acted on, that began it (a member's key) */
  acted: string;
  made: MadeScene[];
  /** the galaxies' clock (Gyr) */
  t: number;
  centres: CentreScene[];
  /** what has happened: when (Gyr), and the two members by their place in `centres` (a closest approach's distance, kpc; none: they merged) */
  log: { t: number; i: number; j: number; r: number | null }[];
  /** how each pair of `centres` (i < j, in order) is watched for what happens (src/app/GalaxyLive.ts, pairWatch; null: not looked at yet) */
  pairs: (PairWatch | null)[];
  /** what was changed and when (src/app/GalaxyLive.ts, journal: the members by their place in `centres`), to be replayed; null: not kept */
  journal: JournalEntry[] | null;
}

/** the ranges: a place within 100 Mpc (kpc), a speed below light's (kpc/Gyr), the galaxies' clock within 100 Gyr */
const PLACE_MOST = 1e5, SPEED_MOST = 3.066e5, T_MOST = 100;

/**
 * A pair's watch as written: a byte (1 looked at, 2 closing in, 4 merged, 8 and 16: its distance at the last look and
 * its last time apart follow, where they are not what they mostly are: how far apart they are now, and the clock).
 */
const PAIR = { seen: 1, closing: 2, merged: 4, last: 8, apart: 16 } as const;
const apartNow = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function within(x: number, lo: number, hi: number, what: string): number {
  if (!(x >= lo && x <= hi)) bad(`${what} is out of range`);
  return x;
}

/** The galaxy simulation as bytes. */
export function encodeGalaxies(g: GalaxyScene): Uint8Array {
  const o = new Writer();
  o.u8(GALAXY_FORMAT);
  o.text(g.acted);
  o.uint(g.made.length);
  for (const m of g.made) {
    o.u8(MADE_KINDS.indexOf(m.kind)); o.uint(m.n); o.text(m.near);
    for (const x of [m.ra, m.dec, m.distPc, m.majArcmin, m.minArcmin, m.paDeg, m.stars]) o.f64(x);
  }
  o.f64(g.t);
  o.uint(g.centres.length);
  for (const c of g.centres) {
    o.text(c.key); o.u8((c.on ? 1 : 0) | (c.awake ? 2 : 0) | (c.stars ? 4 : 0));
    o.f64(c.scale);
    for (const x of [...c.pos, ...c.vel]) o.f64(x);
  }
  o.uint(g.log.length);
  for (const e of g.log) {
    o.f64(e.t); o.u8(e.r === null ? 1 : 0); o.uint(e.i); o.uint(e.j);
    if (e.r !== null) o.f64(e.r);
  }
  let k = 0;
  for (let i = 0; i < g.centres.length; i++) for (let j = i + 1; j < g.centres.length; j++) {
    const p = g.pairs[k++] ?? null;
    if (!p) { o.u8(0); continue; }
    const last = p.last !== apartNow(g.centres[i].pos, g.centres[j].pos), apart = p.lastApart !== g.t;
    o.u8(PAIR.seen | (p.closing ? PAIR.closing : 0) | (p.merged ? PAIR.merged : 0) | (last ? PAIR.last : 0) | (apart ? PAIR.apart : 0));
    if (last) o.f64(p.last);
    if (apart) o.f64(p.lastApart);
  }
  o.u8(g.journal ? 1 : 0);
  if (g.journal) {
    o.uint(g.journal.length);
    for (const e of g.journal) {
      o.f64(e.t);
      o.uint(e.changed.length);
      for (const c of e.changed) {
        o.uint(c.i); o.u8((c.joined ? 1 : 0) | (c.on ? 2 : 0));
        o.f64(c.scale);
        for (const x of [...c.pos, ...c.vel]) o.f64(x);
      }
    }
  }
  return o.done();
}

/** Read a galaxy simulation from bytes; throws WorldError, with a few plain words, if it is not one, is damaged, or holds anything out of range. */
export function decodeGalaxies(bytes: Uint8Array): GalaxyScene {
  // (two passes over the same bytes: once to find where the doubles begin, once for real)
  const pass = (r: Reader, real: boolean): GalaxyScene => {
    const f = (): number => (real ? r.f64() : 0);
    if (r.u8() !== GALAXY_FORMAT) bad('its galaxies are of a form this app does not know');
    const key = (): string => {
      const k = r.text(90);
      if (!MEMBER_KEY.test(k)) bad('a galaxy in it is not named as one');
      return k;
    };
    const acted = key();
    const nMade = r.uint(GALAXY_LIMITS.made);
    const made: MadeScene[] = [];
    for (let k = 0; k < nMade; k++) {
      const kind = MADE_KINDS[r.u8()] ?? bad('a galaxy made in it is of no kind this app makes');
      const n = within(r.uint(999), 1, 999, 'the number of a galaxy made');
      const near = key();
      const [ra, dec, distPc, majArcmin, minArcmin, paDeg, stars] = [f(), f(), f(), f(), f(), f(), f()];
      if (real) {
        within(ra, 0, 360, 'where a galaxy made is'); within(dec, -90, 90, 'where a galaxy made is'); within(distPc, 1, 1e8, 'how far a galaxy made is');
        within(majArcmin, 1e-6, 10800, 'the size of a galaxy made'); within(minArcmin, 1e-7, majArcmin, 'the size of a galaxy made');
        within(paDeg, 0, 360, 'the way a galaxy made is turned'); within(stars, 1e6, 1e13, 'the stars of a galaxy made');
      }
      made.push({ kind, n, near, ra, dec, distPc, majArcmin, minArcmin, paDeg, stars });
    }
    const t = real ? within(r.f64(), 0, T_MOST, 'the galaxies\' clock') : 0;
    const nCentres = r.uint(GALAXY_LIMITS.members);
    if (nCentres < 1) bad('it holds no galaxies');
    const centres: CentreScene[] = [];
    const keys = new Set<string>();
    for (let k = 0; k < nCentres; k++) {
      const ck = key();
      if (keys.has(ck)) bad('it holds a galaxy twice');
      keys.add(ck);
      const flags = r.u8();
      if (flags > 7 || ((flags & 2) && !(flags & 4))) bad('a galaxy in it is in no state this app knows');
      const scale = real ? within(r.f64(), HOLE_FACTOR[0] * 0.999999, HOLE_FACTOR[1] * 1.000001, 'the mass of a galaxy in it') : 0;
      const v = [f(), f(), f(), f(), f(), f()];
      if (real) {
        for (let d = 0; d < 3; d++) within(v[d], -PLACE_MOST, PLACE_MOST, 'where a galaxy in it is');
        if (!(Math.hypot(v[3], v[4], v[5]) < SPEED_MOST)) bad('a galaxy in it goes faster than light');
      }
      centres.push({ key: ck, on: !!(flags & 1), stars: !!(flags & 4), awake: !!(flags & 2), scale, pos: [v[0], v[1], v[2]], vel: [v[3], v[4], v[5]] });
    }
    if (!keys.has(acted)) bad('the galaxy that began it is not in it');
    for (const m of made) if (!keys.has(m.near) && !made.some((_, k) => `made:${k}` === m.near)) bad('a galaxy made in it was made beside none of its galaxies');
    for (const c of centres) if (c.key.startsWith('made:') && Number(c.key.slice(5)) >= made.length) bad('a galaxy in it was never made');
    const nLog = r.uint(GALAXY_LIMITS.log);
    const log: GalaxyScene['log'] = [];
    for (let k = 0; k < nLog; k++) {
      const et = f(), merged = r.u8();
      if (merged > 1) bad('a line of what happened is of no kind this app knows');
      const i = r.uint(GALAXY_LIMITS.members), j = r.uint(GALAXY_LIMITS.members);
      if (!(i < j && j < nCentres)) bad('a line of what happened names no two of its galaxies');
      const rr = merged ? null : f();
      if (real) {
        within(et, 0, t, 'when something happened');
        if (rr !== null) within(rr, 0, PLACE_MOST, 'how close two galaxies came');
      }
      log.push({ t: et, i, j, r: rr });
    }
    const pairs: (PairWatch | null)[] = [];
    for (let i = 0; i < nCentres; i++) for (let j = i + 1; j < nCentres; j++) {
      const flags = r.u8();
      if (flags > 31 || (flags && !(flags & PAIR.seen))) bad('the watch of two of its galaxies is in no state this app knows');
      if (!flags) { pairs.push(null); continue; }
      const last = flags & PAIR.last ? f() : real ? apartNow(centres[i].pos, centres[j].pos) : 0;
      const lastApart = flags & PAIR.apart ? f() : t;
      if (real) { within(last, 0, 4 * PLACE_MOST, 'how far apart two galaxies were'); within(lastApart, 0, t, 'when two galaxies were last apart'); }
      pairs.push({ closing: !!(flags & PAIR.closing), merged: !!(flags & PAIR.merged), last, lastApart });
    }
    const kept = r.u8();
    if (kept > 1) bad('its record of changes is of a form this app does not know');
    let journal: JournalEntry[] | null = null;
    if (kept) {
      journal = [];
      const joined = new Set<number>();
      let before = 0;
      const nJournal = r.uint(GALAXY_LIMITS.journal);
      for (let k = 0; k < nJournal; k++) {
        const et = f();
        const nChanged = r.uint(GALAXY_LIMITS.members);
        if (nChanged < 1 || nChanged > nCentres) bad('a change in it changed none of its galaxies');
        const changed: JournalEntry['changed'] = [];
        let prev = -1;
        for (let q = 0; q < nChanged; q++) {
          const i = r.uint(GALAXY_LIMITS.members);
          if (!(i > prev && i < nCentres)) bad('a change in it names none of its galaxies');
          prev = i;
          const flags = r.u8();
          if (flags > 3) bad('a change in it is of no kind this app knows');
          const isJoin = !!(flags & 1);
          if (isJoin && (!centres[i].key.startsWith('made:') || joined.has(i))) bad('a galaxy in it joined that was not made, or joined twice');
          if (isJoin) joined.add(i);
          const scale = f(), v = [f(), f(), f(), f(), f(), f()];
          if (real) {
            within(scale, HOLE_FACTOR[0] * 0.999999, HOLE_FACTOR[1] * 1.000001, 'the mass of a galaxy changed');
            for (let d = 0; d < 3; d++) within(v[d], -PLACE_MOST, PLACE_MOST, 'where a galaxy changed was put');
            if (!(Math.hypot(v[3], v[4], v[5]) < SPEED_MOST)) bad('a galaxy in it was thrown faster than light');
          }
          changed.push({ i, joined: isJoin, pos: [v[0], v[1], v[2]], vel: [v[3], v[4], v[5]], scale, on: !!(flags & 2) });
        }
        if (real) { within(et, before, t, 'when a change was made'); before = et; }
        journal.push({ t: et, changed });
      }
    }
    return { acted, made, t, centres, log, pairs, journal };
  };
  const first = new Reader(bytes);
  pass(first, false);
  const real = new Reader(bytes);
  real.seek(first.offset);
  real.doublesFrom();
  real.seek(0);
  const scene = pass(real, true);
  if (real.doublesLeft !== 0 || real.offset !== first.offset) bad('it holds more than a galaxy simulation');
  return scene;
}
