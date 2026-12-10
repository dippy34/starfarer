// Stars up close (src/render/shaders/star.ts, StarLook.ts, StarCorona.ts), on a phone in
// headless Chromium. A star's face is drawn the way the space observatories show the Sun's:
// glowing plasma, mottled and threaded all over, white-hot active regions, a glow hugging the limb.
// Measured from the frames the app draws:
//   - the Sun wears the map of the real one; from where its whole disk is in view it is orange
//     (not a pale plate, not pink, not burnt out), textured in every part of the disk, as bright
//     at the limb as in the middle
//   - turned to one of its active regions: a white-hot patch on the orange
//   - a red glow hugs the limb and fades outwards; over a turn of the star prominences rise over it
//   - the surface seethes (it changes from second to second, the disk staying as bright), its
//     detail comes in gradually on the way in, and it turns at its full rate from afar and is
//     slowed from close by, where the eye would not follow it
//   - every kind of star has a face of its own: a red supergiant's deep red and coarse, a hot
//     star's blue and nearly smooth
//   - the Sun's whole life watched from the watch chip (src/app/LifeShow.ts): a red giant drawn at its size,
//     Mercury swallowed, the worlds drifting out as it loses mass, the planetary nebula it throws off (teal, red at its
//     rim, the eye drawn back with it), a white dwarf at the end, and all as it was again
//   - Betelgeuse's life: weighed by its light and colour, a red supergiant drawn at its size, its supernova's flash, its
//     remnant sweeping out (no star at its heart), a neutron star left, and all as it was again
// Usage: node scripts/stars.mjs [baseUrl] [outDir]
import { collectErrors, launchBrowser } from './lib/browser.mjs';
import { phoneContext } from './lib/touch.mjs';
import fs from 'node:fs';
import path from 'node:path';

const base = process.argv[2] ?? 'http://127.0.0.1:5173/';
const outDir = process.argv[3] ?? 'screenshots';
fs.mkdirSync(outDir, { recursive: true });
const browser = await launchBrowser();
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`); };
const errors = [];
const ctx = await phoneContext(browser);

/**
 * Open the app looking at `target` from `dist` of its radii, and let the eye settle. The app's
 * own loop is stopped then: from here on its frames are stepped by hand, a tenth of a second of
 * its time each, so every run sees the same however fast the machine draws.
 */
async function open(target, dist) {
  const page = await ctx.newPage();
  collectErrors(page, errors);
  await page.goto(`${base}?menu=0&target=${encodeURIComponent(target)}&dist=${dist}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.app && window.app.frameCount > 30 && !document.getElementById('boot'), null, { timeout: 600000 });
  await page.evaluate(() => {
    const a = window.app;
    a.renderer.gl.setAnimationLoop(null);
    a.hud.setHidden(true); a.labels.enabled = false; a.orbits.enabled = false;
  });
  await settle(page, 25);
  return page;
}
/** `n` frames of the app. */
const settle = (page, n) => page.evaluate(async (n) => {
  for (let i = 0; i < n; i++) { await new Promise((res) => setTimeout(res, 105)); window.app.frame(); }
}, n);

/**
 * The frame as drawn, measured: where the star's disk is (by its light), its colours, how
 * textured it is, what there is round it. Brightness is the display's (0 to 255).
 */
