# Works everywhere: audit and plan (25 Nov 2026)

The owner asked for "general outer space ... consistent code ... God mode to work everywhere ...
general reliability across everything". This is the audit of where the app stands, and the plan.
It was measured on the build of `claude/friendly-hypatia-up418z` at 4107797, with headless
Chromium and software GL at 390x844 touch (about 3 to 5 fps, so timings are slow; no real phone or
GPU was used).

## Headline

- The physics core is already general: `src/sim/NBody.ts` says "two suns, a black hole and its
  companion are all the same to it". The layer around it is not.
- Powers are offered only when the selection is a Solar System `Body`. The gate is `App.ts`
  `if (sel instanceof Body && sel.valid)`, Add is `canAdd(Body)`, and the card hides the whole
  powers row (`Hud.ts`, `powers.hidden = !sel.mass && !sel.removable`) with no explanation.
- In a sweep of 22 places there were no console errors, "Go there" arrived everywhere, and every
  Solar System power worked with Undo. No power was offered anywhere outside the Solar System.
- Live physics is one global Solar System switch: its mark stays on after flying to another star.

## Support matrix

"S" means seen working in the sweep; "C" means read in the code but not driven.

Updated 25 Nov 2026 for step 4's first part (live physics for the planets of other stars,
`src/universe/PlanetarySim.ts`): "L" means checked in `scripts/live.mjs` block `exo` and
`scripts/everywhere.mjs`; "U" in unit tests (`tests/exolive.test.ts`). "Other star" there means a
star with planets (real or generated) and its own powers. Since 1 Dec 2026 a star without planets
has the same: a system of its own with none (`Systems.sandbox`), its mass worked out from its light
(`Planets.ts lightMass`) and said so on its Mass ("estimated from its light"); swept at Sirius,
Betelgeuse and Rigil Kentaurus (S), with a world going round Sirius by Kepler's law and a link
opened elsewhere to the same bits (U). A link or a save keeps the changes only round a star with a
name of its own (`App.keepable`): round one of the catalogue's millions with none, one the app made
up, or one of the catalogue of objects, it keeps the view and says so. And a black hole of the
catalogue has one too (`Systems.holeSystem`, 1 Dec 2026): the hole at its centre and its companion
star on its drawn orbit; Move, Add and Remove there (S at Sagittarius A* and Cygnus X-1, U), its
own Mass unchanged until live physics runs round it, then through it. And an asteroid of the belt
(the 75,000 points the graphics chip moves) becomes a world of its own when it is tapped or found by
its name (`App.beltWorld`, `src/universe/Belt.ts`, 1 Dec 2026): its card, its orbit line, Move,
Throw and Remove, its mass never measured (S at Eros: Move undone to the exact state, a link
reopened to it), its point no longer drawn while it is a world; its name, size and orbit agree with
JPL's (U). A comet is carried as a stand-in with no mass (`CometBody`, task/comet-powers).
And a double star whose orbit was measured (ORB6) and whose two stars the app has by name (83:
Sirius and Sirius B, Rigil Kentaurus and Toliman, Procyon and Procyon B among them) is one system for
both (`Systems.pairOf`): the primary at its centre, the secondary going round it on the published orbit
(drawn there while the system is in use), the pair weighed by its orbit and shared by their light (U:
the orbit against ORB6's own ephemeris to its last figure, a whole orbit of Sirius B in live physics).

| Power | Solar System body | Sun | real exoplanet | generated planet | other star | black hole | comet / belt asteroid | galaxy / nebula |
|---|---|---|---|---|---|---|---|---|
| Move | yes (S) | yes (S) | yes (L) | yes (L) | its star: yes (L) | yes, round it (S, U) | yes (S) | no |
| Throw | yes (C) | yes (C) | yes (C) | yes (C) | its star: yes (C) | yes (C) | yes (C) | no |
| Mass | yes (S) | yes (S) | yes (L, U) | yes, marked generated (L) | its star: yes, marked as known (L) | yes, a tenth to ten times, through live physics once it runs round it (L, U) | no: never measured | no |
| Size | yes where the radius is measured (S) | no, by design | measured in transit only (L) | no: generated | no, by design | no: set by its mass | no: no mass | no |
| Add | yes: anything (a moon, a planet, a star, a black hole) by anything with a mass, placed where the camera looks (S) | yes (S) | yes, in that star's own system (L, U) | yes, in that star's own system (U) | its star: yes (L, U) | yes, round it (L, U) | no: no mass | no |
| Remove | yes (S) | yes (S) | yes (U) | yes (C) | its star: yes (C) | yes (U) | yes (S: comet; C: asteroid) | no |
| Undo, Back to reality | yes (S) | yes (S) | yes (L, U) | yes (U) | yes (C) | yes (S, U) | yes (S) | n/a |
| Watch, Replay, Impacts, future path | yes (S/C) | yes (C) | yes (seen in the owner's pictures; C) | yes (C) | yes (C) | no | no | no |
| Live temperature | bodies with a measured Bond albedo (C) | n/a | no | no | no | no | no | no |
| Share the view | yes (S) | yes (S) | yes (fixed, share.mjs) | yes (fixed, share.mjs) | yes (S) | yes (S) | yes (S) | yes (S) |
| Share a changed universe | yes (C) | yes (C) | no | no | no | no | no | no |

Not every star with planets takes live physics (26 Nov 2026, after the review of 02ce231): 5
archive systems give no mass for their star and no measured orbit to weigh it by, and 291 of the
4,743 give a mass that a planet's measured orbit (size and period, both measured) disagrees with by
more than a fifth less or a quarter more (`hostMassOf` in `src/app/Systems.ts`). The archive
gathers its numbers from different papers; live physics from such numbers would fling the planet
off the orbit drawn. Since 1 Dec 2026 (the owner's fix list, #18) 251 of them are weighed by their
planets' orbits instead (`reweighed`: Kepler's third law from the innermost, the others agreeing
with it as closely, within three times the archive's mass), their Mass saying "(from its planets)"
and "The archive says ..." under the slider; HIP 57274 (the archive 0.29 Suns, its orbits 0.7)
keeps its three planets on the orbits drawn (tests/exolive.test.ts). The other 40 stay off, with
the reason in plain words (`disagree`): their orbits disagree among themselves too (Kepler-186: b
weighs its star at 0.36 Suns, c at 0.23), or weigh it beyond three times the archive's mass.
Within that bound a planet's orbit, once live, can still settle a little off its drawn line (55 Cnc
and HR 8799 at about 0.89). Two more for later: the archive's `pl_bmasse` is a minimum mass
(M sin i) for planets found by radial velocity, and the pipeline does not carry the archive's
`pl_bmassprov` that says so, so the card shows such a mass unmarked; and a star of the archive
later claimed by its catalogue twin gets a new system object while live physics still runs the old
one (rare: it needs the twin's tile to stream in after a change).

Why each "no": exoplanets (`ExoPlanet`) are not `Body` objects and move on Kepler rails with no
simulation state; other stars (`CatalogStar`) have no mass field; black holes have a real mass but
nothing builds a simulation with one, because `capture()` takes a `SolarSystem`
(`LivePhysics.ts`); comets and belt asteroids are not bodies; galaxies and nebulae have no mass
data at all.

## Defects found

1. **A shared link to a planet of another star reopened far away**, looking at empty sky: TRAPPIST-1
   e reopened 75x too far, 51 Peg b 15x, a generated planet 3,700x. Fixed. Cause, measured: the
   planet was found (and its system brought to a date) before `App.openScene` set the clock to the
   link's date, and a system is brought to the date only while it is in view, so the camera was
   put at the planet's place at the date of the page that opened the link. The first frame then
   moved the planet to the link's date, and `chooseAnchor` let the camera go (the planet had no
   view yet, so the camera was not "in its Hill sphere"), leaving it where the planet had been.
   Now `openScene` brings the system of the planet the link names (selected or at) to the link's
   date before the camera is set from it, and `chooseAnchor` keeps a planet the camera already
   rides with while it is within its Hill sphere. One path for every planetary system, real or
   generated. Checked in `scripts/share.mjs` (block `exo`).
2. **Search misses names people type:** "Alpha Centauri", "Alpha Cen", "Tau Ceti", "Eta Carinae",
   "HIP 9520", and generated planets such as "Vega b". "Sol" finds Solaris, not the Sun, and "ISS"
   finds Meissa and Larissa, not the space station.
3. **Picking:** the Milky Way can't be tapped at its centre, and tapping Andromeda's centre selects
   M32.
4. **Speed:** nebula and galaxy views ran 4 to 7 times slower than a star view (software GL only;
   to be measured on a phone).

## Special cases a general design replaces

- 56 `instanceof Body` uses (App.ts 25, Flight.ts 10, Walk.ts 5, Missions.ts 4, others).
- Share links and saved worlds key things by NAIF number (`SceneLink.ts`, `SceneWorld.ts`).
- One Sun assumed: `system.sun` in `Mover.ts`, `App.ts` (lighting, ambient colour, craft and comet
  tails), the ship's lamp.
- Solar System constants in `WhatIf.ts`: frost line 3 AU, nearest planet 0.1 AU, nearest sun
  0.3 AU, farthest 60 AU. These are wrong around a red dwarf such as TRAPPIST-1, whose planets sit
  at 0.01 to 0.06 AU.
- Looks chosen by name (`Body.ts` `isAirless`, `isGasGiant`; `oceans: name === 'Earth'`), which
  misbehave on any world with another name.
- `Powers.ts` is good news: pure arithmetic with no Solar System types, reusable as it is.

## Plan

Principle: one object model, one set of powers, physics fitted to each kind of object, and a
plain sentence where a power can't apply.

| Step | What | Who |
|---|---|---|
| 0 | A permanent "everywhere" browser test: a fixed table of places across space, the same checks at each (TASKS.md `task/everywhere-sweep`) | cheap model; Claude reviews the expectations |
| 1 | Quick fixes: the exoplanet share link (Claude); search names (TASKS.md `task/search-names`); galaxy picking (TASKS.md `task/galaxy-picking`) | mixed |
| 2 | One capability table, `powersFor(obj)`: the same buttons on every kind of object, disabled with a one-line reason instead of hidden (after the design lead's card lands) | cheap model; Claude reviews the wording |
| 3 | A shared object model for exoplanets and stars; string keys instead of NAIF numbers in links and saves (a v2 format that still opens v1 links) | Claude |
| 4 | Live physics for any planetary system (`SimSource`: the Solar System, Kepler systems from the archive, black holes) | Claude, the hardest part |
| 5 | Stars as touchable things; temperature from every sun | Claude, cheap model for card text |
| 6 | Black holes and their companions | Claude |
| 7 | Comets and belt asteroids as massless bodies | Claude designs, cheap model wires |
| 8 | Galaxies and nebulae: a clear message first; real masses only through the data pipeline | Claude |
| 9 | Replace name-based looks with data fields | cheap model with tests |

Real data only throughout: the exoplanet archive has masses with an "estimated" marker; galaxies
and nebulae have no masses, so no Mass power for them until sourced data exists.
