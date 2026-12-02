# God mode at the galaxies

The owner's fix list, #9: god mode was "still missing for ... galaxies". A galaxy weighed in our data now has Mass,
Move (and Throw) and Remove, and the Milky Way, M31 and M33 have a future of their own to watch: what the
measurements say happens to them over the next billions of years.

## What moves them

`src/sim/GalaxyDynamics.ts`, after van der Marel et al. (2012), "The M31 Velocity Vector. III. Future Milky Way–M31–M33
Orbital Evolution, Merging, and Fate of the Sun" (ApJ 753, 9; arXiv:1205.6865), section II.2 and appendix A, their
semi-analytic orbits, which they checked against N-body simulations:

- each galaxy is one Hernquist sphere (M_H, a); the pull of galaxy i on galaxy j at r is G M_i / (r + a_i)², as if all
  of j's mass were at its centre, with a core of constant density 2 kpc across;
- those pulls are not equal and opposite: the mass-weighted mean acceleration is taken from each at every step, so that
  the centre of mass stays still;
- Chandrasekhar's dynamical friction with the dragging galaxy's density and velocity dispersion (Hernquist 1990, here
  from the Jeans equation, one table for every scale) where the other is; Coulomb logarithm max[L, α ln(r / C a_s)]
  with their two fitted sets (α 0.15, C 0.17, L 0.02 for about equal masses; α 1, C 1.22, L 0 for a small one in a
  big one); a galaxy of a third or less of another's mass drags nothing of it (theirs: M33 drags neither; the third is
  this app's line between their two cases).

Halos (Paper II, arXiv:1205.6864, appendix A): an NFW halo of virial mass M_vir and concentration c_vir becomes the
Hernquist sphere with the same central density and the same mass within r200. Checked: their worked example (c_vir 10:
c200 7.4, M200/M_vir 0.84, a/rs 2.01; M_H/M_vir 1.354, which they print as 1.36), and their canonical scale lengths, 62.5
kpc for the Milky Way and M31, 24.9 for M33, from Klypin et al. (2011) eq. 10's concentrations (9.56 and 11.37, as their
table 2).

*Checked against their canonical run* (tests/galaxydyn.test.ts: their table 2's masses and velocities, M31 and M33
where Paper II puts them): M31's first pericentre 4.14 Gyr from now, 43.7 kpc off (their N-body 3.97 Gyr, 35.0 kpc;
their Monte Carlo of semi-analytic orbits 3.87 +0.42/−0.32 Gyr, 31 +38/−20 kpc), the swing out to 130 kpc at 4.76 Gyr
(theirs 172 kpc at 4.79), merged by their own measure (within 5 kpc for a whole Gyr) at 5.80 Gyr (theirs 6.29; Monte
Carlo 5.86 +1.61/−0.72); M33's first pericentre with M31 at 0.92 Gyr, 79.6 kpc (theirs 0.92 and 79.6). Tried and
dropped: the Coulomb logarithm in log10 (no merger in 10 Gyr), no drag on the Milky Way (none either), a weaker
logarithm (none): theirs, as printed, is the only reading near their results.

## The galaxies taking part