const measure = (page) => page.evaluate(() => {
  const a = window.app;
  a.frame();
  const gl = a.renderer.gl.domElement;
  const c = window.__star ?? (window.__star = document.createElement('canvas'));
  if (c.width !== gl.width || c.height !== gl.height) { c.width = gl.width; c.height = gl.height; }
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(gl, 0, 0);
  const W = c.width, H = c.height, d = g.getImageData(0, 0, W, H).data;
  const L = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) L[i] = 0.2126 * d[4 * i] + 0.7152 * d[4 * i + 1] + 0.0722 * d[4 * i + 2];
  // the disk: what is at least half as bright as the bright parts of the frame
  const sorted = Float32Array.from(L).sort();
  const bright = sorted[Math.floor(0.97 * (W * H - 1))];
  let n = 0, sx = 0, sy = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (L[y * W + x] > 0.5 * bright) { n++; sx += x; sy += y; }
  const cx = sx / n, cy = sy / n, R = Math.sqrt(n / Math.PI);
  // sums over a square in one step
  const S = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += L[y * W + x]; S[(y + 1) * (W + 1) + x + 1] = S[y * (W + 1) + x + 1] + row; } }
  const box = (x, y, h) => {
    const x0 = Math.max(0, x - h), x1 = Math.min(W, x + h + 1), y0 = Math.max(0, y - h), y1 = Math.min(H, y + h + 1);
    return (S[y1 * (W + 1) + x1] - S[y0 * (W + 1) + x1] - S[y1 * (W + 1) + x0] + S[y0 * (W + 1) + x0]) / ((x1 - x0) * (y1 - y0));
  };
  // within the disk: its colours, and how it differs from place to place at the scale of a few
  // pixels (fine) and of a tenth of the radius (coarse), in each quarter of the disk
  const inside = [];
  const fine = [0, 0, 0, 0], count = [0, 0, 0, 0];
  let coarse = 0, mean = 0, burnt = 0, m = 0;
  const wide = Math.max(4, Math.round(R * 0.1));
  for (let y = Math.max(0, Math.floor(cy - R)); y < Math.min(H, cy + R); y++) for (let x = Math.max(0, Math.floor(cx - R)); x < Math.min(W, cx + R); x++) {
    const r = Math.hypot(x - cx, y - cy) / R;
    if (r > 0.8) continue;
    const i = y * W + x;
    inside.push(i);
    const near = box(x, y, 3), far = box(x, y, wide);
    const q = (x > cx ? 1 : 0) + (y > cy ? 2 : 0);
    fine[q] += (L[i] - near) ** 2; count[q]++;
    coarse += (near - far) ** 2;
    mean += L[i]; m++;
    if (Math.min(d[4 * i], d[4 * i + 1], d[4 * i + 2]) > 245) burnt++;
  }
  mean /= m;
  inside.sort((p, q) => L[p] - L[q]);
  const at = (f) => { const i = inside[Math.floor(f * (inside.length - 1))]; return [d[4 * i], d[4 * i + 1], d[4 * i + 2]]; };
  // the colour of the middle of its brightness: the mean of the pixels from 45 to 55 % of the way from its darkest to its brightest.
  // (It was the one pixel at the exact middle: pixels of that same brightness differ in blue from 15 to 39, and which of them came
  // there changed from frame to frame as the surface seethes: the flake of "a ball of orange plasma", (221, 90, 36) against
  // (225, 91, 15), the same luminance; docs/notes/testing.md, 1 Dec 2026)
  const band = (lo, hi) => {
    const from = Math.floor(lo * (inside.length - 1)), to = Math.floor(hi * (inside.length - 1)), sum = [0, 0, 0];
    for (let k = from; k <= to; k++) { const i = inside[k]; sum[0] += d[4 * i]; sum[1] += d[4 * i + 1]; sum[2] += d[4 * i + 2]; }
    return sum.map((v) => Math.round(v / (to - from + 1)));
  };
  // rings round the centre: mean colour at a radius (in disk radii; null where the ring is out of the frame)
  const ring = (r) => {
    const s = [0, 0, 0]; let k = 0;
    for (let j = 0; j < 180; j++) {
      const x = Math.round(cx + r * R * Math.cos(j / 28.65)), y = Math.round(cy + r * R * Math.sin(j / 28.65));
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const i = y * W + x; s[0] += d[4 * i]; s[1] += d[4 * i + 1]; s[2] += d[4 * i + 2]; k++;
    }
    return k > 90 ? s.map((v) => Math.round(v / k)) : null;
  };
  const lumOf = (p) => p && 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
  // how much of the pattern has changed place since the frame measured before (as a share of the
  // disk's brightness): the middle of the disk, pixel by pixel
  let change = null;
  const prev = window.__starBefore;
  if (prev && prev.length === L.length) {
    let sum = 0, k = 0;
    for (let y = Math.floor(cy - 0.6 * R); y < cy + 0.6 * R; y += 2) for (let x = Math.floor(cx - 0.6 * R); x < cx + 0.6 * R; x += 2) {
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      sum += Math.abs(L[y * W + x] - prev[y * W + x]); k++;
    }
    change = sum / k / mean;
  }
  window.__starBefore = L;
  const state = a.debugState();
  return {
    cx, cy, R, mean, burnt: burnt / m, change,
    dark: at(0.05), median: band(0.45, 0.55), light: at(0.95), brightest: at(0.998),
    fine: fine.map((v, q) => Math.sqrt(v / Math.max(count[q], 1)) / mean), coarse: Math.sqrt(coarse / m) / mean,
    middle: lumOf(ring(0.2)), limb: lumOf(ring(0.93)),
    halo: [1.03, 1.08, 1.14, 1.3].map(ring),
    lightExposure: state.lightExposure,
  };
});
const rgb = (p) => `(${p.join(', ')})`;
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
/**
 * The frame as drawn round a star whose life is watched while the shell it threw off is drawn (src/app/LifeShow.ts,
 * src/sim/StarShell.ts): the mean colour, and the brightest pixel, in rings round the star (`bands`: [from, to] in the
 * shell's own radius on the screen); with the shell, how far the eye is from the star, and whether the worlds are drawn
 * their real size.
 */
