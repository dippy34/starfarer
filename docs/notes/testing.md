# Testing: which browser suites to run, and where

The checks are the same everywhere; what this note decides is how many of the browser suites a
change needs and on which machine they run. Nothing here removes or loosens a check: the full set
(every suite in `FULL` of `scripts/affected.mjs`, the list in HANDOFF.md "Checks before every
deploy") stays the gate before a large push.

## In short

1. `node scripts/affected.mjs --base origin/claude/friendly-hypatia-up418z --why`: the suites your
   change can affect.
2. `node scripts/remote-test.mjs --name <you>` (in the background): those suites on GitHub, a runner
   each, results and pictures in `out/remote-<sha>/`. Add `--suites all` once per batch, when no
   other full run is in flight.
3. Locally, only when you need to watch a suite or GitHub is busy: the 3-suite cap below.

## 1. Choose the suites

    node scripts/affected.mjs --base origin/claude/friendly-hypatia-up418z --why

prints the suites the change since that branch can affect (committed and uncommitted files), and
with `--why` which file picked each. `node scripts/affected.mjs <files...>` does the same for a
list of files; `--all` prints the full set.

The map is coarse on purpose and errs towards running more:

- a file it does not name under `src/`, `public/`, `index.html`, `package*.json`, `vite.config.ts`
  or `tsconfig.json` picks the **full set** (everything goes through `src/app/App.ts`);
- the loading screen, `scripts/lib/browser.mjs` and the workflow file pick the full set too;
- a suite's own script picks that suite; `scripts/lib/touch.mjs` the suites that use fingers;
- areas with a clear owner pick their suites: the ship (`src/game/`, the ship's physics) picks
  flight, game, ship, vr, verify, walk; the ground picks walk, terrain, touch, flight, verify; live
  physics and the powers pick live, whatif; the interface (`src/ui/Hud.ts`, `styles.css`) picks
  every suite that taps or clicks it; and so on (the rules are at the top of the script);
- docs, unit tests (`tests/`), the data pipeline and the trailer pick none.

When you add a suite, add it to `FULL`; when you add a file that clearly belongs to an area, add
it to that area's rule (or leave it: unnamed files run everything).

**Run the affected suites** for each change while you work. **Run the full set** (`Suites: all`
below, or every suite locally) once per batch: before pushing a large change, before a deploy you
care about, and whenever the map's answer surprises you.

## 2. Run them on GitHub (preferred)

Every suite gets its own 4-core runner, all at once, instead of sharing this machine's 4 cores:

    node scripts/remote-test.mjs --name <you>                 # the affected suites of HEAD
    node scripts/remote-test.mjs --name <you> --suites all    # the full set
    node scripts/remote-test.mjs --name <you> --suites "flight walk"

It pushes a commit with the files of HEAD (committed work only; your branch does not move) to your
test branch `claude/test-<you>`, which runs `.github/workflows/browser-tests.yml` (build once, then
one job per suite), waits, downloads each job's log and pictures to `out/remote-<sha>/<job>/` (or
`--out <dir>`), prints pass/fail per job with the failing checks, and exits 0 only if every job
passed. It takes about as long as the slowest chosen job plus ~3 minutes (build, browser setup).
Run it in the background.

- **One full run at a time, for everyone.** The account runs about 20 jobs at once, shared by all
  helpers *and by the live site's deploys* (deploy-pages.yml): a full set is 19 jobs. Start a
  `--suites all` run only when no other full run is in flight (look at
  https://github.com/dippy34/starfarer/actions or `mcp__github__actions_list` `list_workflow_runs`),
  once per batch before a large push. Small runs (the affected suites, `--suites "a b"`) are fine
  alongside one full run.
- **Cancel what you supersede.** A push to your test branch cancels the run still going on it (the
  workflow's `concurrency`), so a new trial replaces the last one by itself. To stop a run without
  starting another: `node scripts/remote-test.mjs --name <you> --cancel` (it pushes a `Suites: none`
  commit). Neither the GitHub API's cancel nor deleting a branch works from this container (both
  HTTP 403), which is why each helper keeps one test branch instead of a new one per run. For a
  second small run alongside your first, give it its own branch with `--lane <x>`.
- The longest suites run in parts, one job each (`PARTS` in `scripts/affected.mjs`): walk as
  `walk-touch`, `walk-desktop`, `walk-vr` (its own modes; `all` is the three), flight as
  `flight-desk` (1-12) and `flight-phone` (13-16, `FLIGHT_ONLY=desk|phone`). The parts together are
  the whole suite.
- `--suites` writes a `Suites:` trailer into the pushed commit (`all`, `none` or suite names); without
  it a `Suites:` trailer in HEAD's own message counts, else the map's choice for the change against
  `claude/friendly-hypatia-up418z`.
- To show that a new check fails on the app as it was before its fix:
  `node scripts/remote-test.mjs --name <you> --suites interact --old <commit before the fix>` runs
  today's scripts against the files of that commit.
- The workflow runs only on `claude/test-**` branches. It cannot deploy (deploy-pages.yml runs on
  `main` and `claude/friendly-hypatia-up418z` only) and has read-only permissions and no secrets.
  Artifacts are kept 3 days.
- `remote-test.mjs` is not a browser suite and does not count towards the local cap (below); it
  also renames its process to `remote-test`.

**The same browser and fonts as here.** The runner uses this container's browser build, Chrome for
Testing 153.0.8010.12 (`CHROME_VERSION` in the workflow; `/opt/pw-browsers/chromium --version`
here), driven by the pinned `@playwright/test`, with the same SwiftShader flags, on Ubuntu 24.04 like
this container (Playwright 1.56 cannot install its system libraries on 26.04, today's
`ubuntu-latest`), and with this container's fonts: Inter, and the fontconfig rule that makes Inter
the system-ui and sans-serif font (the interface asks for Inter; without it the text is DejaVu,
wider, and layouts and taps land elsewhere). With Playwright's own Chromium 141 and without those
fonts, walk's t2 and t3 failed there and passed here; with both, they pass there too. If the
container's browser or fonts change, change the workflow with them. (`CHROMIUM_PATH` unset, the
scripts fall back to Playwright's own Chromium: that works, it is just not this browser.)

**No pixel baselines.** No suite compares with pictures stored from an earlier run: every
measurement is made within the run (a frame against the frame before, a picture against the same
scene drawn another way). So nothing has to be kept per machine; and a picture taken there is not
to be diffed against one taken here.

**Not the same machine.** A runner's 4 cores are its own, but its frames are not uniformly faster:
verify's scenes draw 3-4x faster there than here under load, while walk, terrain and flight's deep
space ran 1.5-3x slower (a frame a second or two is usual there for flight, the Moon's ground and
the walks), and runners differ from one job to the next (Intel and AMD parts).

**Count frames, not seconds.** Most of the runner-only failures found so far came from one thing: the app
counts its time in frames, and a check that waits seconds for what takes frames passes at sixty
frames a second and fails at one. A frame is at most 0.1 s of the camera's and the ship's controls
(its easing, the flip of an autopilot, an ending's 45 frames), at most a second of the clock's and the
live-physics watch's, and the autopilot's warp is a share of the time to go a frame. So: wait for the
state, with a long bound (ten minutes; a suite's own steps are the measure), never for a number of
seconds; and where a check needs a state to *last* (a watch that is on, a toast, a ship that has not
yet fallen), hold it, or count from when it began.

**SLOW_FRAME_MS=n** (scripts/lib/browser.mjs) holds every animation frame of every page for n ms before
the app's frame runs: `SLOW_FRAME_MS=1000 node scripts/<suite>.mjs ...` is a runner at a frame a
second, here. It reproduced the live, interact and touch rows below before their fixes and shows them
passing after (the sections that are long at that rate can be run alone: `LIVE_ONLY=watch
LIVE_KINDS=desk`). A flake that does not show at 1000 may at 300 to 600: try several.

Checks that were the test's and are fixed (from the test-health pass of 23 November, against this
container; none loosened). The numbers are GitHub runner runs, github.com/dippy34/starfarer/actions/runs/<number>.

| check | was | cause | fix and the run after |
|---|---|---|---|
| ship: sideways "orbit lines, the path and its tags never draw over the ship" and "the ship is lit by the Sun" | fail here and there (n 90 and 85 against floors of 100; the answers were right) | since 0fce693 the Earth's card has a Size row and a temperature line: sideways the ship is framed in the strip over the card, which got shorter, so the ship is smaller and has fewer pixels to sample (n 131 and 122 up to 35fc045; 45206153137, 45211759470). Not the three "sideways" checks of ce1fa02, which 485b327 and 94f9dae fixed | measured with the card put away, as the bracket check beside them is (n 692 and 429, floors as they were); "on the screen, under nothing" and "no name over the ship" still with the card on. 45243068805: 33/33. The ship is about 100 px wide there with the card open: a known trade-off, HANDOFF.md |
| live: "the Moon's month" (phone and desk) | fail there and on the base (45206153137, 45216536036), pass here | the card said "a circle 738,670 km out" only where the orbit's two ends agree to the kilometre, else "nearly a circle, 738,670 to 738,671 km": the Sun pulls the Moon about 7e-7 off its circle in seconds, so the wording came by a rounding | app: an orbit under the stretch the details call 0 (e < 0.0005) is a circle in words (`orbitWords`); unit test. 45240361435: live 184/184 |
| flight-phone: the sky names "more than 50 names looked at" | 50, 51 or 52 from run to run, here and there (45230593811) | from the ship's first view, mostly Earth and dark, 1 to 6 names a screen: the floor sat on the edge of what there was | the eye is turned to Orion's belt first: 129 names, floor as it was (45242874244) |
| flight: "arrives at the star" (Rigil Kentaurus) | pass here (538 s under load), fail there: 7.3e9, 5.1e9, 4.5e12 m short with the autopilot braking (45206153137, 45230593811, 45211759470) | still the runner's pace, now measured: the flight is about 1,150 frames (a flip at x1 in steps of 0.1 s, a warp of a twentieth of the time to go a frame) and the loop gave it 900 s | waits for the arrival: up to 4,600 frames and an hour. 45248014161: arrived after about 1,017 s, flight-desk 26/26 |
| flight and game: a gentle drop is a landing (the Moon) | CRASHED there one run in three, 25.2 and 15.8 m/s in two of six probed (45206153137, 45242874244) | the ship is set 12 m over the coarse ground seen from 5 km up; the terrain is built finer under it, and the ground moved by +14 to +33 m and by -65 and -184 m while it fell, several frames of 2 to 3 s there (HANDOFF.md "Ground and level of detail") | the checks hold the ship at 12 m, time paused, until the terrain's jobs are done and the ground steady for 8 frames. And the app: a ship low over refined ground rides with it (`GroundRide`), flight.mjs 7b. 45248014161: flight-desk 26/26, game 21/21 |
| flight: after the crash, respawn in a safe orbit | fail once there ("pe -1,735 km", still the crash; 45211759470, 45242874244) | the ending counts 45 frames: about 120 s over the Moon there, in a wait of 120 s | the wait is ten minutes |
| flight-phone: with the drive too weak to climb, Go there says so (two checks) | fail there (45242874244) | the ship is boarded 2 km over the Earth and falls; a frame there is up to a second of flight, so it had hit the ground (59 m/s) before the notice was read | time held while the check is made. 45252506409: both pass |
| flight-phone: the instruments say so while it climbs | fail once there (45252506409) | read once, at the first frame of the climb, they still said "Autopilot: turning" | read through the climb until they say it; 45262156702: 66/66 |
| flight: More, How to move (scrolls to the help) | fail there (before ce1fa02's notes) | a fixed 800 ms for a smooth scroll that, at a frame a second, had not begun | waits for the scroll (a3a8655); "How to move" is first in More again (68982f7) |
| live: desk, Stop ends the watch | "crash" under load here (ce1fa02), pass there lately | the watch counts its 15 s in frames of a second at most, the camera eases in steps of a tenth: at a frame a second the watch is over after 15 frames, before the camera has finished easing out, and the Stop button is gone: Playwright waits "element is not visible" and the suite ends. Reproduced at SLOW_FRAME_MS=1000 (twice, also with a Replay before it) | Stop is pressed on a watch held on (its countdown set high; Replay if it is over already). At 1000: passes. 45262156702: passes |
| interact: time acceleration "Δ 1.00 d"; the flights to Mars, Sirius and the space station | fail now and then there (45216536036: Δ 1.00 d; the 60 s and 120 s waits) | the clock advances a second of its rate at most a frame: two seconds are one frame there, one day; the camera's flights are 60 frames and more, a minute and more there. Reproduced at 1000: the suite ended at the first wait | the day-a-second check waits for the two days; the flights' waits are bounds of ten minutes. At 1000: goto Mars passes, Δ 3.00 d. 45262156702: goto Mars, Δ 2.48 d, the camera's co-move pass |
| touch: photo mode "the centre is the middle of the screen" | fail once there (45263636238; the two other runs and every other check passed) | waited for the centre within a pixel of the middle, then three frames, and asked it to be exactly the middle: it is set there within 0.05 px after some frames, three at a frame a second and many at sixty | waits for it to be exactly 0. touch 99/99 on the runner after (45272797197, with the Save a picture fix) |
| touch: Save a picture says where it went, "still to be read three seconds on" | fail at SLOW_FRAME_MS=800 here (toast: null) | three seconds counted from the download, which is a frame, a second or more, after the toast went up (a wall-clock toast) | counts from when the toast went up |
| touch: sideways "a sheet fits the height and scrolls inside" | its foot at 398 of 390 px, twice there (45647209362, 25 Nov; 45725502491, the tab bar at 1bb042e) | an open sheet slides up 18 px as it comes (`sheet-in`, styles.css): 398 is its resting foot, 380, plus those 18 px. The box was read two frames after the tap, before the slide had run. At rest it fits (top 62, foot 380, here) | read once the sheet's opening animation has ended (at most 2 s), the bounds as they were. 45732051951 (touch at 4bcc8a7): passes |
| live: phone, "the Time sheet's buttons do not move when live physics is on" | Faster at (237, 719), then (237, 714): 5 px (45725502491, the tab bar at 1bb042e) | the same slide: both boxes were read two frames after the Time sheet was opened, the first still 5 px on its way | both read at rest (`atRest` in scripts/lib/browser.mjs, which the sheet check above now uses too), the bound as it was |
| share: phone, "the card's prediction … reads the same on both" and "a damaged save … its prediction too" | the prediction read "" in the reopened page (45725502491) | not a flake: a defect of the tab bar's first version (1bb042e). Upright, the new row of action keys stood above the open card, in the middle of the little view left, over the world framed there: the check's finger, put on Mars to hold it, pressed "Turning around it" instead (its picture shows "One finger looks around") | the app: upright, the action keys step aside while the card is open, as they already did while its details are read |
| whatif: the made moon's details (both kinds) | locator.click on `[data-info]` timed out, "element is not visible" (46141843086, 28 Nov) | not a flake: the card's new layout (task/less-on-screen). A world still being placed has its card in `making`, which hides Look at, Share and Info; the old chevron ended the placing and opened the details in one tap | `details()` ends the placing with the card's name first, then opens Info; here 35/35 |
| live: phone, "the date runs back" after the log (jupiter block) | `.transport [data-act="reverse"]` not visible, the suite ended (46141843086) | not a flake: the pill now opens live physics' own sheet, not Time | the pill's sheet is shut and Time opened before Reverse and Pause |
| flight-phone: More's order; "Fly my ship there" and the two after it | "How to move" was not first; the tap on More's ship row boarded nothing (46141843086) | not a flake: the ship's row is More's first now (task/less-on-screen), and More keeps where its list was scrolled to (the check before scrolled it down to the start menu), so the row's centre was off the list | the order check pins the ship's row first and How to move next; the row is scrolled into sight before each tap, as the Spaceship switch already was |
| live: phone, "held sideways, Watch moves nothing" | Jupiter at (843, 108), outside the clear part 468-836 (46141843086) | a search flies to what it finds, and the step pressed the flight's Stop: on a runner that came half way (975,243 km), Jupiter off at the screen's edge; here the flight was over first (171,279 km, Jupiter at (654, 225)) | the step waits for the arrival instead of stopping the flight half way |
| live: desk, the rate of time asked for (jupiter block): Io's orbit, Ganymede's details, time 39 years back | Io never went round, 346,041 h back (46141843086, cancelled run 46146510590) | not a flake: `rate()` read the Time sheet's line, which in live physics too slow to keep up says "1 hour a second asked, getting ...", and pressed Faster sixteen times | it reads the rate asked for (802c198); desk 168/174 then, these passing |
| live: desk, "Move: a finger takes TRAPPIST-1 e a third further" and Back to reality after it | the drag took nothing (46155946232, 46157005934) | not a flake: the eye was put where e was clear of the card as it was then; with Move's panel open (task/less-on-screen's taller card) the card stood over e at a desk | the eye is put again with Move's panel open; here 11/11 (phone and desk); there 46166554710: live-desk 174/174, live-phone 175/175 |
| live: desk, the black holes' "Real mass and Undo put it back" and the link after it | the pill was gone, `scrollIntoViewIfNeeded` timed out (46155946232, 46157005934) | not a flake: a hole's mass is undone from the pill for a minute (no live physics behind it); at a frame a second the shadows measured between outlasted it | at a desk Undo is Ctrl+Z (c0c4e6e); here 19/19; there 46166554710 as above |
| touch: "the keyboard's coming and going (the page's height changing with nothing to say so) squashes nothing" | 46195928221 (28 Nov, the check's first run): the canvas stayed 390 x 844 | not a flake: the check raised the body's foot, which its fixed `height: 100%` overrides, so nothing changed size. It now raises the foot of `#stage`, the fixed box that holds the view: without the fix the view stays drawn at 844 px tall in a 504 px box (ResizeObserver taken away in the page), with it the drawing follows (e91ccd6; touch 133/133 here) |
| share: phone, "looks the same way (to 0.001°)" and "the same selection and camera" | 46195928221 (28 Nov): 0.052°, a pitch | not a flake: the canvas's own resizing (new that day, for the keyboard) measured the room above the card again a moment after the start, and the aim changed without the view turning with it. `App.resize` now turns the view with the aim (65fae95): 5e-6° here |
| exposure: "M87*: its colour holds" | 46195928221 (28 Nov): blue to red 0.36 to 0.56 | not a flake: Go there now comes in 45° over the disk (round shadows), and the colour of the measured square follows what fills it, smoothly and the same both ways (0.365 at 50,000 radii, 0.559 at 2,600, 0.362 back out). The colour is checked from 14° over the disk, where it was set (0.50 to 0.55 here); the new scene 'hole-round' checks the round shadow from Go there (Sagittarius A* x1.02, M87* x1.05; from 10°, as before, x0.64 and x0.61) |
| everywhere: solar, "Moon: all five powers are thumb-sized; the expected ones work and every other tap shows a short reason" | 46246962936 (29 Nov): Add worked on the Moon, where the list had it off | not a flake: since that day anything can be made by anything with a mass (the owner: "whatever I want, whenever I want, wherever I want"; `WhatIf.canAdd`) | `POWERS.moon` has Add, as the support table (docs/notes/works-everywhere.md) now says; every other power still needs its own short reason, as strictly as before |
| whatif: a moon made by the Earth, "the camera has not moved" | the check's first run, 29 Nov, here: 124 km | not a flake: the camera rides with the Earth, and time may run while the moon is made; the check measured from a fixed point | measured from the Earth (547864a), to the same bound |
| live: phone, "it is on the orbit promised: a circle round the Sun in the plane of the planets ... 0.55 of the way to the eye" | 46246962936 (29 Nov): 0.999 of the eye's distance, 14.78° from the Earth's plane | not a flake: on a phone the plan's place was out of the clear part of the view, and since that day what is made goes where the eye looks instead (the camera no longer comes out to it) | the check pins both ways (`App.madeWhere`): on the plan's circle exactly as before where that is in sight; else in sight, a circle round the Sun, the way the planets go, and its distance said |
| live: phone, "a second sun is made the same way ... the two go round each other" | 46246962936 (29 Nov): Sun 2 at 2.04 AU, neither going round anything | a bug: put where the eye looked, it was set going round what held sway there by a small body's measure, the Earth, and flew off | `LivePhysics.swayAt`'s `heavy`: what is made goes round something at least as heavy as itself, as the simulation pairs them; unchanged check |
| live: phone, place, "dragged out half as far again and let go: on a circle round the Sun there" | 46254008772 (29 Nov): the script stopped (TypeError in touch.mjs: the place half as far again had no place on the screen) | a bug: a world made with its planned place and the Sun both out of sight was put just in front of the eye, so the plane it is dragged in, through the Sun, held the eye: seen edge on, it could not be dragged, and the place half as far out was behind the camera | made where the line of sight meets its plan's plane, through what it is made by, if near enough, else where the line of sight passes nearest it (on a phone with the card open the clear part is a strip over the Sun, and the plane is 5 AU off from there); the check now fails, saying so, instead of stopping, when a drag's places are not on the screen |
| whatif: phone, "it is in sight, by the Earth, on a circular orbit round it, and the camera has not moved" | 46259450311 (29 Nov): 1.50 radii out | a bug: a moon put where the line of sight passes nearest the Earth was kept only 1.5 of its radii from it | made where the eye looks, a moon is no nearer than its plan's nearest (`WhatIf.moonNearest`: three radii, and a tenth beyond the Roche limit); unchanged check |
| live: place, "a planet is made and waits to be put in place ... and says how" | 29 Nov, on purpose | a tap in the open puts what is being made there (`Mover.tapTo`); the help says "Tap or drag it where you want it, ..." | the check pins the new words, as strictly; a new check taps the clear part of the view and finds it there to the pixel, on a circle round the Sun, time still waiting |
| walk: touch, "w7: B over the open sea comes down into the water, swimming" | here, 29 Nov, the landing spot's first run on a phone: on the beach | a bug: whether it is over the sea was read where the low Sun had taken the search, a few heights east of the eye, onto the beach | read straight below the eye (`Walk.landingSpot`); unchanged check |
| live: exo, "TRAPPIST-1 e's card offers Mass, Size, Move and Remove (Add says why not)"; unit exolive and powersFor, the same of other stars' planets and stars; everywhere, TRAPPIST-1 and the planets of other stars | 29 Nov, on purpose | Add works round other stars since that day (the owner: "When I was selected on a solar system before, it won't let me place a black hole wherever I want") | each now has Add working, and at the most made worlds says why not, as strictly; new checks make a black hole there (live exo and create, unit exolive) |
| live: place, "a planet is made and waits to be put in place ... all in sight on it; the new world is in sight, clear of the card" | 29 Nov, on purpose | the clear part of the view must be clear of the card (beside it or over it, not the whole view), and Done, how to put it and the mass slider in sight on the card | stricter: on a phone the card for making a world took the lower 60% of the view, the strip over it was too small to count (`freeArea` gives the whole view then), and the world was made behind the card with the check passing; the card now keeps to the lower 42% (styles.css `.card.making`) and the world is made over it (`Hud.makingArea`) |
| live: empty, on a phone at 390 x 664, "A star made from nothing: in sight, clear of the card ..." | 29 Nov, on purpose | the block runs at an iPhone 13's size in Safari (its bars take 180 of the 844 points), and the star must be clear of the card, with Done, how and the slider in sight | the least room a phone gives: there the owner's star was made behind the card |
| live: made, "its mass reads 1 Jupiter ..." | 29 Nov, on purpose | on a phone Done is tapped before Mass | the five powers step aside on a phone while a world is put in place (Mass was reached through the card covering the world) |
| live: phone, made, "...and beside it a picture of the world as it looks, drawn and in sight in the card" and "its Colour slider ... dragged half way along" | here, 29 Nov, the shorter card's first run | a bug: the look (New look, rings, Colour, the picture) came after the name and the typed mass, below the fold of the 42% card; it now comes right after the mass slider |
| live: desk, place, "a second sun made as light as a star can be is a red dwarf" and "a sun made, its mass changed later with Mass" | here, 29 Nov: "1 Sun", the name field selected | a bug: standing on the foot of the view, the card grew upward when a line under its controls came (the orbit it is on, what the look ahead finds), and the slider moved from under the pointer about to take it; the card now keeps one height while a world is made (styles.css `.sheet.card.making`). A new world's panel also opens at its top (`Hud.placeKey`) |
| live: phone, made, Mass pressed after Done (`scrollIntoViewIfNeeded`: "element is not visible" for 30 s; the suite ends) | 46326788391 (29 Nov) and 46334832116 (30 Nov); never here, even with SLOW_FRAME_MS=1000 | not a flake of the app: Done is taken at once, and the card drawn again in the app's next frame, folded to its bar. Pressed before that frame, on a runner's slow ones, Mass was looked for on the card still open and laid out for making, so `openCard` did not unfold it; then the frame folded it | the check waits for Done to end the making and the card to be drawn without it before Mass is pressed, as every other Done in the suite waits for frames; stricter: a new check, "Done ends its making, and its card is drawn again without the making layout", within 20 s |
| live: empty, "A star made from nothing: called New star, in sight, clear of the card ..." | 30 Nov, on purpose | a star made from nothing in an empty universe is "New star" (the next "New star 2"), as a planet is "New rocky world": it was "Sun 2", there being no Sun there | stricter: the name is pinned; and a new check after it, a save of the empty universe opened in a new page: only what was made in it, the new star the one sun, no belt (here 11/11, phone and desk) |
| touch: "first time on a phone: how to play in three steps (tap something, Go there, Create), and how fingers move the view in a line, all in sight" (was "first time on a phone: the gestures are explained") | 30 Nov, on purpose | the first card is "How to play": a tap, Go there and Land, Create, then the gestures in a line (it had said only how fingers move the view) | stricter: the title, the three steps' words, the one line of the device's gestures and the card in sight are pinned |
| start: "the first time at a desk, how to play in three steps in the words of a mouse (click something, Go there, Create), and how it moves the view" | 30 Nov, new | at a desk the first visit shows the same card in a mouse's words (it had shown only a line of keys; later visits still do) | a new check |
| share: saves, "Save this scene keeps it on this device, and More lists it with a name and a date" (now "Save this scene asks for a name ..." and "saved under the name typed ...") | 30 Nov, on purpose | Save this scene asks for a name first (the owner's "go" to names for the universes saved): its field holds the name it would be given, chosen to type over or keep | stricter: the field (a thumb high, 16 px text, focused, its name chosen), a name typed with spaces to spare saved tidied, listed by it, the field put away and no key typed reaching the app; a new check, Cancel saves nothing; the storage-full and private-browsing steps press the form's Save |
| unit livephysics: "two bodies that meet become one ..." (now "... that meet slower than their escape velocity become one ...") | 1 Dec, on purpose | worlds that meet faster than their escape velocity break (src/sim/Breakup.ts): the Moon sent at the Earth at 10 km/s met it at 14 km/s and broke | the Moon now falls from rest (it meets the Earth at 9.9 km/s, under the 11 km/s of the two, on 22 September): one body, the merge, the speed under escape, the words and the date pinned; its volume the two's less a disk's, which so nearly head on is under a thousandth of the Moon |
| unit livephysics: "a world made larger is easier to hit: the Moon sent past the Earth two of its radii from its centre misses it ..." (now 3.1 radii) | 1 Dec, on purpose | at 2 radii the Moon passes inside the Earth's Roche limit (2.9 radii) long enough to be torn apart by its tides | the nearest point at 3.1 radii, outside it: a miss at the Earth's size, and at three times it a graze, which breaks as a hit and run (pinned: the Moon flies on) |
| unit livephysics: "doubling Jupiter's mass shortens its moons' periods ..." (now "half as heavy again") | 1 Dec, on purpose | twice as heavy, Io keeps its speed and its orbit dips to a third of where it was, inside Jupiter's Roche limit: half a turn on it is torn apart (tests/breaking.test.ts has the tides) | 1.5 times: the period from the state, as Kepler's law gives it, pinned; its ratio 0.52 to 0.54 (√(0.75³/1.5) = 0.53); a turn to within 1% |
| unit powers: "says what a hit was ... and what a rule of thumb says, labelled" (now "... and what the hit made of them") | 1 Dec, on purpose | the card says what the simulation made of the two (Leinhardt & Stewart's outcome): no prediction, no "not simulated yet" | the words pinned exactly for four hits (partial accretion, a disruption, a hit and run, a merge) and for a world into a star |
| live: hit, "a card says what the hit was ... a labelled prediction, and that breaking apart is not simulated yet" | 1 Dec, on purpose | the card says what the hit made of the two; the slingshot's Mars meets the Earth at 9.4 km/s, under the escape velocity of the two (11 km/s): one world, and the glancing blow leaves a disk of debris round it (faster hits break: tests/breaking.test.ts) | the card's new words pinned ("Slower than their escape velocity: Mars is part of Earth now. A disk of debris goes round Earth."); new: no pieces, a splash and a disk drawn (thousands of pieces), the screen round the Earth glowing with them after the flash (13.7 to 175 of 255 here); the challenge "Crash two worlds together" done (it looked for the old words of a hit, and would have stayed undone); Undo takes Mars back and the clouds away |
| live: jupiter, "Jupiter is about twice as heavy and says so, and Io is on a new orbit", "Io goes round Jupiter in the time Kepler's law gives ... far less than before" and "Metis fell into Jupiter ... it is told how fast" | 1 Dec, on purpose | twice as heavy, Io's orbit dips inside Jupiter's Roche limit and it is torn apart half a turn on; and the news of a hit says what it made of the two | the slider to half as heavy again (1.35 to 1.7 read; Io's orbit stretched past 0.25, its period still within 3 % of Kepler's, under 0.62 of what it was: 0.53 at 1.5); Metis's news pinned: "... Slower than their escape velocity: Metis is part of Jupiter now." |
| touch: sideways, "a black hole is drawn where it is projected ... its shadow dark on it, and no shadow where it would be if it were drawn without the offset" | 46387641810 (30 Nov, 7aa28e2, the first-minutes change; 132/133): the shadow 45.6 against half of 88.9, where it would be drawn unshifted (a near miss: the other three conditions held) | not reproduced: the same code passed here (133/133), and the code after it (cf5f506, with it) passed on GitHub (46397226568); the spot where it would be unshifted came out darker than the 150 or so the check was written against | nothing changed; to be watched |
| exposure: "the disk of Cygnus X-1: nothing burns out while it leaves the frame" | 6.9 % and 7.0 % burnt against a limit of the look at it + 2 % (4.5 and 4.8 %) here, 28 Nov | the same code read 5.1 to 6.0 % in four more runs, two with the far Sun's `pointHold` (428503a) and two without: the wide disk's far side comes into the frame at 120 degrees, and what of it is white varies by about a percent from run to run, at the limit's edge | none yet: a flake at the edge, not a change (the code is the same for this scene with or without 428503a: its suns are a disc 265 px wide and the Sun 2 kpc off); open |
| touch: "pinching the other way lifts off again, and the camera stays up" | 1.6 m (once 3.3 m) both times, in most runner runs from 26 Nov: 45725502491 (1bb042e), 45732051951 (4bcc8a7), 45759682654 (8870330), 45893489882 (936d146), 45913132799 (030d8f8); reproduced here on 27 Nov (2.0 m, then 1.6 m) | not a flake: a defect of the app, the fix list's "Stuck on the ground". A pinch keeps the ground under the fingers where it is; standing at eye height and looking out level, that ground lies out towards the horizon, so the zoom took the camera about ten times as far along the ground as up. Where the ground climbs that way as steeply, the camera never left it: a probe of every frame of the pinch read the camera 13 m further out and the ground under it 13 m higher, the camera at 1.6 m all along. Where the camera came down decides the slope, so it failed in some runs and not others | rising, the camera goes at most as far sideways as it goes up (`CameraRig.zoomBy`, three checks in `tests/rig.test.ts`); here the same run then read 20.8 m; on GitHub, the full set's run 45925669407: touch 109/109, the camera at 34.5 m. Seen once since: 6.1 m, then 6.1 m (45990609411, 27 Nov, c2cea86, whose changes do not touch the camera): it rose, but not past the check's 8 m; open again |
| start: "the bar never goes back" | "reached 44 %" (45736620999) and "reached 35 %" (the outside AI's run 45720347631, three suites at once) | the check's other half, "it got past half": read from here every 120 ms, a slow runner's page went from 44 % to done between two looks and the screen was gone; the bar itself cannot go back (`LoadProgress.fraction` is the largest share yet) | the page writes down every percent the screen shows (an init script's MutationObserver) and the check reads them all (e651df0); 45966621293: "reached 100 %; shown 13 values, 42, 44, 47, 57, 72, 100 last", start 34/34 |
| touch: a double tap on the world you are at "comes six times closer" (upright, and on its side with free flight) | 3.97 upright and 5.36 on its side (45647209362, 25 Nov); 5.59 on its side (45971723480) and 5.91 upright (45978770620, 27 Nov) | read mid-glide: the zoom glides over 0.45 s of the app's time, at most 0.1 s a frame, and on a runner's slow frames it was still under way when the fixed wait ended (the free-flight check's `settle` did not wait for this glide) | the checks wait for the glide to end (a53640c: `settle` also waits for the rig's `gliding`; the upright check after its fixed wait); as strict as before. Run 45983201075: 6.003 upright, 5.997 and 6.000 with free flight; touch 109/109 |

A job that fails in its setup, before any check ran, says nothing about the app: run its suite
again. So far: `npx playwright install-deps chromium` ending "Installation process exited with
code: 100" (the runner's apt; everywhere-planets and walk-desktop in 45927284510, 27 Nov, both
passing in 45935774349), and "failed to load config from vite.config.ts" when the config imports a
file the suite jobs' sparse checkout leaves out (`browser-tests.yml` lists `scripts` and `src/offline`).

Still seen, not explained (these are listed so that a failure of one is not a surprise; none has been
a failure of the app that we know of):

| check | where seen | what is known |
|---|---|---|
| touch: "on the ground two fingers tilt the view up to a level horizon" | 45736620999 (26 Nov, the tab bar at 486b85f): tilt 0.095, elevation -0.65 at 1.6 m | the third check of the walk on the Moon's ground to fail now and then, with the lift-off pinch above and "the ground stays put while hours pass" (slid 0.052 m against 0.05, 45724128297). The same app passed touch 109/109 in 45736648444. Not reproduced; not the lift-off's cause, which was found and fixed on 27 Nov (the table above) |
| live: phone, a sun made, its mass changed later with Mass (and, at SLOW_FRAME_MS=450 here, once in five, the red dwarf one before it) | 45262156702 (2.000 Suns where 0.8 was asked, the radius a step behind) | a drag on the card's mass slider that did not land where asked; 8 runs here at 150 to 1000 ms pass it but one. Not reproduced; the next place to look is the slider's box read while the card is still settling |
| interact: search and go to Sirius, after the walks | 45262156702 (the 600 s wait ended the suite; the walks before it took 12 to 17 minutes each there) | passes here alone at SLOW_FRAME_MS=1000 and in the whole suite at a normal frame rate (21 checks, 40 minutes under load). Not reproduced; the wait now ends in a failed check that names what it saw, so the suite goes on to the space station |
| touch: 'set to "Look", one finger looks around instead' | 45606060317 and 45617640388 (25 Nov), since the card was redone (95946c0); again in 45971723480 (27 Nov: `{"mode":"orbit","moved":4300623,"turned":0.49}`); passed in 45599710134, 45611808107 and 45639256519 | the tap on the round button did not switch the drag to Look (`{"mode":"orbit"}`). Since 27 Nov (a53640c) a failure also prints the clicks the button got, what the finger came down on and the button's box against the point tapped: one suspect is that upright, the round buttons are not shown at all while the card is open (styles.css, `.sheet.card.on.open`), and a tap then meets the view. TASKS.md task/look-button |
| offline: "the offline browser check runs without a driver exception" (after the kill switch, the two-tabs step: a tap after the reload times out at 30 s, on Download in one run and on the More tab in the other) | 45990609411 and 45992478274 (27 Nov, the Time panel at c2cea86), and 46014093759 (55d5b65, later code with it); code with the Time panel passed in 45995134556, 45997468589, 45997467034 and 46001313922, the code before it in 45993991557, 45997468294 and 45997468324 and in every run before that night's Time panel. So 3 failures in 8 runs with it and none in 7 or more without: a link to the Time panel is suspected, though none of its changes is reached here (the page is paused on a far date, so its Back button showed before and after). Investigate first | every check before it passes (22 of 22); no change of that night touches the More sheet or the offline panel (its Download button is built once and only relabelled). A second copy of the app runs in the other tab on the same runner, so the reloaded page may be too slow for Playwright's tap to find it steady in time. A local run could not get that far (the test copy's download alone outlasts its 15 minutes here). *27 Nov, evening:* the failure's picture (run 46014093759) shows More open: the tap that timed out had landed, its touch events waited on a page thread busy for over 30 s. The loading screen stops waiting for the start's shaders after a while, so on a slow runner the last compile after it; and the other tab started at the same moment. `ready()` now also waits for the app's warm-up (`app.warmed`, at most 5 min), and the other tab is started and warmed before this one reloads (586ec06). Seen once more before that fix, in 46076563728 (433671d, the phones' looks first; every other suite passed), and once after it, in 46085142408 (3f17f29; the same picture: More open). So the second copy of the app itself is the likely cause, not its start: the other tab is now a page of the same site (`sw-off.js`) holding the download's lock, which is all the check needs of it. To be watched in the next runs |
| interact: "walking at Mount Everest: no star's name over the ground, none lost over the sky" | 46061075024 (27 Nov, the phones' speed at f84e9a5, whose changes the checks never reach: the governor is off in them); passed in every run before it that night | `wrong: ["Caph 50.71°"]` with `under: 37` of 42 named stars: the check's own march along the lines of sight found the ground above nearly every one, so the eye stood under the ground it samples there, which is the fix list's "Everest stands a little low" (the walking spot sits under the elevation data's summit) meeting the finer ground as it loads; one name, Caph, was still shown. The app's labels follow the ground the app draws |
| live: desk, "let go, Mars falls at the Earth … time slows … the last of the fall takes about three seconds" | 45639256519 (25 Nov): the chip read "Watching: 20.1 hours a second", not "Slowed", and the hit came 8.6 s after, not about 6; the phone run passed (6.1 s). Again in 45925669407 (27 Nov, the lift-off fix: 20.1 hours a second, the hit 7.3 s after), while 45927284510, the same app with the offline copy, passed it | not reproduced; a timing check on a slow runner |
| live: phone, the same check | 46097733267 (28 Nov, comets moved and thrown): "Watching: 20.1 hours a second", the hit 4.9 s later; the same timing on a slow runner as the desk's above | not reproduced; the same as the desk's |
| interact: "a star goes by its catalogue number on its card" | 46097733267 (28 Nov): the card still said "M87*" (the step before is at M87*): read 600 ms after the star's number came, while a frame beside the hole can take longer on a runner | now read once the card shows the star (at most 30 s): the check is as strict, the wait is for the app's frame |
| start: "the loading screen is up before the app" | 46109116783 (28 Nov, a black hole of your own): the first look found the bar at 1 % (607 KB received), not 0 %; the rerun on the same app passed 34 of 34 | not reproduced; the first look races the download on a fast runner. Watch: if it comes again, the check could take "before the app" as no menu and the bar under 100 % |
| everywhere: deep, "beside Andromeda: the whole place check runs without a driver exception" (Go there's button: `scrollIntoViewIfNeeded` 30 s timeout) | the run of 4521a5e (25 Nov), once; again in 45935774349 (27 Nov, the offline copy at 2dc1872's code), where the same app had passed deep in 45927284510 | the rerun on the same app passed deep 39/39; not reproduced. Third time in 46352652453 (30 Nov, 7d4f800, 37/38): its call log stops at "attempting scroll into view action", so the page itself did not answer for 30 s (no "not visible" or "not stable" in it): just after Andromeda is chosen its flight is under way, the farthest of the suite, in the runner's software renderer. The tap after the scroll already waited up to 120 s; the scroll now waits as long (`press` in everywhere.mjs). What is checked is unchanged |
| live: desk and phone, "a second sun is made the same way ...": its words ("Sun 2 is new: ...") not in the toast | here, 29 Nov, with three browsers at once (both kinds); and 46246962936's phone, where the sun also flew off (that a bug, since fixed: `swayAt`'s `heavy`) | found with the toasts the check now lists when its words are missing: "Discovered: Sun 2" came seven frames after "Sun 2 is new: ..." and took its place (the camera rode with the new sun, and what the camera rides with is "discovered", src/game/Missions.ts), when the frames fell so | a bug: what the explorer made is not discovered (they know it already); the check unchanged, and its list of toasts kept |
| stars: "the Sun is a ball of orange plasma: not a pale plate, not pink, not burnt out" | 45962237797 (27 Nov): median (221, 90, 39), its blue over the 0.35 × green allowed (31.5); the runs before read (225, 91, 18) and (226, 91, 15) | the same app passed stars in 45966621293; the two pictures of the Sun look the same. Not reproduced. Again in 46246962936 (29 Nov): (221, 90, 38), with no change to the Sun's drawing that round; and in 46325285408 (29 Nov): (222, 90, 35), a round that changed only the card for making a world |

Read a runner-only failure the way you would a failure under load here: run that suite again
(there or here) before believing it, and never loosen a check to make either side green.

### The "everywhere" suite's known failures

`scripts/everywhere.mjs` (parts solar, stars, planets and deep) visits 20 places across space and
checks the same things at each. Some checks fail on purpose until their fixes land, never loosened
(25 Nov 2026, run 45647148783: 144 checks, 141 passed):

- stars: "Alpha Centauri: found by the typed name" and planets: "Vega b (generated): found by the
  typed name": the search does not know those names yet (TASKS.md task/search-names, in review).
  Later the same day a star people know (seen by eye, or within 10 parsecs) lost its made-up planets,
  Vega among them: the made-up planet visited is now Gl 9848 b, of a faint star 56 parsecs off.
- deep: "Milky Way: tapping the object on screen selects it": fixed by galaxy picking (live since the
  run above), so it should pass from now on.

## 3. Run them here

    npm run build && npx vite preview --port <your port> --strictPort &
    CHROMIUM_PATH=/opt/pw-browsers/chromium nice -n 10 node scripts/<suite>.mjs http://127.0.0.1:<port>/ <outdir>

A build, not the dev server (an edit reloads the page under a running suite).

**The machine-wide cap: at most 3 browser suites at once**, counted with

    pgrep -fa '^node (scripts|trailer)/[a-z0-9-]+\.mjs' | grep -vc 'scripts/remote-test\.mjs'

Start one only when that count is under 3 and `free -g` shows at least 3 GB available, and run it
with `nice -n 10`. `scripts/remote-test.mjs` starts no browser and is left out of the count
(`scripts/affected.mjs` is done in under a second); a new long-running driver like it must be added
to that `grep -v` and named here.
