# Stars living and dying

The plan's next step after the galaxies: a star's whole life, from the day it starts burning hydrogen to what it
leaves behind, worked out from published formulae rather than drawn by hand. `src/sim/StarLife.ts`.

## Where the formulae come from

- Hurley, Pols & Tout (2000), "Comprehensive analytic formulae for stellar evolution as a function of mass and
  metallicity", MNRAS 315, 543 (read in the preprint, astro-ph/0001295, whose equation numbers are used throughout).
  They fit the detailed stellar models of Pols et al. (1998) to within about 5 per cent: luminosity, radius and core
  mass as functions of mass and age, for every phase.
- Tout, Pols, Eggleton & Han (1996), MNRAS 281, 257: the zero-age main sequence (their eqs. 1 and 2, Tables 1 and 2).
- Belczynski, Kalogera & Bulik (2002), ApJ 572, 407: the mass of a neutron star or black hole from its CO core, as the
  authors' own later code applies it, in place of the paper's eq. (92), which leaves no black hole heavier than
  1.8 M☉.

One metallicity, the Sun's: Z = 0.02, so ζ = log(Z/0.02) = 0 and every fitted coefficient is its constant term after
the rules the paper's Appendix prints (each evaluated at ζ = 0 and written into the module as a number or the rule).
Masses in M☉, luminosities in L☉, radii in R☉, times in Myr. The fits are made for 0.1 to 100 M☉; a heavier star
follows the formulae of 100 M☉ with its own mass for its winds (as the authors' code does).

The authors' Fortran (SSE) was read to settle what the preprint leaves unclear, never copied. Where they differ, the
paper is followed unless it is plainly misprinted, and each place is marked in the code:

| place | the preprint | here |
|---|---|---|
| eq. 21 (α_R) | a "+" lost in the denominator | restored (SSE's ralphf) |
| eq. 22a (β_R) | (a74 − 1.06) | (a74 − 1.0) (SSE's rbetaf) |
| eq. 23 (γ_R) | last range to a75 + 1.0 | a75 + 0.1, as its own text says (SSE's rgammf) |
| §6.3, the remnant of a gap or giant-branch star | helium star below M_HeF, helium white dwarf above | the other way round, as §6 itself and SSE have it |
| eq. 68, A_He | 7.66e-5 | the paper's (SSE has 8.0e-5) |
| §5.2, B, D, p, q from M_HeF to 2.5 M☉ | linear over that range | the paper's (SSE from 2.0) |
| eq. 90, A of a CO and an ONe white dwarf | 15 and 17 | the paper's (SSE 16 for both) |
| eq. 106, Reimers | "on the GB and beyond" | the paper's (SSE from the gap) |
| eq. 55, R_mHe below M_HeF | to the power µ (eq. 52) | the paper's (SSE M/M_HeF) |
| Nieuwenhuijzen & de Jager | at L > 4000 L☉ | turned on over 4000-4500 L☉ (SSE), not a step |
| LBV-like wind | 0.1 (10⁻⁵ R L^½)³ (L/6e5 − 1) | 0.1 (10⁻⁵ R L^½ − 1)³ (L/6e5 − 1) after the main sequence (SSE): from nothing at the limit |
| the small-envelope radius exponent | as eq. 102 | with SSE's floor (μ^fac never below 10⁻¹⁴) |
| eq. 75, Mc,SN | max(M_Ch, 0.773 Mc,BAGB − 0.35) | also at least 1.05 times the CO core at the start of the AGB (SSE): the AGB has a length |
| eq. 50, R at helium ignition above M_FGB | R_mHe | never beyond R_AGB(L_HeI), and that if the blue phase vanishes (SSE) |
| the end of a helium star below 0.32 M☉ (the core at helium ignition at M_HeF) | not said | a helium white dwarf (SSE) |

The time steps are SSE's (a twentieth of the main sequence, a hundredth of the giant branch's way to its asymptote and
of helium burning, a fiftieth of the AGB's and at most 5,000 years on the late AGB; a remnant's ten times the last),
with the paper's §8 limits: at most 1 per cent of the mass lost in a step, the radius changing by at most 10 per
cent. A step lands a hair past the end of its phase (a billionth of the age), so that rounding cannot leave a star
short of its change: without it a 13 M☉ star stood still for ever a few parts in 10¹⁴ short of its supernova core.

Mass and age follow §7.1: M0, the mass in the formulae for times, luminosities and cores, and the mass now for
radii; a star on the main sequence (or a naked helium one) keeps its share of the main sequence as it loses mass,
one in the gap its share of the gap (but M0 is not lowered below the mass whose core is already as big, nor at all
above M_FGB, as SSE); at the helium flash M0 is reset to the mass left, and the star starts helium burning on that
mass's clock.

## What it gives (checked: tests/starlife.test.ts)

- The paper's Table 1: (t_HeI − t_BGB)/t_BGB 6.4e-2, 2.0e-2 and 2.4e-3 at 1, 2 and 5 M☉; log A'_H −4.8, −4.1, −3.4.
- The young Sun 0.698 L☉ and 0.888 R☉ (Tout et al. by hand); the Sun at 4.57 billion years 0.956 L☉ and 0.985 R☉.
- The Sun: 11.0 billion years on the main sequence, 0.58 billion crossing to the giant branch, 0.74 billion climbing
  it (to 186 R☉, having lost a quarter of its mass), the helium flash at 12.3 billion years with a core of 0.477 M☉,
  130 million years burning helium, 5 million on the AGB (to 220 R☉), and a carbon/oxygen white dwarf of 0.52 M☉ at
  12.46 billion years.
- The paper's Figure 18, the white dwarfs left at Z = 0.02, read off its curve a pixel's width at a time: within
  0.004 M☉ everywhere from 1.25 to 7.5 M☉ (the test asks for 0.01). This one figure is the end of the whole chain —
  main sequence, giant branch, helium burning, the AGB, the winds — and it agrees.
- M_up 6.307 and M_ec 8.203 M☉ (eq. 66 inverted at 1.6 and 2.25): carbon/oxygen white dwarfs below M_up, oxygen/neon
  above; the lightest star to leave a neutron star (8.02 M☉) between the two, as the paper says it must be.
- Neutron stars from 1.30 M☉ (a core of M_Ch); black holes above 3 M☉, the first from a star of 20.6 M☉; the heaviest stars
  stripped by their winds to naked helium stars (Wolf-Rayet stars) before they die.
- Every phase joins the next without a jump (to a few parts in a million) but at the helium flash, and at the end of
  the main sequence of a heavy star whose core is already a big share of it: there the small-envelope rule (eqs.
  97-105), which works from the gap on, shrinks it by up to 5 per cent at once (as SSE).
- A life takes about a millisecond: 300 lives from 0.1 to 150 M☉ in 0.4 s.

Not done: rotation (§7.2: it changes nothing above), binaries, and the paper's other metallicities.

## In the app: the Sun's life, watched

`src/app/LifeShow.ts` (HANDOFF.md, "Stars living and dying"): from the Sun's age (4.567 billion years, Bouvier & Wadhwa
2010) to 300 million years after its white dwarf is left, in 40 seconds, chapter by chapter (`src/sim/LifeTimeline.ts`).
The drawn Sun starts as the measured one and comes to the formulae's (0.956 L☉, 0.985 R☉ today) over the first 6 % of
the showing. The worlds round it are k = M0/M times as far and 1/k as fast (slow mass loss: the orbit's angular momentum
kept, its eccentricity too), and one is swallowed when the farthest the surface has reached in today's distances, R/k,
passes it: Mercury at the tip of the giant branch (186 R☉, k = 1.31); Venus stays a tenth of the radius outside it there,
the Earth half the radius. Tides, which would drag them in (Schröder & Smith 2008 have the Earth swallowed), are not
counted. The white dwarf is shown only 300 million years on because eq. 90's cooling (Mestel's) runs too fast later.

## Other stars: weighed by their light and colour

A catalogue star has no mass in the catalogue. Where its system's was measured (the archive's, its planets' orbits, a
double star's) that is used; else it is weighed as a lone star is: the mass whose life passes nearest it on the
Hertzsprung-Russell diagram (`src/sim/LifeTimeline.ts` `fitMass`: a decade of light and a tenth of a decade of
temperature counted alike; 0.1 to 100 M☉ three per cent apart, then a tenth of that). Its light is R²T⁴ from its radius
(measured for a few, else estimated from its magnitude) and temperature. At Z = 0.02:

| star | light, temperature | weighed (M☉) | published | where it is |
|---|---|---|---|---|
| Betelgeuse | 109,000 L☉, 3,794 K (764 R☉ measured) | 19.2 | 16.5-19 | burning helium |
| Rigel | 120,000 L☉, 12,100 K | 19.7 | 18-21 | crossing the gap |
| Polaris | 1,260 L☉, 6,015 K | 5.3 | 5.4 | crossing the gap |
| Spica | 20,000 L☉, 25,300 K | 12.5 | about 11 | main sequence |
| Vega | 40 L☉, 9,600 K | 2.3 | 2.1 | main sequence |
| the Sun | 1 L☉, 5,772 K | 1.00 | 1 | main sequence |
| Proxima | 0.0017 L☉, 3,042 K | 0.13 | 0.12 | main sequence |
| Arcturus | 170 L☉, 4,290 K | 1.5 | about 1.1 | giant branch |

Arcturus is poor in metals (a third of the Sun's iron): hotter for its mass, it comes out heavier here. The light of a cool
star from its visual magnitude with Torres's bolometric correction comes out low (Betelgeuse 40,000 L☉, a star of 14
M☉): the radius and temperature are used instead. A star 0.3 or more from every burning point (a white dwarf, a brown
dwarf) is not weighed.


## The shell it throws off: a planetary nebula, a supernova remnant

At its end a star throws off what is left of its envelope (`src/sim/StarShell.ts`), and the showing gives it a chapter of
its own (`LifeTimeline.withShell`, `SHELL_SHARE` 15 %, between the last burning chapter and the remnant's, which keeps
its tenth):

- *A planetary nebula* (a white dwarf left): a shell spreading from where the star's surface was at a steady speed.
  Planetary nebulae are seen expanding at a few tens of km/s and fading within a few tens of thousands of years as they
  thin out and their star cools: 25 km/s here (5,300 AU in a thousand years, 0.67 light years by 8,000), lit over its
  first three centuries, fading evenly in the logarithm of its age from 3,000 to 25,000 years (its light spread by then
  over a shell eight times as wide). The formulae's white dwarf is hot at once (eq. 90 at its birth: 53 L☉, 0.013 R☉,
  some 140,000 K), so the nebula is lit from the start; the post-AGB star's few thousand years crossing to it are not in
  them.