const shellRings = (page, bands) => page.evaluate((bands) => {
  const a = window.app, l = a.life, s = l.star;
  a.frame();
  const gl = a.renderer.gl.domElement;
  const c = window.__star ?? (window.__star = document.createElement('canvas'));
  if (c.width !== gl.width || c.height !== gl.height) { c.width = gl.width; c.height = gl.height; }
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(gl, 0, 0);
  const W = c.width, H = c.height, d = g.getImageData(0, 0, W, H).data;
  const rel = s.upos.sub(a.rig.upos, new a.system.sun.pos.constructor());
  const p = a.project(rel), dpr = W / gl.clientWidth, cx = p.x * dpr, cy = p.y * dpr;
  const R = (Math.atan(l.shell.radius / rel.length()) / a.rig.pixelAngle) * dpr;
  return {
    shell: { kind: l.shell.kind, glow: l.shell.glow, radius: l.shell.radius }, cam: rel.length(), bigHeld: a.bodies.bigHeld, R,
    bands: bands.map(([lo, hi]) => {
      const sum = [0, 0, 0];
      let n = 0, peak = [0, 0, 0], top = -1;
      for (let y = Math.max(0, Math.floor(cy - hi * R)); y < Math.min(H, cy + hi * R); y++) for (let x = Math.max(0, Math.floor(cx - hi * R)); x < Math.min(W, cx + hi * R); x++) {
        const q = Math.hypot(x - cx, y - cy) / R;
        if (q < lo || q > hi) continue;
        const i = 4 * (y * W + x), L = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        sum[0] += d[i]; sum[1] += d[i + 1]; sum[2] += d[i + 2]; n++;
        if (L > top) { top = L; peak = [d[i], d[i + 1], d[i + 2]]; }
      }
      return { mean: sum.map((v) => Math.round(v / Math.max(n, 1))), peak };
    }),
  };
}, bands);
/** the showing held where the shell a dying star throws off is `age` years old (its span's age on a logarithmic axis: LifeShow.shellAge) */
const holdShell = (page, age) => page.evaluate((age) => {
  const l = window.app.life, s = l.span;
  l.held = true;
  l.u = s.from + ((s.to - s.from) * Math.log(age / s.first)) / Math.log(s.years / s.first);
}, age);
/** how big the chosen star is on the screen (CSS px, in radius) */
const shownRadius = (page) => page.evaluate(() => {
  const a = window.app, s = a.selection, d = a.rig.upos.sub(s.upos, a.system.sun.pos.clone()).length();
  return Math.asin(Math.min(1, s.radius / d)) / a.rig.pixelAngle;
});
// ---------------------------------------------------------------------------------------- the Sun
{
  const page = await open('Sun', 4);
  // turn the view to one of the Sun's active regions (its first spot, where it is now)
  // (BodiesLayer.sunLooks: each sun's look, and how far its surface has turned)
  await page.evaluate(() => {
    const a = window.app, sun = a.system.sun, star = a.bodies.sunLooks.get(sun), look = star.look, sp = look.spots[0];
    const s = Math.sin(sp.lat), c = Math.cos(sp.lat);
    const lon = sp.lon + look.rotRate * (1 - look.shear * s * s) * star.turned;
    const v = [c * Math.cos(lon), c * Math.sin(lon), s], e = sun.orientation.elements;
    const dir = [0, 1, 2].map((i) => e[i] * v[0] + e[4 + i] * v[1] + e[8 + i] * v[2]);
    // (placeNear: the eye stands at (cos az cos el, sin az, cos az sin el) from the Sun)
    a.placeNear(sun, 4 * sun.radius, (Math.asin(dir[1]) * 180) / Math.PI, (Math.atan2(dir[2], dir[0]) * 180) / Math.PI);
  });
  await settle(page, 30);
  const s = await measure(page);
  await page.screenshot({ path: path.join(outDir, 'stars-sun.png') });
  const mapped = await page.evaluate(() => window.app.bodies.meshes.get(window.app.system.sun).material.uniforms.uHasMap.value);
  check('the Sun wears its own face: the map of the real one', mapped === 1);
  const [r, g, b] = s.median;
  check('the Sun is a ball of orange plasma: not a pale plate, not pink, not burnt out', r > 170 && g > 45 && g < 0.52 * r && b < 0.35 * g && s.burnt < 0.03,
    `median ${rgb(s.median)}, dark ${rgb(s.dark)}, light ${rgb(s.light)}; ${(s.burnt * 100).toFixed(2)} % burnt out`);
  check('what is darker on it is deeper red, what is brighter yellower', s.dark[1] / s.dark[0] < g / r && s.light[1] / s.light[0] > g / r,
    `green to red: dark ${(s.dark[1] / s.dark[0]).toFixed(2)}, median ${(g / r).toFixed(2)}, light ${(s.light[1] / s.light[0]).toFixed(2)}`);
  check('it is textured in every part of the disk', Math.min(...s.fine) > 0.07, `fine contrast by quarter: ${s.fine.map((v) => v.toFixed(3)).join(', ')}`);
  check('it has a white-hot active region where the view was turned to one', Math.min(...s.brightest) > 150 && 0.2126 * s.brightest[0] + 0.7152 * s.brightest[1] + 0.0722 * s.brightest[2] > 1.6 * s.mean,
    `brightest ${rgb(s.brightest)} on a disk of mean brightness ${s.mean.toFixed(0)}`);
  check('its limb is as bright as its middle (no dark rim)', s.limb > 0.75 * s.middle && s.limb < 1.35 * s.middle, `middle ${s.middle.toFixed(0)}, at 0.93 of the radius ${s.limb.toFixed(0)}`);
  const halo = s.halo.map((p) => p[0]);
  check('a red glow hugs the limb and fades outwards', halo[0] > 120 && halo[0] > halo[1] && halo[1] > halo[2] && halo[2] > halo[3] && halo[3] < 0.35 * halo[0] && s.halo[1][0] > 3 * s.halo[1][1],
    `at 1.03, 1.08, 1.14 and 1.3 radii: ${s.halo.map(rgb).join(' ')}`);
  const level = s.lightExposure * (1.495978707e11 / 6.957e8) ** 2;
  check('its face is shown at the level its colours are designed for', level > 0.5 && level < 0.6, `mean level ${level.toFixed(2)}`);

  // --- it seethes (its turning stopped meanwhile: what changes is the seething alone)
  const rate = await page.evaluate(() => { const look = window.app.bodies.sunLooks.get(window.app.system.sun).look, r = look.rotRate; look.rotRate = 0; return r; });
  await settle(page, 2);
  const before = await measure(page);
  const next = await measure(page);
  await settle(page, 50);
  const after = await measure(page);

  // --- coming closer, its detail comes in gradually: the middle of the frame at each step,
  // how bright it is and how much it varies at the scale of a few pixels
  const closer = await page.evaluate(async () => {
    const a = window.app, sun = a.system.sun, gl = a.renderer.gl.domElement, S = 240, out = [];
    const c = Object.assign(document.createElement('canvas'), { width: S, height: S });
    const g = c.getContext('2d', { willReadFrequently: true });
    for (let k = 0; k <= 16; k++) {
      a.placeNear(sun, 4 * (1.5 / 4) ** (k / 16) * sun.radius, 0, 0);
      for (let i = 0; i < 2; i++) { await new Promise((res) => setTimeout(res, 105)); a.frame(); }
      // (the view holds what it is aimed at a little above the middle of an upright screen)
      g.drawImage(gl, (gl.width - S) / 2, 0.42 * gl.height - S / 2, S, S, 0, 0, S, S);
      const d = g.getImageData(0, 0, S, S).data, L = new Float32Array(S * S);
      let mean = 0, fine = 0, n = 0;
      for (let i = 0; i < S * S; i++) { L[i] = 0.2126 * d[4 * i] + 0.7152 * d[4 * i + 1] + 0.0722 * d[4 * i + 2]; mean += L[i] / (S * S); }
      for (let y = 3; y < S - 3; y++) for (let x = 3; x < S - 3; x++) {
        let box = 0;
        for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) box += L[(y + j) * S + x + i];
        fine += (L[y * S + x] - box / 49) ** 2; n++;
      }
      out.push({ mean, fine: Math.sqrt(fine / n) / mean });
    }
    a.placeNear(sun, 4 * sun.radius, 0, 0);
    return out;
  });
  await settle(page, 5);
  const step = (of) => closer.slice(1).map((m, i) => Math.max(m[of] / closer[i][of], closer[i][of] / m[of]));
  check('coming closer, its detail comes in gradually: nothing pops in, nothing drops out', Math.max(...step('fine')) < 1.3 && Math.max(...step('mean')) < 1.07 && Math.min(...closer.map((m) => m.fine)) > 0.02,
    `from 4 radii to 1.5 in 16 steps: fine contrast ${Math.min(...closer.map((m) => m.fine)).toFixed(3)} to ${Math.max(...closer.map((m) => m.fine)).toFixed(3)}, at most x${Math.max(...step('fine')).toFixed(2)} in a step; brightness at most x${Math.max(...step('mean')).toFixed(3)}`);
  await page.evaluate((r) => { window.app.bodies.sunLooks.get(window.app.system.sun).look.rotRate = r; }, rate);
  check('the surface seethes: after a few seconds it has changed, far more than from one frame to the next, and the disk is as bright as it was',
    after.change > 0.008 && after.change > 2.5 * next.change && Math.abs(after.mean - before.mean) < 0.03 * before.mean,
    `${(after.change * 100).toFixed(1)} % of the brightness changed place (${(next.change * 100).toFixed(2)} % in one frame); the mean went from ${before.mean.toFixed(1)} to ${after.mean.toFixed(1)}`);

  // --- prominences rise over the limb as it turns
  const proms = await page.evaluate(() => {
    const a = window.app, b = a.bodies, star = b.sunLooks.get(a.system.sun), look = star.look;
    const u = b.sunCorona.mesh.material.uniforms;
    const was = star.turned, seen = [];
    for (let i = 0; i < 48; i++) {
      star.turned = was + (i / 48) * ((2 * Math.PI) / look.rotRate);
      a.frame();
      seen.push(u.uPromCount.value);
    }
    star.turned = was;
    a.frame();
    return { seen, slots: u.uPromFeet.value.length, all: look.proms.length };
  });
  check('over a turn of the Sun prominences rise over its limb and set again', Math.max(...proms.seen) >= 1 && Math.min(...proms.seen) < Math.max(...proms.seen) && Math.max(...proms.seen) <= proms.slots,
    `of its ${proms.all}, between ${Math.min(...proms.seen)} and ${Math.max(...proms.seen)} stand over the limb at a time`);

  // --- it turns at its full rate from here, and is slowed from close by
  const turning = (page) => page.evaluate(async () => {
    const a = window.app, b = a.bodies, star = b.sunLooks.get(a.system.sun);
    const t0 = b.time, s0 = star.turned;
    for (let i = 0; i < 10; i++) { await new Promise((res) => setTimeout(res, 105)); a.frame(); }
    return (star.turned - s0) / (b.time - t0);
  });
  const far = await turning(page);
  await page.evaluate(() => { const a = window.app, sun = a.system.sun; a.placeNear(sun, 1.15 * sun.radius, 35, 15); });
  await settle(page, 30);
  const near = await turning(page);
  const close = await measure(page);
  await page.screenshot({ path: path.join(outDir, 'stars-sun-close.png') });
  check('from where the whole disk is in view the Sun turns at its full rate; from close by it is slowed', Math.abs(far - 1) < 0.02 && near < 0.3 && near > 0,
    `share of the full rate: ${far.toFixed(2)} from 4 radii, ${near.toFixed(3)} from 1.15`);
  check('from close by its face fills the view, still orange and textured', close.median[0] > 170 && close.median[1] < 0.52 * close.median[0] && Math.min(...close.fine) > 0.025 && close.burnt < 0.03,
    `median ${rgb(close.median)}, fine contrast ${close.fine.map((v) => v.toFixed(3)).join(', ')}`);
  await page.close();
}

