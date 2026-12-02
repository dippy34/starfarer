// The app as a phone app, in headless Chromium with real multi-touch (scripts/lib/touch.mjs): the
// layout on an upright and a sideways phone, every gesture on the view, and the interface's flows
// (the card, search, places to go, time, settings, photo mode).
// Usage: node scripts/touch.mjs [baseUrl] [outDir]
import { atRest, collectErrors, launchBrowser } from './lib/browser.mjs';
import { fingers, phoneContext } from './lib/touch.mjs';
import fs from 'node:fs';
import path from 'node:path';

const base = process.argv[2] ?? 'http://127.0.0.1:5173/';
const outDir = process.argv[3] ?? 'screenshots';
fs.mkdirSync(outDir, { recursive: true });
const browser = await launchBrowser();
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`); };
const errors = [];
const W = 390, H = 844;

/** Helpers that run in the page. */
const inPage = () => {
  const a = window.app;
  const V = a.rig.ray(0, 0).constructor;
  window.probe = {
    /** camera from the centre of `name`, in units of its radius, and the height above it in metres */
    from(name) {
      const o = a.findByName(name);
      const d = a.rig.upos.sub(o.upos, new V()).length();
      return { radii: d / o.radius, height: d - o.radius };
    },
    /** where `name` is drawn (CSS px) */
    at(name) {
      const o = a.findByName(name);
      return a.project(o.upos.sub(a.rig.upos, new V()));
    },
    /** the point of the target's surface under a point of the view, from its centre (or null) */
    surface(x, y) {
      const t = a.rig.target, r = a.rig.surface;
      const cam = a.rig.upos.sub(t.upos, new V());
      const dir = a.rig.ray(x, y);
      const b = cam.dot(dir), disc = b * b - (cam.lengthSq() - r * r);
      if (b >= 0 || disc < 0) return null;
      return cam.addScaledVector(dir, -b - Math.sqrt(disc)).toArray();
    },
    /** where a point given from the target's centre is drawn now */
    drawn(p) {
      const t = a.rig.target;
      return a.project(new V(...p).add(t.upos.sub(a.rig.upos, new V())));
    },
    state() {
      const hud = document.getElementById('hud');
      const txt = (s) => hud.querySelector(s)?.textContent ?? '';
      return {
        selection: a.selection?.name ?? null, target: a.rig.target?.name ?? null, flying: a.rig.autopilot,
        sheet: hud.dataset.sheet, place: txt('.place b'), placeDetail: txt('.place small'), card: txt('.card h2'),
        go: txt('.card [data-act="go"] span'), pill: !hud.querySelector('.hud-flight').hidden,
        paused: a.clock.paused, rate: a.clock.rate, labels: a.labels.enabled, orbits: a.orbits.enabled,
        forward: a.rig.forward().toArray(), touchDrag: a.rig.touchDrag,
        // (from the world the camera moves with: that world itself goes round the Sun at 30 km/s)
        cam: (a.rig.anchor ? a.rig.upos.sub(a.rig.anchor.upos, new V()) : a.rig.upos.toVector3()).toArray(),
      };
    },
    /** every control of the interface that can be seen: its box */
    controls() {
      const out = [];
      for (const b of document.querySelectorAll('#hud button, #hud input')) {
        const r = b.getBoundingClientRect();
        const s = getComputedStyle(b);
        if (r.width === 0 || s.visibility === 'hidden' || s.display === 'none') continue;
        out.push({ what: b.getAttribute('aria-label') || b.dataset.act || b.dataset.tab || b.dataset.cat || b.textContent.trim().slice(0, 20), x: r.left, y: r.top, w: r.width, h: r.height });
      }
      return out;
    },
  };
};

async function open(ctx, query) {
  const page = await ctx.newPage();
  collectErrors(page, errors);
  await page.goto(`${base}${query}`, { waitUntil: 'load' });
  return page;
}
const ready = async (page) => {
  await page.waitForFunction(() => window.app && window.app.frameCount > 10, null, { timeout: 600000 });
  await page.evaluate(inPage);
};
const state = (page) => page.evaluate(() => window.probe.state());
// (the camera at rest: no flight, no flick still gliding, and no double tap's zoom still under way: it glides
// over 0.45 s of the app's time, at most 0.1 s a frame, so on a runner's slow frames it can outlast any fixed wait)
const settle = (page) => page.waitForFunction(() => !window.app.rig.autopilot && !window.app.input.gestures.gliding && !window.app.rig.gliding, null, { timeout: 600000 });
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const centreOf = async (page, sel) => {
  const r = await page.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, sel);
  return r;
};

// ---------------------------------------------------------------- 1. from the title screen, upright
{
  const ctx = await phoneContext(browser);
  let page = await open(ctx, '');
  await page.waitForFunction(() => window.app?.frameCount > 3 && !!document.querySelector('#start-menu [data-id="sim"]') && !document.getElementById('boot'), null, { timeout: 600000 });
  await page.evaluate(inPage);
  const f = await fingers(page);
  await f.tap(await centreOf(page, '#start-menu [data-id="sim"]'));
  await page.waitForFunction(() => !document.getElementById('start-menu'), null, { timeout: 60000 });
  // (how to play: three steps, a tap, Go there and Create, then how fingers move the view, in a line; all in sight. Since
  // 30 Nov 2026: the first card had said only how fingers move the view, not what there is to do)
  const coach = await page.evaluate(() => {
    const c = document.querySelector('.hud-coach'), card = c.querySelector('.coach-card'), r = card.getBoundingClientRect();
    const seen = (el) => { const b = el.getBoundingClientRect(); return b.height > 0 && b.width > 0; };
    return {
      shown: !c.hidden, title: card.querySelector('h2').textContent,
      steps: [...card.querySelectorAll('ol li')].map((li) => [...li.querySelectorAll('b')].map((b) => b.innerText.trim()).join('+')),
      hands: [...card.querySelectorAll('.coach-hands')].filter(seen).map((p) => p.textContent),
      inside: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth,
    };
  });
  check('first time on a phone: how to play in three steps (tap something, Go there, Create), and how fingers move the view in a line, all in sight',
    coach.shown && coach.title === 'How to play' && coach.steps.join() === 'Tap,Go there+Land,Create' && coach.hands.length === 1 && /pinch to zoom/.test(coach.hands[0]) && coach.inside, JSON.stringify(coach));
  await page.screenshot({ path: path.join(outDir, 'touch-1-coach.png'), timeout: 300000 });
  await f.tap(await centreOf(page, '.hud-coach [data-coach]'));
  check('"Start exploring" puts the explanation away', await page.evaluate(() => document.querySelector('.hud-coach').hidden));
  await f.frames(3);

  // layout
  const lay = await page.evaluate(() => {
    const box = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
    return {
      scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight, window.innerWidth, window.innerHeight],
      place: box('.chip.place'), clock: box('.chip.clock'), tabs: box('.hud-tabs'), card: box('.sheet.card'),
      earth: window.probe.at('Earth'), radiusPx: Math.asin(1 / window.probe.from('Earth').radii) / window.app.rig.pixelAngle,
      fov: window.app.rig.fovY, touchClass: document.getElementById('hud').classList.contains('touch'),
    };
  });
  check('the page is exactly the screen (nothing to scroll)', lay.scroll[0] <= lay.scroll[2] && lay.scroll[1] <= lay.scroll[3], JSON.stringify(lay.scroll));
  check('the chips are at the top, inside the screen, side by side', lay.place.l >= 0 && lay.clock.r <= W && lay.place.r < lay.clock.l && lay.place.t < 30, JSON.stringify([lay.place, lay.clock]));
  check('the tab bar is at the bottom, the card just above it', lay.tabs.b <= H && lay.tabs.b > H - 20 && lay.card.b <= lay.tabs.t && lay.card.b > lay.tabs.t - 20, JSON.stringify([lay.tabs, lay.card]));
  const fabs = await page.evaluate(() => ({ look: !!document.querySelector('.look-fab'), ship: !!document.querySelector('.ship-fab'), round: [...document.querySelectorAll('#hud .fab')].filter((b) => b.getBoundingClientRect().width > 0).length, chip: document.querySelector('#hud .chip.place').getAttribute('aria-pressed') }));
  const bar = { h: Math.round(lay.tabs.b - lay.tabs.t), look: fabs.look, ship: fabs.ship, round: fabs.round, chip: fabs.chip };
  check('the tab bar is slim, there is no round button over the view (the ship is in More), and no button says what one finger does: the chip at the top is the camera\'s toggle, staying on what it is at to begin with', bar.h <= 52 && !bar.look && !bar.ship && bar.round === 0 && bar.chip === 'true', JSON.stringify(bar));
  check('upright, the view opens up (70 degrees) and the Earth fits across with room to spare', Math.abs(lay.fov - 70) < 0.5 && lay.radiusPx * 2 < W * 0.75 && lay.radiusPx * 2 > W * 0.45, `fov ${lay.fov.toFixed(1)}, disc ${(lay.radiusPx * 2).toFixed(0)} px of ${W}`);
  check('the Earth is clear of the chips and the card', lay.earth.y - lay.radiusPx > lay.place.b && lay.earth.y + lay.radiusPx < lay.card.t, JSON.stringify({ earth: lay.earth, r: lay.radiusPx, card: lay.card.t }));
  // (the room kept for the card is the card's opened to its buttons, 225 px over the tab bar, CARD_ROOM in src/ui/Hud.ts:
  // folded it is a slimmer bar, and the subject does not jump when it opens)
  const room = lay.tabs.t - 225;
  check('...in the middle of the room they leave, the card\'s room that of the card opened to its buttons', Math.abs(lay.earth.y - (lay.place.b + room) / 2) < 6 && Math.abs(lay.earth.x - W / 2) < 1 && room < lay.card.t, `at y ${lay.earth.y.toFixed(0)}, room ${lay.place.b.toFixed(0)}..${room.toFixed(0)}, the folded card from ${lay.card.t.toFixed(0)}`);
  const small = (await page.evaluate(() => window.probe.controls())).filter((c) => c.w < 43.5 || c.h < 43.5);
  check('every control is big enough for a finger (44 px)', small.length === 0, JSON.stringify(small));
  check('the interface speaks of fingers', lay.touchClass);
  await page.screenshot({ path: path.join(outDir, 'touch-2-start.png'), timeout: 300000 });

  // a second visit does not explain again
  await page.close();
  page = await open(ctx, '');
  await page.waitForFunction(() => window.app?.frameCount > 3 && !!document.querySelector('#start-menu [data-id="sim"]') && !document.getElementById('boot'), null, { timeout: 600000 });
  await page.evaluate(() => document.querySelector('#start-menu [data-id="sim"]').click());
  await page.waitForFunction(() => !document.getElementById('start-menu'), null, { timeout: 60000 });
  check('the explanation is shown only once', await page.evaluate(() => document.querySelector('.hud-coach').hidden));
  await page.close();
  await ctx.close();
}

// ---------------------------------------------------------------- 2. gestures on the view
{
  const ctx = await phoneContext(browser);
  const page = await open(ctx, '?menu=0&time=2026-10-01T20:00:00Z');
  await ready(page);
  const f = await fingers(page);
  const mid = { x: W / 2, y: 330 };
  const earth0 = await page.evaluate(() => window.probe.at('Earth'));

  // one finger: the surface goes with it
  let from = { x: earth0.x - 30, y: earth0.y + 10 }, to = { x: earth0.x + 40, y: earth0.y - 35 };
  let held = await page.evaluate((p) => window.probe.surface(p.x, p.y), from);
  let before = await page.evaluate(() => window.probe.from('Earth'));
  await f.drag(from, to);
  let now = await page.evaluate((p) => ({ px: window.probe.drawn(p), from: window.probe.from('Earth'), earth: window.probe.at('Earth') }), held);
  // (the first pixels of a touch are its tap allowance: the drag starts just after them)
  check('one finger: the point of the Earth under it goes where it goes', Math.hypot(now.px.x - to.x, now.px.y - to.y) < 14, JSON.stringify(now.px));
  check('...round the Earth: same distance, the Earth stays where it was in the view', Math.abs(now.from.radii - before.radii) < 1e-9 && Math.hypot(now.earth.x - earth0.x, now.earth.y - earth0.y) < 0.01, JSON.stringify(now.from));

  // pinch
  await f.pinch(earth0, 120, 240);
  let after = await page.evaluate(() => window.probe.from('Earth'));
  check('spreading two fingers comes closer by their spread', after.height / before.height > 0.45 && after.height / before.height < 0.62, `height x${(after.height / before.height).toFixed(3)}`);
  await f.pinch(earth0, 240, 120);
  const back = await page.evaluate(() => window.probe.from('Earth'));
  check('pinching in goes back out', back.height / after.height > 1.6 && back.height / after.height < 2.2, `height x${(back.height / after.height).toFixed(3)}`);

  // pinch away from the middle: what is under the fingers stays under them
  const off = { x: earth0.x + 50, y: earth0.y - 40 };
  held = await page.evaluate((p) => window.probe.surface(p.x, p.y), off);
  await f.pinch(off, 100, 200);
  now = await page.evaluate((p) => window.probe.drawn(p), held);
  check('a pinch keeps what is between the fingers between them', Math.hypot(now.x - off.x, now.y - off.y) < 6, JSON.stringify(now));
  await f.pinch(off, 200, 100);

  // two fingers together: look
  let s0 = await state(page);
  await f.dragTwo({ x: mid.x, y: 300 }, { x: mid.x - 60, y: 400 });
  let s1 = await state(page);
  const turned = Math.acos(Math.min(1, s0.forward[0] * s1.forward[0] + s0.forward[1] * s1.forward[1] + s0.forward[2] * s1.forward[2]));
  check('two fingers together look around without moving', dist(s0.cam, s1.cam) < 1e-3 && turned > 0.05, `turned ${(turned * 57.3).toFixed(1)} deg`);
  await page.evaluate(() => window.app.act('home'));
  await f.frames(2);

  // twist: roll
  const upBefore = await page.evaluate(() => window.app.rig.up().toArray());
  await f.pinch(earth0, 180, 180, { turn: 0.8 });
  const upAfter = await page.evaluate(() => window.app.rig.up().toArray());
  const rolled = Math.acos(Math.min(1, upBefore[0] * upAfter[0] + upBefore[1] * upAfter[1] + upBefore[2] * upAfter[2]));
  check('a twist rolls the view (beyond its dead zone)', rolled > 0.4 && rolled < 0.7, `rolled ${(rolled * 57.3).toFixed(1)} deg`);

  // a flick glides on
  s0 = await state(page);
  await f.drag({ x: earth0.x - 60, y: earth0.y }, { x: earth0.x + 60, y: earth0.y }, { steps: 6, rest: 0 });
  const gliding = await page.evaluate(() => window.app.input.gestures.gliding);
  s1 = await state(page);
  await settle(page);
  const s2 = await state(page);
  check('a flick keeps the globe turning, then it comes to rest', gliding && dist(s1.cam, s2.cam) > 1e3 && dist(s0.cam, s1.cam) > 1e3, `glided ${(dist(s1.cam, s2.cam) / 1e3).toFixed(0)} km`);

  // taps: select, by the dot and by the name; the camera stays with the Earth
  await page.evaluate(() => { const a = window.app; a.act('home'); a.center(a.findByName('Moon')); });
  await f.frames(3);
  const moon = await page.evaluate(() => window.probe.at('Moon'));
  await f.tap({ x: moon.x + 6, y: moon.y + 5 });
  await f.frames(2);
  let st = await state(page);
  check('a tap selects (a finger off the dot still finds it)', st.selection === 'Moon' && st.card === 'Moon' && st.go === 'Go there', JSON.stringify([st.selection, st.card, st.go]));
  check('...and the camera stays with the Earth until told to go', st.target === 'Earth' && st.place === 'Earth');
  // (a spot with nothing within a finger's reach: the sky is full of stars)
  const empty = await page.evaluate(() => {
    for (let y = 120; y < 560; y += 20) for (let x = 30; x < 360; x += 20) if (!window.app.pickAt(x, y, true)) return { x, y };
    return null;
  });
  if (empty) await f.tap(empty);
  await f.frames(2);
  st = await state(page);
  const nothing = !!empty && st.selection === null;
  const label = await page.evaluate(() => { const l = [...document.querySelectorAll('#labels .label')].find((x) => x.textContent === 'Moon' && x.style.display !== 'none'); const r = l?.getBoundingClientRect(); return r ? { x: r.left + r.width * 0.7, y: r.top + r.height / 2 } : null; });
  if (label) await f.tap(label);
  await f.frames(2);
  st = await state(page);
  check('a tap on empty sky lets go, a tap on a name selects what it names', nothing && !!label && st.selection === 'Moon', JSON.stringify({ nothing, label, sel: st.selection }));
  await page.screenshot({ path: path.join(outDir, 'touch-3-selected.png'), timeout: 300000 });

  // double tap: fly there
  f.wait(1);
  await f.doubleTap({ x: moon.x, y: moon.y });
  await f.frames(2);
  st = await state(page);
  check('a double tap flies there (the flight is shown, with a way to stop)', st.flying && st.pill && st.target === 'Moon', JSON.stringify([st.flying, st.pill, st.target]));
  await page.screenshot({ path: path.join(outDir, 'touch-4-flying.png'), timeout: 300000 });
  await settle(page);
  await f.frames(2);
  st = await state(page);
  const atMoon = await page.evaluate(() => ({ from: window.probe.from('Moon'), r: Math.asin(1 / window.probe.from('Moon').radii) / window.app.rig.pixelAngle }));
  // (close: it fills the upright screen's width, the big look of 28 Nov 2026; it took six tenths of it)
  // (and at a world with ground the card's button lands on it: "its own little go on to it", 28 Nov 2026; it recentred)
  check('arrived: the Moon fills the upright screen\'s width, "Land" on its card', !st.pill && st.go === 'Land' && atMoon.r * 2 < W * 1.15 && atMoon.r * 2 > W * 0.85, `disc ${(atMoon.r * 2).toFixed(0)} px`);

  // all the way down by pinching, then look up: a level horizon
  for (let i = 0; i < 16; i++) await f.pinch(mid, 60, 330, { steps: 6 });
  await f.frames(3);
  const low = await page.evaluate(() => ({ alt: window.app.rig.altitude, closest: window.app.rig.closest - window.app.rig.surface, place: document.querySelector('.place small').textContent }));
  check('pinching goes all the way down to the ground', low.alt < 3 && low.alt > 1, JSON.stringify(low));
  // the Moon turns: with hours passing in a moment, the same ground stays under the camera
  const standing = () => page.evaluate(() => { const a = window.app; return { dir: a.terrain.below(a.rig.upos).dir.toArray(), alt: a.rig.altitude }; });
  const g0 = await standing();
  await page.evaluate(() => { window.app.clock.rate = 3600; });
  await f.frames(5);
  await page.evaluate(() => { window.app.clock.rate = 1; });
  await f.frames(1);
  const g1 = await standing();
  const slid = Math.acos(Math.min(1, g0.dir[0] * g1.dir[0] + g0.dir[1] * g1.dir[1] + g0.dir[2] * g1.dir[2])) * 1.7374e6;
  check('standing on the Moon the camera turns with it: the ground stays put while hours pass', slid < 0.05 && g1.alt < 3, `slid ${slid.toFixed(3)} m`);
  for (let i = 0; i < 4; i++) await f.dragTwo({ x: mid.x, y: 250 }, { x: mid.x, y: 560 }, { steps: 4 });
  await f.dragTwo({ x: mid.x - 50, y: 400 }, { x: mid.x + 60, y: 380 }, { steps: 4 });
  const horizon = await page.evaluate(() => { const r = window.app.rig; return { tilt: Math.abs(r.right().dot(r.vertical)), elevation: Math.asin(r.forward().dot(r.vertical)), alt: r.altitude }; });
  check('on the ground two fingers tilt the view up to a level horizon', horizon.tilt < 1e-6 && horizon.elevation > -0.6 && horizon.alt < 3, JSON.stringify(horizon));
  await f.frames(4);
  await page.screenshot({ path: path.join(outDir, 'touch-5-ground.png'), timeout: 300000 });

  // and back up: a pinch the other way leaves the ground, and stays up
  await f.pinch(mid, 330, 60, { steps: 6 });
  await f.pinch(mid, 330, 60, { steps: 6 });
  const up1 = await page.evaluate(() => window.app.rig.altitude);
  f.wait(2);
  await page.waitForTimeout(2500);
  await f.frames(3);
  const up2 = await page.evaluate(() => window.app.rig.altitude);
  check('pinching the other way lifts off again, and the camera stays up', up1 > 8 && up2 > up1 * 0.98, `${up1.toFixed(1)} m, then ${up2.toFixed(1)} m`);

  // a double tap on the world the camera is at: closer to the tapped spot
  await page.evaluate(() => window.app.goTo(window.app.findByName('Moon')));
  await settle(page);
  await f.frames(2);
  const far = await page.evaluate(() => window.probe.from('Moon'));
  const spot = { x: mid.x + 30, y: 400 };
  held = await page.evaluate((p) => window.probe.surface(p.x, p.y), spot);
  f.wait(1);
  await f.doubleTap(spot);
  await page.waitForTimeout(1200);
  // (until the zoom has ended, not for a fixed time alone: 25 Nov's 3.97 and 27 Nov's 5.59 on its side were read mid-glide)
  await settle(page);
  await f.frames(3);
  const near = await page.evaluate((p) => ({ from: window.probe.from('Moon'), px: window.probe.drawn(p), flying: window.app.rig.autopilot }), held);
  check('a double tap on the world you are at comes six times closer to that spot', !near.flying && Math.abs(far.height / near.from.height - 6) < 0.05 && Math.hypot(near.px.x - spot.x, near.px.y - spot.y) < 3, JSON.stringify({ ratio: far.height / near.from.height, px: near.px }));

  // the camera's toggle, the chip at the top (the owner, 28 Nov 2026): tapped, it moves freely and one finger looks around
  await page.evaluate(() => window.app.goTo(window.app.findByName('Moon')));
  await settle(page);
  const chipAt = await centreOf(page, '#hud .chip.place');
  await f.tap(chipAt);
  // (the interface is drawn from the app's state a tenth of a second at a time (App hudTimer): the chip is read once it has
  // been drawn since the tap, not a frame after it, when on a runner's quick frame it could still be the one before: 46765643238,
  // 1 Dec 2026, the app moving freely and the chip still "Moon". What is checked of it is unchanged)
  await page.waitForFunction(() => document.querySelector('#hud .chip.place').getAttribute('aria-pressed') === String(window.app.stay), null, { timeout: 60000 }).catch(() => undefined);
  s0 = await state(page);
  const freed = await page.evaluate(() => ({ stay: window.app.stay, anchor: window.app.rig.anchor?.name ?? null, chip: document.querySelector('#hud .chip.place b').textContent, pressed: document.querySelector('#hud .chip.place').getAttribute('aria-pressed'), pad: !document.querySelector('.free-pad').hidden }));
  await f.drag({ x: mid.x, y: 300 }, { x: mid.x + 70, y: 340 });
  s1 = await state(page);
  // (it goes along with the Moon it is by, as anything let go there would: the Moon is not left to run off along its way round
  // the Sun. It turns round nothing)
  check('the chip at the top tapped, the camera moves freely (turning round nothing, going along with the Moon it is by; the chip says so, the stick is up) and one finger looks around instead',
    !freed.stay && freed.anchor === 'Moon' && freed.chip === 'Moving freely' && freed.pressed === 'false' && freed.pad
      && s0.touchDrag === 'look' && dist(s0.cam, s1.cam) < 1e-3 && Math.abs(s0.forward[0] - s1.forward[0]) + Math.abs(s0.forward[1] - s1.forward[1]) > 0.02,
    JSON.stringify({ ...freed, mode: s0.touchDrag, moved: dist(s0.cam, s1.cam), turned: Math.abs(s0.forward[0] - s1.forward[0]) + Math.abs(s0.forward[1] - s1.forward[1]), tapped: [Math.round(chipAt.x), Math.round(chipAt.y)] }));
  await f.tap(await centreOf(page, '#hud .chip.place'));
  await f.frames(2);
  const stayed = await page.evaluate(() => ({ stay: window.app.stay, anchor: window.app.rig.anchor?.name ?? null, chip: document.querySelector('#hud .chip.place b').textContent, drag: window.app.rig.touchDrag, pad: !document.querySelector('.free-pad').hidden }));
  check('tapped again, it stays on the Moon: riding with it, one finger turning round it, the stick gone', stayed.stay && stayed.anchor === 'Moon' && stayed.chip === 'Moon' && stayed.drag === 'orbit' && !stayed.pad, JSON.stringify(stayed));
  await page.close();
  await ctx.close();
}

// ---------------------------------------------------------------- 3. the interface
{
  const ctx = await phoneContext(browser);
  const page = await open(ctx, '?menu=0&time=2026-10-01T20:00:00Z');
  await ready(page);
  const f = await fingers(page);
  const tapOn = async (sel) => { await f.tap(await centreOf(page, sel)); await f.frames(1); };

  // the card: folded, a slim bar (its name, a line in plain words, Go there) that leaves the view to space; one tap
  // on it opens the card, on a phone upright and on its side and at a desktop's size: the powers, and a row of Look at, Share and
  // Info (the card opened is at most 45 % of an upright screen); under Info, one tap more, a few facts in plain words, and the
  // science (the facts as measured) one more tap away under More science
  await page.evaluate(() => window.app.select(window.app.findByName('Earth')));
  await f.frames(3);
  const cardLook = () => page.evaluate(() => {
    const card = document.querySelector('#hud .card'), r = card.getBoundingClientRect();
    const seen = (sel) => { const e = card.querySelector(sel); if (!e) return false; const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.top >= 0 && b.bottom <= innerHeight && !!document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest('.card'); };
    return {
      W: innerWidth, H: innerHeight, h: Math.round(r.height), name: card.querySelector('h2').textContent, line: card.querySelector('.card-title p').textContent,
      go: seen('[data-act="go"]') && card.querySelector('[data-act="go"]').getBoundingClientRect().height >= 44, more: seen('[data-details]'),
      look: seen('[data-act="centre"]'), share: seen('[data-act="share"]'), info: seen('[data-info]'), mass: seen('[data-power="mass"]'), facts: seen('.facts .plain li'),
      // (powers first: their row stands above the row of Look at, Share and Info)
      powersFirst: !!card.querySelector('[data-power="mass"]') && card.querySelector('[data-power="mass"]').getBoundingClientRect().top < card.querySelector('[data-act="centre"]').getBoundingClientRect().top,
      infoOpen: card.querySelector('[data-info]').getAttribute('aria-expanded'),
      plain: [...card.querySelectorAll('.facts .plain li span')].map((e) => e.textContent), science: seen('.facts dl div'), toggle: seen('[data-science]'),
    };
  });
  for (const [w, h, how] of [[390, 844, 'upright'], [844, 390, 'on its side'], [1280, 720, 'at a desktop size']]) {
    await page.setViewportSize({ width: w, height: h });
    await f.frames(3);
    await page.waitForTimeout(300);
    const bar = await cardLook();
    // (the bar: no more than 9 % of an upright phone's height, 80 px either way up; nothing else of the card shown)
    check(`${how}: the card is a slim bar, its name, a line in plain words and Go there, and nothing else`,
      bar.name === 'Earth' && /^Planet · [\d,.]+ (km|million km) away$/.test(bar.line) && bar.go && bar.more && bar.h <= Math.min(80, 0.09 * Math.max(bar.H, 844)) && !bar.look && !bar.share && !bar.mass && !bar.facts,
      JSON.stringify(bar));
    await tapOn('.card [data-details]');
    const opened = await cardLook();
    check(`${how}: one tap on it opens the card: the powers, then Look at, Share and Info, all on the screen; the facts wait behind Info${how === 'upright' ? ', and the card is at most 45 % of the screen' : ''}`,
      opened.look && opened.share && opened.info && opened.mass && opened.powersFirst && opened.infoOpen === 'false' && !opened.facts && !opened.science && !opened.toggle && (how !== 'upright' || opened.h <= 0.45 * opened.H),
      JSON.stringify({ ...opened, share: undefined, ratio: Number((opened.h / opened.H).toFixed(3)) }));
    if (how === 'upright') await page.screenshot({ path: path.join(outDir, 'touch-6-card-opened.png'), timeout: 300000 });
    await tapOn('.card [data-info]');
    const open = await cardLook();
    // (More science is at the foot of the facts: where they are taller than the room, as on a phone on its side, the list scrolls to it)
    // (the facts' own list scrolled, not the page: scrollIntoView would move the interface's boxes too)
    const toggle = await page.evaluate(() => { const t = document.querySelector('.card [data-science]'), f = document.querySelector('.card .facts'); if (t && f) f.scrollTop = f.scrollHeight; return !!t; });
    await f.frames(1);
    const reach = await cardLook();
    check(`${how}: Info unfolds the facts in plain words under them, Look at, Share and the powers still on the screen; the science still folded, More science at the foot of the facts`,
      open.look && open.share && open.mass && open.infoOpen === 'true' && open.facts && !open.science && open.plain.includes('How far') && open.plain.includes('Size') && toggle && reach.toggle && !reach.science,
      JSON.stringify({ ...open, toggle: reach.toggle }));
    if (reach.toggle) await tapOn('.card [data-science]');
    await page.evaluate(() => { const f = document.querySelector('.card .facts'), d = f?.querySelector('dl div'); if (f && d) f.scrollTop += d.getBoundingClientRect().top - f.getBoundingClientRect().top - 8; });
    await f.frames(1);
    const science = await cardLook();
    check(`${how}: More science unfolds every fact as measured`, science.science, JSON.stringify({ science: science.science }));
    if (how === 'upright') await page.screenshot({ path: path.join(outDir, 'touch-6-card-open.png'), timeout: 300000 });
    await tapOn('.card [data-details]');
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await f.frames(3);
  await tapOn('.card [data-details]');
  await tapOn('.card [data-info]');
  let facts = await page.evaluate(() => [...document.querySelectorAll('.card .facts dt')].map((d) => d.textContent));
  check('Info unfolds the facts of what is selected', facts.includes('Radius') && facts.includes('Distance') && facts.length > 5, facts.join(', '));
  await page.screenshot({ path: path.join(outDir, 'touch-6-details.png'), timeout: 300000 });
  // another body's facts open at their top, not where the last one's were scrolled to (playtest D2:
  // the Moon's opened scrolled down, its Distance out of sight). (The science unfolded: the plain lines alone do not scroll.)
  {
    if (await page.evaluate(() => document.querySelector('.card .science')?.hidden)) await tapOn('.card [data-science]');
    const down = await page.evaluate(() => { const f = document.querySelector('.card .facts'); f.scrollTop = f.scrollHeight; return f.scrollTop; });
    await page.evaluate(() => window.app.select(window.app.findByName('Moon')));
    await f.frames(2);
    await tapOn('.card [data-details]');
    await tapOn('.card [data-info]');
    const top = await page.evaluate(() => ({ name: document.querySelector('.card h2').textContent, scroll: document.querySelector('.card .facts').scrollTop }));
    check("another body's facts open at their top", down > 50 && top.name === 'Moon' && top.scroll === 0, JSON.stringify({ down, ...top }));
  }
  await tapOn('.card [data-act="deselect"]');
  let st = await state(page);
  check('the card closes with its cross', st.selection === null && st.sheet === 'none');

  // places to go
  await tapOn('.hud-tabs [data-tab="explore"]');
  let rows = await page.evaluate(() => [...document.querySelectorAll('.explore .row b')].map((b) => b.textContent));
  st = await state(page);
  // (walking works by touch now: the tour offers the walk at Apollo 17 on a phone too)
  check('Explore opens the tour, with the walk on the Moon', st.sheet === 'explore' && rows.includes('Olympus Mons') && rows.includes('Walk on the Moon at Apollo 17'), rows.slice(0, 4).join(', '));
  await page.screenshot({ path: path.join(outDir, 'touch-7-explore.png'), timeout: 300000 });
  await tapOn('.cats [data-cat="solar"]');
  rows = await page.evaluate(() => [...document.querySelectorAll('.explore .row')].map((b) => ({ name: b.querySelector('b').textContent, photo: b.querySelector('.thumb').classList.contains('photo') })));
  check('the Solar System section lists the planets with their pictures', rows.some((r) => r.name === 'Mars' && r.photo) && rows.length >= 10, rows.map((r) => r.name).join(', '));
  const marsRow = await page.evaluate(() => { const b = [...document.querySelectorAll('.explore .row')].find((x) => x.querySelector('b').textContent === 'Mars'); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await f.tap(marsRow);
  await f.frames(2);
  st = await state(page);
  check('choosing a place closes the sheet and flies there', st.sheet === 'card' && st.selection === 'Mars' && st.flying && st.pill, JSON.stringify([st.sheet, st.selection, st.flying]));
  await tapOn('.hud-flight [data-act="stop"]');
  await f.frames(2);
  st = await state(page);
  // (Stop ends the flight where it is. Staying, the camera stays on the world whose reach it is in, the chip naming it
  // (App.reachOf: a sun's reach is a hundred of its radii); in open space on nothing)
  const reach = await page.evaluate(() => {
    const a = window.app;
    let best = null, most = Infinity;
    for (const b of a.system.bodies) {
      const r = b.kind === 'star' ? b.radius * 100 : b.soiRadius();
      if (b.valid && r < most && b.upos.sub(a.rig.upos).length() < r) { best = b.name; most = r; }
    }
    return best;
  });
  check('Stop ends the flight where it is: on the world whose reach it is in, the chip naming it, or in open space on nothing',
    !st.flying && !st.pill && st.target === reach && (reach ? st.place === reach : /space/.test(st.place)), JSON.stringify({ place: st.place, target: st.target, reach }));

  // search
  await tapOn('.hud-tabs [data-tab="search"]');
  const focused = await page.evaluate(() => document.activeElement === document.querySelector('.searchbox input'));
  await page.keyboard.type('sirius');
  await f.frames(1);
  rows = await page.evaluate(() => [...document.querySelectorAll('.explore .row b')].map((b) => b.textContent));
  const typing = await page.evaluate(() => { const r = document.querySelector('.sheet.explore').getBoundingClientRect(); return { top: r.top, cls: document.querySelector('.sheet.explore').classList.contains('typing') }; });
  check('Search is ready to type, at the top of the screen (clear of the keyboard)', focused && typing.cls && typing.top < 60, JSON.stringify(typing));
  check('typing finds it', rows[0] === 'Sirius', rows.slice(0, 3).join(', '));
  await page.screenshot({ path: path.join(outDir, 'touch-8-search.png'), timeout: 300000 });
  // the iPhone's keyboard, which search brings up: the page's height changes under it without a window resize that has the
  // new size (emulated here: the app's fixed stage, which holds the view, raised at its foot by a keyboard's height, with no
  // resize event at all; without the fix the view stays drawn at the old size and is stretched to the new), and back when it goes.
  // The drawing follows the view's shape each time, so nothing round is drawn squashed (the owner, 28 Nov 2026: "the screen
  // is getting squished when I search for stuff")
  const shape = () => page.evaluate(() => {
    const a = window.app, c = a.renderer.canvas, r = a.renderer;
    return { css: [c.clientWidth, c.clientHeight], buf: [c.width / r.pixelRatio, c.height / r.pixelRatio], aspect: r.camera.aspect };
  });
  const fits = (s) => Math.abs(s.buf[0] - s.css[0]) <= 1 && Math.abs(s.buf[1] - s.css[1]) <= 1 && Math.abs(s.aspect - s.css[0] / s.css[1]) < 0.005;
  await page.evaluate(() => { document.getElementById('stage').style.bottom = '340px'; });
  await f.frames(3);
  const kbOpen = await shape();
  await page.evaluate(() => { document.getElementById('stage').style.bottom = ''; });
  await f.frames(3);
  const kbGone = await shape();
  check('the keyboard\'s coming and going (the page\'s height changing with nothing to say so) squashes nothing: the drawing follows the view\'s shape each time',
    fits(kbOpen) && fits(kbGone) && kbOpen.css[1] < kbGone.css[1] - 300, JSON.stringify({ kbOpen, kbGone }));
  await tapOn('.explore .row');
  st = await state(page);
  check('a result is chosen with a tap', st.selection === 'Sirius' && st.flying && st.sheet === 'card', JSON.stringify([st.selection, st.flying, st.sheet]));
  await page.evaluate(() => window.app.rig.cancelGoto());

  // time
  await tapOn('.chip.clock');
  st = await state(page);
  const timeOpen = st.sheet === 'time';
  // the Time sheet's row keeps four (Reverse, Slower, Pause/Play, Faster); the one way back is the big "Back to now", which shows only when the clock is not at the present moment at real time
  const timeUi = () => page.evaluate(() => {
    const vis = (e) => !!e && !e.hidden && e.getBoundingClientRect().height > 0;
    const back = document.querySelector('#hud .time-today');
    const b = back && back.getBoundingClientRect();
    return {
      row: [...document.querySelectorAll('#hud .transport button')].map((e) => e.dataset.act),
      now: document.querySelectorAll('#hud .transport [data-act="now"]').length,
      back: vis(back), backText: back ? back.textContent.trim() : '', backH: b ? Math.round(b.height) : 0,
      words: document.querySelector('#hud .time-rate').textContent.trim(),
      awayDays: Number((window.app.clock.jdTdb - (Date.now() / 86400000 + 2440587.5)).toFixed(4)), rate: window.app.clock.rate, paused: window.app.clock.paused,
      small: [...document.querySelectorAll('#hud .transport button, #hud .time-today')].filter((e) => !e.hidden).some((e) => e.getBoundingClientRect().height < 44),
    };
  });
  // (the page starts on its own date: put the clock at the present moment first, so that "Back to now" has nothing to offer)
  await page.evaluate(() => window.app.clock.setUtcNow());
  await f.frames(2);
  const atStart = await timeUi();
  check('the Time sheet\'s row has four buttons and no Now; at real time there is no Back to now and the speed reads "Real time"',
    JSON.stringify(atStart.row) === JSON.stringify(['reverse', 'slower', 'pause', 'faster']) && atStart.now === 0 && !atStart.back && atStart.words === 'Real time' && !atStart.small, JSON.stringify(atStart));
  await tapOn('.transport [data-act="pause"]');
  const paused = (await state(page)).paused;
  await tapOn('.transport [data-act="pause"]');
  await tapOn('.transport [data-act="faster"]');
  await tapOn('.transport [data-act="faster"]');
  const fast = (await state(page)).rate;
  await f.frames(2);
  const afterFaster = await timeUi();
  check('after Faster, "Back to now" shows (44 px or more) and the speed reads in words',
    afterFaster.back && afterFaster.backText === 'Back to now' && afterFaster.backH >= 44 && afterFaster.words === '1 minute a second' && !afterFaster.small, JSON.stringify({ fast, ...afterFaster }));
  await tapOn('.transport [data-act="reverse"]');
  const rev = (await state(page)).rate;
  await f.frames(2);
  const afterReverse = await timeUi();
  check('after Reverse, "Back to now" shows and the speed says "backwards"', afterReverse.back && afterReverse.words === '1 minute a second, backwards', JSON.stringify({ rev, ...afterReverse }));
  await page.screenshot({ path: path.join(outDir, 'touch-9-time.png'), timeout: 300000 });
  await tapOn('#hud .time-today');
  await f.frames(2);
  st = await state(page);
  const afterBack1 = await timeUi();
  check('"Back to now" brings real time back, forwards, and goes away', st.rate === 1 && !st.paused && !afterBack1.back && afterBack1.words === 'Real time', JSON.stringify({ rate: st.rate, ...afterBack1 }));
  // (Faster alone, and Reverse alone, from real time)
  await tapOn('.transport [data-act="faster"]');
  await f.frames(2);
  const fasterOnly = await timeUi();
  await tapOn('#hud .time-today');
  await f.frames(2);
  const backA = await timeUi();
  await tapOn('.transport [data-act="reverse"]');
  await f.frames(2);
  const reverseOnly = await timeUi();
  await tapOn('#hud .time-today');
  await f.frames(2);
  st = await state(page);
  const backB = await timeUi();
  check('"Back to now" shows after Faster alone and after Reverse alone, and each time brings real time back',
    fasterOnly.back && fasterOnly.words === '10 times real time' && !backA.back && backA.words === 'Real time'
    && reverseOnly.back && reverseOnly.words === 'Real time, backwards' && !backB.back && st.rate === 1, JSON.stringify({ fasterOnly: fasterOnly.words, backA: backA.back, reverseOnly: reverseOnly.words, backB: backB.back, rate: st.rate }));
  const nowOk = await page.evaluate(() => Math.abs((window.app.clock.jdTdb - 2440587.5) * 86400e3 - Date.now()) < 120e3);
  check('the clock chip opens Time; pause, faster, reverse and now do what they say', timeOpen && paused && fast === 60 && rev === -60 && st.rate === 1 && !st.paused && nowOk, JSON.stringify({ timeOpen, paused, fast, rev, rate: st.rate, nowOk }));

  // a sheet is pulled down to close
  const grab = await centreOf(page, '.sheet.time .sheet-grab');
  await f.drag(grab, { x: grab.x, y: grab.y + 140 }, { steps: 5 });
  await f.frames(1);
  check('a sheet is pulled down by its handle to close it', (await state(page)).sheet !== 'time');

  // settings
  await tapOn('.hud-tabs [data-tab="more"]');
  // (the sheet's first row is the ship now: the switches are a little further down, and the list scrolls to them)
  const tapInMore = async (sel) => {
    await page.evaluate((sel) => document.querySelector(sel).scrollIntoView({ block: 'center' }), sel);
    await f.frames(1);
    await tapOn(sel);
  };
  await tapInMore('.more [data-act="labels"]');
  await tapInMore('.more [data-act="orbits"]');
  st = await state(page);
  const sw = await page.evaluate(() => [...document.querySelectorAll('.more .switch')].map((b) => `${b.dataset.act}:${b.getAttribute('aria-checked')}`).join(' '));
  check('the switches turn names and orbits off, and show it', !st.labels && !st.orbits && /labels:false/.test(sw) && /orbits:false/.test(sw), sw);
  await page.screenshot({ path: path.join(outDir, 'touch-10-more.png'), timeout: 300000 });
  await tapInMore('.more [data-act="labels"]');
  await tapInMore('.more [data-act="orbits"]');
  // (Real size: far worlds drawn their size, not larger: src/render/Bodies.ts, the big look)
  const realSize = async () => {
    await page.evaluate(() => document.querySelector('.more [data-act="real-size"]').scrollIntoView({ block: 'center' }));
    await tapOn('.more [data-act="real-size"]');
    return page.evaluate(() => ({ big: window.app.bodies.bigLook, on: document.querySelector('.more [data-act="real-size"]').getAttribute('aria-checked') }));
  };
  const real = await realSize(), bigAgain = await realSize();
  check('Real size in More draws far worlds as small as they are, and off again bigger', !real.big && real.on === 'true' && bigAgain.big && bigAgain.on === 'false', JSON.stringify({ real, bigAgain }));
  const photoRow = await page.evaluate(() => { const b = document.querySelector('.more [data-act="photo"]'); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await f.tap(photoRow);
  await f.frames(2);
  const hidden = await page.evaluate(() => getComputedStyle(document.querySelector('.hud-dock')).visibility === 'hidden' && getComputedStyle(document.querySelector('.hud-top')).visibility === 'hidden' && !window.app.labels.enabled);
  await f.tap({ x: W / 2, y: 300 });
  await f.frames(2);
  const shown = await page.evaluate(() => getComputedStyle(document.querySelector('.hud-dock')).visibility !== 'hidden' && window.app.labels.enabled && !window.app.photoMode);
  check('photo mode hides everything; a tap brings it back', hidden && shown, JSON.stringify({ hidden, shown }));
  // Save a picture: the picture is downloaded, the sheet gets out of the way, and it is said where the picture went,
  // still to be read three seconds on (playtest D5: "no feedback")
  {
    await tapOn('.hud-tabs [data-tab="more"]');
    const row = await page.evaluate(() => { const b = document.querySelector('.more [data-act="screenshot"]'); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    const download = page.waitForEvent('download', { timeout: 60000 }).catch(() => null);
    // (three seconds from when the toast was put up, not from when the download came: the picture is drawn in a frame, a second or
    // more on a runner, and the toast is on for a wall-clock time)
    await page.evaluate(() => { const t = document.querySelector('.hud-toast'); window.__toastAt = null; new MutationObserver(() => { if (t.classList.contains('show') && window.__toastAt === null) window.__toastAt = performance.now(); }).observe(t, { attributes: true, childList: true, characterData: true, subtree: true }); });
    await f.tap(row);
    const file = (await download)?.suggestedFilename() ?? null;
    await page.waitForFunction(() => window.__toastAt !== null && performance.now() - window.__toastAt >= 3000, null, { timeout: 60000, polling: 100 }).catch(() => undefined);
    const after = await page.evaluate(() => { const t = document.querySelector('.hud-toast'); return { toast: t.classList.contains('show') ? t.textContent : null }; });
    st = await state(page);
    check('Save a picture downloads it, closes the sheet and says where it went', !!file && /\.png$/.test(file) && st.sheet !== 'more' && !!after.toast && after.toast.includes('downloads') && after.toast.includes(file), JSON.stringify({ file, sheet: st.sheet, ...after }));
    await page.screenshot({ path: path.join(outDir, 'touch-10b-saved.png'), timeout: 300000 });
  }
  await page.close();
  await ctx.close();
}

// ---------------------------------------------------------------- 4. sideways
{
  const ctx = await phoneContext(browser, { landscape: true });
  const page = await open(ctx, '?menu=0&time=2026-10-01T20:00:00Z');
  await ready(page);
  const f = await fingers(page);
  await page.evaluate(() => { const a = window.app; a.select(a.findByName('Mars')); a.goTo(a.selection); });
  await f.frames(2);
  const lay = await page.evaluate(() => {
    const box = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
    return { tabs: box('.hud-tabs'), card: box('.sheet.card'), pill: box('.hud-flight'), place: box('.chip.place'), fov: window.app.rig.fovY, w: window.innerWidth, h: window.innerHeight };
  });
  const apart = (a, b) => a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t;
  check('sideways: the tab bar stands at the left edge, the card beside it', lay.tabs.l < 20 && lay.tabs.r < 100 && lay.card.l >= lay.tabs.r && lay.card.b <= lay.h && lay.card.r < lay.w * 0.6, JSON.stringify([lay.tabs, lay.card]));
  check('sideways: nothing overlaps (chips, tabs, card, flight)', apart(lay.tabs, lay.place) && apart(lay.card, lay.place) && apart(lay.pill, lay.card) && apart(lay.pill, lay.place), JSON.stringify(lay));
  check('sideways: the usual field of view', lay.fov === 50);
  const small = (await page.evaluate(() => window.probe.controls())).filter((c) => c.w < 43.5 || c.h < 43.5);
  check('sideways: every control is big enough for a finger', small.length === 0, JSON.stringify(small));
  await page.screenshot({ path: path.join(outDir, 'touch-11-sideways.png'), timeout: 300000 });
  await settle(page);
  await f.tap(await centreOf(page, '.hud-tabs [data-tab="explore"]'));
  await f.frames(2);
  // read at rest: an open sheet slides up 18 px as it comes (sheet-in, styles.css), and two frames
  // after the tap the slide may not have run yet (its foot read 398 of 390 px: 380 + 18)
  await atRest(page, '.sheet.explore');
  const sheet = await page.evaluate(() => { const r = document.querySelector('.sheet.explore').getBoundingClientRect(); return { t: r.top, b: r.bottom, h: window.innerHeight, rows: document.querySelectorAll('.explore .row').length }; });
  check('sideways: a sheet fits the height and scrolls inside', sheet.t >= 0 && sheet.b <= sheet.h && sheet.rows > 5, JSON.stringify(sheet));
  await page.screenshot({ path: path.join(outDir, 'touch-12-sideways-explore.png'), timeout: 300000 });
  await page.close();
  await ctx.close();
}

// ---------------------------------------------------------------- 5. sideways: the view's optical centre
// On a phone on its side the view's optical centre (what is straight ahead, and where the camera holds
// what is selected) is the middle of the part of the screen the interface leaves clear (App's `centre`,
// Hud.clearPart; the camera's `setViewOffset`). Everything that works from a screen position has to
// agree with what is drawn: where a world is on the screen, the ray under a finger, a tap picking it, its
// name, the picture a screenshot saves, and a black hole's disk; and photo mode, which puts the
// interface away, brings the centre back to the middle.
{
  const ctx = await phoneContext(browser, { landscape: true, scale: 1 });
  const page = await open(ctx, '?menu=0&time=2026-10-01T20:00:00Z&target=Mars&dist=60');
  await ready(page);
  const f = await fingers(page);
  await page.evaluate(() => { document.querySelector('.hud-coach [data-coach]')?.click(); });
  // (the card opened: folded it is a bar at the foot, and the clear part is nearly the whole view; open, it
  // stands at the left, and the centre moves over to the right of it)
  const openTheCard = (p) => p.waitForFunction(() => { const c = document.querySelector('#hud .card.on'); if (c && !c.classList.contains('open')) c.querySelector('[data-details]').click(); return !!c; }, null, { timeout: 120000 });
  await openTheCard(page);
  await page.waitForFunction(() => Math.abs(window.app.view.cx) > 30 || Math.abs(window.app.view.cy) > 30, null, { timeout: 120000 });
  await f.frames(20);
  /** the mean light (0..255) of the screen's picture (the screenshot a player saves) in a square of `r` px about each point */
  const lum = (pts) => page.evaluate(async (pts) => {
    const img = new Image();
    img.src = window.app.renderer.screenshot();
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const k = img.width / window.innerWidth;
    return pts.map(([x, y, r]) => {
      const d = g.getImageData(Math.max(0, Math.round((x - r) * k)), Math.max(0, Math.round((y - r) * k)), Math.max(1, Math.round(2 * r * k)), Math.max(1, Math.round(2 * r * k))).data;
      let t = 0;
      for (let i = 0; i < d.length; i += 4) t += d[i] + d[i + 1] + d[i + 2];
      return t / (d.length / 4) / 3;
    });
  }, pts);
  const view = () => page.evaluate(() => {
    const a = window.app, mars = a.findByName('Mars'), rel = mars.upos.sub(a.rig.upos);
    const p = a.project(rel), covers = a.hud.covers();
    const part = a.hud.clearPart?.();
    const W = window.innerWidth, H = window.innerHeight;
    // the ray under the optical centre is straight ahead, and under Mars's pixel it is the way to Mars
    const ahead = a.rig.forward(), toMars = rel.clone().normalize();
    const r1 = a.rig.ray(W / 2 + a.view.cx, H / 2 + a.view.cy), r2 = p ? a.rig.ray(p.x, p.y) : null;
    // projecting what the ray under a pixel looks along comes back to the pixel
    const back = [[40, 30], [700, 60], [300, 300], [W - 5, H - 5]].map(([x, y]) => { const q = a.project(a.rig.ray(x, y).multiplyScalar(1e9)); return q ? Math.hypot(q.x - x, q.y - y) : 1e9; });
    return {
      W, H, cx: a.view.cx, cy: a.view.cy, p, under: p ? covers.filter((c) => p.x >= c.l && p.x <= c.r && p.y >= c.t && p.y <= c.b).length : -1,
      box: part && part.box, rig: { x: a.rig.centre.x, y: a.rig.centre.y },
      aheadErr: r1.angleTo(ahead), marsErr: r2 ? r2.angleTo(toMars) : 1, backErr: Math.max(...back),
      label: a.labels.shown.filter((s) => s.c?.key?.includes('499') || /Mars/.test(s.c?.name ?? '')).map((s) => ({ x: s.ox, y: s.oy })),
    };
  });
  let v = await view();
  check('sideways, a card open: the view\'s centre is off the middle, to the clear part (the camera\'s window, the rig\'s and the app\'s agree)',
    Math.hypot(v.cx, v.cy) > 40 && v.rig.x === v.cx && v.rig.y === v.cy && !!v.box, JSON.stringify(v));
  check('...Mars, selected and aimed at, is at the centre of that clear part: on the screen, under no part of the interface', !!v.p && v.p.x > 0 && v.p.x < v.W && v.p.y > 0 && v.p.y < v.H && v.under === 0
    && v.p.x > v.box.l && v.p.x < v.box.r && v.p.y > v.box.t && v.p.y < v.box.b, JSON.stringify({ p: v.p, box: v.box, under: v.under }));
  check('...the ray under the centre is straight ahead, the ray under Mars\'s pixel is the way to Mars, and the screen and the rays agree everywhere (under 0.05 px)',
    v.aheadErr < 1e-6 && v.marsErr < 1e-5 && v.backErr < 0.05, JSON.stringify({ a: v.aheadErr, m: v.marsErr, b: v.backErr }));
  // what is drawn: Mars's disc (7 px across) is lit where it is projected, and not where the screen's middle is
  const mid = [v.W / 2, v.H / 2, 3];
  let [onMars, atMiddle] = await lum([[v.p.x, v.p.y, 3], mid]);
  check('...and Mars is drawn there (the screenshot is lit at its pixel, dark at the middle of the screen)', onMars > 30 && onMars > 3 * atMiddle, JSON.stringify({ onMars, atMiddle }));
  check('...its name is laid by it', v.label.length > 0 && v.label.every((l) => Math.hypot(l.x - v.p.x, l.y - v.p.y) < 3), JSON.stringify({ label: v.label, p: v.p }));
  await page.screenshot({ path: path.join(outDir, 'touch-13-sideways-centre.png'), timeout: 300000 });
  // a tap on it picks it: another world selected, then a finger on Mars's pixel
  await page.evaluate(() => { const a = window.app; a.select(a.findByName('Jupiter')); });
  // (its card is the same size: the centre stays; where Mars is drawn is read again once it has settled)
  await f.frames(30);
  const before = await page.evaluate(() => window.app.selection?.name);
  v = await view();
  await f.tap({ x: v.p.x, y: v.p.y });
  const after = await page.evaluate(() => window.app.selection?.name);
  check('a tap on Mars where it is drawn picks it', before === 'Jupiter' && after === 'Mars', JSON.stringify({ before, after }));
  // photo mode puts the interface away: the centre is the middle again, and Mars is there; a tap brings it all back
  await page.evaluate(() => window.app.act('photo'));
  // (until the centre is the middle exactly: it eases there in steps of a tenth of a second at most and is set to it within 0.05 px,
  // which is three frames from a pixel at a frame a second and a good many more at sixty: the check is that it is there)
  await page.waitForFunction(() => window.app.view.cx === 0 && window.app.view.cy === 0, null, { timeout: 60000 });
  await f.frames(3);
  const photo = await view();
  [onMars, atMiddle] = await lum([[photo.p.x, photo.p.y, 3], [photo.W / 2 - 150, photo.H / 2 - 100, 3]]);
  check('photo mode: the centre is the middle of the screen, and Mars is drawn where it is projected', photo.cx === 0 && photo.cy === 0 && Math.abs(photo.p.x - photo.W / 2) < 2 && onMars > 30 && onMars > 3 * atMiddle, JSON.stringify({ photo: photo.p, onMars, atMiddle }));
  await page.evaluate(() => window.app.act('photo'));
  await page.waitForFunction(() => Math.abs(window.app.view.cx) > 30 || Math.abs(window.app.view.cy) > 30, null, { timeout: 60000 });
  const back = await page.evaluate(() => ({ cx: window.app.view.cx, cy: window.app.view.cy }));
  check('...and leaving photo mode eases the centre back to the clear part', Math.abs(back.cx - v.cx) < 3 && Math.abs(back.cy - v.cy) < 3 || Math.hypot(back.cx, back.cy) > 30, JSON.stringify({ back, was: [v.cx, v.cy] }));
  await page.close();

  // a black hole: its disk is drawn where it is projected
  const hole = await open(ctx, '?menu=0&time=2026-10-01T20:00:00Z&target=Cygnus%20X-1&dist=40');
  await ready(hole);
  await hole.evaluate(() => { document.querySelector('.hud-coach [data-coach]')?.click(); });
  // (its card opened, as above: it stands at the left and the centre moves well over to the right of it, so that a
  // disk drawn at the middle of the screen instead of where it is projected cannot pass)
  await openTheCard(hole);
  await hole.waitForFunction(() => Math.abs(window.app.view.cx) > 30 || Math.abs(window.app.view.cy) > 30, null, { timeout: 120000 });
  const hf = await fingers(hole);
  await hf.frames(30);
  const h = await hole.evaluate(() => {
    const a = window.app, e = a.selection, p = a.project(e.upos.sub(a.rig.upos)), W = window.innerWidth, H = window.innerHeight;
    const part = a.hud.clearPart?.();
    return { name: e?.name, p, W, H, cx: a.view.cx, cy: a.view.cy, part: part && { x: part.x, y: part.y } };
  });
  const lumH = await hole.evaluate(async (h) => {
    const img = new Image();
    img.src = window.app.renderer.screenshot();
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const k = img.width / window.innerWidth;
    // the brightest 4 px square within 60 px of the projected centre: its disk is drawn about it
    const best = (x0, y0) => { let m = 0; for (let y = y0 - 60; y <= y0 + 60; y += 6) for (let x = x0 - 60; x <= x0 + 60; x += 6) { const d = g.getImageData(Math.round(Math.max(0, x) * k), Math.round(Math.max(0, y) * k), 4, 4).data; m = Math.max(m, (d[0] + d[1] + d[2]) / 3); } return m; };
    // the darkest 4 px square (its mean) within 10 px: the hole's shadow, dark where the hole is and nowhere else near.
    // (Against a fixed spot of the screen the disk's light, as big as the screen, made a poor contrast: 225 there
    // against 126, wherever the card moved the view.)
    const darkest = (x0, y0) => { let m = 1e9; for (let y = y0 - 10; y <= y0 + 10; y += 2) for (let x = x0 - 10; x <= x0 + 10; x += 2) { const d = g.getImageData(Math.round(Math.max(0, x) * k), Math.round(Math.max(0, y) * k), 4, 4).data; let t = 0; for (let i = 0; i < d.length; i += 4) t += d[i] + d[i + 1] + d[i + 2]; m = Math.min(m, t / (d.length / 4) / 3); } return m; };
    // and where the hole would be drawn if its sight lines missed the view's offset: the projected point less the offset, by
    // the mean of a square as wide as half the shadow there, which a shadow would darken all of and a dark lane of the disk
    // cannot (its darkest 4 px square found one, 89 where the disk's light is 150 or so: 46724051976, 1 Dec)
    const mean = (x0, y0, r) => { const d = g.getImageData(Math.round(Math.max(0, x0 - r) * k), Math.round(Math.max(0, y0 - r) * k), Math.round(2 * r * k), Math.round(2 * r * k)).data; let t = 0; for (let i = 0; i < d.length; i += 4) t += d[i] + d[i + 1] + d[i + 2]; return t / (3 * (d.length / 4)); };
    return { at: best(h.p.x, h.p.y), shadow: darkest(h.p.x, h.p.y), unshifted: mean(h.p.x - h.cx, h.p.y - h.cy, 14) };
  }, h);
  // (here 225, 41 and 150 or so: the shadow is about 55 px across, the centre 147 px off the middle)
  check('a black hole is drawn where it is projected, with the centre well off the middle, at the middle of the clear part: its disk bright about the projected point, its shadow dark on it, and no shadow where it would be if it were drawn without the offset',
    Math.hypot(h.cx, h.cy) > 40 && !!h.part && h.cx === h.part.x && h.cy === h.part.y && lumH.at > 40 && lumH.shadow < 0.5 * lumH.unshifted && lumH.unshifted - lumH.shadow > 40, JSON.stringify({ h, lumH }));
  await hole.screenshot({ path: path.join(outDir, 'touch-14-sideways-hole.png'), timeout: 300000 });
  await hole.close();
  await ctx.close();
}

// ---------------------------------------------------------------- 15. flying freely by touch
// (on a keyboard W A S D R F, Shift for ten times; speed in proportion to the height): the chip at the top,
// the camera's toggle, tapped to move freely brings a stick under the left thumb, Up and Down; one finger looks
// around meanwhile; tap, double-tap and pinch are as they were; the chip tapped again puts everything back.
// Upright and on its side.
const W_ = (l) => (l ? 844 : 390), H_ = (l) => (l ? 390 : 844);
for (const landscape of [false, true]) {
  const ctx = await phoneContext(browser, { landscape });
  const page = await open(ctx, '?menu=0&time=2026-10-01T20:00:00Z');
  await ready(page);
  const f = await fingers(page);
  const tag = landscape ? 'on its side' : 'upright';
  const side = landscape ? 'side' : 'up';
  if (await page.evaluate(() => !document.querySelector('.hud-coach').hidden)) await f.tap(await centreOf(page, '.hud-coach [data-coach]'));
  await f.frames(3);
  const free = () => page.evaluate(() => {
    const a = window.app, r = a.rig, pad = document.querySelector('.free-pad');
    const box = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width, h: b.height }; };
    const shown = !!pad && !pad.hidden && getComputedStyle(pad).display !== 'none' && pad.getBoundingClientRect().width > 0;
    return {
      shown, active: !!a.free?.active, drag: r.touchDrag, attr: document.getElementById('hud').hasAttribute('data-free'),
      stick: shown ? box(pad.querySelector('.free-stick')) : null,
      buttons: shown ? [...pad.querySelectorAll('button')].map((b) => ({ what: b.className, ...box(b) })) : [],
      W: innerWidth, H: innerHeight,
    };
  });
  // the chip at the top, the camera's toggle: staying to begin with; tapped, it moves freely and brings the controls
  let st = await page.evaluate(() => { const b = document.querySelector('#hud .chip.place'); return { pressed: b.getAttribute('aria-pressed'), name: b.querySelector('b').textContent, seen: b.getBoundingClientRect().height >= 44, inMore: !!document.querySelector('.switch[data-act="free"], .switch[data-act="look"]') }; });
  check(`${tag}: the chip at the top stays on what the camera is at to begin with, a thumb high; More has no switches for flying or looking any more`, st.pressed === 'true' && st.name === 'Earth' && st.seen && !st.inMore, JSON.stringify(st));
  check(`${tag}: nothing of free flight is over the view before the chip is tapped`, !(await free()).shown, '');
  await f.tap(await centreOf(page, '#hud .chip.place'));
  await f.frames(4);
  let fr = await free();
  const chipNow = await page.evaluate(() => ({ pressed: document.querySelector('#hud .chip.place').getAttribute('aria-pressed'), name: document.querySelector('#hud .chip.place b').textContent, small: document.querySelector('#hud .chip.place small').textContent }));
  check(`${tag}: tapped, the chip says "Moving freely" and how to stay on the Earth again, and brings a stick, Up and Down, all on the screen and finger-sized; one finger now looks`,
    fr.shown && fr.active && fr.attr && fr.drag === 'look' && chipNow.pressed === 'false' && chipNow.name === 'Moving freely' && chipNow.small === 'Tap to stay on Earth'
    && fr.stick.w >= 100 && fr.stick.l >= 0 && fr.stick.r <= fr.W && fr.stick.b <= fr.H
    && fr.buttons.length === 2 && fr.buttons.every((b) => b.w >= 44 && b.h >= 44 && b.l >= 0 && b.r <= fr.W && b.b <= fr.H && b.t >= 0), JSON.stringify({ ...fr, chipNow }));
  // (with a sheet open, More, the stick is put away)
  await f.tap(await centreOf(page, '.hud-tabs [data-tab="more"]'));
  await f.frames(3);
  const during = (await free()).shown;
  await f.tap(await centreOf(page, '.hud-tabs [data-tab="more"]'));
  await f.frames(3);
  check(`${tag}: with More open the stick is put away`, !during, JSON.stringify({ during }));
  // the pad lies on nothing of the interface
  st = await page.evaluate(() => {
    const box = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; };
    const mine = [...document.querySelectorAll('.free-stick, .free-buttons button')].map((e) => ({ what: e.className, ...box(e) }));
    const theirs = [...document.querySelectorAll('#hud .hud-top .chip, #hud .hud-tabs, #hud .hud-slot > .on, #hud .hud-fabs > *')].filter((e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).visibility !== 'hidden').map((e) => ({ what: e.className.slice(0, 30), ...box(e) }));
    const meet = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
    return { hits: mine.flatMap((m) => theirs.filter((o) => meet(m, o)).map((o) => `${m.what}/${o.what}`)), n: mine.length, theirs: theirs.length };
  });
  await f.frames(2);
  check(`${tag}: the stick and buttons lie on no chip, tab, card or round button`, st.hits.length === 0 && st.n === 3, JSON.stringify(st));
  await page.screenshot({ path: path.join(outDir, `touch-15-free-${side}.png`), timeout: 300000 });

  // the stick moves the camera as the keys do: forward, in proportion to the height, ten times at the rim
  const stickAt = async (dx, dy) => { const s = (await free()).stick; return { c: { x: (s.l + s.r) / 2, y: (s.t + s.b) / 2 }, R: s.w / 2, p: { x: (s.l + s.r) / 2 + dx, y: (s.t + s.b) / 2 + dy } }; };
  const motion = async () => page.evaluate(() => {
    const r = window.app.rig, v = r.vel.clone(), m = v.length() || 1, ray = (u) => u.x * v.x / m + u.y * v.y / m + u.z * v.z / m;
    const fwd = r.forward(), up = r.up(), right = r.right();
    return { ratio: r.speed / r.altitude, fwd: ray(fwd), up: ray(up), right: ray(right), alt: r.altitude };
  });
  const hold = async (dx, dy, frames = 8) => {
    await page.evaluate(() => window.app.rig.stop());
    await f.frames(1);
    const s = await stickAt(0, 0);
    await f.press(s.c);
    await f.slide({ x: s.c.x + dx * s.R, y: s.c.y + dy * s.R });
    await f.frames(frames);
    const m = await motion();
    await f.lift();
    await f.frames(3);
    return m;
  };
  const half = await hold(0, -0.5);
  check(`${tag}: pushing the stick up flies the camera forward, at about 0.8 of the height a second (as W does), in proportion to the push`, half.fwd > 0.98 && half.ratio > 0.5 * 0.8 * 0.45 && half.ratio < 1.4 * 0.8 * 0.5, JSON.stringify(half));
  // (what the stick asks of the rig, read while it is held: a frame on a slow machine is long enough for the rig to
  // hold a step at the rim short of the ground, so the speed there is not measured, the multiplier is)
  const asked = async (dy) => {
    await page.evaluate(() => window.app.rig.stop());
    await f.frames(1);
    const s = await stickAt(0, 0);
    await f.press(s.c);
    await f.slide({ x: s.c.x, y: s.c.y + dy * s.R });
    await f.frames(3);
    const a = await page.evaluate(() => ({ ...window.app.free.lastPush, ratio: window.app.rig.speed / window.app.rig.altitude, fwd: window.app.rig.vel.dot(window.app.rig.forward()) / (window.app.rig.vel.length() || 1) }));
    await f.lift();
    await f.frames(3);
    return a;
  };
  const rim = await asked(-1);
  const near = await asked(-0.88);
  check(`${tag}: all the way is ten times faster (Shift), just short of it is not (and the rim is the faster flight)`, rim.boost === 10 && rim.push > 0.99 && near.boost === 1 && near.push > 0.8 && near.push < 0.9 && rim.fwd > 0.98 && rim.ratio > 3 * near.ratio, JSON.stringify({ rim, near }));
  // (twice as far out: the same push, the same share of the height, so twice the speed)
  const left = await hold(-0.6, 0);
  const back = await hold(0, 0.6);
  check(`${tag}: left flies left of where the camera looks, down on the stick flies back`, left.right < -0.98 && back.fwd < -0.98, JSON.stringify({ left: left.right, back: back.fwd }));
  // up and down
  const heldUp = async (cls) => { await page.evaluate(() => window.app.rig.stop()); await f.frames(1); await f.press(await centreOf(page, cls)); await f.frames(8); const m = await motion(); await f.lift(); await f.frames(3); return m; };
  const up = await heldUp('.free-up');
  const down = await heldUp('.free-down');
  check(`${tag}: Up flies along the camera's up, Down against it`, up.up > 0.98 && down.up < -0.98 && up.ratio > 0.4, JSON.stringify({ up: up.up, down: down.up, ratio: up.ratio }));
  // the same push twice as far out goes twice as fast (speed scales with the height, as with the keys)
  await page.evaluate(() => { const a = window.app, e = a.findByName('Earth'); a.placeNear(e, e.radius * 60, 40, 10); });
  await f.frames(6);
  const far = await hold(0, -0.5);
  check(`${tag}: the speed goes with the height: out at 60 radii the same push covers a far greater distance a second`, far.ratio > 0.5 * half.ratio && far.ratio < 1.6 * half.ratio && far.alt > 10 * half.alt, JSON.stringify({ near: half.alt, far: far.alt, nearRatio: half.ratio, farRatio: far.ratio }));
  await page.evaluate(() => { const a = window.app; a.rig.stop(); a.act('home'); });
  await f.frames(6);

  // one finger drags the view: it looks (the camera does not move), nothing is taken for a tap
  await page.evaluate(() => { const a = window.app, e = a.findByName('Earth'); a.placeNear(e, e.radius * 3.4, 40, 10); a.select(null); a.rig.stop(); });
  await f.frames(8);
  const s0 = await state(page);
  await f.drag({ x: W_(landscape) / 2 - 40, y: H_(landscape) / 2 - 80 }, { x: W_(landscape) / 2 + 60, y: H_(landscape) / 2 - 60 });
  const s1 = await state(page);
  const turned = Math.acos(Math.min(1, s0.forward[0] * s1.forward[0] + s0.forward[1] * s1.forward[1] + s0.forward[2] * s1.forward[2]));
  check(`${tag}: one finger dragged on the view looks around, the camera standing still`, turned > 0.05 && dist(s0.cam, s1.cam) < 1e-3 && s1.selection === null, `turned ${(turned * 57.3).toFixed(1)} deg, moved ${dist(s0.cam, s1.cam).toExponential(1)} m`);
  // tap to pick, pinch to zoom, double-tap to fly: as they were
  await page.evaluate(() => window.app.act('home'));
  await f.frames(6);
  const earth = await page.evaluate(() => window.probe.at('Earth'));
  await f.tap({ x: earth.x, y: earth.y });
  await f.frames(4);
  const picked = await page.evaluate(() => window.app.selection?.name ?? null);
  check(`${tag}: a tap on the Earth still selects it`, picked === 'Earth', String(picked));
  const h0 = await page.evaluate(() => window.probe.from('Earth').height);
  await f.pinch(earth, 120, 240);
  const h1 = await page.evaluate(() => window.probe.from('Earth').height);
  check(`${tag}: spreading two fingers still zooms in`, h1 / h0 > 0.4 && h1 / h0 < 0.7, `height x${(h1 / h0).toFixed(3)}`);
  // (a double-tap on the world you are at comes six times closer to the spot, as without free flight)
  await page.evaluate(() => { const a = window.app; a.rig.cancelGoto(); a.act('home'); });
  await f.frames(6);
  const far0 = await page.evaluate(() => window.probe.from('Earth'));
  const spot = { x: W_(landscape) / 2 + 30, y: H_(landscape) / 2 };
  f.wait(1);
  await f.doubleTap(spot);
  // (until the glide has ended, not for a fixed time: a runner's frames are slow)
  await f.frames(2);
  await settle(page);
  await f.frames(3);
  const near0 = await page.evaluate(() => ({ from: window.probe.from('Earth'), flying: window.app.rig.autopilot, still: window.app.free.active }));
  check(`${tag}: a double-tap on the world you are at still comes six times closer, and free flight stays on`, near0.still && !near0.flying && Math.abs(far0.height / near0.from.height - 6) < 0.3, JSON.stringify({ ratio: far0.height / near0.from.height, still: near0.still }));
  await page.evaluate(() => window.app.rig.cancelGoto());
  await f.frames(3);

  // a sheet puts the stick away; closing it brings it back
  await f.tap(await centreOf(page, '.hud-tabs [data-tab="time"]'));
  await f.frames(4);
  const hidden = !(await free()).shown;
  await f.tap(await centreOf(page, '.hud-tabs [data-tab="time"]'));
  await f.frames(4);
  fr = await free();
  check(`${tag}: a sheet (Time) puts the controls away while it is open, and they come back`, hidden && fr.shown, JSON.stringify({ hidden, back: fr.shown }));

  // a change made while flying freely (setup: the Earth twice as heavy, as its Mass slider makes one): Watch is offered
  // clear above the stick and buttons, whole on the screen and the topmost thing under a finger (2 Dec 2026: the card
  // steps aside in free flight, and Watch came down onto the stick and Down); the stick and buttons where they were
  const padBefore = JSON.stringify((await free()).stick);
  await page.evaluate(() => { const a = window.app, e = a.findByName('Earth'); a.beginChange('mass', e, false, "Earth's mass"); a.physics.setMass(e, 2 * e.gm, a.clock.jdTdb); a.endChange(); });
  await f.frames(6);
  const watchClear = await page.evaluate(() => {
    const box = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; };
    const w = document.querySelector('#hud .hud-watch'), sb = w.querySelector('.watch-start').getBoundingClientRect(), wb = box(w);
    const meet = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
    const top = document.elementFromPoint((sb.left + sb.right) / 2, (sb.top + sb.bottom) / 2);
    return {
      shown: !w.hidden && wb.r > wb.l, offer: w.classList.contains('offer'), watch: wb,
      over: [...document.querySelectorAll('.free-stick, .free-buttons button')].filter((e) => meet(box(e), wb)).map((e) => e.className),
      onScreen: wb.l >= 0 && wb.t >= 0 && wb.r <= innerWidth && wb.b <= innerHeight, reachable: !!top?.closest('.watch-start'),
    };
  });
  const padAfter = JSON.stringify((await free()).stick);
  check(`${tag}: a change made while flying freely, Watch is offered clear above the stick and buttons (where they were), wholly on the screen and under a finger`,
    watchClear.shown && watchClear.offer && watchClear.over.length === 0 && watchClear.onScreen && watchClear.reachable && padAfter === padBefore, JSON.stringify({ ...watchClear, padBefore, padAfter }));
  await page.screenshot({ path: path.join(outDir, `touch-15-free-watch-${side}.png`), timeout: 300000 });
  await page.evaluate(() => window.app.act('reality'));
  await f.frames(4);

  // the ship has its own controls: boarding it puts free flight away, and the switch is refused there
  await page.evaluate(() => window.app.game.setMode('chase'));
  await f.frames(5);
  fr = await free();
  await page.evaluate(() => window.app.act('free'));
  await f.frames(2);
  const refused = await page.evaluate(() => ({ active: window.app.free.active, toast: document.querySelector('.hud-toast').textContent }));
  check(`${tag}: in the ship free flight is put away and cannot be switched on`, !fr.active && !fr.shown && fr.drag === 'orbit' && !refused.active && /ship/.test(refused.toast), JSON.stringify({ fr: { active: fr.active, shown: fr.shown, drag: fr.drag }, refused }));
  await page.evaluate(() => window.app.game.setMode('off'));
  await f.frames(4);

  // the chip tapped again puts everything back: what one finger does, what the camera rides with
  await page.evaluate(() => window.app.act('stay'));
  await f.frames(3);
  fr = await free();
  check(`${tag}: moving freely again (after the ship), the controls are there`, fr.shown && fr.active, JSON.stringify({ shown: fr.shown }));
  await f.tap(await centreOf(page, '#hud .chip.place'));
  await f.frames(4);
  fr = await free();
  const back2 = await page.evaluate(() => ({ stay: window.app.stay, anchor: window.app.rig.anchor?.name ?? null, pressed: document.querySelector('#hud .chip.place').getAttribute('aria-pressed') }));
  check(`${tag}: the chip tapped again stays on the Earth: the controls go and one finger does what it did (turn round the world)`, !fr.shown && !fr.active && !fr.attr && fr.drag === 'orbit' && back2.stay && back2.anchor === 'Earth' && back2.pressed === 'true', JSON.stringify({ shown: fr.shown, drag: fr.drag, back2 }));
  const c0 = await state(page);
  await f.drag({ x: W_(landscape) / 2 - 40, y: H_(landscape) / 2 - 80 }, { x: W_(landscape) / 2 + 60, y: H_(landscape) / 2 - 60 });
  const c1 = await state(page);
  check(`${tag}: and a drag turns round the world again (the camera goes round it)`, dist(c0.cam, c1.cam) > 1e3, `moved ${(dist(c0.cam, c1.cam) / 1e3).toFixed(0)} km`);
  await ctx.close();
}