`src/app/GalaxyLive.ts`. A change to a galaxy begins the simulation for its group: every weighed galaxy within 1.5 Mpc.
The Milky Way, M31 and M33 move as measured: van der Marel et al.'s canonical velocities in the Galactocentric rest
frame (Paper II's frame: X from the Sun to the centre, Y the way the Sun goes round, Z north; the same axes as the
app's own Milky Way model). Any other galaxy starts at rest in that frame (its motion is not in our data). A galaxy not
weighed within 300 kpc of a member rides with the member that pulls it most, keeping its place by it (M32 by M31, the
Magellanic Clouds by the Milky Way: their own orbits are not in the data); one farther out stays where it is.

*Masses* (`public/data/galaxy-masses.json`, `pipeline/build_galaxy_masses.py`): the Milky Way, M31 and M33 as van der
Marel et al.'s canonical model (virial masses, concentrations, disc and bulge masses and sizes, tables 1 and 2). Thirty
others by their stars: z0MGS stellar masses (Leroy et al. 2019, WISE 3.4 μm; matched within an arcminute, scaled to the
app's own distance), their halos from Moster, Naab & White (2013) eq. 2 and table 1 (z = 0, M200 against the critical
density) and Klypin's concentrations. Their stars' mass is shared between disc and bulge as their light is in their
look. The card says which ("as van der Marel and others modelled it, 2012", "estimated from its stars' light").

## The stars

Each of the three heaviest members is drawn as 36,000 stars in all (14,000 on a phone or in a headset), shared by the
square root of their stars' masses, sampled from the galaxy's own look (`GalaxyModel.sample`, as its near star clouds
are; the Milky Way from its model's discs and bar: `sampleMilkyWay`), so that at the start the stars look as the
galaxy did. They are test particles (Toomre & Toomre 1972): each feels every galaxy's pull, its dark halo and bulge as
Hernquist spheres and its disc by Freeman's (1970) rotation curve of an exponential disc taken all round (with van der
Marel et al.'s disc and bulge masses the Milky Way turns at 239 km/s at the Sun, M31 at most 250, M33 at most 120:
checked), softened by 0.25 kpc and stepped a Myr at a time by leapfrog (with these a bulge in equilibrium stays so for
a Gyr: checked; at 0.1 kpc it needed 0.2 Myr steps). A galaxy's stars keep their places about its centre (the galaxies'
drawn look does not turn either) until another galaxy's tide at its edge reaches a hundredth of its own pull there;
then they are set going: a disc's on circles about its spin, a bulge's with the Jeans dispersion. The way a disc turns:
the Milky Way's, and M31's and M33's from the side of each coming towards us (Paper III table 1: the spins come out
32.6° and 76.2° from the orbit, as their table 2 says); any other galaxy's taken (not measured).

*Drawn* (`src/render/GalaxySwarm.ts`): each star a soft sprite carrying an equal share of its galaxy's light, in the
volumes' own units (the galaxy's model's brightness times its radius squared; the Milky Way's by its model's light at
M31's brightness for its light), its sprite as wide as the stars about it are apart (counted in cells of 1.5 kpc, each
the mean of the 27 about it), so the middle stays sharp and the outskirts and tails are a smooth glow. The volume of a
galaxy drawn as stars is hidden, and the Milky Way's stars are shown only from outside it, as its volume is.

## The clock and the powers

`src/app/GalaxyGod.ts`. The galaxies' own clock: billions of years go by while the date of everything else stands. A
change makes nothing happen by itself (as with worlds): Watch is offered, and plays at a pace at which the closest two
galaxies cross the distance between them in ten seconds (easing into a close pass), faster or slower from the Time
sheet. The clock chip says how far on it is ("1.1 billion years on · galaxy time"), the live pill too, and its sheet
what happened ("Milky Way and Andromeda Galaxy came within 130,000 light years of each other", "... have merged").
Mass: a tenth to ten times. Move: drag it across the view; let go it keeps its speed, goes in a circle round the galaxy
that pulls it most, or (a flick, or Throw) is thrown as fast as the finger went, a second of ours taken as 100 million
years (at most 3,000 km/s). Remove. Undo, back one change (the change that began it undone: nothing simulated); Back to
reality, every galaxy back to the last bit of its place. The Milky Way does not move: everything is seen from it (its
centre stays where it is, and with it the Sun and the sky as we know it); move the others.

## Galaxies of your own