// ----------------------------------------------------------------- a sun too small to show a face
{
  // from among the planets (2.8 AU: its disk a pixel or so wide) the Sun is a small light, near white, with a tight glare:
  // the brightest thing in view, and the same at whatever resolution the phone draws at. Not a ball of light over the
  // inner planets: it was, drawn a pixel wide with the eye open for the dark (a quarter of this frame lit, and on the
  // owner's iPhone, its resolution lowered, a white blob from 2 AU, 28 Nov 2026)
  const page = await open('Sun', 600);
  const seen = [];
  for (const scale of [1, 0.7, 0.4]) {
    if (scale !== 1) {
      await page.evaluate((s) => { const r = window.app.renderer; r.renderScale = s; r.allocate(); }, scale);
      await settle(page, 25);
    }
    seen.push(await page.evaluate(() => {
      const a = window.app;
      a.frame();
      const gl = a.renderer.gl.domElement, c = Object.assign(document.createElement('canvas'), { width: gl.width, height: gl.height });
      const g = c.getContext('2d');
      g.drawImage(gl, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let lit = 0, top = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) {
        if (Math.min(d[i], d[i + 1], d[i + 2]) > 60) lit++;
        if (d[i] + d[i + 1] + d[i + 2] > top[0] + top[1] + top[2]) top = [d[i], d[i + 1], d[i + 2]];
      }
      return { scale: a.renderer.renderScale, lit: lit / (d.length / 4), top, px: a.bodies.views.get(a.system.sun).pixelRadius, light: a.logLight };
    }));
    if (scale === 1) await page.screenshot({ path: path.join(outDir, 'stars-sun-far.png') });
  }
  // (drawn as a disc, from 0.6 px, it holds the eye's exposure for its light as any lit disc does, the same at any
  // resolution; smaller it is a point of light whose glare is capped, as a star's)
  const disc = seen.filter((s) => s.px > 0.6);
  check('from among the planets the Sun, a pixel or so wide, is a near-white light with a tight glare, not a ball of light, at any resolution',
    disc.length === 2 && seen.every((s) => s.lit > 2e-4 && s.lit < (s.px > 0.6 ? 0.003 : 0.015) && Math.min(...s.top) > 180 && Math.max(...s.top) > 230) &&
      Math.abs(disc[1].light - disc[0].light) < Math.log(1.2),
    seen.map((s) => `drawn at ${s.scale}: its disk ${s.px.toFixed(1)} px in radius, lit over ${(s.lit * 100).toFixed(2)} % of the frame, brightest ${rgb(s.top)}` +
      (s.px > 0.6 ? `, exposure x${Math.exp(s.light - disc[0].light).toFixed(2)}` : '')).join('; '));
  await page.close();
}

