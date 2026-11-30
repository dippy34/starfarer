# Phone speed (the fix list's #2: "slow on iPhone")

## 27 Nov 2026, night: where the main thread's time goes

Measured here (headless Chromium, a 390x844 phone viewport, the CPU slowed 4 times with
`Emulation.setCPUThrottlingRate`; the app's own per-layer laps, `PERF` in `src/perf/Perf.ts`, over 40
frames; the script was a scratch one, not kept). SwiftShader draws on the CPU, so the frame-to-frame
times (185-416 ms) say nothing of a phone; the laps of the app's own JavaScript do.

| scene | App.frame CPU (4x slowed) | biggest laps (ms) |
|---|---|---|
| Earth from orbit | 37.1 ms | render 9.1, overlay 6.8, cam 5.7, sim 5.4, orbits 2.7, stars 2.5, bodies 2.4 |
| the Solar System from afar | 36.6 ms | stars 8.3, overlay 6.6, render 6.3, cam 5.1, sim 4.7, orbits 2.4 |
| Saturn close | 41.5 ms | render 9.9, overlay 7.6, sim 6.4, orbits 4.9, cam 4.8, stars 2.7 |
| deep sky (Orion) | 28.1 ms | stars 5.5, sky 5.4, overlay 4.8, render 4.8, sim 2.3 |

So, unslowed, the JavaScript of a frame is some 7 to 10 ms on this machine's core, and a recent
iPhone's cores are about as fast: the JavaScript alone leaves room for 60 frames a second. "overlay"
is overstated here: `updateHud` runs every 0.1 s, so at these slow frames it ran every frame, on a
phone every third to sixth. What is left to suspect on an iPhone is its GPU: the canvas is drawn at
the screen's own 3 pixels to a CSS pixel (`canvasRatio`, `src/core/device.ts`: 1170x2532 on a 390x844
phone, under `CANVAS_PIXELS`), and the quality governor (`src/render/Quality.ts`) lowers the scene's
resolution when frames are slow.

Next: the owner's benchmark code from the phone itself (`https://starfarer.pages.dev/?bench=1`,
decoded with `node scripts/bench-decode.mjs <code>`): its frame times per scene say whether the
governor keeps up, and which scenes are slow.

## 27 Nov 2026: the owner's iPhone 13 (Chrome for iOS 158, iOS 27.2.1; the testers' site, 936d146)

`SB1z.jZJBaxsx…` decoded (`node scripts/bench-decode.mjs`): 60 Hz, canvas 1170x1998, no GPU timer.

| scene | median | fps | 1 % low | dropped | CPU (App.frame) | draw calls | triangles | level |
|---|---|---|---|---|---|---|---|---|
| Earth from orbit | 17.0 ms | 59 | 30.6 ms | 16/438 | 4 ms | 94 | 63k | 3 |
| Earth's surface | 17.0 | 59 | 29.4 | 6/453 | 3 | 89 | 63k | 3 |
| Saturn's rings | 35.0 | 29 | 54.3 | 268/222 | 7 | 138 | 389k | 3 |
| Jupiter | 17.0 | 59 | 33.4 | 6/460 | 3 | 133 | 96k | 3 |
| Orion nebula | 23.0 | 43 | 93.0 | 152/328 | 5 | 85 | 6k | 3 |
| Cygnus X-1 | 25.0 | 40 | 53.0 | 169/296 | 5 | 77 | 35k | 3 |
| Andromeda | 23.0 | 43 | 37.8 | 122/343 | 4 | 34 | 4k | 3 |
| the Milky Way | 37.0 | 27 | 47.0 | 248/223 | 8 | 50 | 4k | 3 |
| cockpit | 27.0 | 37 | 483.7 | 252/241 | 5 | 179 | 136k | 3 |

What it says:
- The main thread is never the limit (3 to 8 ms of 16.7): the GPU is, as above.
- The quality governor sat at its lowest level, 3, in every scene: the scene drawn at 0.4 of the
  canvas (1.2 pixels to a CSS pixel), so even the easy scenes were blurrier than they need be. It
  never stepped back up because a step up needs 5 s without a single late frame, and the easy
  scenes still had one every half second or so (16 in 438 frames).
- Even at that level, the heavy scenes miss 60 Hz: the Milky Way's volume (37 ms), Saturn's rings
  close up (35 ms, 389k triangles of ring particles), the cockpit (27 ms, and one 484 ms hitch,
  most likely a material compiled the first time it is drawn), Cygnus X-1's lensing (25 ms), the
  Orion nebula's and Andromeda's volumes (23 ms). These are costs per pixel of heavy shaders, and
  per triangle in the rings, not the canvas's size.

Next, in order: let the governor step up again when late frames are rare, not none (sharper where the
phone can afford it); cut the heavy scenes' work on a phone (fewer steps in the volumes, fewer ring
particles, the black hole's lensing cheaper); warm the cockpit's materials up with the rest. Then the
owner runs the benchmark again on the developers' site (https://dev.starfarer.pages.dev/?bench=1).