`src/universe/MadeGalaxy.ts`, `GalaxyGod.make`. Add on a weighed galaxy's card offers a spiral, an elliptical or a dwarf,
made with as many stars as galaxies in our data of that kind hold (5e10 as the Whirlpool, Bode's Galaxy or M100; 1e11 as
Centaurus A; 2e9 as NGC 300 or NGC 55). Its size is the median of real galaxies with as many stars (Shen et al. 2003: the
SDSS z-band Sérsic half-light radius against stellar mass; late types eq. 18, early types eq. 17 with the coefficient of
their eq. 33, 10^-5.54, since table 1's 3.47e-5 makes them ten times larger than their figure 11): drawn by the same look
as the catalogue's galaxies (a barred spiral of type c, an E3, an irregular dwarf), whose light's scale is set so that it
holds half its light within that radius. Its dark halo is weighed from its stars as any galaxy weighed by its stars
(Moster et al. 2013). It is made at rest (in the Galactocentric frame, as a galaxy of unmeasured motion; beside a galaxy
that is moving in a simulation, moving with it), three and a half of the other's radii and two and a half of its own
away, seen where the interface leaves the view clear (0.6 of the way from the other to that part's edge, along its
longer side: above it on an upright phone), farther off on that line of sight where needed; a disc is turned 50° from
facing the eye, so that its arms show (`facing`: the catalogue's position angle and axis ratio for that turn). It begins the simulation, or joins one running (`GalaxyLive.join`: its stars added, always drawn as stars);
Undo takes it away for good (a joined galaxy's stars with it), and so does Back to reality; its card goes back to the
galaxy it was made beside. Its card says it is made ("Made: by you ...") and its mass as made.

## In a link or a save

A link (or a save, which is a link kept on the device) of a scene with the galaxies changed keeps their simulation
(`g=`, src/app/GalaxyScene.ts): which galaxy's change began it, the galaxies made (kind, number, beside which galaxy,
where in the sky and how far, how big and how turned, their stars), the galaxies' clock, and each member's centre as the
simulation has it: where (Galactocentric kpc) and how it moves (kpc/Gyr) to the last bit, its mass as a multiple of its
own, whether it is still there (merged or taken away), whether it is drawn as stars and whether they have been set going;
what has happened (closest approaches and mergers); and how each pair is watched for what happens next (whether they were
closing in, how long they have been within 5 kpc), so that a merger under way is told when it comes, as on the page that
sent it. It also keeps what was changed and when (the journal: each change is made while the galaxies' clock stands, so
at one moment; for each, the members it left otherwise, as it left them), so that the page that opens it can go through
it all again. Not each star.

Opened, where stars had been set going (pulled out of their places by another galaxy's tide), it is gone through again
from its start: the group begun as it began, each change made again at its moment, each galaxy made joining when it was
made, at speed (a few tens of milliseconds of stepping a frame: 7 billion years of the Local Group with its stars set going
are 4 s of stepping with a phone's stars, 11 with a computer's), the watch chip saying how far ("Replaying: 1.2 of 3.4 billion years") with Skip. The stars are drawn
as the sender's were (the same samples, where the two pages draw as many: a phone fewer than a computer), so they go
through the same tides and are flung into the same tails: in the unit check nearly every star ends where the sender's is.
At its end every centre, the clock, what has happened and how each pair is watched are put as kept, to the bit. Where
nothing had been set going there is nothing to go through: it is put at once, the stars laid out about their galaxies.
Skip (or any change made meanwhile) puts it at once too, the stars laid out afresh there, set going where they were. So
from there the galaxies go on exactly as on the page that sent it (their centres feel only one another). Time waits,
Watch offered; nothing to undo; what was changed goes on into the page's own links. Galaxies made on the opening page
before are taken away for good (they never join a simulation again: `GalaxyLive.away`).

It is read as a stranger's: every count capped (16 galaxies made, 64 members, 32 lines of what happened, 64 changes:
more and none is kept, and it is put at once), every number in
range (a place within 100 Mpc, a speed below light's, the clock within 100 Gyr, a mass within Mass's range), every name of
a known form, each galaxy once; a galaxy it names that this app has not got, or a group that does not come out as it says,
refuses the link in a few plain words and leaves the page as it was.

## What it leaves out (also in the app's live sheet)

Each galaxy's dark matter keeps its shape (it pulls as a whole and is slowed, but is not torn); the stars pull nothing;
gas, dust and the new stars a collision lights up; the expansion of the universe; small galaxies with no mass in our data
ride along; which way a galaxy turns where not measured; a link or a save keeps each galaxy and every change made, not
each star: opened, it is played again from the start, the stars drawn afresh (Skip lays them out afresh at the end).

Newer measurements (Sawala et al. 2025, arXiv:2408.00064, with Gaia DR3 and HST) give M31 a larger sideways speed
(most likely 76 km/s, against van der Marel et al.'s 17 to 28): with them a merger within 10 Gyr is about as likely as
not. The future shown is the 2012 model's, said so on the card.