// ------------------------------------------------------------------------------- other kinds of star
const faces = {};
for (const [name, dist] of [['Betelgeuse', 4], ['Proxima Centauri', 4], ['Sirius', 4]]) {
  const page = await open(name, dist);
  faces[name] = await measure(page);
  await page.screenshot({ path: path.join(outDir, `stars-${name.split(' ')[0].toLowerCase()}.png`) });
  await page.close();
}
{
  const b = faces.Betelgeuse, p = faces['Proxima Centauri'], s = faces.Sirius;
  check('Betelgeuse is deep red, in cells far larger than the texture on them', b.median[0] > 150 && b.median[1] < 0.42 * b.median[0] && b.coarse > 1.2 * Math.max(...b.fine) && b.burnt < 0.03,
    `median ${rgb(b.median)}; contrast: coarse ${b.coarse.toFixed(3)}, fine ${b.fine.map((v) => v.toFixed(3)).join(', ')}`);
  check('Proxima Centauri is a red star with a face of its own', p.median[0] > 150 && p.median[1] < 0.45 * p.median[0] && Math.min(...p.fine) > 0.025 && p.burnt < 0.05,
    `median ${rgb(p.median)}, fine contrast ${p.fine.map((v) => v.toFixed(3)).join(', ')}`);
  check('Sirius is blue-white and nearly smooth: a face all the same, not a plate', s.median[2] > s.median[0] + 20 && Math.max(...s.fine) < 0.6 * Math.min(...p.fine) && Math.min(...s.fine) > 0.004 && s.burnt < 0.03,
    `median ${rgb(s.median)}, fine contrast ${s.fine.map((v) => v.toFixed(4)).join(', ')}`);
}

