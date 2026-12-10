import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FIT_FARTHEST, LifeShow, wholeLight } from '../src/app/LifeShow';
import { SUN_RADIUS } from '../src/core/units';
import type { NearStarsLayer } from '../src/render/NearStars';
import { fitMass } from '../src/sim/LifeTimeline';
import { HE_BURNING, HE_WD, NEUTRON_STAR, lifeOf } from '../src/sim/StarLife';
import { fireball, remnantRadius } from '../src/sim/StarShell';
import { shellLooks } from '../src/render/DeepSkyLayer';
import { LY } from '../src/core/units';
import type { PlanetarySystem } from '../src/universe/Planets';
import type { CatalogStar } from '../src/universe/Stars';

const AU = 1.495978707e11;
const lives = (m: number) => lifeOf(m, 20000);

/** a star as the catalogue has it (only what a life reads and writes) */
const catalogue = (name: string, rSun: number, teff: number, absMag: number) =>
  ({ name, radius: rSun * SUN_RADIUS, teff, absMag, lifeAbsMag: null }) as unknown as CatalogStar;
/** the near stars' layer as a life uses it */
function near() {
  const calls: string[] = [];
  return { layer: { restyle: (_s: unknown, t: number, r: number) => calls.push(`restyle ${Math.round(t)} ${r.toPrecision(3)}`), unstyle: () => calls.push('unstyle') } as unknown as NearStarsLayer, calls };
}
/** a system with planets at these distances (AU), its star's mass measured or not */
const system = (kg: number, from: string, at: number[]) => ({
  hostMass: { kg, from }, lifeSpread: 1, lifeGone: new Set(), live: null,
  planets: at.map((a, i) => ({ name: `planet ${i}`, rel: new Vector3(a * AU, 0, 0) })),
}) as unknown as PlanetarySystem;

