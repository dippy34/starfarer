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