// ------------------------------------------------------------------------- the Sun's whole life, watched
// (src/app/LifeShow.ts: the formulae of src/sim/StarLife.ts shown chapter by chapter, from today, the clock standing)
{
  const page = await ctx.newPage();
  collectErrors(page, errors);
  await page.goto(`${base}?menu=0&target=Sun&dist=40&time=2026-10-01T20:00:00Z&paused=1`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.app && window.app.frameCount > 30 && !document.getElementById('boot'), null, { timeout: 600000 });
  await page.evaluate(() => window.app.renderer.gl.setAnimationLoop(null));
  await settle(page, 5);
  const chip = () => page.evaluate(() => {
    const w = document.querySelector('#hud .hud-watch');
    const seen = (sel) => { const e = w.querySelector(sel); return !!e && !e.hidden && getComputedStyle(e).display !== 'none'; };
    return { shown: !w.hidden, text: w.querySelector('.watch-text').textContent, start: seen('.watch-start') ? w.querySelector('.watch-start').textContent.trim() : '', skip: seen('.watch-skip'), replay: seen('.watch-replay') };
  });
  const toast = () => page.evaluate(() => document.querySelector('#hud .hud-toast').textContent);
  const world = () => page.evaluate(() => {
    const a = window.app, sun = a.system.sun, of = (n) => a.system.bodies.find((b) => b.name === n);
    const earth = of('Earth');
    return {
      jd: a.clock.jdTdb, paused: a.clock.paused, sunR: sun.radius / 695700e3, radius: sun.radius, teff: sun.teff, gm: sun.gm,
      earth: earth.pos.clone().sub(sun.pos).toArray(), earthAU: earth.pos.distanceTo(sun.pos) / 1.495978707e11,
      mercury: of('Mercury').valid, venus: of('Venus').valid, belt: a.small.present, craft: a.craft.craft.some((c) => c.valid), craftOn: a.craft.craft.filter((c) => c.valid).map((c) => c.name), frames: a.frameCount,
      spread: a.life?.spread ?? 1, shine: a.system.sunShine, kind: a.life?.drawn.kind ?? null, swallowed: a.life?.swallowed.map((b) => b.name) ?? [],
      clock: document.querySelector('#hud .clock b').textContent, whose: document.querySelector('#hud .time-clock').textContent,
    };
  });
  const offered = await chip();
  check('life: with the Sun chosen the watch chip offers "Watch its life"', offered.shown && offered.start === 'Watch its life', JSON.stringify(offered));
  const before = await world();
  await page.tap('#hud .hud-watch .watch-start');
  await settle(page, 2);
  const said = await toast();
  check('life: tapped, a few plain sentences say what its life will be',
    /^Now burning hydrogen, for 6\.\d billion years more\. At its biggest, a red giant 2\d\d times its size now\. In 7\.\d billion years it has blown its outer layers away, and what is left is a white dwarf of 0\.52 Suns, the size of the Earth\.$/.test(said), `"${said}"`);
  const going = await world();
  check("life: the date stands still and the clock chip reads the life's own time from today, paused", going.jd === before.jd && going.paused && /^[\d,.]+ (million|billion) years on$/.test(going.clock) && going.whose === "The Sun's life, from today",
    `${going.clock} / ${going.whose}; jd ${going.jd - before.jd}`);
  // (the eye drawn in to frame it, from where it looks: never a flight out, the Sun never a dot)
  let smallest = Infinity, flying = false;
  for (let n = 0; n < 35; n++) {
    await settle(page, 1);
    smallest = Math.min(smallest, await shownRadius(page));
    flying ||= await page.evaluate(() => !document.querySelector('#hud .hud-flight')?.hidden && /Flying to/.test(document.querySelector('#hud .hud-flight')?.textContent ?? ''));
  }
  check('life: the eye keeps the Sun big as it starts, from where it looked (no flight out to see the planets, no dot)', smallest > 15 && !flying,
    `its radius on the screen at least ${smallest.toFixed(1)} px over its first 3.5 s; ${flying ? 'a flight shown' : 'no flight shown'}`);
  // (the tip: the giant branch's last point, just before the helium flash, its chapter of its own; held there while it is measured)
  await page.evaluate(() => {
    const l = window.app.life, ev = l.timeline.chapters.find((c) => c.event);
    l.held = true;
    l.u = ev.start - 1e-7;
  });
  await settle(page, 30);
  await settle(page, 1);
  await page.evaluate(() => { const a = window.app; a.hud.setHidden(true); a.labels.enabled = false; a.orbits.enabled = false; });
  const giant = await measure(page);
  const tip = await world();
  const expectR = await page.evaluate(() => {
    const a = window.app, sun = a.system.sun, d = a.rig.upos.sub(sun.upos, sun.pos.clone()).length();
    const H = a.renderer.gl.domElement.height, fov = (a.rig.fovY * Math.PI) / 180;
    return (Math.asin(Math.min(1, sun.radius / d)) / fov) * H;
  });
  await page.screenshot({ path: path.join(outDir, 'stars-life-giant.png') });
  await page.evaluate(() => { const a = window.app; a.hud.setHidden(false); a.labels.enabled = true; a.orbits.enabled = true; });
  await settle(page, 1);
  const tipChip = await chip();
  await page.evaluate(() => { window.app.life.held = false; });
  check('life: at the tip of the giant branch the Sun is a red giant of more than 150 Suns across, drawn that size, deep orange-red',
    tip.sunR > 150 && tip.kind === 3 && Math.abs(giant.R / expectR - 1) < 0.15 && giant.median[0] > 150 && giant.median[1] < 0.75 * giant.median[0] && giant.median[2] < 0.5 * giant.median[0],
    `${tip.sunR.toFixed(0)} R☉, ${Math.round(tip.teff)} K; disk ${giant.R.toFixed(0)} px (${expectR.toFixed(0)} expected), median ${rgb(giant.median)}`);
  check('life: the chip names the chapter and how far from now, with Skip', /^Red giant, 7\.\d billion years from now$/.test(tipChip.text) && tipChip.skip, JSON.stringify(tipChip));
  check('life: Mercury, which it reached, is swallowed (and said so); Venus and the Earth are not',
    !tip.mercury && tip.venus && JSON.stringify(tip.swallowed) === '["Mercury"]' && (await toast()) === 'Mercury was swallowed by the Sun.', `${JSON.stringify(tip.swallowed)}; "${await toast()}"`);
  const k = tip.spread, r0 = before.earth, r1 = tip.earth;
  const off = Math.hypot(r1[0] - k * r0[0], r1[1] - k * r0[1], r1[2] - k * r0[2]) / Math.hypot(...r1);
  check('life: the Earth has drifted out as the Sun lost mass, k = M0/M times as far (a quarter of its mass gone: 1.3 times)', k > 1.25 && k < 1.35 && off < 1e-9, `k ${k.toFixed(4)}, ${tip.earthAU.toFixed(4)} AU (${off.toExponential(1)} off)`);
  // (what it found, said: it failed once, 10 Dec 2026, unexplained and not seen again in three runs of its own)
  check('life: the belt and the spacecraft, which do not drift with it, are not drawn while it is watched', !tip.belt && !tip.craft && before.belt,
    `before: belt ${before.belt ? 'drawn' : 'not drawn'} (frame ${before.frames}); watched: belt ${tip.belt ? 'drawn' : 'not drawn'}, spacecraft drawn ${JSON.stringify(tip.craftOn)} (frame ${tip.frames})`);
  // the helium flash: held half way through it (its chapter of its own, eased), the red giant half way back in the logarithm
  await page.evaluate(() => { const l = window.app.life, ev = l.timeline.chapters.find((c) => c.event); l.held = true; l.u = ev.start + 0.5 * ev.share; });
  await settle(page, 1);
  const flashSaid = await toast(), flashChip = await chip(), halfway = await world();
  const ends = await page.evaluate(() => { const l = window.app.life, ev = l.timeline.chapters.find((c) => c.event); return [l.points[ev.first].r, l.points[ev.first + 1].r]; });
  check('life: the helium flash shrinks the red giant back over seconds, not in a frame: half way through it, half way back in size (in the logarithm); named and said',
    Math.abs(Math.log(ends[0] / halfway.sunR) / Math.log(ends[0] / ends[1]) - 0.5) < 0.05 && /^Helium flash, 7\.\d billion years from now$/.test(flashChip.text)
      && /^Helium in its core ignites in a flash, and the Sun shrinks back from \d+ to \d+ times its size today\.$/.test(flashSaid),
    `${ends[0].toFixed(0)} → ${halfway.sunR.toFixed(1)} → ${ends[1].toFixed(1)} R☉; ${flashChip.text}; "${flashSaid}"`);
  // the shell it throws off: held at its 2,000th year, the eye let go back with it and settle; the frame's colour in rings
  // round the white dwarf, in the shell's radii
  await holdShell(page, 2000);
  await settle(page, 1);
  const nebSaid = await toast();
  await settle(page, 40);
  await page.evaluate(() => { const a = window.app; a.hud.setHidden(true); a.labels.enabled = false; a.orbits.enabled = false; });
  const neb = await shellRings(page, [[0, 0.9], [1.1, 1.35], [2.2, 2.6]]);
  await page.screenshot({ path: path.join(outDir, 'stars-life-nebula.png') });
  await page.evaluate(() => { const a = window.app; a.hud.setHidden(false); a.labels.enabled = true; a.orbits.enabled = true; a.life.held = false; });
  await settle(page, 1);
  const nebChip = await chip();
  const [mid, rim, past] = neb.bands.map((b) => b.mean);
  check('life: it throws off a planetary nebula, 25 km/s out, glowing teal round the white dwarf and red at its rim; the eye drawn back to keep it in sight, the worlds their real size',
    // (as drawn here: middle (161, 175, 173), rim (150, 119, 122), the sky beyond (19, 14, 14))
    neb.shell.kind === 'planetary' && neb.shell.glow === 1 && neb.shell.radius / 1.496e11 > 10000 && neb.cam / 1.496e11 > 20000 && mid[1] > 1.03 * mid[0] && mid[2] > 1.02 * mid[0]
      && rim[0] > 1.1 * rim[1] && rim[0] > 1.1 * rim[2] && lum(past) < 0.3 * lum(mid) && neb.bigHeld,
    `${Math.round(neb.shell.radius / 1.496e11)} AU, the eye ${Math.round(neb.cam / 1.496e11)} AU out; middle ${rgb(mid)}, rim ${rgb(rim)}, beyond ${rgb(past)}`);
  check('life: the chip names it, and it is said as it lights up', /^Planetary nebula, 7\.\d billion years from now$/.test(nebChip.text)
    && nebSaid === "The Sun's outer layers drift off as a planetary nebula, glowing round the white dwarf at its heart for some 25,000 years.", `${nebChip.text}; "${nebSaid}"`);
  // Skip: to its end
  await page.tap('#hud .hud-watch .watch-skip');
  await settle(page, 2);
  const end = await world(), endChip = await chip(), endSaid = await toast();
  check('life: Skip goes to its end: a white dwarf, white-hot, the size of the Earth', end.kind === 11 && end.sunR < 0.02 && end.teff > 5000, `${end.sunR.toFixed(4)} R☉, ${Math.round(end.teff)} K`);
  check('life: and says so, with the worlds 1.9 times as far out; the chip says it was watched, with Replay',
    /^The Sun is a white dwarf of 0\.52 Suns, the size of the Earth now, 8\.\d billion years from today\. The worlds it did not swallow are 1\.9 times as far from it as today\.$/.test(endSaid)
      && endChip.text === "Watched: the Sun's life" && endChip.replay && Math.abs(end.spread * 0.52 - 1) < 0.02, `"${endSaid}" / ${JSON.stringify(endChip)}`);
  await page.screenshot({ path: path.join(outDir, 'stars-life-end.png') });
  // Replay: from today again, Mercury back
  await page.tap('#hud .hud-watch .watch-replay');
  await settle(page, 2);
  const again = await world(), againChip = await chip();
  check('life: Replay goes through it again from today, Mercury back until it is reached', again.mercury && again.kind === 1 && /^Burning hydrogen, [\d,.]+ (million|billion) years from now$/.test(againChip.text) && againChip.skip,
    `${JSON.stringify(againChip)}`);
  // closed: everything as it was
  await page.tap('#hud .hud-watch .watch-skip');
  await settle(page, 1);
  await page.tap('#hud .hud-watch .watch-close');
  await settle(page, 3);
  const after = await world(), afterChip = await chip();
  check('life: closed, the Sun and its worlds are as they were to the bit, the clock as it was, and it is offered again',
    after.radius === before.radius && after.teff === before.teff && after.gm === before.gm && JSON.stringify(after.earth) === JSON.stringify(before.earth)
      && after.mercury && after.belt && after.jd === before.jd && after.paused === before.paused && after.shine === 1 && afterChip.start === 'Watch its life'
      && (await toast()) === 'Back to today: the Sun as it is.', `${JSON.stringify(afterChip)}; "${await toast()}"`);
  // and not offered with another world chosen
  await page.evaluate(() => { const a = window.app; a.select(a.system.bodies.find((b) => b.name === 'Earth')); });
  await settle(page, 2);
  const earthChip = await chip();
  check('life: with the Earth chosen it is not offered', !earthChip.shown || earthChip.start !== 'Watch its life', JSON.stringify(earthChip));
  await page.close();
}