describe("another star's life: weighed by its light and colour", () => {
  it("weighs a star as the mass whose life passes nearest its light and colour: Betelgeuse 16-22 Suns, burning helium; the Sun 1; Proxima a tenth or two", () => {
    // (Betelgeuse: 764 R☉ measured, 3,794 K as the app has it; its light from those, 109,000 Suns)
    const bl = wholeLight({ radius: 764 * SUN_RADIUS, teff: 3794 });
    expect(bl).toBeGreaterThan(1e5);
    const b = fitMass(bl, 3794, lives);
    expect(b.m).toBeGreaterThan(16);
    expect(b.m).toBeLessThan(22);
    expect(b.life[b.now].kind).toBeGreaterThanOrEqual(HE_BURNING);
    expect(b.off).toBeLessThan(0.1);
    const sun = fitMass(1, 5772, lives);
    expect(Math.abs(sun.m - 1)).toBeLessThan(0.05);
    const proxima = fitMass(0.0017, 3042, lives);
    expect(proxima.m).toBeGreaterThan(0.1);
    expect(proxima.m).toBeLessThan(0.2);
    // (the whole light of a star the Sun's size and temperature: the Sun's)
    expect(wholeLight({ radius: SUN_RADIUS, teff: 5772 })).toBe(1);
  });

  it('refuses a star its light and colour put on no burning star: a white dwarf', () => {
    const wd = catalogue('a white dwarf', 0.012, 25000, 11);
    const fit = fitMass(wholeLight(wd), 25000, lives);
    expect(fit.off).toBeGreaterThan(FIT_FARTHEST);
    expect(LifeShow.forStar(wd, near().layer, null)).toBeNull();
  });

  it('a star whose mass was measured goes by it; drawn at the start exactly as it is, and as much brighter later as the formulae say', () => {
    const star = catalogue('Helvetios', 1.196, 5721, 4.6);
    const sys = system(1.07 * 1.98847e30, 'measured', [0.052]);
    const { layer, calls } = near();
    const show = LifeShow.forStar(star, layer, sys)!;
    expect(show.weighed).toBe('measured');
    expect(show.m0).toBeCloseTo(1.07, 2);
    show.frame(0);
    expect(star.radius / SUN_RADIUS).toBeCloseTo(1.196, 6);
    expect(star.teff).toBeCloseTo(5721, 6);
    expect(star.lifeAbsMag).toBeCloseTo(4.6, 9);
    expect(calls[0]).toMatch(/^restyle 5721 1\.20$/);
    // (to its end: its hot Jupiter swallowed, said so; a white dwarf; the planet's orbit widened as it lost mass)
    show.skip();
    expect(show.swallowed.map((w) => w.name)).toEqual(['planet 0']);
    expect(sys.lifeGone.size).toBe(1);
    expect(show.news.join(' ')).toContain('planet 0 was swallowed by Helvetios.');
    expect(show.drawn.kind).toBeGreaterThanOrEqual(HE_WD);
    expect(sys.lifeSpread).toBeCloseTo(show.m0 / show.drawn.mt, 12);
    expect(star.lifeAbsMag).toBeGreaterThan(10);
    // closed: all as it was
    show.close();
    expect(star.radius / SUN_RADIUS).toBeCloseTo(1.196, 12);
    expect(star.teff).toBe(5721);
    expect(star.lifeAbsMag).toBeNull();
    expect(sys.lifeSpread).toBe(1);
    expect(sys.lifeGone.size).toBe(0);
    expect(calls[calls.length - 1]).toBe('unstyle');
  });

  it('a star that explodes: weighed by its light and colour, a supernova said when it comes, its worlds flung off, then what is left', () => {
    const star = catalogue('Betelgeuse', 764, 3794, -5.85);
    const sys = system(0, 'light', [40]);
    const show = LifeShow.forStar(star, near().layer, sys)!;
    expect(show.weighed).toBe('fitted');
    expect(show.m0).toBeGreaterThan(16);
    show.skip();
    const news = show.news.join(' ');
    expect(news).toContain('Betelgeuse explodes: a supernova, for a few weeks as bright as a billion Suns.');
    expect(news).toContain('Its worlds are flung off into space: what is left holds too little to keep them.');
    expect(news).toMatch(/What is left of Betelgeuse is a neutron star of [\d.]+ Suns, 20 km across\./);
    expect(show.drawn.kind).toBe(NEUTRON_STAR);
    expect(sys.lifeGone.size).toBe(1);
    // (the flash: a billion Suns at its start, fading; the fireball bigger than the star was)
    const sn = (show as unknown as { supernova: { u: number; r: number } }).supernova;
    show.restart();
    show.u = sn.u + 1e-6;
    show.frame(0);
    expect(show.drawn.l).toBeGreaterThan(5e8);
    expect(show.drawn.r).toBeGreaterThanOrEqual(sn.r);
    show.close();
    expect(star.radius / SUN_RADIUS).toBeCloseTo(764, 9);
    expect(star.lifeAbsMag).toBeNull();
  });

  it("a supernova: a fireball bursting out of the star, as bright as a billion Suns, then its remnant growing out of it while the eye draws back with it; said once", () => {
    const star = catalogue('Betelgeuse', 764, 3794, -5.85);
    const show = LifeShow.forStar(star, near().layer, system(0, 'light', [40]))!;
    const th = show.thrown!, ch = show.timeline.chapters, shell = ch.find((c) => c.shell)!;
    const span = (show as unknown as { span: { from: number; to: number; first: number; years: number } }).span;
    const sn = (show as unknown as { supernova: { u: number; r: number; v: number } }).supernova;
    expect(th.kind).toBe('remnant');
    // (what it throws out: all but the neutron star it leaves, of what its winds have left it: some 8 Suns; from its surface)
    const before = show.points[shell.first - 1].mt, left = show.points[show.points.length - 1].mt;
    expect(th.ejecta / 1.98847e30).toBeCloseTo(before - left, 9);
    expect(before - left).toBeGreaterThan(6);
    expect(before - left).toBeLessThan(10);
    expect(th.r0).toBeCloseTo(sn.r * SUN_RADIUS, 0);
    // (its span: from the explosion, a day on, to its chapter's end, 30,000 years on)
    expect(sn.u).toBe(span.from);
    expect(span.first).toBeCloseTo(1 / 365.25, 12);
    expect(span.years).toBe(30000);
    const uFor = (age: number) => span.from + ((span.to - span.from) * Math.log(age / span.first)) / Math.log(span.years / span.first);
    // its first days: the star's disc white-hot, a billion Suns, sinking into the fireball bursting out round it (drawn as
    // hot gas, white-hot: its first look) bigger than the star was. (The fireball's gas then over 12,000 K; the disc drawn at
    // 9,000 K, no hotter: a star's face hotter than that is drawn blue, a flat blue disc in the white burst)
    show.u = uFor(2 / 365.25);
    show.frame(0);
    expect(show.momentWords).toBe('Supernova');
    expect(show.kindWords).toBe('Supernova');
    expect(show.drawn.l).toBeGreaterThan(5e8);
    expect(fireball(2 / 365.25, sn.r * SUN_RADIUS, sn.v)!.teff).toBeGreaterThan(12000);
    expect(show.drawn.teff).toBe(9000);
    // (its own face sunk in the fireball, drawn as what it leaves (the star's face, no hotter than 9,000 K, was a flat grey
    // disc in the white burst for its first second, 10 Dec 2026); the eye framing the star as it was until the fireball
    // outgrows it (the size it framed once sank into the fireball over ten days, the eye going in a fifth and out again))
    expect(show.drawn.face).toBe(show.points[show.points.length - 1].r);
    expect(star.radius).toBe(show.drawn.face * SUN_RADIUS);
    expect(star.radius).toBeLessThan(1e-4 * SUN_RADIUS);
    expect(show.drawn.r).toBe(sn.r);
    const first = shellLooks(show.shell!, false);
    expect(first[0]).toMatchObject({ type: 4, share: 1, heat: 1 });
    expect(show.shell!.radius).toBeGreaterThan(sn.r * SUN_RADIUS);
    // its plateau (two months on): the fireball bigger still, cooled to yellow-orange, fainter; the eye drawn back with it,
    // beyond the star as it was
    show.u = uFor(0.17);
    show.frame(0);
    expect(show.momentWords).toBe('Supernova');
    expect(show.kindWords).toBe('Supernova');
    expect(show.drawn.r).toBe(sn.r);
    expect(star.radius).toBeLessThan(1e-4 * SUN_RADIUS);
    expect(show.drawn.l).toBeGreaterThan(1e8);
    const plateau = shellLooks(show.shell!, false);
    expect(plateau[0].type).toBe(4);
    expect(plateau[0].share).toBe(1);
    expect(plateau[0].heat).toBeLessThan(0.2);
    expect(show.view).toBeGreaterThanOrEqual(1.35 * show.shell!.radius * 0.999);
    // (what its card's line says it is, every moment across the explosion: a red supergiant to the last, then "Supernova"
    // while its fireball burns, never the blue supergiant its white-hot disc's colour alone would make it (as it once did for
    // its first half second, 10 Dec 2026), then the neutron star it leaves)
    show.u = sn.u - 1e-6;
    show.frame(0);
    expect(show.kindWords).toBe('Red supergiant');
    // (its face drawn at its size to the last; from the explosion's first moment it is the fireball's, the eye's star the
    // same size across it)
    const red = show.drawn.r;
    expect(show.drawn.face).toBe(red);
    expect(star.radius).toBe(red * SUN_RADIUS);
    show.u = sn.u;
    show.frame(0);
    expect(show.bursting).toBe(true);
    expect(star.radius).toBeLessThan(1e-4 * SUN_RADIUS);
    expect(show.drawn.r / red).toBeCloseTo(1, 2);
    let burnt = 0;
    for (let age = 1 / 365.25; age < 2; age *= 1.1) {
      show.u = uFor(age);
      show.frame(0);
      expect(show.kindWords).toBe(show.bursting ? 'Supernova' : 'Neutron star');
      if (age < 0.27) expect(show.bursting).toBe(true);
      if (!show.bursting) burnt++;
      expect(star.radius).toBe(show.drawn.face * SUN_RADIUS);
      expect(star.radius).toBeLessThan(1e-4 * SUN_RADIUS);
    }
    expect(burnt).toBeGreaterThan(0);
    // by its second year the fireball has become the remnant's knots
    show.u = uFor(2);
    show.frame(0);
    expect(shellLooks(show.shell!, false).map((l) => Math.round(l.share * 100) / 100)).toEqual([0, 1, 0]);
    // its 1,000th year: the fireball gone, the remnant lit, some 12 light years out; the eye back to keep it in sight
    show.u = uFor(1000);
    show.frame(0);
    const snr = show.shell!;
    expect(snr.kind).toBe('remnant');
    expect(snr.age).toBeCloseTo(1000, 6);
    expect(snr.glow).toBe(1);
    expect(snr.radius / (remnantRadius(1000, th.ejecta) + th.r0)).toBeCloseTo(1, 12);
    expect(snr.radius / LY).toBeGreaterThan(8);
    expect(snr.radius / LY).toBeLessThan(14);
    expect(show.momentWords).toBe('Supernova remnant');
    expect(show.kindWords).toBe('Neutron star');
    expect(show.view).toBeCloseTo(1.35 * snr.radius, 0);
    expect(show.news.join(' ')).toContain('Betelgeuse explodes: a supernova, for a few weeks as bright as a billion Suns.');
    expect(show.news.join(' ')).toContain('Its blast sweeps up the gas round it: a supernova remnant 90 light years across in 12,000 years.');
    expect(show.news.join(' ').split('supernova remnant').length - 1).toBe(1);
    // and at its end the eye stays on it as it fades out over what follows, the neutron star what is left at its heart
    const held = 1.35 * (remnantRadius(12000, th.ejecta) + th.r0), after = ch[ch.indexOf(shell) + 1];
    show.u = after.start + 0.5 * after.share;
    show.frame(0);
    expect(show.view / held).toBeCloseTo(1, 9);
    expect(show.shell!.glow).toBeCloseTo(0.25 * (1 - (show.u - span.to) / (1 - span.to)), 6);
    show.skip();
    expect(show.view / held).toBeCloseTo(1, 9);
    expect(show.shell).toBeNull();
    expect(show.momentWords).toBeNull();
    show.close();
  });

  it('a star that burns through two chapters is shown in less time than the Sun (six seconds a chapter and fourteen for its end)', () => {
    const show = LifeShow.forStar(catalogue('Betelgeuse', 764, 3794, -5.85), near().layer, system(0, 'light', []))!;
    const burning = show.timeline.chapters.filter((c) => c.kind < HE_WD).length;
    expect(show.seconds).toBe(Math.min(40, Math.max(26, 6 * burning + 14)));
    expect(show.seconds).toBeLessThan(40);
  });
});
