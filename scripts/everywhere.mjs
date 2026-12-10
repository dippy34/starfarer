// The same works-everywhere sweep at every kind of place, on a 390 x 844 touch page. Search by the
// name a person types, open the card, go there, tap the thing itself, check which powers work and
// tap every other for its reason, use Move and Mass with Undo where offered, and open a shared link.
// Usage: node scripts/everywhere.mjs [baseUrl] [outDir] [solar|stars|planets|deep|all]
//   EVERYWHERE_ONLY=Earth,Gl 9848 b runs just those places while developing; the four parts together are the suite.
import { collectErrors, launchBrowser, liveWay, openCard, undoOffered } from './lib/browser.mjs';
import { fingers, phoneContext } from './lib/touch.mjs';
import fs from 'node:fs';
import path from 'node:path';

const base = process.argv[2] ?? 'http://127.0.0.1:5173/';
const outDir = process.argv[3] ?? 'screenshots';
const part = process.argv[4] ?? 'all';
const START = '2026-10-01T20:00:00Z';
const SEARCH_WAIT = 30_000;
const ARRIVAL_WAIT = 600_000;

// The powers that work today, from the support matrix in docs/notes/works-everywhere.md. Every other
// power must remain visible and dimmed, and tapping it must show its own short reason.
const POWERS = {
  planet: ['Mass', 'Size', 'Move', 'Add', 'Remove'],
  // anything can be made by anything with a mass (29 Nov 2026, src/app/WhatIf.ts canAdd): a moon has Add too
  moon: ['Mass', 'Size', 'Move', 'Add', 'Remove'],
  sun: ['Mass', 'Move', 'Add', 'Remove'],
  dwarf: ['Mass', 'Size', 'Move', 'Add', 'Remove'],
  // another star's planets and their star, under live physics one system at a time (src/universe/PlanetarySim.ts): Size
  // only for a planet measured in transit; Add round another star too since 29 Nov 2026
  transiting: ['Mass', 'Size', 'Move', 'Add', 'Remove'],
  exoplanet: ['Mass', 'Move', 'Add', 'Remove'],
  host: ['Mass', 'Move', 'Add', 'Remove'],
  // a comet can be taken away, moved and thrown (task/comet-powers); Mass, Size and Add stay off, each with its reason
  comet: ['Move', 'Remove'],
  // an asteroid of the belt, found by its name, is a world of its own (1 Dec 2026, src/universe/Belt.ts): no mass measured, so
  // Move (and Throw) and Remove; Mass, Size and Add stay off, each with its reason
  belt: ['Move', 'Remove'],
  // a black hole of the catalogue: its Mass changes the hole itself (task/hole-mass); since 1 Dec 2026 Move, Add and Remove too, through
  // live physics round it with its companion star (src/app/Systems.ts holeSystem; it was Mass alone); Size stays off, with its reason
  hole: ['Mass', 'Move', 'Add', 'Remove'],
  // a galaxy weighed in our data (2 Dec 2026, src/app/GalaxyGod.ts): Mass, Move (and Throw) and Remove through the galaxies' own
  // live physics; Size and Add stay off, each with its reason (it was none). The Milky Way is where everything is seen from: no Move
  galaxy: ['Mass', 'Move', 'Add', 'Remove'],
  ourGalaxy: ['Mass', 'Add', 'Remove'],
  none: [],
};