// ------------------------------------------------------------------------- Betelgeuse's life, watched: a supernova
// (another star's life: weighed by its light and colour, src/sim/LifeTimeline.ts fitMass; src/app/LifeShow.ts StarStage)
{
  const page = await ctx.newPage();
  collectErrors(page, errors);
  await page.goto(`${base}?menu=0&target=Betelgeuse&dist=4&time=2026-10-01T20:00:00Z&paused=1`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.app && window.app.frameCount > 30 && !document.getElementById('boot'), null, { timeout: 600000 });
  await page.evaluate(() => window.app.renderer.gl.setAnimationLoop(null));
  await settle(page, 5);
  const chip = () => page.evaluate(() => {
    const w = document.querySelector('#hud .hud-watch');
    const seen = (sel) => { const e = w.querySelector(sel); return !!e && !e.hidden && getComputedStyle(e).display !== 'none'; };
    return { shown: !w.hidden, text: w.querySelector('.watch-text').textContent, start: seen('.watch-start') ? w.querySelector('.watch-start').textContent.trim() : '', skip: seen('.watch-skip'), replay: seen('.watch-replay') };
  });
  const toast = () => page.evaluate(() => document.querySelector('#hud .hud-toast').textContent);
  const star = () => page.evaluate(() => {
    const a = window.app, s = a.selection, l = a.life;
    return { name: s.name, radius: s.radius, teff: s.teff, lifeAbsMag: s.lifeAbsMag,
      line: document.querySelector('#hud [data-sheet="card"]')?.textContent ?? '', life: l ? { m0: l.m0, weighed: l.weighed, kind: l.drawn.kind, r: l.drawn.r, l: l.drawn.l, sn: l.supernova?.u ?? null } : null };
  });
  const offered = await chip();
  check('Betelgeuse: drawn up close, the watch chip offers "Watch its life"', offered.shown && offered.start === 'Watch its life', JSON.stringify(offered));
  const before = await star();
  await page.tap('#hud .hud-watch .watch-start');
  const working = await toast();
  await settle(page, 2);
  const begun = await star(), said = await toast();
  check("Betelgeuse: weighed by its light and colour (said while it is worked out), a star of 16 to 22 Suns burning helium",
    working === "Working out Betelgeuse's life from its light and colour…" && begun.life && begun.life.weighed === 'fitted' && begun.life.m0 > 16 && begun.life.m0 < 22 && begun.life.kind === 4,
    `"${working}"; ${begun.life && begun.life.m0.toFixed(2)} Suns, kind ${begun.life?.kind}`);
  check('Betelgeuse: the toast says so in plain words, to its end: a supernova and a neutron star',
    /^From its light and colour, a star of \d\d Suns\. Now burning helium, for [\d,.]+ (thousand |million )?years more\. At its biggest, a red supergiant [\d.]+ times its size now\. In [\d,.]+ (million )?years it explodes, a supernova, and leaves a neutron star of [\d.]+ Suns, 20 km across\.$/.test(said), `"${said}"`);
  check("Betelgeuse: its card names what it is at the moment shown", /Burning helium ·/.test(begun.line), begun.line.slice(0, 80));
  // (framed; then held in its red-supergiant years, measured)
  await settle(page, 35);
  await page.evaluate(() => { const l = window.app.life, c = l.timeline.chapters.find((ch) => ch.kind === 5); l.held = true; l.u = c.start + 0.5 * c.share; });
  // (and the eye let settle on it: measured a frame after the jump, it was still opening up, (118, 2, 0) where it comes to
  // (194, 32, 2) two seconds later and stays)
  await settle(page, 30);
  await page.evaluate(() => { const a = window.app; a.hud.setHidden(true); a.labels.enabled = false; a.orbits.enabled = false; });
  const red = await measure(page);
  const redStar = await star();
  const expectR = await page.evaluate(() => {
    const a = window.app, s = a.selection, d = a.rig.upos.sub(s.upos, a.system.sun.pos.clone()).length();
    return (Math.asin(Math.min(1, s.radius / d)) / ((a.rig.fovY * Math.PI) / 180)) * a.renderer.gl.domElement.height;
  });
  await page.screenshot({ path: path.join(outDir, 'stars-betelgeuse-red.png') });
  check('Betelgeuse: a red supergiant near its end, bigger than today, drawn that size and deep red',
    // (a red supergiant's face at 3,200 K, the eye settled on it: (194, 32, 2); orange, white or dark would not pass. Its dark
    // lanes, under half as bright as its cells, are not counted in the disk measured: 0.87 of the size drawn, where today's
    // size would measure 0.52)
    redStar.radius > before.radius && red.R / expectR > 0.8 && red.R / expectR < 1.15 && red.median[0] > 150 && red.median[1] < 0.3 * red.median[0] && red.median[2] < 0.1 * red.median[0],
    `${(redStar.radius / 695700e3).toFixed(0)} R☉; disk ${red.R.toFixed(0)} px (${expectR.toFixed(0)} expected), median ${rgb(red.median)}`);
  // (the supernova: its fireball's first weeks: hot gas bursting out of the star, its disc sunk into it)
  await holdShell(page, 0.03);
  await settle(page, 1);
  const boomSaid = await toast();
  await settle(page, 30);
  const fire = await shellRings(page, [[0, 0.7], [1.6, 2]]);
  const boom = await star();
  await page.screenshot({ path: path.join(outDir, 'stars-betelgeuse-supernova.png') });
  await page.evaluate(() => { const a = window.app; a.hud.setHidden(false); a.frame(); });
  const boomChip = await chip();
  await page.evaluate(() => { const a = window.app; a.hud.setHidden(true); });
  const [ball, round] = fire.bands.map((b) => b.mean);
  check('Betelgeuse: the supernova, a fireball of hot gas bursting out of the star, a billion Suns, far bigger than the star was, white-hot and bright against the sky; the chip says so',
    // (as drawn here, its first weeks: the ball (249, 249, 248) on the mean, the sky round it (57, 45, 34), lit by its glow)
    boom.life.l > 3e8 && fire.shell.radius > 4 * redStar.radius && lum(ball) > 150 && lum(ball) > 3 * lum(round) && ball[1] > 0.8 * ball[0] && ball[2] > 0.6 * ball[0]
      && /^Supernova, /.test(boomChip.text),
    `${boom.life.l.toPrecision(2)} Suns, the fireball ${(fire.shell.radius / 1.496e11).toFixed(0)} AU out (the star was ${(redStar.radius / 1.496e11).toFixed(1)}); ball ${rgb(ball)}, beyond ${rgb(round)}; ${boomChip.text}`);
  check('Betelgeuse: and it is said when it comes', boomSaid === 'Betelgeuse explodes: a supernova, for a few weeks as bright as a billion Suns.', `"${boomSaid}"`);
  // its remnant: held at its 1,000th year, the eye let go back with it (tens of light years) and settle
  await holdShell(page, 1000);
  await settle(page, 1);
  const snrSaid = await toast();
  await settle(page, 40);
  const snr = await shellRings(page, [[0, 0.04], [0.5, 0.95], [1.7, 2]]);
  await page.screenshot({ path: path.join(outDir, 'stars-betelgeuse-remnant.png') });
  await page.evaluate(() => { const a = window.app; a.hud.setHidden(false); a.labels.enabled = true; a.orbits.enabled = true; a.life.held = false; });
  await settle(page, 1);
  const snrChip = await chip();
  const [heart, shell, beyond] = snr.bands;
  check("Betelgeuse: its remnant, a shell of knots some 25 light years across by its 1,000th year, the eye back to keep it in sight; no star at its heart (the star field does not draw Betelgeuse as it was there)",
    // (as drawn here: the shell (57, 54, 55) on the mean, the sky beyond (17, 17, 18); its heart's brightest pixel (39, 43, 46))
    snr.shell.kind === 'remnant' && snr.shell.glow === 1 && (2 * snr.shell.radius) / 9.4607e15 > 20 && snr.cam / 9.4607e15 > 20 && lum(shell.mean) > 2 * lum(beyond.mean)
      && lum(heart.peak) < 100 && lum(heart.peak) < lum(shell.peak),
    `${((2 * snr.shell.radius) / 9.4607e15).toFixed(1)} light years across, the eye ${(snr.cam / 9.4607e15).toFixed(1)} light years out; shell ${rgb(shell.mean)}, beyond ${rgb(beyond.mean)}; its heart's brightest ${rgb(heart.peak)}`);
  check('Betelgeuse: the chip names it, and it is said as it lights up', /^Supernova remnant, 1 million years from now$/.test(snrChip.text)
    && snrSaid === 'Its blast sweeps up the gas round it: a supernova remnant 90 light years across in 12,000 years.', `${snrChip.text}; "${snrSaid}"`);
  // Skip: what is left
  await page.tap('#hud .hud-watch .watch-skip');
  await settle(page, 2);
  const end = await star(), endChip = await chip(), endSaid = await toast();
  check('Betelgeuse: Skip, and what is left is a neutron star, said so; its card says so too; the chip, watched, with Replay',
    end.life.kind === 13 && /^What is left of Betelgeuse is a neutron star of [\d.]+ Suns, 20 km across\.$/.test(endSaid) && /Neutron star ·/.test(end.line)
      && endChip.text === "Watched: Betelgeuse's life" && endChip.replay, `"${endSaid}"; ${end.line.slice(0, 60)}; ${JSON.stringify(endChip)}`);
  // closed
  await page.tap('#hud .hud-watch .watch-close');
  await settle(page, 2);
  const after = await star(), afterChip = await chip();
  check('Betelgeuse: closed, as it was to the bit (its size, colour, brightness), and offered again',
    after.radius === before.radius && after.teff === before.teff && after.lifeAbsMag === null && !after.life && afterChip.start === 'Watch its life'
      && (await toast()) === 'Back to today: Betelgeuse as it is.', `${JSON.stringify(afterChip)}; "${await toast()}"`);
  await page.close();
}

console.log(errors.length ? `console errors:\n${errors.slice(0, 10).join('\n')}` : 'no console errors');
check('no console errors', errors.length === 0);
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