// ... on every phone size: the controls lie on nothing of the interface and are all on the screen
{
  const ctx = await phoneContext(browser);
  const page = await open(ctx, '?menu=0&time=2026-10-01T20:00:00Z');
  await ready(page);
  const f = await fingers(page);
  if (await page.evaluate(() => !document.querySelector('.hud-coach').hidden)) await f.tap(await centreOf(page, '.hud-coach [data-coach]'));
  await page.evaluate(() => { window.app.act('free'); });
  await f.frames(4);
  const sizes = [[390, 844, 0], [390, 664, 0], [375, 667, 0], [360, 640, 0], [430, 932, 0], [844, 390, 0], [844, 280, 47], [667, 375, 0], [932, 430, 47], [740, 360, 0]];
  const bad = [];
  for (const [w, h, inset] of sizes) {
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate((inset) => { const r = document.documentElement.style; r.setProperty('--safe-l', `${inset}px`); r.setProperty('--safe-r', `${inset}px`); }, inset);
    await f.frames(3);
    await page.waitForTimeout(400);
    await f.frames(2);
    const got = await page.evaluate(() => {
      const box = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width, h: b.height }; };
      const shown = (e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none';
      const mine = [...document.querySelectorAll('.free-stick, .free-buttons button')].filter(shown).map((e) => ({ what: e.className.split(' ')[0], ...box(e) }));
      const theirs = [...document.querySelectorAll('#hud .hud-top .chip, #hud .hud-tabs, #hud .hud-slot > .on, #hud .hud-fabs > *, #hud .hud-notice:not([hidden]), #hud .live-mark:not([hidden]), #hud .hud-flight:not([hidden])')].filter(shown).map((e) => ({ what: e.className.split(' ').slice(0, 2).join('.'), ...box(e) }));
      return { mine, theirs, W: innerWidth, H: innerHeight };
    });
    const meet = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
    const hits = got.mine.flatMap((m) => got.theirs.filter((o) => meet(m, o)).map((o) => `${m.what}/${o.what}`));
    const among = got.mine.flatMap((m, i) => got.mine.slice(i + 1).filter((o) => meet(m, o)).map((o) => `${m.what}/${o.what}`));
    const off = got.mine.filter((m) => m.l < 0 || m.t < 0 || m.r > got.W + 0.5 || m.b > got.H + 0.5).map((m) => `${m.what} off screen`);
    // (the stick, Up and Down: no Done since 28 Nov 2026, the chip at the top is the way back)
    if (hits.length || among.length || off.length || got.mine.length !== 3) bad.push({ size: `${w}x${h}${inset ? ` inset ${inset}` : ''}`, n: got.mine.length, hits, among, off });
    if (w === 360 && h === 640) await page.screenshot({ path: path.join(outDir, 'touch-16-free-small.png'), timeout: 300000 });
    if (w === 844 && h === 280) await page.screenshot({ path: path.join(outDir, 'touch-17-free-side-bars.png'), timeout: 300000 });
  }
  check('free flight\'s stick and buttons, on every phone size (upright, on its side, bars or not), lie on nothing of the interface or of each other, and are all on the screen', bad.length === 0, JSON.stringify(bad).slice(0, 700));
  await ctx.close();
}