- *A supernova remnant* (a neutron star, a black hole, or nothing left): the ejecta, all the star's mass but what is left
  (Betelgeuse's winds leave it some 10 M☉ to explode; the neutron star 2.2 M☉; some 8 M☉ thrown out), coast at first at
  the speed of the edge of a uniform sphere of ejecta of their kinetic energy, E = 3/10 M v², v = (10E/3M)^½ (4,600
  km/s for 8 M☉), then slow as a blast wave (Sedov 1959, Taylor 1950: R = 1.15 (E t²/ρ)^⅕ for γ = 5/3), joined as
  (R_free⁻³ + R_blast⁻³)^-⅓ (within a quarter of both where they cross, near its first thousand years, and the one that
  holds away from it). E = 10⁵¹ erg and one hydrogen atom per cm³ (1.4 times its mass with helium), the usual round
  numbers: the blast wave is 12.5 pc out at 10,000 years, as the textbooks have it. Dark while the explosion's flash
  fades, lit over its first decades, fading evenly in the logarithm of its age from 5,000 to 30,000 years: 90 light years
  across by 12,000 years, 127 by 30,000 (the catalogue's Veil, some tens of thousands of years old, is 160 across at
  735 pc; its Cassiopeia A, some 350 years old, 16 across, where this has 10, its ejecta slower than Cas A's). A
  red supergiant explodes into its own wind, not the even gas taken here: its remnant's first centuries would differ.

*The time:* the shell's chapter goes through its age on a logarithmic axis (60 steps from its first 30 years, or a
remnant's first 11 days while the flash fades, to its end), so that its first decades and its last thousands of years
each have their time; the step from its end to the remnant's next point (a white dwarf's 100,000th year) closes it.

*How it is drawn* (`src/render/DeepSkyLayer.ts` `lifeShell`, `shellLooks`): as the catalogued nebulae are, a volume of
glowing gas marched through on the graphics chip. The Sun's nebula a barrel seen 25° off its axis, as the Ring Nebula is
(teal [O III] inside, red Hα and [N II] at its rim); another star's a barrel or an hourglass (the Dumbbell) by its name.
A remnant a shell of bright knots while young (Cassiopeia A, some 350 years old) going over to a thin, wispy shell (the
Veil) from its 300th year to its 3,000th. Each volume is the shell's radius over where VOL_FRAG puts that shape's shell
(the barrel's waist at 0.48 of it). Their star is drawn by its own layer (`uCore` 0), and while the shell glows the
worlds round it are drawn their real size (`BodiesLayer.bigHeld`: drawn larger, the far dwarf planets were dark specks on
the glowing gas). A catalogue star seen from tens of light years is still drawn by the near stars as it then is (a
neutron star: nothing to see), and the star field leaves its catalogue twin out (`StarFieldLayer.update`'s `hidePc`).

*The eye* (`LifeShow.view`, `App.frameLife`): the stage's home (the Sun's 3.2 AU; another star's biggest, or its
planets' widened orbits) until the shell is shown, then as far as the shell reaches (1.6 of a nebula's radius, along its
barrel's axis; 1.35 of a remnant's, its shock ahead of it), not during a supernova's flash (framed as the star was), held
once the shell fades (at 8,000 and 12,000 years: the Sun's nebula from 3.3 light years, Betelgeuse's remnant from 180),
then home over the first 60 % of the remnant's chapter, smoothly in the logarithm. The explorer's own zoom is kept, as a
share of that, and the eye goes no faster than e⁸ times nearer or farther a second (a Skip, a Replay: it goes there, it
does not jump). Closed far out, it flies back home.

## The showing, directed (9 Dec)

The owner found the showing bad: the star "expands, teleports back and expands again", "no very cool explosion", "the camera
movement always off". Filmed at 30 frames a second of the app's time on a phone, every one of those was there. What the showing
does now, and why:

- *Each step as long as what changes in it* (`LifeTimeline.stepWeight`). The formulae's steps change nothing by more than a
  tenth, so stepping through them evenly looks smooth, except where the star jumps: the helium flash takes a red giant of 186
  R☉ to 10.5 in one step (the formulae have no flash, only its outcome). A step is shown for max(1, Δlog R / 0.05, Δlog L / 0.08,
  Δlog T / 0.02) steps' time, at most 30; and a step from one burning chapter into the next worth 15 or more is a chapter of its
  own (`event`), 6 % of the showing, eased in and out: the flash is two and a half seconds of a red giant shrinking, named
  "Helium flash" and said ("Helium in its core ignites in a flash, and the Sun shrinks back from 186 to 10 times its size
  today."; only below HPT's M_HeF, 1.995 M☉). The step into a supernova's remnant is one step: the explosion is the showing's own.
- *No chapter more than four tenths of the burning star's part* (where there are three or more to share it), and the showing as
  long as its chapters call for: six seconds a burning chapter and fourteen for the end, from 26 to 40 (Betelgeuse burns helium
  and climbs the supergiant branch: 26 seconds, not 40).
- *The eye frames the star* (`LifeShow.view`): its radius a share of the view's half narrow side, 0.22 at the start and as its
  size to the 0.22 power after, from 0.15 to 0.45 (the Sun from 15 pixels to 90 on a phone, never a dot; a red giant two
  hundred times its size fills the view, its growth seen as the eye draws back), a world within two and a half of its radii in
  sight with it, the shell as far as it reaches. The eye's distance moves on a critically damped spring in its logarithm (3 a
  second), told how fast the framing moves (at most 8 e-folds a second) so that it keeps up with a growing shell; the explorer's
  own pinch is kept as a share of the framing. It does not fly out to frame the planets nor swing round above the ecliptic: it
  turns to the star if it is not looking at it, and is drawn in or back from where it was.
- *The nebula lifts off the star.* It begins where the star last began to shrink on its last chapter (its outer layers going),
  at its surface (its radius then, some 200 R☉), its age on a logarithmic axis from a hundredth of a year to 25,000 across the
  showing to the end of its chapter, glowing within its first half year, and drawn no fainter than a floor gain (the
  catalogued nebulae's falls as the eye is dazzled: by the hot core beside it the young nebula was unseen for its first years).
  After it the eye comes home over the first 60 % of the white dwarf's chapter, smoothly in the logarithm.
- *The supernova* (`StarShell.fireball`, `DeepSkyLayer` type 4). It begins from the star as it last was, not the step down to
  the neutron star (stepped through, that step had shrunk the supergiant to a dot first). The star's disc is white-hot as the
  shock breaks out (20,000 K, 10⁹ L☉) and sinks into the fireball over its first ten days; the fireball, the ejecta's photosphere,
  is drawn as hot gas: a churning ball filled to a ragged rim where it is densest, white-hot and cooling to orange through its
  plateau (60 % of the ejecta's edge speed out, 5,500 K, 10⁹ L☉ falling as t^-0.4 to a few times 10⁸ at a hundred days, then
  receding and fading within months), going over to the remnant's knots by its second year. The remnant fades to a quarter of its
  light by 30,000 years and out over the chapter after, the eye held on it (remnants are seen for some hundred thousand years).