## 27 Nov 2026, evening: what was changed for it

- The governor steps up when misses are rare, not none: at most 5 % of the last 300 frames late
  (a sliding window, not emptied at a change, so the late frames at the level above still count),
  none in the last 15, and the wait since the last change (5 s, doubling when a step up is undone
  within 3 s) as before (`src/render/Quality.ts`; a test with one late frame in thirty).
- A phone (`touchFirst()`) takes the headset's lighter shaders (`LITE`) from the governor's level 2
  on (`PHONE_LITE_FROM` in App.ts): fewer steps in the Milky Way's volume, the nebulae and galaxies,
  the ring particles and the comet tails, fewer octaves on the planets and stars. Its volume pass
  keeps the screen's own 0.75 (the headset's 0.5 made the nebulae coarse and grainy). Seen here
  side by side at full resolution: the Milky Way and the Earth look the same; a nebula close up is
  grainier (fewer steps through it). The browser checks run with the governor off, so they draw as
  before.
- Not changed: the cockpit's 484 ms hitch. Its materials are compiled at the start already
  (`App.warmUp`: `compileAsync` of every warm-up object), but nothing is drawn with them before they
  are needed, and WebKit (every browser on an iPhone) is known to build a GPU pipeline only when a
  draw first uses it. The suspect fix: draw the warm-up objects once into a tiny target of the
  scene's format at the start. To be tried with the owner's phone to confirm it (the benchmark's
  cockpit 1 % low).

## 27 Nov 2026, later: looks first (the owner)

The owner, on the above: "this isn't a competitive game so FPS doesn't matter that much", and on a
phone a lower frame rate is hard to see; all but one scene was above 40 frames a second. So on a phone
the governor now gives up sharpness only below 30 frames a second (`PHONE_FPS`, `governorBudget` in
`src/render/Quality.ts`: a frame there counts late past 33 ms, not 22), and the lighter shaders come
only at its lowest level, as a last resort (`PHONE_LITE_FROM` 3 in App.ts). The frame rate to aim for
on a phone is "smooth enough to look around", not 60.


## 30 Nov 2026: the two slowest views, cheaper with nothing seen to change (the owner's "go" to "smoother on iPhone")

Measured here (headless Chromium's software renderer, a 390x844 view at one pixel to a CSS pixel, the governor off, the
benchmark's own set-ups; a scratch script, not kept), each part switched off in turn: what is slow in the two views the
owner's iPhone drew slowest is one effect each, drawn per pixel.

| view | frame | without its heaviest part | that part |
|---|---|---|---|
| the Milky Way from outside | 437 ms | 127 ms without `MilkyWayVolume` | seven tenths |
| inside Saturn's rings | 370 ms | 156 ms without the rings' slab (the layer as a medium) | six tenths |
| inside Saturn's rings | 370 ms | 335 ms without the ice chunks (389k triangles on the phone) | a tenth |

What was changed:
- *The Milky Way's volume* (`MilkyWayVolume`, FRAG): its seven value noises per step shape only the young disc and the
  dust (scale heights 90 and 110 pc); further than `Z_NOISE` (500 pc) from the plane each noise term is now its average
  (`NOISE_MEAN`, from 60,000 samples of the shader's own noise). 26 % off the whole frame here at a 400-pc cut, 23 % at 600;
  the pictures differ by at most 3 levels of 255 (500 chosen between them).
- *The volume pass on a sharp screen* (`VOLUMES.density`, `Renderer.volumeScale`): at most 1.5 of its pixels to a CSS pixel,
  a desktop's 0.75 of 2. A phone of 3 drew 2.25: now 0.5 of its frame at the governor's top level (2.25 times fewer pixels
  in every volume: the Milky Way, the nebulae, the galaxies from inside, comet tails), the same at a desktop of 2 or less.
  Not seen here (the software renderer is drawn at one pixel to a CSS pixel).
- *The rings' slab* (`Renderer` HAZE, `RingParticles.slabView`): drawn at most one pixel to a CSS pixel and three quarters of
  the frame's width (measured at half: the ring plane seen edge-on, a line a pixel or two thick, came out a pixel softer at one
  pixel to a CSS pixel, so a desktop keeps three quarters) into a target of its own, then put into the frame by a sphere of its own shape that reads it, so the depth test at
  full resolution still hides it behind the ice chunks to the pixel (its colour does not depend on what is in front). 36 %
  off the frame here; on a phone of 3, a ninth of the pixels. The pictures differ by at most 2 levels of 255. A headset
  draws the slab in its frame as before.

Before and after here, the four heavy views (ms, the second run): Milky Way 492 → 394, rings 365 → 234, Orion 688 → 735
and Andromeda 724 → 757 (those two not changed at one pixel to a CSS pixel: the run's own spread). Next: the owner's
benchmark on the developers' site (https://dev.starfarer.pages.dev/?bench=1) to see what it gives on the phone.
