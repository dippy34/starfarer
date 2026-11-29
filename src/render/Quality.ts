import { QUALITY_LEVEL } from './shaders/xr';

/**
 * Adaptive quality: a governor that keeps the frame rate by stepping a global quality level down
 * when frames are missed and back up after a long run with few misses.
 *
 * A browser paces frames to the display (or the headset), so a frame time only says something when
 * a frame is late: a frame counts as missed when it takes more than 1.3 times the budget (60 Hz on
 * a desktop, the session's rate in a headset). Over a fifth of the last 45 frames missed, the
 * latest among them: one level down (at most once a second). `upWait` ms since the last change with
 * misses rare in the last UP_WINDOW frames (UP_MISS_SHARE of them at most; a window not emptied at a
 * change, so late frames at the level above still count against going back to it) and none in the
 * last UP_CLEAN: one level up; a step up undone within 3 s doubles the wait (up to a minute), so the
 * level does not oscillate.
 * (Rare, not none: the owner's iPhone 13, 27 Nov 2026, sat at the lowest level in every scene, the
 * easy ones too, where one frame in about thirty came late, a hitch no resolution changes; a step up
 * once needed 45 frames without any.)
 *
 * Levels: 0 full quality .. 3 lowest. What a level does is up to each layer (QUALITY.level):
 * the renderer scales its internal resolution on a desktop (RENDER_SCALE); in a headset, whose
 * framebuffer is fixed for the session, the volume pass and the terrain coarsen instead.
 *
 * CPU-bound frames are told apart: a late frame whose main-thread time (App.frame) took most of the
 * budget (and, where the GPU timer exists, more than the GPU) is CPU-bound. Lowering resolution
 * cannot help those (the Quest 3 benchmark: CPU 10-22 ms against 13.3, level stuck at 3 for
 * nothing), so they neither step the level down nor hold a step back up. `QUALITY.cpuBound` says
 * whether most of the recent late frames were CPU-bound (for the perf HUD).
 *
 * Off in automated browsers (navigator.webdriver: software rendering misses every frame, and test
 * screenshots must not change), unless the page has ?governor=1; ?governor=0 turns it off.
 */
export const QUALITY = { level: 0, levels: 4, enabled: true, cpuBound: false };

/** a late frame whose main thread took this share of the budget is CPU-bound */
export const CPU_BOUND_SHARE = 0.8;
/**
 * A phone counts a frame late only below this rate. Starfarer is a place to look at, not a game to
 * react in (the owner, 27 Nov 2026: "this isn't a competitive game so FPS doesn't matter that much"):
 * on a phone the picture stays as sharp and as detailed as it can while it runs at this rate or
 * better, and only below it does the governor give up resolution.
 */
export const PHONE_FPS = 30;

/**
 * On foot, and coming down to it, a phone keeps this rate, giving up sharpness sooner: a view that turns under a finger and
 * moves with the walker's steps judders at 30 frames a second where a view of a world from space does not (the owner, 29 Nov
 * 2026: "Landing and walking around still sucks and it's horrible").
 */
export const MOVING_FPS = 50;

/** The budget the governor is given (a frame is late past 1.3 of it): the display's or the headset's (`displayMs`), and on a phone the slower of that and `phoneFps`'s (PHONE_FPS, or MOVING_FPS on foot). */
export function governorBudget(displayMs: number, phone: boolean, phoneFps = PHONE_FPS): number {
  return phone ? Math.max(displayMs, 1000 / phoneFps / 1.3) : displayMs;
}

/** a step up: misses were at most this share of the last UP_WINDOW frames ... */
export const UP_MISS_SHARE = 0.05;
export const UP_WINDOW = 300;
/** ... and the latest this many frames were all on time */
export const UP_CLEAN = 15;

/** keep the shader-side copy (shaders/xr.ts QUALITY_LEVEL) in step */
function setLevel(l: number): void {
  QUALITY.level = l;
  QUALITY_LEVEL.uQuality.value = l;
}

/** internal render resolution per level, as a share of the canvas's (a screen of ordinary density) */
export const RENDER_SCALE = [1, 0.85, 0.72, 0.6];
/** the scene is never drawn at fewer pixels per CSS pixel than this where the canvas has more to give */
export const LOWEST_RATIO = 1.2;

/**
 * The share of the canvas's resolution the scene is drawn at, for a quality level and a canvas of
 * `canvasRatio` pixels per CSS pixel. A dense canvas (a phone's, 3 to a CSS pixel) has farther to
 * come down before the picture is coarse: its steps reach LOWEST_RATIO, evenly in ratio
 * (3: 1, 0.74, 0.54, 0.4), where a canvas of 2 or fewer stops at 0.6 of its own.
 */