// ---------------------------------------------------------------- 16. less on the screen (the owner, 28 Nov 2026)
// No round ship button (the ship is the first row of More); live physics is a small pill that opens its sheet (Undo, Back to
// reality, the log); a change offers one button, "Watch what it does"; the card opened is its powers and a row of Look at, Share
// and Info, at most 45 % of an upright screen, its facts behind Info; the clock chip is one line. And on every phone size, upright
// and on its side, and at a desktop's size, none of it lies on another.
{
  const ctx = await phoneContext(browser);
  const page = await open(ctx, '?menu=0&time=2026-10-01T20:00:00Z&paused=1');
  await ready(page);
  const f = await fingers(page);
  const tapOn = async (sel) => { await f.tap(await centreOf(page, sel)); await f.frames(1); };
  if (await page.evaluate(() => !document.querySelector('.hud-coach').hidden)) await tapOn('.hud-coach [data-coach]');
  await page.evaluate(() => { const a = window.app; a.select(a.findByName('Earth')); });
  await f.frames(4);
  const seen = (e) => !!e && !e.hidden && e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().height > 0 && getComputedStyle(e).display !== 'none';

  // the clock chip: one line, the date alone at real time; the date and the speed in words when time runs otherwise
  const jdStart = await page.evaluate(() => window.app.clock.jdTdb);
  await page.evaluate(() => { window.app.clock.setUtcNow(); window.app.clock.paused = false; window.app.clock.rate = 1; });
  await f.frames(3);
  const chipOf = () => page.evaluate(() => {
    const c = document.querySelector('#hud .chip.clock'), b = c.querySelector('b').getBoundingClientRect(), sm = c.querySelector('small'), s = sm.getBoundingClientRect();
    return { date: c.querySelector('b').textContent, speed: sm.textContent, speedShown: s.width > 0, oneLine: s.width === 0 || Math.abs((b.top + b.bottom) / 2 - (s.top + s.bottom) / 2) < 6, h: c.getBoundingClientRect().height };
  });
  const real = await chipOf();
  check('the clock chip at real time reads only the date, on one line', /^\d{1,2} [A-Z][a-z]{2} \d{4}$/.test(real.date) && real.speed === '' && !real.speedShown && real.oneLine, JSON.stringify(real));
  await page.evaluate(() => { window.app.clock.rate = 86400; });
  await f.frames(3);
  const day = await chipOf();
  await page.evaluate(() => { window.app.clock.rate = 1000 * 365.25 * 86400; });
  await f.frames(3);
  const years = await chipOf();
  // (a thousand years a second has carried the date far off: the page's own date again, and an hour a second backwards)
  await page.evaluate((jd) => { window.app.clock.jdTdb = jd; window.app.clock.rate = -3600; }, jdStart);
  await f.frames(3);
  const back = await chipOf();
  check('when time runs otherwise the chip says the date and the speed in words on one line ("1 day a second"; "fast" where it would not fit; backwards marked), and a tap on it opens Time',
    day.speed === '1 day a second' && day.speedShown && day.oneLine && years.speed === 'fast' && years.oneLine && back.speed === '◀ 1 hour a second' && back.oneLine && day.h <= 50,
    JSON.stringify({ day, years: years.speed, back: back.speed }));
  await tapOn('.chip.clock');
  check('...Time opens as it did', (await state(page)).sheet === 'time');
  await tapOn('.sheet.time [data-close]');
  await page.evaluate((jd) => { window.app.clock.jdTdb = jd; window.app.clock.rate = 1; window.app.clock.paused = true; }, jdStart);
  await f.frames(2);

  // live physics: a small pill; the change offers one button to watch it
  const none = await page.evaluate(() => !!document.querySelector('#hud .live-mark') && document.querySelector('#hud .live-mark').hidden);
  await page.evaluate(() => { const a = window.app; a.massHeld(true); a.setMass(0.4); a.massHeld(false); });
  await page.waitForFunction(() => window.app.physics.on && window.app.watch.state === 'offered', null, { timeout: 120000 });
  await f.frames(3);
  const pill = await page.evaluate(() => {
    const m = document.querySelector('#hud .live-mark'), r = m.getBoundingClientRect(), p = document.querySelector('#hud .chip.place').getBoundingClientRect(), what = m.querySelector('.live-what');
    return { h: r.height, w: r.width, place: p.width, buttons: [...m.querySelectorAll('button')].filter((b) => !b.hidden).length, words: `${what.querySelector('b').textContent} ${what.querySelector('small').textContent}`.trim(), top: r.top, placeBottom: p.bottom, undoInPill: !!m.querySelector('.live-undo, .live-back') };
  });
  check('live physics is a small pill under the chips: at most 44 px high, no wider than the place chip, "Live" and since when, one button, and no Undo or Back to reality on it',
    none && pill.h <= 44.5 && pill.h >= 44 && pill.w <= pill.place + 0.5 && pill.buttons === 1 && /^Live( since \d+ [A-Z][a-z]{2}( \d{4})?)?$/.test(pill.words) && !pill.undoInPill && pill.top >= pill.placeBottom, JSON.stringify(pill));
  const offer = await page.evaluate(() => {
    const w = document.querySelector('#hud .hud-watch'), start = w.querySelector('.watch-start'), close = w.querySelector('.watch-close'), vis = (e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== 'none';
    return { chip: vis(w), startText: start.textContent.trim(), start: vis(start), startH: start.getBoundingClientRect().height, close: vis(close), closeH: close.getBoundingClientRect().height, text: vis(w.querySelector('.watch-text')), stop: vis(w.querySelector('.watch-stop')) };
  });
  check('after a change the watch chip is one button, "Watch what it does", with its cross beside it (each a thumb high), and no sentence',
    offer.chip && offer.startText === 'Watch what it does' && offer.start && offer.startH >= 44 && offer.close && offer.closeH >= 44 && !offer.text && !offer.stop, JSON.stringify(offer));
  await page.screenshot({ path: path.join(outDir, 'touch-18-watch-offered.png'), timeout: 300000 });
  await tapOn('.hud-watch .watch-start');
  await page.waitForFunction(() => window.app.watch.state === 'watching', null, { timeout: 120000 });
  await f.frames(2);
  const watching = await page.evaluate(() => { const w = document.querySelector('#hud .hud-watch'), vis = (e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== 'none'; return { text: w.querySelector('.watch-text').textContent, textShown: vis(w.querySelector('.watch-text')), stop: vis(w.querySelector('.watch-stop')), start: vis(w.querySelector('.watch-start')) }; });
  check('Watch runs the watch: "Watching: ...", with Stop, and the offer gone', /^Watching: [\d.,]+ \w+ a second$/.test(watching.text) && watching.textShown && watching.stop && !watching.start, JSON.stringify(watching));
  await tapOn('.hud-watch .watch-stop');
  await f.frames(2);
  await page.screenshot({ path: path.join(outDir, 'touch-19-live-pill.png'), timeout: 300000 });

  // the pill opens its sheet: when it began, Undo and Back to reality (each a thumb high, with a plain line), the log
  await tapOn('.live-mark .live-what');
  await f.frames(3);
  await page.waitForTimeout(400);
  const sheet = await page.evaluate(() => {
    const sh = document.querySelector('#hud .sheet.live'), on = sh.classList.contains('on'), box = (s) => { const r = sh.querySelector(s).getBoundingClientRect(); return { h: r.height, ok: r.top >= 0 && r.bottom <= innerHeight }; };
    return { on, about: sh.querySelector('.live-about').textContent, undo: box('.live-undo'), back: box('.live-back'), lines: [...sh.querySelectorAll('.live-way small')].map((e) => e.textContent), log: !!sh.querySelector('.live-log'), left: !!sh.querySelector('.live-left'), card: document.querySelector('#hud .sheet.card').classList.contains('on') };
  });
  check('a tap on the pill opens a small sheet: since when, Undo and Back to reality each a thumb high with a plain line, and the log; the card gives way',
    sheet.on && /^Since 1 October 2026/.test(sheet.about) && sheet.undo.h >= 44 && sheet.back.h >= 44 && sheet.undo.ok && sheet.back.ok && sheet.lines.length === 2 && sheet.lines.every((l) => l.length > 10) && sheet.log && sheet.left && !sheet.card, JSON.stringify(sheet));
  await page.screenshot({ path: path.join(outDir, 'touch-20-live-sheet.png'), timeout: 300000 });
  await tapOn('.sheet.live .live-undo');
  await page.waitForFunction(() => !window.app.physics.on, null, { timeout: 120000 });
  await f.frames(3);
  const undone = await page.evaluate(() => ({ on: window.app.physics.on, mass: window.app.findByName('Earth').gm / window.app.physics.realGm(window.app.findByName('Earth')), shut: !document.querySelector('#hud .sheet.live.on'), pillGone: document.querySelector('#hud .live-mark').hidden }));
  check('Undo in the sheet takes the change back: the real Earth, the sheet shut, and (nothing left to undo) the pill gone', !undone.on && undone.mass === 1 && undone.shut && undone.pillGone, JSON.stringify(undone));
  await page.evaluate(() => { const a = window.app; a.massHeld(true); a.setMass(0.4); a.massHeld(false); });
  await page.waitForFunction(() => window.app.physics.on, null, { timeout: 120000 });
  await f.frames(3);
  await tapOn('.live-mark .live-what');
  await f.frames(3);
  await page.waitForTimeout(400);
  await tapOn('.sheet.live .live-back');
  await page.waitForFunction(() => !window.app.physics.on, null, { timeout: 120000 });
  await f.frames(3);
  const reality = await page.evaluate(() => ({ on: window.app.physics.on, mass: window.app.findByName('Earth').gm / window.app.physics.realGm(window.app.findByName('Earth')), shut: !document.querySelector('#hud .sheet.live.on') }));
  check('...and Back to reality puts the real Solar System back, the sheet shut', !reality.on && reality.mass === 1 && reality.shut, JSON.stringify(reality));

  // every phone size, upright and on its side, and a desktop's: nothing of it overlaps, and all of it is on the screen; upright the card opened is at most 45 %
  await page.evaluate(() => { const a = window.app; a.massHeld(true); a.setMass(0.4); a.massHeld(false); });
  await page.waitForFunction(() => window.app.physics.on && window.app.watch.state === 'offered', null, { timeout: 120000 });
  const sizes = [[390, 844, 0], [390, 664, 0], [375, 667, 0], [360, 640, 0], [430, 932, 0], [844, 390, 0], [844, 280, 47], [667, 375, 0], [932, 430, 47], [740, 360, 0], [1280, 720, 0]];
  const bad = [];
  for (const [w, h, inset] of sizes) {
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate((inset) => { const r = document.documentElement.style; r.setProperty('--safe-l', `${inset}px`); r.setProperty('--safe-r', `${inset}px`); }, inset);
    await f.frames(3);
    await page.waitForTimeout(400);
    // (the card opened, the Earth chosen: what it is when the most is on the screen at once)
    await page.evaluate(() => { const c = document.querySelector('#hud .card'); if (c.classList.contains('open')) c.querySelector('[data-details]').click(); });
    await f.frames(2);
    await page.evaluate(() => { const c = document.querySelector('#hud .card'); if (!c.classList.contains('open')) c.querySelector('[data-details]').click(); });
    await f.frames(3);
    const got = await page.evaluate(() => {
      const shown = (e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none';
      const parts = [...document.querySelectorAll('#hud .chip.place, #hud .chip.clock, #hud .live-mark, #hud .hud-watch, #hud .hud-slot > .on, #hud .hud-tabs, #hud .fab')].filter(shown).map((e) => { const b = e.getBoundingClientRect(); return { what: e.className.split(' ').slice(0, 2).join('.'), l: b.left, r: b.right, t: b.top, b: b.bottom }; });
      const card = document.querySelector('#hud .sheet.card').getBoundingClientRect(), open = document.querySelector('#hud .sheet.card').classList.contains('open');
      return { parts, W: innerWidth, H: innerHeight, cardH: card.height, open, scroll: document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight };
    });
    const meet = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
    const hits = got.parts.flatMap((m, i) => got.parts.slice(i + 1).filter((o) => meet(m, o)).map((o) => `${m.what}/${o.what}`));
    const off = got.parts.filter((m) => m.l < -0.5 || m.t < -0.5 || m.r > got.W + 0.5 || m.b > got.H + 0.5).map((m) => `${m.what} off screen`);
    const tall = got.W < got.H && got.cardH > 0.45 * got.H;
    if (hits.length || off.length || tall || !got.open || !got.scroll) bad.push({ size: `${w}x${h}${inset ? ` inset ${inset}` : ''}`, hits, off, tall, cardH: Math.round(got.cardH), open: got.open, scroll: got.scroll });
    if (w === 390 && h === 844) await page.screenshot({ path: path.join(outDir, 'touch-21-card-live-390.png'), timeout: 300000 });
    if (w === 844 && h === 390) await page.screenshot({ path: path.join(outDir, 'touch-22-card-live-side.png'), timeout: 300000 });
    if (w === 1280) await page.screenshot({ path: path.join(outDir, 'touch-23-card-live-desk.png'), timeout: 300000 });
  }
  check('on every phone size (upright, on its side, bars or not) and a desktop\'s, the chips, the live pill, the watch chip, the card opened (upright at most 45 % of the screen) and the tab bar lie on nothing of each other, and are all on the screen', bad.length === 0, JSON.stringify(bad).slice(0, 700));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { const r = document.documentElement.style; r.removeProperty('--safe-l'); r.removeProperty('--safe-r'); });
  await f.frames(3);
  await ctx.close();
}

// ... the ship is the first row of More: "Fly my ship" boards it (and, with a far world chosen, flies there)
{
  const ctx = await phoneContext(browser);
  const page = await open(ctx, '?menu=0&time=2026-10-01T20:00:00Z&paused=1');
  await ready(page);
  const f = await fingers(page);
  const tapOn = async (sel) => { await f.tap(await centreOf(page, sel)); await f.frames(1); };
  if (await page.evaluate(() => !document.querySelector('.hud-coach').hidden)) await tapOn('.hud-coach [data-coach]');
  await tapOn('.hud-tabs [data-tab="more"]');
  await f.frames(3);
  await page.waitForTimeout(400);
  const row = await page.evaluate(() => {
    const first = document.querySelector('#hud .more .list > :first-child'), r = first.getBoundingClientRect();
    return { first: first.classList.contains('ship-row'), text: first.querySelector('b').textContent, act: first.dataset.act, h: r.height, round: document.querySelectorAll('#hud .ship-fab').length };
  });
  check('More\'s first row is "Fly my ship", a thumb high, and there is no round ship button', row.first && row.text === 'Fly my ship' && row.act === 'ship-go' && row.h >= 44 && row.round === 0, JSON.stringify(row));
  await page.screenshot({ path: path.join(outDir, 'touch-24-more-ship.png'), timeout: 300000 });
  await tapOn('.hud-tabs [data-tab="more"]');
  await page.evaluate(() => window.app.select(window.app.findByName('Mars')));
  await f.frames(3);
  await tapOn('.hud-tabs [data-tab="more"]');
  await f.frames(2);
  const there = await page.evaluate(() => document.querySelector('#hud .more .ship-row b').textContent);
  check('with a far world chosen the row says "Fly my ship there"', there === 'Fly my ship there', there);
  await tapOn('.more .ship-row');
  await page.waitForFunction(() => window.app.game.active, null, { timeout: 120000 });
  await f.frames(3);
  const boarded = await page.evaluate(() => ({ active: window.app.game.active, sheet: document.querySelector('#hud').dataset.sheet, mode: document.querySelector('#hud').dataset.mode, ship: !!window.app.game.flight.on }));
  check('the row boards the ship, and the sheet is put away', boarded.active && boarded.sheet !== 'more' && boarded.mode === 'ship', JSON.stringify(boarded));
  await page.evaluate(() => window.app.game.setMode('off'));
  await ctx.close();
}

console.log(errors.length ? `console errors:\n${errors.slice(0, 10).join('\n')}` : 'no console errors');
check('no console errors', errors.length === 0);
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