// a star with no planets known is weighed by its light, and its Mass says so (src/app/App.ts massMark)
const LIGHT_MASS = /^[\d.,]+ Suns? \(estimated from its light\)$/;
// a star of a double star with a measured orbit (ORB6) is weighed by the pair's orbit, its share by its light (src/app/Systems.ts pairOf)
const PAIR_MASS = /^[\d.,]+ Suns? \(from its pair's orbit\)$/;
// the Milky Way and M31 as van der Marel and others modelled them in 2012 (public/data/galaxy-masses.json): 1.5 trillion Suns
const GALAXY_MASS = /^1\.5 trillion Suns \(as van der Marel and others modelled it, 2012\)$/;

const PLACES = [
  { part: 'solar', label: 'Earth', query: 'Earth', rows: ['Earth'], powers: POWERS.planet },
  { part: 'solar', label: 'Moon', query: 'Moon', rows: ['Moon'], powers: POWERS.moon },
  { part: 'solar', label: 'Sun', query: 'Sun', rows: ['Sun'], powers: POWERS.sun },
  { part: 'solar', label: 'Jupiter', query: 'Jupiter', rows: ['Jupiter'], powers: POWERS.planet },
  { part: 'solar', label: 'Ceres', query: 'Ceres', rows: ['Ceres'], powers: POWERS.dwarf },
  { part: 'solar', label: 'Halley', query: 'Halley', rows: ['1P/Halley'], fallback: '1P/Halley', powers: POWERS.comet },
  { part: 'solar', label: 'Eros (an asteroid of the belt)', query: 'Eros', rows: ['Eros'], detail: /^near-earth asteroid$/, powers: POWERS.belt },
  // a star with no planets known has the powers of one with planets since 1 Dec 2026, its mass worked out from its light
  // (src/app/Systems.ts sandbox; the owner's "God mode does not work on everything yet"): it was none, each with its reason
  // (since 1 Dec 2026 Sirius and Sirius B are one system, B going round on its measured orbit: its mass is the pair's orbit's share)
  { part: 'stars', label: 'Sirius', query: 'Sirius', rows: ['Sirius'], powers: POWERS.host, massWords: PAIR_MASS },
  { part: 'stars', label: 'Betelgeuse', query: 'Betelgeuse', rows: ['Betelgeuse'], powers: POWERS.host, massWords: LIGHT_MASS },
  // Alpha Centauri is the system name people type; today's catalogue calls its two stars Rigil
  // Kentaurus and Toliman. Either real catalogue entry is a valid answer to that name.
  // (Rigil Kentaurus is within 10 pc and has no planets in the archive: a star people know gets no made-up ones)
  { part: 'stars', label: 'Alpha Centauri', query: 'Alpha Centauri', rows: ['Rigil Kentaurus', 'Toliman', 'Alpha Centauri'], fallback: 'Rigil Kentaurus', powers: POWERS.host, massWords: PAIR_MASS },
  { part: 'stars', label: 'TRAPPIST-1 (the star)', query: 'TRAPPIST-1', rows: ['TRAPPIST-1'], powers: POWERS.host },
  { part: 'planets', label: 'Proxima Cen b', query: 'Proxima Cen b', rows: ['Proxima Cen b'], powers: POWERS.exoplanet },
  { part: 'planets', label: 'TRAPPIST-1 e', query: 'TRAPPIST-1 e', rows: ['TRAPPIST-1 e'], powers: POWERS.transiting },
  { part: 'planets', label: '51 Peg b', query: '51 Peg b', rows: ['51 Peg b'], powers: POWERS.exoplanet },
  // (a made-up planet: of a faint star far off, Gl 9848, 56 pc and magnitude 11; a star people know gets none, Vega included)
  { part: 'planets', label: 'Gl 9848 b (generated)', query: 'Gl 9848 b', rows: ['Gl 9848 b'], powers: POWERS.exoplanet },
  { part: 'deep', label: 'deep space', openSpace: true },
  { part: 'deep', label: 'Sagittarius A*', query: 'Sagittarius A*', rows: ['Sagittarius A*'], powers: POWERS.hole },
  { part: 'deep', label: 'Cygnus X-1', query: 'Cygnus X-1', rows: ['Cygnus X-1'], detail: /^black hole$/, powers: POWERS.hole },
  { part: 'deep', label: 'inside the Orion Nebula', query: 'Orion Nebula', rows: ['Orion Nebula'], inside: true, powers: POWERS.none },
  { part: 'deep', label: 'beside Andromeda', query: 'Andromeda', rows: ['Andromeda Galaxy'], fallback: 'Andromeda Galaxy', powers: POWERS.galaxy, massWords: GALAXY_MASS, future: true, made: true },
  { part: 'deep', label: 'Milky Way', query: 'Milky Way', rows: ['Milky Way'], powers: POWERS.ourGalaxy, massWords: GALAXY_MASS },
];

const only = (process.env.EVERYWHERE_ONLY ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const places = PLACES.filter((p) => (part === 'all' || p.part === part) && (!only.length || only.some((n) => [p.label, p.query, p.fallback].includes(n))));
if (!['all', 'solar', 'stars', 'planets', 'deep'].includes(part) || !places.length) {
  console.error(`no places for part "${part}"${only.length ? ` and EVERYWHERE_ONLY=${only.join(',')}` : ''}`);
  process.exit(2);
}

fs.mkdirSync(outDir, { recursive: true });
const browser = await launchBrowser();
const results = [];
const check = (place, name, ok, detail = '') => {
  results.push({ part: place.part, place: place.label, name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${place.label}: ${name}${detail ? ` ${detail}` : ''}`);
};

const frames = async (page, n) => {
  const f = await page.evaluate(() => window.app.frameCount);
  await page.waitForFunction((x) => window.app.frameCount >= x, f + n, { timeout: 600000, polling: 50 });
};
const until = (page, test, arg = null, timeout = ARRIVAL_WAIT) => page.waitForFunction(test, arg, { timeout, polling: 100 }).then(() => true, () => false);
const shown = (page, sel) => page.evaluate((sel) => {
  const el = document.querySelector(sel);
  return !!el && !el.hidden && !el.closest('[hidden]') && el.getBoundingClientRect().height > 0;
}, sel);
// What is under the card's bar is one tap on the bar away.
const press = async (page, sel) => {
  if (/\.card \[data-(power|act="(move|remove|share|centre)")/.test(sel)) await openCard(page);
  const b = page.locator(sel).first();
  // (as long as the tap may take: a runner's page can be busy for over 30 s just after a far place is chosen, Andromeda's flight
  // under way in its software renderer, and the scroll waited only Playwright's 30 s: docs/notes/testing.md)
  await b.scrollIntoViewIfNeeded({ timeout: 120000 });
  // An unavailable power is deliberately still a real tap target: it explains itself. Playwright
  // otherwise treats aria-disabled as a reason not to touch it at all.
  const force = (await b.getAttribute('aria-disabled')) === 'true';
  await b.tap({ timeout: 120000, force }).catch(() => b.click({ timeout: 120000, force }));
};

async function openPage(url, errors) {
  const ctx = await phoneContext(browser);
  // Headless Chromium has no system share sheet. Keep exactly what the app hands to it.
  await ctx.addInitScript(() => {
    window.shared = [];
    navigator.share = async (data) => { window.shared.push({ ...data }); };
    navigator.canShare = () => true;
  });
  const page = await ctx.newPage();
  collectErrors(page, errors);
  await page.goto(url, { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => (window.app && window.app.frameCount > 30 && !document.getElementById('boot')) || window.appError, null, { timeout: 600000 });
  const appError = await page.evaluate(() => window.appError ?? '');
  if (appError) throw new Error(String(appError));
  return { ctx, page, touch: await fingers(page) };
}

async function drain(page) {
  // A page left while its star regions are arriving can otherwise report the cancelled downloads.
  await page.waitForFunction(() => !window.app?.debugState || window.app.debugState().pendingTiles === 0, null, { timeout: 180000 }).catch(() => undefined);
}
async function close(session) {
  if (!session?.ctx) return;
  await drain(session.page).catch(() => undefined);
  await session.ctx.close().catch(() => undefined);
  session.ctx = null;
}

async function shot(page, place, suffix) {
  const slug = place.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  await page.screenshot({ path: path.join(outDir, `everywhere-${part}-${slug}-${suffix}.png`), timeout: 180000 })
    .catch((e) => console.log(`NOTE ${place.label}: picture failed: ${String(e).split('\n')[0]}`));
}

const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const rowsNow = (page) => page.evaluate(() => [...document.querySelectorAll('#hud .explore .list .row')].map((r) => ({
  name: r.querySelector('b')?.textContent ?? '', detail: r.querySelector('small')?.textContent ?? '',
})));

/** Find by the typed name and choose a real result. If there is none, report it and use the named object for the later checks. */
async function searchAndSelect(page, place) {
  if (!(await shown(page, '#hud .sheet.explore.on'))) await press(page, '#hud .hud-tabs [data-tab="search"]');
  await page.locator('#hud .searchbox input').fill(place.query);
  const names = new RegExp(`^(?:${place.rows.map(escaped).join('|')})$`);
  let rows = page.locator('#hud .explore .list .row').filter({ has: page.locator('b', { hasText: names }) });
  if (place.detail) rows = rows.filter({ has: page.locator('small', { hasText: place.detail }) });
  const row = rows.first();
  const found = await row.waitFor({ timeout: SEARCH_WAIT }).then(() => true, () => false);
  let selected = null;
  if (found) {
    await row.tap({ timeout: 120000 }).catch(() => row.click({ timeout: 120000 }));
    await until(page, () => !!window.app.selection && document.querySelector('#hud').dataset.sheet === 'card', null, 120000);
    selected = await page.evaluate(() => window.app.selection?.name ?? null);
  }
  const accepted = new Set([...place.rows, place.fallback].filter(Boolean));
  const ok = found && selected && accepted.has(selected);
  if (!ok) {
    const rowsSeen = await rowsNow(page);
    const fallback = place.fallback ?? place.rows[0];
    const direct = await page.evaluate((name) => {
      const a = window.app, o = a.findByName(name);
      if (!o) return false;
      a.select(o);
      a.goTo(o);
      return true;
    }, fallback);
    if (!direct) return { ok: false, selected, detail: JSON.stringify({ query: place.query, found, selected, rows: rowsSeen, fallback: 'not found' }) };
    selected = fallback;
    return { ok: false, selected, detail: JSON.stringify({ query: place.query, found, selected, rows: rowsSeen, fallback }) };
  }
  // A result starts flying as soon as it is picked. Stop that flight so the next check really uses Go there.
  if (await shown(page, '#hud .hud-flight')) await press(page, '#hud .hud-flight [data-act="stop"]').catch(() => undefined);
  await frames(page, 2);
  await page.evaluate(() => { window.__everywhereObject = window.app.selection; });
  return { ok: true, selected, detail: JSON.stringify({ query: place.query, selected }) };
}

async function ensureObject(page, place) {
  // Also used after a failed pick: the failure stays recorded, while the remaining checks still concern the intended place.
  const has = await page.evaluate(() => !!window.__everywhereObject);
  if (has) return true;
  const name = place.fallback ?? place.rows[0];
  return page.evaluate((name) => {
    const a = window.app, o = a.findByName(name);
    if (!o) return false;
    window.__everywhereObject = o;
    a.select(o);
    a.goTo(o);
    return true;
  }, name);
}

async function cardTitle(page) {
  await until(page, () => {
    const a = window.app, o = window.__everywhereObject;
    return !!o && a.selection === o && document.querySelector('#hud').dataset.sheet === 'card' && document.querySelector('#hud .card h2').textContent === o.name;
  }, null, 120000);
  return page.evaluate(() => ({
    title: document.querySelector('#hud .card h2')?.textContent ?? '', selection: window.app.selection?.name ?? null,
    expected: window.__everywhereObject?.name ?? null, sheet: document.querySelector('#hud').dataset.sheet ?? null,
  }));
}

async function goThere(page, place) {
  const f0 = await page.evaluate(() => window.app.frameCount);
  await press(page, '#hud .card [data-act="go"]');
  const arrived = await until(page, () => {
    const a = window.app, o = window.__everywhereObject;
    return !!o && a.rig.target === o && !a.rig.autopilot;
  });
  await frames(page, 2);
  const state = await page.evaluate(() => {
    const a = window.app, o = window.__everywhereObject, V = a.rig.forward().constructor;
    return {
      frame: a.frameCount, selected: a.selection?.key ?? null, expected: o?.key ?? null,
      target: a.rig.target?.key ?? null, autopilot: !!a.rig.autopilot, here: a.hud.state.selection?.here ?? false,
      distance: o ? o.upos.sub(a.rig.upos, new V()).length() : 0,
    };
  });
  return { ok: arrived && state.target === state.expected && state.selected === state.expected && state.here, frames: state.frame - f0, state };
}

async function tapSelect(page, place, touch) {
  await press(page, '#hud .card [data-act="deselect"]');
  await until(page, () => !window.app.selection, null, 20000);
  await frames(page, 4);
  const at = await page.evaluate(() => {
    const a = window.app, o = window.__everywhereObject, V = a.rig.forward().constructor;
    if (!o) return null;
    const p = a.project(o.upos.sub(a.rig.upos, new V()));
    return p ? { ...p, width: innerWidth, height: innerHeight } : null;
  });
  if (at && at.x >= 0 && at.x <= at.width && at.y >= 0 && at.y <= at.height) await touch.tap(at);
  await frames(page, 2);
  const got = await page.evaluate(() => ({ key: window.app.selection?.key ?? null, name: window.app.selection?.name ?? null, expected: window.__everywhereObject?.key ?? null }));
  const ok = !!at && got.key === got.expected;
  if (!ok) {
    await shot(page, place, 'pick');
    await page.evaluate(() => { const a = window.app; a.select(window.__everywhereObject ?? null); });
    await frames(page, 2);
  }
  return { ok, at, got };
}

/** Changes not watched: the camera and clock must stay still while the two powers are checked. */
async function quiet(page) {
  await press(page, '#hud .hud-tabs [data-tab="more"]');
  if ((await page.locator('#hud .switch[data-act="show-me"]').getAttribute('aria-checked')) === 'true') await press(page, '#hud .switch[data-act="show-me"]');
  await press(page, '#hud .sheet.more [data-close]');
  await frames(page, 2);
}

const POWER_BUTTONS = [
  ['Mass', '[data-power="mass"]'], ['Size', '[data-power="size"]'], ['Move', '[data-act="move"]'],
  ['Add', '[data-power="add"]'], ['Remove', '[data-act="remove"]'],
];

/** All five stay shown, at least a thumb's target; the expected ones work, and every other tap says why not. */
async function powersWorkAndReasons(page, place) {
  await openCard(page);
  const states = await page.evaluate((buttons) => buttons.map(([power, sel]) => {
    const b = document.querySelector(`#hud .card ${sel}`), r = b?.getBoundingClientRect();
    const shown = !!b && !b.hidden && !b.closest('[hidden]') && !!r && r.height > 0;
    return {
      power, shown, width: r?.width ?? 0, height: r?.height ?? 0,
      disabled: b?.getAttribute('aria-disabled') === 'true', works: shown && b?.getAttribute('aria-disabled') !== 'true',
    };
  }), POWER_BUTTONS);
  const working = states.filter((s) => s.works).map((s) => s.power);
  const targets = states.every((s) => s.shown && s.width >= 44 && s.height >= 44 && s.disabled === !s.works);
  const reasons = [];
  for (const state of states.filter((s) => !s.works)) {
    const sel = POWER_BUTTONS.find(([power]) => power === state.power)[1];
    if (state.shown) await press(page, `#hud .card ${sel}`);
    await frames(page, 1);
    const seen = await page.evaluate(() => {
      const el = document.querySelector('#hud .card .power-reason');
      return { text: el?.textContent?.trim() ?? '', shown: !!el && !el.hidden && !el.closest('[hidden]') && el.getBoundingClientRect().height > 0 };
    });
    reasons.push({ power: state.power, ...seen, ok: state.shown && seen.shown && seen.text.length > 0 && seen.text.length <= 60 });
  }
  return {
    ok: targets && working.join() === place.powers.join() && reasons.every((r) => r.ok),
    working, detail: JSON.stringify({ expected: place.powers, states, reasons }),
  };
}

const bodyState = (page) => page.evaluate(() => {
  const a = window.app, b = window.__everywhereObject;
  // a black hole of the catalogue: its mass and horizon, and where it is drawn, to the last bit of its place in the universe (live
  // physics round it moves it: Move)
  if (b?.kind === 'black hole' && b.data) { const u = b.upos; return { gm: b.massSun, radius: b.radius, pos: [u.xh, u.xl, u.yh, u.yl, u.zh, u.zl], vel: [], jd: a.clock.jdTdb, on: a.physics.on, hole: true }; }
  // a galaxy: its mass as the galaxies' live physics has it (its weighed mass times its factor), where it is drawn, to the last bit,
  // and the galaxies' clock (src/app/GalaxyGod.ts)
  if (b?.kind === 'galaxy') {
    const u = b.upos, m = a.galaxyLive.member(b), e = a.galaxyMasses.get(b.name);
    return { gm: (m?.scale ?? 1) * (e?.mVir ?? e?.mStar ?? 0), radius: b.radius, pos: [u.xh, u.xl, u.yh, u.yl, u.zh, u.zl], vel: [], jd: a.galaxyLive.t, on: a.galaxyLive.on, galaxy: true };
  }
  if (b?.pos) return { gm: b.gm, radius: b.radius, pos: b.pos.toArray(), vel: b.vel.toArray(), jd: a.clock.jdTdb, on: a.physics.on };
  // another star or its planet: the mass the powers act on (the body standing for it in its system, src/app/App.ts
  // powerBody), and where it is drawn, to the last bit of its place in the universe (it has no velocity of its own)
  const p = b && a.powerBody?.(b, false), u = b?.upos;
  return p && u ? { gm: p.gm, radius: b.radius, pos: [u.xh, u.xl, u.yh, u.yl, u.zh, u.zl], vel: [], jd: a.clock.jdTdb, on: a.physics.on } : null;
});
const sameBody = (a, b) => !!a && !!b && a.gm === b.gm && a.radius === b.radius && a.jd === b.jd && a.on === b.on
  && ['pos', 'vel'].every((k) => a[k].every((x, i) => x === b[k][i]));

async function backToReal(page) {
  if (await page.evaluate(() => (window.app.physics.on || window.app.galaxyLive.on) && !document.querySelector('#hud .live-mark').hidden)) {
    await liveWay(page, 'back', (sel) => press(page, sel));
    await frames(page, 3);
  }
}

async function massAndUndo(page, touch) {
  const before = await bodyState(page);
  let changed = null, changedOk = false, undoShown = false, detail = '', words = '';
  try {
    await press(page, '#hud .card [data-power="mass"]');
    await frames(page, 2);
    words = await page.evaluate(() => document.querySelector('#hud .card [data-panel="mass"] .power-read b')?.textContent ?? '');
    const slider = page.locator('#hud .card [data-panel="mass"] .mass-slider');
    const box = await slider.boundingBox();
    if (!box || !before) throw new Error('no mass slider or body state');
    // (the slider reaches 3 powers of ten either side, a black hole's 1)
    const reach = Number(await slider.getAttribute('max'));
    const point = (value) => ({ x: box.x + 15 + ((value + reach) / (2 * reach)) * (box.width - 30), y: box.y + box.height / 2 });
    const from = point(Number(await slider.inputValue())), to = point(Math.log10(2));
    await touch.press(from);
    for (let i = 1; i <= 6; i++) await touch.slide({ x: from.x + ((to.x - from.x) * i) / 6, y: from.y });
    await touch.lift();
    let pill = null;
    if (before.hole) {
      // (a black hole: Undo is the pill at the top for a minute after the change ends (App.ts HOLE_UNDO_MS), with no live
      // physics. On the slowest runners a frame there takes five seconds and more, and the two frames waited here, the state
      // read and the tap's own waits for a steady pill (Playwright's scroll and tap) outlasted the minute: Sagittarius A*, its
      // mass doubled, on an AMD EPYC 7763 (10 Dec 2026), the pill gone and the scroll waiting two minutes for it. So the state
      // is read as soon as Undo is offered, and the pill tapped by a finger where it is, at once)
      await until(page, () => { const m = document.querySelector('#hud .live-mark'); return !!m && !m.hidden && m.classList.contains('after'); }, null, 60000);
      [changed, undoShown, pill] = await Promise.all([bodyState(page), undoOffered(page), page.locator('#hud .live-mark .live-what').boundingBox()]);
    } else {
      await frames(page, 2);
      changed = await bodyState(page);
      undoShown = await undoOffered(page);
    }
    const factor = changed.gm / before.gm;
    changedOk = (changed.on || changed.hole) && factor > 1.5 && factor < 2.5;
    if (undoShown && pill) { await touch.tap({ x: pill.x + pill.width / 2, y: pill.y + pill.height / 2 }); await frames(page, 3); }
    else if (undoShown) { await liveWay(page, 'undo', (sel) => press(page, sel)); await frames(page, 3); }
    detail = `mass ×${factor.toFixed(3)}, physics on ${changed.on}`;
  } catch (e) { detail = String(e).split('\n')[0]; }
  const restored = await bodyState(page);
  if (!sameBody(before, restored)) await backToReal(page);
  return { ok: changedOk && undoShown && sameBody(before, restored), words, detail: `${detail}; Undo offered ${undoShown}, exact state restored ${sameBody(before, restored)}` };
}

async function moveAndUndo(page, touch) {
  const before = await bodyState(page);
  let changed = null, changedOk = false, undoShown = false, detail = '', from = null, to = null;
  try {
    await press(page, '#hud .card [data-act="move"]');
    await frames(page, 3);
    const points = await page.evaluate(() => {
      const a = window.app, o = window.__everywhereObject, b = a.powerBody?.(o, false), v = b ? a.viewOf(b) : a.bodies.views.get(o);
      // (a galaxy: where it is drawn)
      const at = o?.kind === 'galaxy' ? a.project(o.upos.sub(a.rig.upos)) : v && a.project(v.rel);
      if (!at) return null;
      const to = { x: Math.max(45, Math.min(innerWidth - 45, at.x + (at.x < innerWidth / 2 ? 60 : -60))), y: at.y };
      return { from: at, to };
    });
    if (!points || !before) throw new Error('the world is not on screen for Move');
    ({ from, to } = points);
    await touch.drag(from, to, { steps: 6, rest: 0.3 });
    await frames(page, 2);
    changed = await bodyState(page);
    const moved = Math.hypot(...changed.pos.map((x, i) => x - before.pos[i]));
    const holding = await page.evaluate(() => window.app.mover.holding || window.app.galaxyGod.holding);
    changedOk = changed.on && moved > 0 && !holding;
    undoShown = await undoOffered(page);
    if (undoShown) { await liveWay(page, 'undo', (sel) => press(page, sel)); await frames(page, 3); }
    detail = `moved ${moved.toExponential(3)} m, physics on ${changed.on}, still held ${holding}`;
  } catch (e) { detail = String(e).split('\n')[0]; }
  const restored = await bodyState(page);
  if (!sameBody(before, restored)) await backToReal(page);
  return { ok: changedOk && undoShown && sameBody(before, restored), detail: `${detail}; from ${JSON.stringify(from)} to ${JSON.stringify(to)}; Undo offered ${undoShown}, exact state restored ${sameBody(before, restored)}` };
}

/**
 * A galaxy of measured motion (M31): its card offers Watch its future; pressed, the galaxies' clock runs on (the chip at the top says
 * how far, the date stays), the galaxies taking part are drawn as stars, and Back to reality puts every galaxy back, to the last bit
 * of its place, with nothing simulated (src/app/GalaxyGod.ts).
 */
async function galaxyFuture(page) {
  const places = () => page.evaluate(() => window.app.galaxies.galaxies.concat([window.app.milkyWay]).map((g) => { const u = g.upos; return [u.xh, u.xl, u.yh, u.yl, u.zh, u.zl].join(','); }).join(';'));
  const before = await places();
  // (its card says its future as measured, and how sure it is: a plain line under Info)
  const open = () => page.evaluate(() => document.querySelector('#hud .card [data-info]')?.getAttribute('aria-expanded') === 'true');
  const wasOpen = await open();
  // (Info is among the opened card's buttons: the card opened first, as for its powers)
  if (!wasOpen) { await openCard(page); await press(page, '#hud .card [data-info]'); await frames(page, 3); }
  const said = await page.evaluate(() => [...document.querySelectorAll('#hud .card .facts .plain li')].find((l) => l.querySelector('span')?.textContent === 'Its future')?.querySelector('b')?.textContent ?? '');
  if (!wasOpen && (await open())) { await press(page, '#hud .card [data-info]'); await frames(page, 3); }
  if (!/as measured in 2012.*about as likely as not/.test(said)) return { ok: false, detail: `its card's future: "${said}"` };
  const offered = await page.evaluate(() => { const w = document.querySelector('#hud .hud-watch'); return !!w && !w.hidden && w.classList.contains('offer') ? w.querySelector('.watch-start')?.textContent ?? '' : ''; });
  if (offered !== 'Watch its future') return { ok: false, detail: `the watch chip offers "${offered}"` };
  await press(page, '#hud .hud-watch .watch-start');
  const ran = await page.waitForFunction(() => window.app.galaxyLive.t > 0.3, null, { timeout: 600000 }).then(() => true, () => false);
  const seen = await page.evaluate(() => ({
    t: window.app.galaxyLive.t, members: window.app.galaxyLive.members.map((m) => m.name), swarm: window.app.swarm.points.visible || false,
    chip: document.querySelector('#hud .chip.clock b')?.textContent ?? '',
  }));
  await backToReal(page);
  await frames(page, 3);
  const after = await places(), off = await page.evaluate(() => !window.app.galaxyLive.on);
  // (Remove: it is taken away, and its name in the sky with it; Undo, the change that began the galaxies' live physics, puts it back to the last bit)
  const named = () => page.evaluate(() => [...document.querySelectorAll('#labels .label')].some((e) => getComputedStyle(e).display !== 'none' && e.textContent === 'Andromeda Galaxy'));
  const namedBefore = await named();
  await press(page, '#hud .card [data-act="remove"]');
  await frames(page, 5);
  const taken = await page.evaluate(() => window.app.galaxyLive.on && window.app.galaxyLive.gone(window.__everywhereObject));
  const namedGone = await named();
  await liveWay(page, 'undo', (sel) => press(page, sel));
  await frames(page, 5);
  const back = (await places()) === before, namedAgain = await named(), offAgain = await page.evaluate(() => !window.app.galaxyLive.on);
  const removed = namedBefore && taken && !namedGone && namedAgain && back && offAgain;
  const ok = ran && /years on$/.test(seen.chip) && seen.members.includes('Milky Way') && seen.members.includes('Andromeda Galaxy') && off && after === before && removed;
  return { ok, detail: JSON.stringify({ offered, ran, ...seen, off, restored: after === before, remove: { namedBefore, taken, namedGone, namedAgain, back, offAgain } }) };
}

/**
 * Add on a weighed galaxy's card: a galaxy of your own beside it (src/app/GalaxyGod.ts make). The Add panel offers the three
 * galaxies, and nothing else, with their hint; A spiral galaxy makes "New galaxy", selected and named in the sky, a member of the
 * galaxies' live physics drawn as stars, its Mass worded as made; watched, it moves; Undo (the change that began the live physics)
 * takes it away for good, its name and its search with it, the card goes back to the galaxy it was made beside, and every
 * galaxy is back to the last bit of its place.
 */
async function galaxyMade(page) {
  const places = () => page.evaluate(() => window.app.galaxies.galaxies.filter((g) => !g.data.made).concat([window.app.milkyWay]).map((g) => { const u = g.upos; return [u.xh, u.xl, u.yh, u.yl, u.zh, u.zl].join(','); }).join(';'));
  const before = await places();
  const named = (name) => page.evaluate((name) => [...document.querySelectorAll('#labels .label')].some((e) => getComputedStyle(e).display !== 'none' && e.textContent === name), name);
  await openCard(page);
  await press(page, '#hud .card [data-power="add"]');
  await frames(page, 2);
  const panel = await page.evaluate(() => ({
    rows: [...document.querySelectorAll('#hud .card [data-panel="add"] .row')].filter((r) => !r.hidden && !r.closest('[hidden]')).map((r) => r.dataset.act),
    hint: [...document.querySelectorAll('#hud .card [data-panel="add"] .power-hint')].filter((r) => !r.hidden).map((r) => r.textContent.trim()).join(' '),
  }));
  if (panel.rows.join() !== 'add-spiral,add-elliptical,add-dwarf' || !/^It appears beside this galaxy/.test(panel.hint)) return { ok: false, detail: `the Add panel: ${JSON.stringify(panel)}` };
  await press(page, '#hud .card [data-act="add-spiral"]');
  await frames(page, 5);
  const made = await page.evaluate(() => {
    const a = window.app, s = a.selection, m = s && a.galaxyLive.member(s);
    return { name: s?.name ?? null, kind: s?.data?.made ?? null, member: !!m, from: m?.weighed.from ?? null, stars: !!m?.stars, t: a.galaxyLive.t };
  });
  const namedMade = await named('New galaxy');
  await press(page, '#hud .card [data-power="mass"]');
  await frames(page, 2);
  const words = await page.evaluate(() => document.querySelector('#hud .card [data-panel="mass"] .power-read b')?.textContent ?? '');
  await press(page, '#hud .card [data-power="mass"]');
  await frames(page, 2);
  const offered = await page.evaluate(() => { const w = document.querySelector('#hud .hud-watch'); return !!w && !w.hidden && w.classList.contains('offer') ? w.querySelector('.watch-start')?.textContent ?? '' : ''; });
  const at0 = await page.evaluate(() => { const u = window.app.selection.upos; return [u.xh, u.yh, u.zh].join(); });
  await press(page, '#hud .hud-watch .watch-start');
  const ran = await page.waitForFunction(() => window.app.galaxyLive.t > 0.1, null, { timeout: 600000 }).then(() => true, () => false);
  await press(page, '#hud .hud-watch .watch-stop').catch(() => undefined);
  const moved = await page.evaluate((at0) => { const u = window.app.selection?.upos; return !!u && [u.xh, u.yh, u.zh].join() !== at0; }, at0);
  await liveWay(page, 'undo', (sel) => press(page, sel));
  await frames(page, 5);
  const gone = await page.evaluate(() => {
    const a = window.app, g = a.galaxies.galaxies.find((x) => x.name === 'New galaxy');
    return { unmade: !!g && a.galaxyGod.unmade.has(g), selected: a.selection?.name ?? null, off: !a.galaxyLive.on, found: !!a.findByName('New galaxy') };
  });
  const namedGone = await named('New galaxy');
  const back = (await places()) === before;
  const ok = made.name === 'New galaxy' && made.kind === 'spiral' && made.member && made.from === 'made' && made.stars && made.t === 0 && namedMade
    && /stars you made it with/.test(words) && offered === 'Watch what it does' && ran && moved
    && gone.unmade && gone.selected === 'Andromeda Galaxy' && gone.off && !gone.found && !namedGone && back;
  return { ok, detail: JSON.stringify({ panel, made, namedMade, words, offered, ran, moved, gone, namedGone, back }) };
}

/** Selection, target and distance as shared; with nothing selected, distance is from the Solar System barycentre. */
const scene = (page) => page.evaluate(() => {
  const a = window.app, s = a.selection, V = a.rig.forward().constructor;
  return {
    key: s?.key ?? null, name: s?.name ?? null, target: a.rig.target?.key ?? null,
    distance: s ? s.upos.sub(a.rig.upos, new V()).length() : a.rig.upos.toVector3().length(),
  };
});

/** The camera's distance from the selection (or barycentre) unchanged for eight rendered frames. */
const settled = (page) => page.waitForFunction(() => {
  const a = window.app, s = a.selection, V = a.rig.forward().constructor;
  const st = (window.__everywhereSettle ??= { f: -1, d: 0, n: 0 });
  if (a.frameCount === st.f) return false;
  const d = s ? s.upos.sub(a.rig.upos, new V()).length() : a.rig.upos.toVector3().length();
  st.n = Math.abs(d - st.d) <= 1e-9 * Math.max(d, 1) ? st.n + 1 : 0;
  st.f = a.frameCount; st.d = d;
  return st.n >= 8;
}, null, { timeout: 600000, polling: 50 }).then(() => true, () => false);

async function shareAndReopen(session, place, errors) {
  const { page } = session;
  const sentSettled = await settled(page);
  if (!place.openSpace) await openCard(page);
  const before = await scene(page);
  if (place.openSpace) {
    await press(page, '#hud .hud-tabs [data-tab="more"]');
    await press(page, '#hud .sheet.more [data-act="share"]');
  } else await press(page, '#hud .card [data-act="share"]');
  await until(page, () => window.shared.length > 0, null, 120000);
  const sheet = await page.evaluate(() => window.shared[window.shared.length - 1] ?? null);
  const url = sheet?.url ?? '';
  await close(session);
  if (!url) return { ok: false, detail: `nothing was shared; before ${JSON.stringify(before)}` };

  let opened = null;
  try {
    opened = await openPage(url, errors);
    const openedSettled = await settled(opened.page);
    const after = await scene(opened.page);
    const ratio = after.distance / before.distance;
    const sameSelection = before.key === after.key && before.name === after.name;
    const closeDistance = Number.isFinite(ratio) && Math.abs(ratio - 1) <= 0.01;
    await shot(opened.page, place, 'shared');
    return {
      ok: sentSettled && openedSettled && sameSelection && closeDistance,
      detail: JSON.stringify({ sentSettled, openedSettled, before, after, ratio }),
    };
  } catch (e) {
    return { ok: false, detail: `opening the link failed: ${String(e).split('\n')[0]}; before ${JSON.stringify(before)}` };
  } finally { await close(opened); }
}

async function insideOrion(page) {
  // Go there's arrival and the pick are checked at the normal arrival view first. Then put the eye
  // inside the cloud, as the place in the fixed table asks, for its picture and shared link.
  await page.evaluate(() => {
    const a = window.app, o = window.__everywhereObject, V = a.rig.forward().constructor;
    const d = o.upos.sub(a.rig.upos, new V()).normalize();
    a.rig.upos.copy(o.upos).addVec(d, -o.radius * 0.6);
    a.rig.lookAt(d);
    a.rig.target = o;
    a.rig.setAnchor(null);
  });
  await frames(page, 15);
}

async function visitOpenSpace(session, place, errors) {
  const { page } = session;
  // Open space is a camera state, not a catalogue object: there is honestly no name to search, no
  // card to open and nothing to tap. Exercise that state and its a=- share link without inventing one.
  await page.evaluate(() => {
    const a = window.app;
    a.rig.cancelGoto();
    a.rig.target = null;
    a.rig.setAnchor(null);
    a.rig.upos.set(2e21, -3e21, 1e21);
    a.select(null);
  });
  await frames(page, 6);
  const state = await page.evaluate(() => ({
    selected: window.app.selection?.name ?? null, target: window.app.rig.target?.name ?? null,
    place: document.querySelector('#hud .chip.place b')?.textContent ?? '', card: document.querySelector('#hud').dataset.sheet === 'card',
    powers: [...document.querySelectorAll('#hud .card .card-powers button')].filter((b) => !b.hidden && b.getBoundingClientRect().height > 0).length,
  }));
  check(place, 'open space is reached with no selected object or destination', !state.selected && !state.target && state.place === 'Open space', JSON.stringify(state));
  check(place, 'open space has no object card or powers', !state.card && state.powers === 0, JSON.stringify(state));
  await shot(page, place, 'view');
  const shared = await shareAndReopen(session, place, errors);
  check(place, 'share reopens the same no-selection view and camera distance within 1%', shared.ok, shared.detail);
}

async function visit(place) {
  console.log(`\nPLACE ${place.part}/${place.label}`);
  const errors = [];
  let session = null;
  try {
    session = await openPage(`${base}?menu=0&time=${START}&paused=1&target=Earth&dist=6`, errors);
    if (place.openSpace) { await visitOpenSpace(session, place, errors); return; }
    const { page, touch } = session;

    const found = await searchAndSelect(page, place);
    await ensureObject(page, place);
    check(place, `found by the typed name "${place.query}"`, found.ok, found.detail);
    const card = await cardTitle(page);
    check(place, 'the card opens with the selection as its title', !!card.title && card.title === card.expected && card.selection === card.expected && card.sheet === 'card', JSON.stringify(card));
    const gone = await goThere(page, place);
    check(place, 'Go there arrives (rendered frames, with a ten-minute bound)', gone.ok, `frames ${gone.frames}; ${JSON.stringify(gone.state)}`);
    const picked = await tapSelect(page, place, touch);
    check(place, 'tapping the object on screen selects it', picked.ok, JSON.stringify({ at: picked.at, got: picked.got }));

    await quiet(page);
    const powers = await powersWorkAndReasons(page, place);
    check(place, 'all five powers are thumb-sized; the expected ones work and every other tap shows a short reason', powers.ok, powers.detail);
    if (place.powers.includes('Mass')) {
      const mass = await massAndUndo(page, touch);
      check(place, 'Mass works and Undo restores the exact body state', mass.ok, mass.detail);
      if (place.massWords) check(place, 'its Mass says how its mass is known', place.massWords.test(mass.words), `"${mass.words}"`);
    }
    if (place.powers.includes('Move')) {
      const moved = await moveAndUndo(page, touch);
      check(place, 'Move works and Undo restores the exact body state', moved.ok, moved.detail);
    }
    if (place.inside) await insideOrion(page);
    if (place.future) {
      const fut = await galaxyFuture(page);
      check(place, "Watch its future: the galaxies' own clock runs on, their stars drawn, Back to reality puts every galaxy back to the last bit; Remove takes it and its name away, and Undo brings both back", fut.ok, fut.detail);
    }
    if (place.made) {
      const mk = await galaxyMade(page);
      check(place, 'Add makes a galaxy of your own beside it: the three galaxies offered, a spiral made, named, live and drawn as stars, its Mass worded as made; watched it moves; Undo takes it away for good and every galaxy back to the last bit', mk.ok, mk.detail);
    }
    await openCard(page);
    await shot(page, place, 'view');
    const shared = await shareAndReopen(session, place, errors);
    check(place, 'share reopens the same selection and camera distance within 1%', shared.ok, shared.detail);
  } catch (e) {
    check(place, 'the whole place check runs without a driver exception', false, String(e?.stack ?? e).split('\n').slice(0, 3).join(' | '));
  } finally {
    await close(session);
    check(place, 'no console errors, page errors or failed requests', errors.length === 0, [...new Set(errors)].slice(0, 5).join(' | '));
  }
}

for (const place of places) await visit(place);

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed (${part}${only.length ? `: ${only.join(', ')}` : ''})`);
for (const f of failed) console.log(`FAILED ${f.place}: ${f.name}`);
process.exit(failed.length || !results.length ? 1 : 0);