export function renderScale(level: number, canvasRatio: number): number {
  const lowest = LOWEST_RATIO / Math.max(canvasRatio, 1);
  const last = RENDER_SCALE.length - 1;
  const l = Math.min(Math.max(level, 0), last);
  return lowest >= RENDER_SCALE[last] ? RENDER_SCALE[l] : lowest ** (l / last);
}
/** headset: the volume pass's resolution relative to its own scale, per level */
export const XR_VOLUME_FACTOR = [1, 0.85, 0.72, 0.6];
/** headset: the terrain's pixels per cell (split threshold) relative to its own, per level */
export const XR_TERRAIN_FACTOR = [1, 1.2, 1.45, 1.75];

export class Governor {
  private last = 0;
  private misses: boolean[] = [];
  private sinceChange = 0;
  /** the last UP_WINDOW frames, whether each was a miss, and how many were */
  private long: boolean[] = [];
  private longMisses = 0;
  private upWait = 5000;
  private lastUpAt = -1e9;
  /** of the recent late frames, which were CPU-bound */
  private cpuLate: boolean[] = [];

  constructor(enabled: boolean) {
    QUALITY.enabled = enabled;
  }

  /**
   * Start afresh at full quality: what the frames took until now says nothing about those to
   * come (the loading, with its compiling and uploading, is over). True if the level changed.
   */
  reset(): boolean {
    this.last = 0;
    this.misses = [];
    this.cpuLate = [];
    this.sinceChange = 0;
    this.long = [];
    this.longMisses = 0;
    this.upWait = 5000;
    this.lastUpAt = -1e9;
    QUALITY.cpuBound = false;
    if (QUALITY.level === 0) return false;
    setLevel(0);
    return true;
  }

  /** Whether the governor runs here (see the class comment). */
  static wanted(): boolean {
    if (typeof location === 'undefined') return false;
    const q = new URLSearchParams(location.search).get('governor');
    if (q === '1') return true;
    if (q === '0') return false;
    return !(typeof navigator !== 'undefined' && navigator.webdriver);
  }

  /**
   * Once per frame at time `now` (ms) with the frame budget (ms) and the previous frame's
   * main-thread and GPU times (ms, -1 when unknown); true when the level changed.
   */
  update(now: number, budgetMs: number, cpuMs = -1, gpuMs = -1): boolean {
    const dt = now - this.last;
    this.last = now;
    // (paused tabs, the first frame, a session starting: no measurement)
    if (!QUALITY.enabled || !(dt > 0) || dt > 1000) return false;
    const late = dt > budgetMs * 1.3;
    const cpuBound = late && cpuMs >= budgetMs * CPU_BOUND_SHARE && !(gpuMs > cpuMs);
    // only the late frames a lower quality could fix count as misses
    this.misses.push(late && !cpuBound);
    if (this.misses.length > 45) this.misses.shift();
    this.long.push(late && !cpuBound);
    if (late && !cpuBound) this.longMisses++;
    if (this.long.length > UP_WINDOW && this.long.shift()) this.longMisses--;
    if (late) {
      this.cpuLate.push(cpuBound);
      if (this.cpuLate.length > 45) this.cpuLate.shift();
      let n = 0;
      for (const c of this.cpuLate) if (c) n++;
      QUALITY.cpuBound = n > this.cpuLate.length / 2;
    }
    this.sinceChange += dt;
    let missed = 0;
    for (const m of this.misses) if (m) missed++;
    // (still missing now: a window holding the misses of a load that has passed steps no further)
    if (this.misses.length >= 30 && missed > this.misses.length * 0.2 && this.misses[this.misses.length - 1] && this.sinceChange > 1000
      && QUALITY.level < QUALITY.levels - 1) {
      setLevel(QUALITY.level + 1);
      if (now - this.lastUpAt < 3000) this.upWait = Math.min(60000, this.upWait * 2);
      this.sinceChange = 0;
      this.misses = [];
      return true;
    }
    let recentClean = this.misses.length >= UP_CLEAN;
    for (let i = this.misses.length - UP_CLEAN; recentClean && i < this.misses.length; i++) if (this.misses[i]) recentClean = false;
    if (recentClean && this.longMisses <= this.long.length * UP_MISS_SHARE && this.sinceChange > this.upWait && QUALITY.level > 0) {
      setLevel(QUALITY.level - 1);
      this.lastUpAt = now;
      this.sinceChange = 0;
      return true;
    }
    return false;
  }
}
