import { CATEGORIES, type Category, type Destination, type Picture } from '../app/destinations';
import { clockLine } from '../app/Powers';
import type { PowerName, PowerTable } from '../app/powersFor';
import type { Choice } from '../app/WhatIf';
import type { MadeKind } from '../universe/MadeGalaxy';
import { type Box, isClear, largestClear, worth } from '../core/clearArea';
import { touchFirst } from '../core/device';
import { PRODUCT_NAME, STORAGE_PREFIX } from '../core/product';
import { type AimView, aimShape } from './aimShape';
import { ICON } from './icons';
import { OfflinePanel } from './OfflinePanel';

/** the picture of a world being made, beside its look's controls (CSS px): the app draws it at this size times the screen's density */
export const PORTRAIT_CSS = { width: 128, height: 96 } as const;

/** the types a planet can be given (src/app/WhatIf.ts: WORLD_KINDS; its look, src/render/PlanetLook.ts), in order, in words */
const TYPES = [
  ['terran', 'Rocky'], ['ocean', 'Ocean'], ['desert', 'Desert'], ['lava', 'Lava'], ['ice', 'Icy'], ['giant', 'Gas giant'], ['icegiant', 'Ice giant'],
] as const;

/**
 * The interface over the view, laid out as a phone app: two chips at the top (where you are, what
 * time it is), a tab bar under the thumb, and one panel above it at a time — the card of what is
 * selected, or the sheet a tab opens (search and places to go, time, settings and help). On a wide
 * screen the tab bar stands at the left edge and the panel beside it (src/ui/styles.css).
 *
 * The Hud draws and reports; what a button does is the host's business (src/app/App.ts): it is
 * told the action's name and decides. Texts are updated in place ten times a second, never
 * rebuilt: a button being pressed must still be there when the finger lifts.
 */

/** what the interface can ask the app to do */
export type HudAction =
  | 'go' | 'centre' | 'deselect' | 'stop' | 'home'
  | 'pause' | 'faster' | 'slower' | 'reverse' | 'now'
  | 'labels' | 'orbits' | 'minor' | 'real-size' | 'look' | 'photo' | 'screenshot'
  // board the ship (src/game/Game.ts) or leave it; board it and fly to the selection in it; simple or pilot controls
  | 'ship' | 'ship-go' | 'pilot-controls'
  // back to today's date; back to the title screen; everything taken away, to make things from nothing (App.emptyUniverse)
  | 'today' | 'menu' | 'empty'
  // night at a place: on to its sunrise; land and walk here (src/app/Walk.ts); fly freely by touch, or stop (src/app/FreeFly.ts)
  | 'sunrise' | 'walk' | 'free'
  // what if (src/app/WhatIf.ts): give the selected world a moon; the selected star a planet like the Earth, one like Jupiter, another sun
  | 'add-moon' | 'add-planet' | 'add-star'
  // another look for the world being put in place, and its rings
  | 'new-look' | 'rings'
  // a black hole of your own (1 Sun to 10 billion)
  | 'add-hole'
  // a galaxy of your own, beside the selected one (src/app/GalaxyGod.ts make)
  | 'add-spiral' | 'add-elliptical' | 'add-dwarf'
  // Create (the tab bar): what can be made, on what is here (src/app/App.ts create)
  | 'create'
  // the chip at the top: stay on what the camera is on, or move freely (src/app/App.ts toggleStay)
  | 'stay'
  // the powers (src/app/LivePhysics.ts): take the selected world away; undo everything that was changed;
  // begin or end moving it with a finger, and what it is to do where it is left (or throw it); a world just made is in place
  | 'remove' | 'reality' | 'move' | 'move-keep' | 'move-circle' | 'move-throw' | 'place-done'
  // the size of the selected world follows its mass at the same density, or not
  | 'size-link'
  // undo the last change; watching what a change does (src/app/Watch.ts): start it, stop, watch it again, put the offer away;
  // whether a change starts its watch by itself
  | 'undo' | 'watch-start' | 'watch-stop' | 'replay' | 'watch-close' | 'watch-skip' | 'show-me'
  // a link to the scene as it is now: the share sheet on a phone, copied at a desk (src/app/SceneLink.ts); the scene kept on this device (src/app/Saves.ts)
  | 'share' | 'save';

export interface HudHost {
  act(action: HudAction): void;
  /** places matching what was typed */
  searchItems(query: string): Destination[];
  /** the places of a section of the Explore sheet */
  browse(category: Category): Destination[];
  /** a place was chosen from a list */
  pickDestination(id: string, from?: Category): void;
  /** the mass slider of the selected world was put at `slider` (src/app/Powers.ts: massFactor) */
  setMass(slider: number): void;
  /** a finger (or the pointer) came down on the mass slider, or lifted (or the slider was left): all between is one change */
  massHeld(held: boolean): void;
  /** the size slider of the selected world was put at `slider` (src/app/Powers.ts: sizeFactor), and a finger came down on it or lifted */
  setSize(slider: number): void;
  sizeHeld(held: boolean): void;
  /** the mass slider of a world just made, being put in place, was put at `s` (0 to 1; src/app/WhatIf.ts: madeMassAt) */
  setMadeMass(s: number): void;
  /** the Colour slider of a world of a generated look being put in place: its colours turned `s` of a turn (0 to 1) */
  setMadeHue(s: number): void;
  /** the Mass field of a world being put in place was left, or Enter pressed: null if `typed` is its mass now (Earths for a planet or a moon, Suns for a star or a black hole), else why not (plain words) */
  typeMadeMass(typed: string): string | null;
  /** the Type of a planet being put in place was chosen (a kind of src/app/WhatIf.ts: WORLD_KINDS) */
  setMadeType(type: string): void;
  /** "Set size" of a world being put in place: its radius typed in Earth radii (null: "Size from mass"); null if taken, else why not */
  setMadeSize(typed: string | null): string | null;
  /** the Name field of a world being put in place was left, or Enter pressed: null if `typed` is its name now, else why not (plain words) */
  renameMade(typed: string): string | null;
  /** a saved scene was chosen from More's list (src/app/Saves.ts), or its Delete tapped twice */
  openSave(id: string): void;
  deleteSave(id: string): void;
  /** the name a save of the scene as it is now is given unless another is typed ("Moon, 2 Oct 2026") */
  saveName(): string;
  /** Save this scene, under the name typed (none typed: `saveName`'s) */
  saveScene(name: string): void;
}

export interface HudState {
  /** where the camera is: the name of what it is at, and how high or far */
  place: string;
  placeDetail: string;
  /** the simulated time, "YYYY-MM-DD HH:MM:SS UTC" */
  date: string;
  /** how fast it runs, in words */
  rate: string;
  paused: boolean;
  reversed: boolean;
  selection: {
    key: string; name: string; detail: string; rows: [string, string][]; picture: Picture; here: boolean;
    /** at it, and it has ground to stand on: the card's main button lands on it ('Land'); null: it recentres */
    land?: string | null;
    /** there is nowhere to go (empty space, src/universe/EmptySpace.ts): the card has no Go there */
    nowhere?: boolean;
    /** a few facts in plain words, as a first read (src/app/plainWords.ts); `rows` and `worked`, every fact as measured, are under More science */
    plain: [string, string][];
    /** what follows from those facts by the textbook, each with its working (src/app/Worked.ts) */
    worked: { label: string; text: string; math: string }[];
    /** its temperature in a line ('' where none is worked out: no Bond albedo measured) */
    warmth: string;
    /** every power: whether it works here, or the short reason it does not (src/app/powersFor.ts) */
    powers: PowerTable;
    /** what can be added to it (src/app/WhatIf.ts; beside a galaxy, galaxies: src/universe/MadeGalaxy.ts); nothing: an empty list */
    add: readonly (Choice | MadeKind)[];
    /**
     * Its mass, where it has a known one to change: where the slider stands, the mass and its factor
     * in words, what changes with it (`says`), and what the textbook predicts of a body of that mass
     * ('' where it says nothing).
     */
    mass: { slider: number; words: string; times: string; says: string; theory: string; /** the slider's reach, in powers of ten either side (none: 3; a real black hole's: 1, a tenth to ten times) */ decades?: number } | null;
    /**
     * Its size, where it has a measured one and a known mass (not a star's): where the slider stands,
     * the radius and its factor in words, and whether it follows the mass at the same density.
     */
    size: { slider: number; words: string; times: string; linked: boolean } | null;
    /** it can be taken away (a world of the Solar System) */
    removable: boolean;
    /**
     * It can be moved with a finger, and that is under way (`on`): what it does where it is left
     * (keeps its speed, goes in a circle, or is thrown), whether it has just been made and is being
     * put in place, which plane the finger moves it in and the orbit it is on now, both in words.
     */
    /** `ahead`: what the simulation run ahead says of where it goes (src/app/Foresight.ts), when it has said */
    move: { on: boolean; how: 'keep' | 'circle' | 'throw'; placing: boolean; plane: string; orbit: string; ahead: string } | null;
    /** It has just been made and is being put in place: where its mass slider stands (0 to 1), its mass and what it is at that mass, in words. */
    place: {
      /** the name it has now */ name: string;
      slider: number; mass: string; what: string;
      /** it has a generated look that New look changes */ newLook: boolean;
      /** whether it has rings (Add rings, Remove rings), or null: it cannot have them (it is not of a generated look) */ rings: boolean | null;
      /** how far its colours are turned (the Colour slider, 0 to 1), or null: it has no such colours */ hue: number | null;
      /** its mass as the field shows it, and the unit (Earths for a planet or a moon, Suns for a star or a black hole) */ unit: 'Earths' | 'Suns'; amount: string;
      /** its type (a planet: the look it has), or null: it has none to choose */ type: string | null;
      /** the radius the explorer set by hand, in Earth radii as the field shows it, or null: its size follows its mass; and whether its size can be set (not a star's or a black hole's) */ sizeByHand: string | null; canSize: boolean;
      /** its radius as it is now, in Earth radii as the field shows it */ radius: string;
      /** a picture of it as it looks now (src/render/PlanetPortrait.ts), and what it is a picture of; null: none (it is not of a generated look) */
      portrait: { key: string; width: number; height: number; pixels: Uint8Array } | null;
    } | null;
  } | null;
  /**
   * Live physics, or null while the Solar System is the real one: since when, what the mark at the
   * top says under its name (short: a phone's width), how fast time gets on when that is slower
   * than asked ('' otherwise), what is carried on rails ('' when nothing is), what the simulation
   * leaves out, and what has happened, newest first. `where`: the star whose planetary system it runs
   * in (null: the Solar System; it runs in one system at a time).
   */
  live: {
    since: string; mark: string; slow: string; rails: string; leftOut: readonly string[]; log: { day: string; text: string }[]; where: string | null;
    /** in place of the sentence about the worlds (the galaxies' own: src/app/GalaxyGod.ts), what Back to reality puts back, and what an empty log says */
    about?: string; back?: string; quiet?: string;
  } | null;
  /** what has just come back with the real universe, for the mark ("the real Solar System again") */
  realWhat: string;
  /** the last change can be undone */
  undo: boolean;
  /**
   * The galaxies' own clock, while galaxies are simulated (src/app/GalaxyGod.ts), in place of the date:
   * how far on it is ("Now", "1.1 billion years on") and how it goes ("galaxy time", "paused").
   */
  /** a clock of its own (the galaxies', a star's life watched): what it reads, a line under it, and what clock it is (the Time sheet) */
  era?: { when: string; line: string; whose?: string } | null;
  /** the real Solar System has just come back (Back to reality, or its first change undone): Undo is offered at the top for a moment */
  realAgain: boolean;
  /** a real black hole's mass was just changed, with no live physics on: the pill at the top is Undo for a moment, as after Back to reality */
  holeUndo: boolean;
  /**
   * Watching what a change does (src/app/Watch.ts): what the chip says, whether the watch is over,
   * and if so whether it can be watched again (Replay); `offer`: the watch can be started (Watch).
   * Null: no watch, nothing offered.
   */
  watch: { text: string; ended: boolean; replay?: boolean; offer?: boolean; skip?: boolean } | null;
  /** a change starts its watch by itself: time speeds up and the camera frames what follows (the switch in More) */
  showMe: boolean;
  /** far worlds drawn their real size (the switch in More): off, the big look draws them larger (src/render/Bodies.ts) */
  realSize: boolean;
  /** the destination of the flight in progress */
  flying: string | null;
  labels: boolean;
  orbits: boolean;
  minor: boolean;
  /** one finger looks around instead of orbiting */
  look: boolean;
  /** flying freely by touch: a stick, Up and Down over the view (src/app/FreeFly.ts) */
  free?: boolean;
  /** the camera stays on what it is on (the chip's name), or moves freely (the chip says so): the toggle the chip is */
  stay?: boolean;
  /** every steering, side-thrust and drive control on the touch screen, rather than simple Engine controls */
  pilotControls: boolean;
  /** exploring, or in a mode that brings its own controls */
  mode: 'explore' | 'ship' | 'walk';
  /** a finger has been used: speak of taps, show the touch controls */
  touch: boolean;
  /**
   * In the ship (src/game/Flight.ts, timeReport): its time warp is its own clock's, measured as it
   * runs: the chip's words, the rates and clocks for the Time sheet, and why the warp is not what
   * was asked ('' when it is). Null outside the ship.
   */
  ship?: { chip: string; rows: [string, string][]; why: string } | null;
  /** the missions (src/game/Missions.ts): how many are done, and each with whether it is */
  missions?: { done: number; total: number; items: { title: string; detail: string; done: boolean }[] } | null;
  /** the clock is not at the present moment at real time: the words of the way back ('' when it is, or cannot go back) */
  today?: string;
  /** the speed of time in plain words ("Real time", "2 days a second, backwards"): the Time sheet's line under the clock */
  speed?: string;
  /** there is ground below to land and walk on (a touch screen shows a Walk button) */
  canWalk?: boolean;
  /** small print: frame rate, stars, the data in use */
  status: string;
}

/** the thumbnail sheet of world photographs (public/data/textures/thumbs.json) */
export interface ThumbSheet { url: string; cols: number; rows: number; bodies: Record<string, [number, number]> }

/** (`flight`: the ship's full read-out, opened from its instruments on a touch screen) */
type Sheet = 'explore' | 'time' | 'more' | 'flight' | 'live';

/**
 * the room kept for the selection's card above the tab bar, with its gap (px). Folded the card is a bar
 * of about 70 px (styles.css, .card-bar); the room is still that of the card with its buttons open (its
 * actions, the powers, a world's temperature), so that the subject does not move when it is opened
 */
const CARD_ROOM = 225;
/** a watch is given at least this share of an upright view's height: an open panel of the card folds away for it (makeRoom) */
const FOLD_BELOW = 0.4;
/** the clear part of the view: room kept round each part of the interface (px, as markers keep it), the least size worth holding a marker, how wide a rectangle is worth against its height, how much better a new one must be to take over, and the farthest its middle may be from the view's (of the view's size) */
const CLEAR_PAD = 4;
const CLEAR_MIN_W = 112;
const CLEAR_MIN_H = 96;
const CLEAR_STAY = 1.25;
const CLEAR_WIDE = 1.6;
const CLEAR_SHIFT = 0.3;
/** the keys a range input moves by (they are the mass slider's while it has the focus; the rest stay shortcuts) */
const SLIDER_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

const TOUCH_HELP: [string, string][] = [
  ['Drag', 'Turn round the world you are at'],
  ['Pinch', 'Zoom, all the way down to the ground'],
  ['Two-finger drag', 'Look around'],
  ['Twist', 'Roll the view'],
  ['Tap', 'Select what you tapped (its name works too)'],
  ['Double-tap', 'Fly there; on the world you are at, come closer'],
  ['Fly freely', 'The camera chip at the top turns it on: the stick moves you, Up and Down too; drag to look'],
  ['In the ship', 'Drag to turn it · the lever is the thrust · Stop brakes · tap the instruments for the rest'],
];

const KEY_HELP: [string, string][] = [
  ['Left drag', 'Look around'],
  ['Right drag / Shift+drag', 'Turn round the world you are at'],
  ['Wheel', 'Zoom (in open space: flying speed)'],
  ['W A S D  R F', 'Fly (speed scales with altitude)'],
  ['Shift / Ctrl', '×10 / ×0.1 speed'],
  ['Q / E', 'Roll'],
  ['Click · double-click', 'Select · fly there (or come closer)'],
  ['G · C', 'Go to the selection · look at it'],
  ['Enter or /', 'Search'],
  ['T', 'Tour: places worth a visit'],
  ['Space', 'Pause / resume time'],
  ['[  ]  \\', 'Slower / faster / reverse time'],
  ['Backspace', 'Real time, now'],
  ['Ctrl+Z', 'Undo the last change to a world'],
  ['L / O / M', 'Names / orbits / minor-body orbits'],
  ['U · P', 'Photo mode · save a picture'],
  ['Esc', 'Stop a flight / clear the selection / close a panel'],
  ['B', 'Walk on the ground (land first if high up); B again to fly'],
  ['Walking', 'W A S D move · mouse look · Shift run · Space jump · C crouch'],
  ['V', 'Spaceship: cockpit view / chase view / off'],
  ['J', 'In the ship: autopilot to the selection (flip-and-burn, never faster than light)'],
  ['In the ship', 'W/S throttle · Z/X full/cut · arrows or drag to turn · Q/E roll'],
  ['', 'A/D R/F Shift+W/S RCS · Y SAS mode · I reactionless drive · = / - its setting · [ ] time warp'],
  ['K / N', 'Missions and discoveries / ship sound'],
  ['H', 'This help'],
];

const TEMPLATE = `
  <header class="hud-top">
    <button class="chip place" type="button" data-act="stay" aria-pressed="true" aria-label="What the camera stays on. Tap to move freely">
      <span class="chip-icon"><span class="stay-on">${ICON.centre}</span><span class="stay-off">${ICON.move}</span></span><span class="chip-text"><b></b><small></small></span>
    </button>
    <button class="chip clock" type="button" data-tab="time" aria-label="Date and time">
      <span class="chip-text"><b></b><small></small></span>
    </button>
  </header>
  <div class="live-mark" hidden>
    <button class="live-what" type="button" data-live aria-label="Live physics: what is simulated, and what has happened"><i class="live-dot"></i><span><b>Live</b><small></small></span></button>
  </div>
  <div class="hud-toast" role="status" aria-live="polite"></div>
  <div class="move-handle" hidden></div>
  <svg class="aim" hidden aria-hidden="true">
    <line class="aim-guide"/><line class="aim-shaft"/><path class="aim-head"/>
    <g class="aim-mark" data-mark="circle"><line/><text>circle</text></g>
    <g class="aim-mark" data-mark="escape"><line/><text>escape</text></g>
  </svg>
  <div class="hud-dock">
    <div class="hud-fabs">
      <button class="fab walk-fab touch-only" type="button" data-act="walk" hidden>${ICON.walk}<span>Land and walk</span></button>
    </div>
    <div class="hud-slot">
      <div class="hud-notice" role="status" hidden><span></span><button class="notice-act" type="button"></button><button class="icon-btn" type="button" data-notice-close aria-label="Close">${ICON.close}</button></div>
      <div class="hud-flight" hidden><span></span><button type="button" data-act="stop">${ICON.stop}Stop</button></div>
      <div class="hud-impact" role="status" hidden>
        <div class="impact-text"><b></b><span></span><small></small></div>
        <button class="impact-more" type="button" data-impact-more>More</button>
        <button class="icon-btn" type="button" data-impact-close aria-label="Close">${ICON.close}</button>
      </div>
      <div class="hud-watch" role="status" hidden>
        <span class="watch-text"></span>
        <button class="watch-start" type="button" data-act="watch-start">${ICON.play}<span>Watch what it does</span></button>
        <button class="watch-stop" type="button" data-act="watch-stop">${ICON.stop}Stop</button>
        <button class="watch-skip" type="button" data-act="watch-skip">Skip</button>
        <button class="watch-replay" type="button" data-act="replay">${ICON.replay}Replay</button>
        <button class="watch-close" type="button" data-act="watch-close" aria-label="Close">${ICON.close}</button>
      </div>
      <section class="sheet card" data-sheet="card" aria-label="Selected">
        <div class="card-bar">
          <div class="card-title"><h2></h2><p></p><button class="card-more" type="button" data-details aria-expanded="false" aria-label="More about it">${ICON.chevron}</button></div>
          <button class="btn primary card-go" type="button" data-act="go">${ICON.go}<span>Go there</span></button>
          <button class="icon-btn" type="button" data-act="deselect" aria-label="Close">${ICON.close}</button>
        </div>
        <div class="card-powers" hidden>
          <button class="power" type="button" data-power="mass" aria-expanded="false">${ICON.mass}<span>Mass</span></button>
          <button class="power" type="button" data-power="size" aria-expanded="false">${ICON.size}<span>Size</span></button>
          <button class="power" type="button" data-act="move" aria-expanded="false">${ICON.move}<span>Move</span></button>
          <button class="power" type="button" data-power="add" aria-expanded="false">${ICON.add}<span>Add</span></button>
          <button class="power" type="button" data-act="remove">${ICON.unmake}<span>Remove</span></button>
        </div>
        <p class="power-reason" role="status" hidden></p>
        <p class="card-warmth"></p>
        <div class="power-panel" data-panel="mass" hidden>
          <div class="power-read"><span><b></b><small></small></span><button type="button" data-mass-real>Real mass</button></div>
          <input class="slider mass-slider" type="range" min="-3" max="3" step="0.01" value="0" aria-label="Its mass, from a thousandth of its real mass to a thousand times it"/>
          <div class="slider-ends"><span>÷ 1,000</span><span class="mass-says"></span><span>× 1,000</span></div>
          <p class="theory" hidden><b>Theory predicts</b><span></span></p>
        </div>
        <div class="power-panel" data-panel="size" hidden>
          <div class="power-read"><span><b></b><small></small></span><button type="button" data-size-real>Real size</button></div>
          <input class="slider size-slider" type="range" min="-1" max="1" step="0.005" value="0" aria-label="Its size, from a tenth of its real size to ten times it"/>
          <div class="slider-ends size-ends"><span>÷ 10</span><button type="button" class="size-link" data-act="size-link" aria-pressed="false">${ICON.link}<span>Same density</span></button><span>× 10</span></div>
        </div>
        <div class="power-panel" data-panel="move" hidden>
          <div class="placing" hidden>
            <div class="power-read"><span><b></b><small></small></span><button class="place-done" type="button" data-act="place-done">Done</button></div>
            <label class="name-row"><span>Name</span><input class="name-field" type="text" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" aria-describedby="name-says"/></label>
            <p class="name-says" id="name-says" role="status" hidden></p>
            <label class="name-row"><span>Mass</span><input class="mass-field" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" enterkeyhint="done" aria-describedby="mass-says" aria-label="Its mass, typed"/><span class="mass-unit"></span></label>
            <p class="name-says mass-says" id="mass-says" role="status" hidden></p>
            <input class="slider" type="range" min="0" max="1" step="0.001" value="0.5" aria-label="Its mass, on a slider from the lightest to the heaviest"/>
            <div class="look-box">
              <div class="look-controls">
                <div class="look-row"><button class="new-look" type="button" data-act="new-look" hidden>New look</button><button class="made-rings" type="button" data-act="rings" aria-pressed="false" hidden>Add rings</button></div>
                <label class="hue-row" hidden><span>Colour</span><input class="hue-slider" type="range" min="0" max="255" step="1" value="0" aria-label="Its colour: turn all its colours round the colour wheel"/></label>
              </div>
              <canvas class="portrait" role="img" aria-label="How it looks" style="width:${PORTRAIT_CSS.width}px;height:${PORTRAIT_CSS.height}px" hidden></canvas>
            </div>
            <div class="name-row kind-row">
              <label class="type-row" hidden><span>Type</span><select class="type-select" aria-label="Its type: the look it is drawn with">${TYPES.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label>
              <span class="size-row" hidden><button class="size-hand" type="button" aria-pressed="false">Set size</button></span>
            </div>
            <label class="name-row size-by" hidden><input class="size-field" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" enterkeyhint="done" aria-describedby="size-says" aria-label="Its radius in Earth radii"/><span>Earth radii</span></label>
            <p class="name-says size-says" id="size-says" role="status" hidden></p>
          </div>
          <p class="power-hint">
            <span class="hint-move"><span class="touch-only">Put a finger on it and drag it to where you want it.</span><span class="mouse-only">Drag it to where you want it.</span> Time waits while you hold it.</span>
            <span class="hint-throw"><span class="touch-only">Pull back from it and let go, like a slingshot, or flick it.</span><span class="mouse-only">Drag back from it and let go, like a slingshot, or flick it.</span> The arrow's marks: going round in a circle, and escaping.</span>
            <span class="hint-place">Tap or drag it where you want it, or flick it to throw it. Time waits until Done.</span>
            <span class="move-plane"></span>
          </p>
          <div class="seg" role="group" aria-label="What it does where you leave it">
            <button type="button" data-act="move-keep" aria-pressed="true">Keeps its speed</button>
            <button type="button" data-act="move-circle" aria-pressed="false">Goes in a circle</button>
            <button type="button" data-act="move-throw" aria-pressed="false">Throw</button>
          </div>
          <p class="power-now"></p>
          <p class="power-ahead"></p>
        </div>
        <div class="power-panel" data-panel="add" hidden>
          <button class="row" type="button" data-act="add-moon">${ICON.moon}<span class="row-text"><b>A moon</b><small>A small world going round it</small></span></button>
          <button class="row" type="button" data-act="add-planet" hidden>${ICON.rocky}<span class="row-text"><b>A planet</b><small>Rocky, icy or gas, any mass</small></span></button>
          <button class="row" type="button" data-act="add-star" hidden>${ICON.sun}<span class="row-text"><b>A star</b><small>It shines: 0.08 to 150 Suns</small></span></button>
          <button class="row" type="button" data-act="add-hole" hidden>${ICON.hole}<span class="row-text"><b>A black hole</b><small>No light: 1 to 10 billion Suns</small></span></button>
          <button class="row" type="button" data-act="add-spiral" hidden>${ICON.spiral}<span class="row-text"><b>A spiral galaxy</b><small>A disc with arms: stars weighing 50 billion Suns</small></span></button>
          <button class="row" type="button" data-act="add-elliptical" hidden>${ICON.elliptical}<span class="row-text"><b>An elliptical galaxy</b><small>A ball of old stars weighing 100 billion Suns</small></span></button>
          <button class="row" type="button" data-act="add-dwarf" hidden>${ICON.dwarf}<span class="row-text"><b>A dwarf galaxy</b><small>Small and patchy: stars weighing 2 billion Suns</small></span></button>
          <p class="power-hint" data-hint="worlds">It appears where you are looking: tap where it goes, then Done.</p>
          <p class="power-hint" data-hint="galaxies" hidden>It appears beside this galaxy, at rest: move it, throw it, or watch what happens.</p>
        </div>
        <div class="card-actions">
          <span class="thumb"></span>
          <button class="btn" type="button" data-act="centre">${ICON.centre}<span>Look at</span></button>
          <button class="btn" type="button" data-act="share">${ICON.share}<span>Share</span></button>
          <button class="btn" type="button" data-info aria-expanded="false">${ICON.info}<span>Info</span></button>
        </div>
        <div class="facts" hidden>
          <ul class="plain"></ul>
          <button class="science-toggle" type="button" data-science aria-expanded="false"><span>More science</span>${ICON.chevron}</button>
          <div class="science" hidden>
            <dl></dl>
            <div class="worked" hidden><h3>Worked out <small>tap a line to see how</small></h3><div class="worked-rows"></div></div>
          </div>
        </div>
      </section>
      <section class="sheet explore" data-sheet="explore" aria-label="Search and places to go">
        <div class="sheet-grab"></div>
        <div class="sheet-head">
          <label class="searchbox">${ICON.search}<input type="search" enterkeyhint="go" placeholder="Search planets, stars, galaxies…" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="Search"/></label>
          <button class="icon-btn cancel" type="button" data-close aria-label="Close">${ICON.close}<span>Cancel</span></button>
        </div>
        <div class="cats" role="tablist">${CATEGORIES.map(([id, label]) => `<button type="button" role="tab" data-cat="${id}">${label}</button>`).join('')}</div>
        <div class="list" role="list"></div>
      </section>
      <section class="sheet time" data-sheet="time" aria-label="Time">
        <div class="sheet-grab"></div>
        <div class="sheet-head"><h2>Time</h2><button class="icon-btn" type="button" data-close aria-label="Close">${ICON.close}</button></div>
        <div class="time-now"><div class="time-date"></div><div class="time-clock"></div><div class="time-rate"></div></div>
        <button class="btn time-today" type="button" data-act="now" hidden>${ICON.now}<span>Back to now</span></button>
        <div class="ship-time" hidden><dl></dl><p></p></div>
        <div class="transport">
          <button type="button" data-act="reverse" aria-pressed="false">${ICON.reverse}<span>Reverse</span></button>
          <button type="button" data-act="slower">${ICON.slower}<span>Slower</span></button>
          <button type="button" class="big" data-act="pause" aria-label="Pause or resume time">${ICON.pause}${ICON.play}</button>
          <button type="button" data-act="faster">${ICON.faster}<span>Faster</span></button>
        </div>
      </section>
      <section class="sheet live" data-sheet="live" aria-label="Live physics">
        <div class="sheet-grab"></div>
        <div class="sheet-head"><h2>Live physics</h2><button class="icon-btn" type="button" data-close aria-label="Close">${ICON.close}</button></div>
        <div class="live-sheet" hidden>
          <p class="live-about"></p>
          <div class="live-ways">
            <button class="live-way live-undo" type="button" data-act="undo">${ICON.undo}<span><b>Undo</b><small>Takes back the last change</small></span></button>
            <button class="live-way live-back" type="button" data-act="reality">${ICON.back}<span><b>Back to reality</b><small>Puts the real Solar System back, as it was</small></span></button>
          </div>
          <h3>What happened</h3>
          <div class="live-log"></div>
          <details class="live-left"><summary><span>What the simulation leaves out</span>${ICON.chevron}</summary><ul></ul></details>
        </div>
      </section>
      <section class="sheet flight" data-sheet="flight" aria-label="The ship's instruments">
        <div class="sheet-grab"></div>
        <div class="sheet-head"><h2>Instruments</h2><button class="icon-btn" type="button" data-close aria-label="Close">${ICON.close}</button></div>
        <div class="flight-body"></div>
      </section>
      <section class="sheet more" data-sheet="more" aria-label="Settings and help">
        <div class="sheet-grab"></div>
        <div class="sheet-head"><h2>${PRODUCT_NAME}</h2><button class="icon-btn" type="button" data-close aria-label="Close">${ICON.close}</button></div>
        <div class="list">
          <button class="row ship-row" type="button" data-act="ship-go">${ICON.ship}<span class="row-text"><b>Fly my ship</b><small>Board it, and fly to what you chose</small></span></button>
          <button class="row help-row" type="button" data-help aria-expanded="false">${ICON.help}<span class="row-text"><b>How to move</b><small class="touch-only">Every touch, in the ship too</small><small class="mouse-only">Every key and click</small></span>${ICON.chevron}</button>
          <div class="help-fold" hidden>
            <table class="help touch-only">${TOUCH_HELP.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>
            <table class="help mouse-only">${KEY_HELP.map(([k, v]) => `<tr><th>${k ? `<kbd>${escapeHtml(k)}</kbd>` : ''}</th><td>${v}</td></tr>`).join('')}</table>
          </div>
          <button class="row" type="button" data-act="share">${ICON.share}<span class="row-text"><b>Share this view</b><small class="touch-only">A link that opens it as it is now</small><small class="mouse-only">Copies a link that opens it as it is now</small></span></button>
          <details class="missions"><summary>${ICON.flag}<span class="row-text"><b>Missions</b><small></small></span>${ICON.chevron}</summary><ul></ul></details>
          <button class="row" type="button" data-act="empty">${ICON.add}<span class="row-text"><b>Empty universe</b><small>Start from nothing</small></span></button>
          <button class="row" type="button" data-act="menu">${ICON.menu}<span class="row-text"><b>Start menu</b><small>Back to the title screen</small></span>${ICON.chevron}</button>
          <h3>Show</h3>
          <button class="switch" type="button" role="switch" data-act="labels" aria-checked="true"><span><b>Names</b></span><i></i></button>
          <button class="switch" type="button" role="switch" data-act="orbits" aria-checked="true"><span><b>Orbits</b></span><i></i></button>
          <button class="switch" type="button" role="switch" data-act="minor" aria-checked="false"><span><b>Asteroid and comet orbits</b></span><i></i></button>
          <button class="switch" type="button" role="switch" data-act="real-size" aria-checked="false"><span><b>Real size</b><small>Far worlds as small as they really look</small></span><i></i></button>
          <button class="switch" type="button" role="switch" data-act="show-me" aria-checked="false"><span><b>Show me what happens</b><small>After a change, time speeds up to show it</small></span><i></i></button>
          <h3>Travel</h3>
          <button class="switch" type="button" role="switch" data-act="ship" aria-checked="false"><span><b>Spaceship</b><small>Go there flies your ship</small></span><i></i></button>
          <button class="switch" type="button" role="switch" data-act="pilot-controls" aria-checked="false"><span><b>Pilot controls</b><small>Every steering and thrust control in the ship</small></span><i></i></button>
          <h3>Camera</h3>
          <button class="row" type="button" data-act="photo">${ICON.photo}<span class="row-text"><b>Photo mode</b><small class="touch-only">Hides everything; tap to bring it back</small><small class="mouse-only">Hides everything; U brings it back</small></span></button>
          <button class="row" type="button" data-act="screenshot">${ICON.camera}<span class="row-text"><b>Save a picture</b><small>The view as a PNG</small></span></button>
          <button class="row" type="button" data-fullscreen hidden>${ICON.fullscreen}<span class="row-text"><b>Full screen</b><small>Without the browser around it</small></span></button>
          <h3>Saved scenes</h3>
          <button class="row" type="button" data-act="save">${ICON.save}<span class="row-text"><b>Save this scene</b><small>Keep it on this device</small></span></button>
          <div class="save-form" hidden>
            <label class="name-row"><span>Name</span><input class="name-field save-name" type="text" maxlength="60" autocomplete="off" autocapitalize="sentences" spellcheck="false" enterkeyhint="done"/></label>
            <div class="save-acts"><button class="btn" type="button" data-save-cancel>Cancel</button><button class="btn primary" type="button" data-save-name>Save</button></div>
          </div>
          <div class="saves" aria-label="Saved scenes"></div>
          <p class="status" hidden></p>
        </div>
      </section>
    </div>
    <nav class="hud-tabs" aria-label="Main">
      <button type="button" data-tab="search">${ICON.search}<span>Search</span></button>
      <button type="button" data-tab="explore">${ICON.explore}<span>Explore</span></button>
      <button type="button" data-tab="create">${ICON.add}<span>Create</span></button>
      <button type="button" data-tab="time">${ICON.time}<span>Time</span></button>
      <button type="button" data-tab="more">${ICON.more}<span>More</span></button>
    </nav>
  </div>
  <div class="hud-coach" hidden>
    <div class="coach-card" role="dialog" aria-label="How to play">
      <h2>How to play</h2>
      <ol class="coach-steps">
        <li><b><span class="touch-only">Tap</span><span class="mouse-only">Click</span></b> a planet or a star to see what it is</li>
        <li><b>Go there</b> flies you to it, and <b>Land</b> puts you on the ground</li>
        <li><b>Create</b> makes your own planet, star or black hole</li>
      </ol>
      <p class="coach-hands touch-only">Drag to turn round it · pinch to zoom · two fingers to look around</p>
      <p class="coach-hands mouse-only">Right-drag to turn round it · wheel to zoom · drag to look around · H for every key</p>
      <button class="btn primary" type="button" data-coach>Start exploring</button>
    </div>
  </div>`;

export class Hud {
  private sheet: Sheet | null = null;
  /** the Explore sheet is being typed in: it takes the screen, above the keyboard */
  private typing = false;
  private category: Category = 'tour';
  private state: HudState | null = null;
  private selectionKey: string | null = null;
  /** the selection whose facts were last shown */
  private factsKey: string | null = null;
  /** the world being made whose panel is open (a new one opens it at its top: App.add) */
  private placeKey: string | null = null;
  /** the card is opened (its powers, and Look at, Share and Info); its facts are under Info (`info`) */
  private details = false;
  /** the card's facts in plain words are unfolded (the Info button) */
  private info = false;
  /** the line of the selection's temperature has folded away to make room (makeRoom), until another is chosen */
  private warmthFolded = false;
  /** the card's science (every fact as measured, and what is worked out from them) is unfolded under its plain lines */
  private science = false;
  /** the plain lines as last drawn */
  private plainKey = '';
  /** the selection has changed by itself: the open sheet is not to give way to its card (see `selectionMoved`) */
  private moved = false;
  /** the power whose panel is open on the card */
  private power: 'mass' | 'size' | 'add' | null = null;
  /** the unavailable power whose reason is showing */
  private powerReason: PowerName | null = null;
  /** a finger is on the mass slider (or on the one of a world being put in place): where it stands is the finger's business */
  private sliding = false;
  private sizing = false;
  private placeSliding = false;
  private hueSliding = false;
  /** what the slingshot's arrow was last drawn as */
  private aimKey = '';
  private logKey: string | null = null;
  private leftOutKey = '';
  private thumbs: ThumbSheet | null = null;
  private toastTimer = 0;
  private coarse: boolean;
  /** a device that is held and touched (src/core/device.ts), as the interface was laid out for */
  get touchFirst(): boolean { return this.coarse; }
  /** the card's picture is to be drawn again (another selection, or the photographs have arrived) */
  private pictureStale = true;
  /** what the card's picture was last drawn from (a made world's colour changes while it is put in place) */
  private pictureKey = '';
  /** the key of what Create chose: its card opens at Add when it comes (`openAdd`) */
  private wantAdd: string | null = null;
    /** what the picture of the world being made shows now (its look's key) */
  private portraitKey = '';
  private factKeys = '';
  private factValues: HTMLElement[] = [];
  private workedKeys = '';
  private workedValues: [HTMLElement, HTMLElement][] = [];

  private readonly slot: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly slider: HTMLInputElement;
  private readonly sizeSlider: HTMLInputElement;
  private readonly placeSlider: HTMLInputElement;
  private readonly hueSlider: HTMLInputElement;
  private readonly nameField: HTMLInputElement;
  /** More's Save this scene: the name it is to be saved under, typed (prefilled with the one it would be given) */
  private readonly saveForm: HTMLElement;
  private readonly saveField: HTMLInputElement;
  private readonly massField: HTMLInputElement;
  private readonly sizeField: HTMLInputElement;
  private massing = false;
  private sizing2 = false;
  private sizeOpen = false;
  /** the Name field has the focus: what is typed in it is not written over */
  private naming = false;
  private readonly cats: HTMLElement;
  private readonly list: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly fabs: HTMLElement;
  private readonly coach: HTMLElement;
  private readonly $: (sel: string) => HTMLElement;

  constructor(private el: HTMLElement, private host: HudHost) {
    el.innerHTML = TEMPLATE;
    // (the elements looked up here are never replaced: each is found once)
    const found = new Map<string, HTMLElement>();
    this.$ = (sel) => found.get(sel) ?? found.set(sel, el.querySelector<HTMLElement>(sel)!).get(sel)!;
    this.slot = this.$('.hud-slot');
    this.input = el.querySelector<HTMLInputElement>('.searchbox input')!;
    this.slider = el.querySelector<HTMLInputElement>('.card [data-panel="mass"] .mass-slider')!;
    this.sizeSlider = el.querySelector<HTMLInputElement>('.card [data-panel="size"] .size-slider')!;
    this.placeSlider = el.querySelector<HTMLInputElement>('.card .placing .slider')!;
    this.hueSlider = el.querySelector<HTMLInputElement>('.card .placing .hue-slider')!;
    this.nameField = el.querySelector<HTMLInputElement>('.card .placing .name-field')!;
    this.saveForm = el.querySelector<HTMLElement>('.more .save-form')!;
    this.saveField = el.querySelector<HTMLInputElement>('.more .save-name')!;
    this.massField = el.querySelector<HTMLInputElement>('.card .placing .mass-field')!;
    this.sizeField = el.querySelector<HTMLInputElement>('.card .placing .size-field')!;
    this.cats = this.$('.cats');
    this.list = this.$('.explore .list');
    this.toastEl = this.$('.hud-toast');
    this.fabs = this.$('.hud-fabs');
    this.coach = this.$('.hud-coach');
    // (the frame rate and the stars loaded, at the foot of More: for developers, with ?stats in the address; players are not shown it, 1 Dec 2026)
    if (new URLSearchParams(location.search).has('stats')) this.$('.status').hidden = false;
    // Use offline: its own panel, mounted here and nowhere else in the Hud's logic.
    new OfflinePanel(this.$('.more .list'));
    // a phone or a tablet: touch wording from the start (a finger on the view says so too, see update)
    this.coarse = touchFirst();
    el.classList.toggle('touch', this.coarse);
    el.addEventListener('click', (e) => this.click(e));
    this.input.addEventListener('input', () => this.renderList());
    this.input.addEventListener('focus', () => this.setTyping(true));
    this.input.addEventListener('blur', () => { if (!this.input.value.trim()) this.setTyping(false); });
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.closeSheet();
      if (e.key === 'Enter') {
        const first = this.list.querySelector<HTMLElement>('[data-id]');
        if (first) this.pick(first.dataset.id!);
      }
      e.stopPropagation(); // typing a name is not flying
    });
    // the mass slider reports where it is put, as it is moved, and when a finger comes down on it and lifts (one change, to undo and to watch)
    this.slider.addEventListener('input', () => this.host.setMass(Number(this.slider.value)));
    this.slider.addEventListener('pointerdown', () => { this.sliding = true; this.host.massHeld(true); });
    for (const done of ['pointerup', 'pointercancel', 'change', 'blur']) this.slider.addEventListener(done, () => { this.sliding = false; });
    // (not on 'change': a key press changes it too, and a run of them is one change, which the app ends after a pause)
    for (const done of ['pointerup', 'pointercancel', 'blur']) this.slider.addEventListener(done, () => this.host.massHeld(false));
    // (the keys that move a slider are its own; every other key is still a shortcut while it has the focus)
    this.slider.addEventListener('keydown', (e) => { if (SLIDER_KEYS.has(e.key)) e.stopPropagation(); });
    // the size slider, the same way
    this.sizeSlider.addEventListener('input', () => this.host.setSize(Number(this.sizeSlider.value)));
    this.sizeSlider.addEventListener('pointerdown', () => { this.sizing = true; this.host.sizeHeld(true); });
    for (const done of ['pointerup', 'pointercancel', 'change', 'blur']) this.sizeSlider.addEventListener(done, () => { this.sizing = false; });
    for (const done of ['pointerup', 'pointercancel', 'blur']) this.sizeSlider.addEventListener(done, () => this.host.sizeHeld(false));
    this.sizeSlider.addEventListener('keydown', (e) => { if (SLIDER_KEYS.has(e.key)) e.stopPropagation(); });
    // the mass of a world being put in place: part of its making, until Done
    this.placeSlider.addEventListener('input', () => this.host.setMadeMass(Number(this.placeSlider.value)));
    this.placeSlider.addEventListener('pointerdown', () => { this.placeSliding = true; });
    for (const done of ['pointerup', 'pointercancel', 'change', 'blur']) this.placeSlider.addEventListener(done, () => { this.placeSliding = false; });
    this.placeSlider.addEventListener('keydown', (e) => { if (SLIDER_KEYS.has(e.key)) e.stopPropagation(); });
    // (its steps are a byte's: a link keeps the colour exactly)
    this.hueSlider.addEventListener('input', () => this.host.setMadeHue(Number(this.hueSlider.value) / 256));
    this.hueSlider.addEventListener('pointerdown', () => { this.hueSliding = true; });
    for (const done of ['pointerup', 'pointercancel', 'change', 'blur']) this.hueSlider.addEventListener(done, () => { this.hueSliding = false; });
    this.hueSlider.addEventListener('keydown', (e) => { if (SLIDER_KEYS.has(e.key)) e.stopPropagation(); });
    // the name a scene is saved under: every key typed is the field's own; Enter saves, Escape puts it away. While it is
    // typed in, More moves to the top of what the keyboard leaves visible, as the search does
    this.saveField.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); this.submitSave(); }
      else if (e.key === 'Escape') this.closeSaveForm();
    });
    // (it stays there until the form is put away, not only while the field has the keyboard: a tap on Save takes the keyboard
    // away first, and More moving back down under the finger then would have the tap land on something else)
    this.saveField.addEventListener('focus', () => { this.$('.more').classList.add('typing'); setTimeout(() => this.saveField.scrollIntoView({ block: 'nearest' }), 350); });
    // the name of a world being put in place: taken when the field is left or Enter is pressed (not at every key), and the
    // field is let go of; every key typed in it is its own (no shortcut sees it)
    this.nameField.addEventListener('focus', () => { this.naming = true; });
    this.nameField.addEventListener('input', () => this.sayName(''));
    this.nameField.addEventListener('blur', () => { this.naming = false; this.takeName(); });
    this.nameField.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); this.nameField.blur(); }
      else if (e.key === 'Escape') { this.nameField.value = this.nameWas; this.nameField.blur(); }
    });
    // its mass, typed: taken when the field is left or Enter is pressed; every key typed in it is its own
    this.massField.addEventListener('focus', () => { this.massing = true; });
    this.massField.addEventListener('input', () => this.sayMass(''));
    this.massField.addEventListener('blur', () => { this.massing = false; this.takeMass(); });
    this.massField.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); this.massField.blur(); }
      else if (e.key === 'Escape') { this.massField.value = this.massWas; this.sayMass(''); this.massField.blur(); }
    });
    // its type, and its size set by hand
    const typeSelect = el.querySelector<HTMLSelectElement>('.card .type-select')!;
    typeSelect.addEventListener('change', () => this.host.setMadeType(typeSelect.value));
    typeSelect.addEventListener('keydown', (e) => e.stopPropagation());
    el.querySelector<HTMLElement>('.card .size-hand')!.addEventListener('click', () => {
      if (this.sizeOpen || this.sizeSet) { this.sizeOpen = false; this.sayLine('.size-says', ''); this.host.setMadeSize(null); } else { this.sizeOpen = true; this.sizeField.focus(); }
    });
    this.sizeField.addEventListener('focus', () => { this.sizing2 = true; });
    this.sizeField.addEventListener('input', () => this.sayLine('.size-says', ''));
    this.sizeField.addEventListener('blur', () => { this.sizing2 = false; this.takeSize(); });
    this.sizeField.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); this.sizeField.blur(); }
      else if (e.key === 'Escape') { this.sizeField.value = this.sizeWas; this.sayLine('.size-says', ''); this.sizeField.blur(); }
    });
    for (const s of el.querySelectorAll<HTMLElement>('.sheet')) this.swipeToClose(s);
    // full screen, where the browser offers it (an iPhone does not; there the app is added to the home screen)
    const full = this.$('[data-fullscreen]');
    full.hidden = !document.fullscreenEnabled;
    document.addEventListener('fullscreenchange', () => setText(full.querySelector('b')!, document.fullscreenElement ? 'Leave full screen' : 'Full screen'));
    this.trackKeyboard();
    this.showSlot();
  }

  /** what the Mass and Size fields were last given by the app (Escape puts it back; a field left as it was changes nothing) */
  private massWas = '';
  private sizeWas = '';
  private sizeSet = false;

  /** The Mass field was left: the app takes the number, or says why not (the field keeps what was typed, with the line under it) and the mass stays. */
  private takeMass(): void {
    const typed = this.massField.value.trim();
    if (typed === this.massWas) { this.sayMass(''); return; }
    const why = this.host.typeMadeMass(typed);
    this.sayMass(why ?? '');
    if (!why) this.massWas = '';
  }

  private sayMass(why: string): void { this.sayLine('.mass-says', why); }

  private sayLine(selector: string, why: string): void {
    const line = this.el.querySelector<HTMLElement>(`.card ${selector}`)!;
    setText(line, why);
    line.hidden = !why;
  }

  /** The Size field was left: the app takes the radius, or says why not. */
  private takeSize(): void {
    const typed = this.sizeField.value.trim();
    if (typed === this.sizeWas || !typed) { this.sayLine('.size-says', ''); return; }
    const why = this.host.setMadeSize(typed);
    this.sayLine('.size-says', why ?? '');
    if (!why) this.sizeWas = '';
  }

  /** the name the Name field was last given by the app (Escape puts it back) */
  private nameWas = '';

  /** The Name field was left: the app takes the name, or says why not (the field keeps what was typed, with the line under it) and the name stays. */
  private takeName(): void {
    const why = this.host.renameMade(this.nameField.value);
    this.sayName(why ?? '');
    if (!why) this.nameWas = this.nameField.value.trim();
  }

  private sayName(why: string): void {
    const line = this.el.querySelector<HTMLElement>('.card .name-says')!;
    setText(line, why);
    line.hidden = !why;
  }

  get root(): HTMLElement {
    return this.el;
  }

  /** the sheet that is open, if any */
  get open(): Sheet | null {
    return this.sheet;
  }

  /**
   * The parts of the interface that stand over the view (the chips, the tab bar, the open card or
   * sheet, the round buttons, the chip of a flight or of a watch, and whatever else is marked
   * `data-cover`, as the ship's instruments are): no name of the sky is to be drawn under them
   * (src/render/Labels.ts). Measured at most five times a second; none in photo mode.
   */
  covers(): readonly { l: number; t: number; r: number; b: number }[] {
    const now = performance.now();
    if (now - this.coversAt < 200) return this.coverBoxes;
    this.coversAt = now;
    if (this.el.classList.contains('ui-off')) return (this.coverBoxes = []);
    const sel = '.hud-top .chip, .hud-tabs, .hud-slot > .on, .hud-flight:not([hidden]), .hud-watch:not([hidden]), .live-mark:not([hidden]), .hud-fabs > *, [data-cover]';
    const root = this.el.getBoundingClientRect();
    this.coverBoxes = [...this.el.querySelectorAll<HTMLElement>(sel)].map((e) => e.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ l: r.left - root.left, t: r.top - root.top, r: r.right - root.left, b: r.bottom - root.top }));
    return this.coverBoxes;
  }
  private coversAt = -1e9;
  private coverBoxes: readonly { l: number; t: number; r: number; b: number }[] = [];

  /**
   * The part of the view the interface leaves clear: the widest clear rectangle among the parts of
   * the interface that cover the view (`covers`), room enough for a marker in it (null in photo mode,
   * or where nothing is). One that has been chosen is kept until a clearly better one appears, so a
   * chip growing a few pixels does not move anything. The edge pointer of the ship's target is
   * pinned in it (src/game/Game.ts).
   *
   * And, on a phone held on its side, where its middle is from the middle of the view (`x`, `y`: CSS
   * px, to the right and down): the camera holds what it is aimed at there (src/app/App.ts, `centre`),
   * as a map app pads its view by the card that stands over it (`shifts`: that is so). Upright the
   * middle is clear and the subject is lifted by `subjectLift`; with a mouse the view is as it was:
   * 0, 0.
   */
  clearPart(): { box: Box; x: number; y: number; shifts: boolean } | null {
    const boxes = this.covers();
    if (boxes === this.clearFor) return this.clearNow;
    this.clearFor = boxes;
    const root = this.el.getBoundingClientRect();
    const W = root.width, H = root.height;
    let found: Box | null = null;
    if (boxes.length > 0 && W > 0 && H > 0) {
      found = largestClear(W, H, boxes, CLEAR_PAD, CLEAR_MIN_W, CLEAR_MIN_H, CLEAR_WIDE);
      const was = this.clearBox;
      if (found && was && isClear(was, boxes, CLEAR_PAD) && worth(found, CLEAR_WIDE) < CLEAR_STAY * worth(was, CLEAR_WIDE)) found = was;
    }
    this.clearBox = found;
    const shifts = !!found && (this.coarse || !!this.state?.touch) && W > H && getComputedStyle(this.$('.hud-dock')).flexDirection !== 'column';
    // (not so far off the middle that the view is stretched out of shape at its other side)
    const x = found && shifts ? Math.max(-CLEAR_SHIFT * W, Math.min(CLEAR_SHIFT * W, (found.l + found.r) / 2 - W / 2)) : 0;
    const y = found && shifts ? Math.max(-CLEAR_SHIFT * H, Math.min(CLEAR_SHIFT * H, (found.t + found.b) / 2 - H / 2)) : 0;
    return (this.clearNow = found ? { box: found, x, y, shifts } : null);
  }
  private clearFor: readonly Box[] | null = null;
  private clearBox: Box | null = null;
  private clearNow: { box: Box; x: number; y: number; shifts: boolean } | null = null;

  /** where the ship's full read-out goes on a touch screen (src/game/FlightHud.ts fills it) */
  get flightBody(): HTMLElement {
    return this.$('.flight-body');
  }

  // ------------------------------------------------------------------ sheets
  /** Open the search field, ready to type. */
  openSearch(): void {
    this.openSheet('explore');
    this.input.value = '';
    this.renderList();
    this.input.focus();
  }

  /** Open the places to go, at a section. */
  openExplore(category?: Category): void {
    if (category) this.category = category;
    this.input.value = '';
    this.setTyping(false);
    this.openSheet('explore');
    this.renderList();
  }

  openSheet(sheet: Sheet): void {
    if (this.sheet === sheet) return;
    if (this.sheet === 'explore') this.leaveSearch();
    this.sheet = sheet;
    this.showSlot();
  }

  closeSheet(): void {
    if (!this.sheet) return;
    if (this.sheet === 'explore') this.leaveSearch();
    if (this.sheet === 'more' && !this.saveForm.hidden) this.closeSaveForm();
    this.sheet = null;
    this.showSlot();
  }

  /** H: the help, in the More sheet. */
  toggleHelp(): void {
    if (this.sheet === 'more') { this.closeSheet(); return; }
    this.openSheet('more');
    this.$('.more .help-title').scrollIntoView({ block: 'start' });
  }

  /**
   * The selection is about to change without the explorer having chosen anything (what was
   * selected has become part of another body, which is selected in its place): whatever sheet is
   * open stays open. A button under a finger must not vanish because two moons collided.
   */
  selectionMoved(): void {
    this.moved = true;
  }

  /** A catalogue finished loading: what was typed may now find more. */
  refreshSearch(): void {
    if (this.sheet === 'explore') this.renderList();
  }

  /** Hide every control (the title screen, photo mode); messages still show. */
  setHidden(hidden: boolean): void {
    this.el.classList.toggle('ui-off', hidden);
  }

  /**
   * How far above the middle of the view (px) a subject sits best. Upright, the chips take the top
   * and the tab bar with the card above it take the foot of the screen: the middle of what is left.
   * In the wide layout the panels stand at the side and the middle is the middle: 0.
   */
  subjectLift(): number {
    if (getComputedStyle(this.$('.hud-dock')).flexDirection !== 'column') return 0;
    const top = this.$('.hud-top').getBoundingClientRect().bottom;
    const bottom = this.$('.hud-tabs').getBoundingClientRect().top - CARD_ROOM;
    return Math.max(0, window.innerHeight / 2 - (top + bottom) / 2);
  }

  /**
   * Room for watching what a change does: where the card with a power's panel or the details open
   * would leave less than FOLD_BELOW of an upright view's height clear, or does not fit beside a
   * wide view with the chip above it (a phone on its side), the panel folds away (the card keeps
   * its buttons; one tap opens it again). Moving a world keeps its panel: the finger is still at
   * work on it. Beside a wide view, where the card would still not fit, the line of its temperature
   * folds too, until another world is chosen (its working is in the details).
   */
  makeRoom(): void {
    const card = this.$('.card'), wide = getComputedStyle(this.$('.hud-dock')).flexDirection !== 'column';
    const scrolls = () => card.scrollHeight > card.clientHeight + 1;
    if (this.power !== null || this.info) {
      // (the clear part as it is, however little: an open panel that leaves almost none is the most cramped of all)
      const free = this.freeBox(), cramped = !wide ? free.bottom - free.top < FOLD_BELOW * window.innerHeight : scrolls();
      if (!cramped) return;
      this.power = null;
      this.info = false;
      this.science = false;
      this.details = false;
      if (this.state) this.renderCard(this.state);
    }
    if (wide && !this.warmthFolded && scrolls()) {
      this.warmthFolded = true;
      if (this.state) this.renderCard(this.state);
    }
  }

  /**
   * The part of the view the interface leaves clear as it stands now (CSS px from the view's
   * top-left corner), for a frame to fit in: below the chips and the mark of live physics, and
   * above the panel and the tab bar (beside them, where they stand at the left of a wide view),
   * with a margin. The whole view if what is left is too small to frame anything in.
   */
  freeArea(): { left: number; top: number; right: number; bottom: number } {
    const free = this.freeBox(), W = window.innerWidth, H = window.innerHeight;
    return free.right - free.left > 120 && free.bottom - free.top > 120 ? free : { left: 0, top: 0, right: W, bottom: H };
  }

  /**
   * The clear part of the view as it will be while a world is made (freeArea, the card laid out for making one: on a phone held
   * upright it keeps to the lower part of the view, styles.css .card.making), for where to put what is about to be made, before
   * it is made. The card is laid out so for the measure and put back as it was at once; nothing is drawn in between. (Another
   * sheet open beside it is left as it is: the part measured is then no larger than it will be.)
   */
  makingArea(): { left: number; top: number; right: number; bottom: number } {
    const card = this.$('.sheet.card'), add = card.querySelector<HTMLElement>('[data-panel="add"]')!, move = card.querySelector<HTMLElement>('[data-panel="move"]')!;
    const place = move.querySelector<HTMLElement>('.placing')!, classes = card.className, hidden = [add.hidden, move.hidden, place.hidden];
    // (a card not on the screen yet is measured without its coming in: its animation would move it while it plays)
    const shown = card.classList.contains('on');
    if (!shown) card.style.animation = 'none';
    card.classList.add('on', 'open', 'making');
    add.hidden = true;
    move.hidden = false;
    place.hidden = false;
    const area = this.freeArea();
    card.className = classes;
    [add.hidden, move.hidden, place.hidden] = hidden;
    if (!shown) card.style.animation = '';
    return area;
  }

  /** The part of the view the interface leaves clear as it stands now, however little it is (freeArea, but never the whole view instead). */
  private freeBox(): { left: number; top: number; right: number; bottom: number } {
    const W = window.innerWidth, H = window.innerHeight, MARGIN = 8;
    const box = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? r : null; };
    let top = 0, left = 0, bottom = H;
    for (const el of [this.$('.hud-top'), this.$('.live-mark')]) {
      const r = (el as HTMLElement).hidden ? null : box(el);
      if (r && r.top < H / 2) top = Math.max(top, r.bottom);
    }
    const row = getComputedStyle(this.$('.hud-dock')).flexDirection !== 'column';
    for (const el of [...this.slot.children, this.$('.hud-tabs')]) {
      const r = box(el);
      if (!r) continue;
      if (row) left = Math.max(left, r.right);
      else bottom = Math.min(bottom, r.top);
    }
    return { left: left + MARGIN, top: top + MARGIN, right: W - MARGIN, bottom: bottom - MARGIN };
  }

  /**
   * Where the world being moved is on the screen (px), or null when none is: a ring is drawn round
   * it, for the finger to find it by.
   */
  setHandle(at: { x: number; y: number } | null): void {
    const ring = this.$('.move-handle');
    if (!at && ring.hidden) return;
    ring.hidden = !at;
    if (at) ring.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
  }

  /**
   * The slingshot's arrow (null: none is being pulled): from the edge of the world being thrown,
   * the way it will go, as long as the throw is fast; behind it, faint, the rest of the way to the
   * marks of a circle and of escape, the one the throw is exactly lit.
   */
  setAim(aim: AimView | null): void {
    const svg = this.$('.aim');
    const draw = !!aim && aim.length > 0;
    // (it stops at the edge of the part of the view the interface leaves clear: it never runs on under the card or the chips)
    const free = draw ? this.freeArea() : null;
    const key = draw ? [aim.x, aim.y, aim.edge, aim.ux, aim.uy, aim.length, free!.left, free!.top, free!.right, free!.bottom].map((v) => v.toFixed(1)).join() + aim.snapped : '';
    if (key === this.aimKey) return;
    this.aimKey = key;
    svg.toggleAttribute('hidden', !draw);
    if (!draw) return;
    svg.style.clipPath = `inset(${free!.top.toFixed(1)}px ${(window.innerWidth - free!.right).toFixed(1)}px ${(window.innerHeight - free!.bottom).toFixed(1)}px ${free!.left.toFixed(1)}px)`;
    // (where each part goes is worked out once, for the drawing and for the names kept off it: src/ui/aimShape.ts)
    const shape = aimShape(aim, window.innerWidth), f = (v: number) => v.toFixed(1);
    const line = (el: Element, [a, b]: [number, number][]) => { el.setAttribute('x1', f(a[0])); el.setAttribute('y1', f(a[1])); el.setAttribute('x2', f(b[0])); el.setAttribute('y2', f(b[1])); };
    line(svg.querySelector('.aim-guide')!, shape.guide);
    line(svg.querySelector('.aim-shaft')!, shape.shaft);
    const [tip, c1, c2] = shape.head;
    svg.querySelector('.aim-head')!.setAttribute('d', `M${f(tip[0])},${f(tip[1])} L${f(c1[0])},${f(c1[1])} L${f(c2[0])},${f(c2[1])} Z`);
    for (const g of svg.querySelectorAll<SVGGElement>('.aim-mark')) {
      const mark = shape.marks.find((m) => m.which === g.dataset.mark)!;
      line(g.querySelector('line')!, mark.line);
      const text = g.querySelector('text')!;
      text.setAttribute('x', f(mark.word[0]));
      text.setAttribute('y', f(mark.word[1]));
      g.classList.toggle('on', aim.snapped === mark.which);
    }
  }

  /** A control from elsewhere that belongs with the round buttons (the headset's "Enter VR"). */
  addFab(button: HTMLElement): void {
    this.fabs.appendChild(button);
  }

  setThumbs(sheet: ThumbSheet): void {
    this.thumbs = sheet;
    // (absolute: a relative address in a custom property is taken from the stylesheet that uses it)
    this.el.style.setProperty('--thumbs', `url("${new URL(sheet.url, document.baseURI).href}")`);
    this.el.style.setProperty('--thumbs-size', `${sheet.cols * 100}% ${sheet.rows * 100}%`);
    this.pictureStale = true;
    if (this.sheet === 'explore') this.renderList();
  }

  toast(msg: string, seconds = 2.2): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), seconds * 1000);
  }

  /**
   * After the title screen, the first time: how to play, in three steps (tap or click something, Go there, Create) and a line
   * of how to move, in the words of fingers or of a mouse. After that, at a desk, a line of keys.
   */
  welcome(touch = this.coarse): void {
    if (!stored('coached')) { this.coach.hidden = false; return; }
    if (!touch) this.toast('H: help · T: tour · Enter: search', 4);
  }

  // ------------------------------------------------------------------ state
  update(s: HudState): void {
    this.state = s;
    this.fitTabs();
    const el = this.el;
    el.classList.toggle('touch', this.coarse || s.touch);
    el.dataset.mode = s.mode;
    el.toggleAttribute('data-free', !!s.free);
    // (the chip at the top-left is the camera's toggle: Stay on it, or Move freely)
    const chip = this.$('.chip.place'), staying = s.stay !== false;
    chip.classList.toggle('free', !staying);
    chip.setAttribute('aria-pressed', String(staying));
    chip.setAttribute('aria-label', staying ? `Staying on ${s.place}. Tap to move freely` : 'Moving freely. Tap to stay on something');
    setText(this.$('.place b'), s.place);
    // (a long name gets a smaller letter before it gets cut: "Apollo 11 landing site" whole on a phone)
    this.$('.place b').dataset.long = s.place.length > 26 ? '2' : s.place.length > 17 ? '1' : '';
    setText(this.$('.place small'), s.placeDetail);
    const [day, clock] = splitDate(s.date);
    const ship = s.ship ?? null;
    // (one line: at real time only the date; otherwise the date and how fast time runs, in words, or "fast" where the line would not fit)
    const era = s.era ?? null;
    setText(this.$('.clock b'), era ? era.when : shortDay(day));
    setText(this.$('.clock small'), era ? (s.paused ? 'paused' : era.line) : ship ? (s.paused ? 'paused' : ship.chip) : clockLine(shortDay(day), s.rate, s.paused));
    this.$('.clock small').hidden = !!era && !s.paused && !era.line;
    this.$('.clock').classList.toggle('paused', s.paused);
    setText(this.$('.time-date'), era ? era.when : longDay(day));
    setText(this.$('.time-clock'), era ? era.whose ?? "The galaxies' own clock" : `${clock} UTC`);
    setText(this.$('.time-rate'), s.paused ? 'Paused' : ship ? ship.chip : s.live?.slow ? `${s.speed ?? s.rate} asked, ${s.live.slow}` : (s.speed ?? s.rate));
    this.renderShipTime(ship);
    this.$('.time').classList.toggle('paused', s.paused);
    this.$('.transport [data-act="reverse"]').setAttribute('aria-pressed', String(s.reversed));
    const flight = this.$('.hud-flight');
    flight.hidden = !s.flying;
    if (s.flying) setText(flight.firstElementChild as HTMLElement, `Flying to ${s.flying}`);
    for (const [name, on] of [['labels', s.labels], ['orbits', s.orbits], ['minor', s.minor], ['real-size', s.realSize], ['show-me', s.showMe], ['ship', s.mode === 'ship'], ['pilot-controls', s.pilotControls]] as const) {
      this.$(`.switch[data-act="${name}"]`).setAttribute('aria-checked', String(on));
    }
    setText(this.$('.ship-row b'), s.selection && !s.selection.here ? 'Fly my ship there' : 'Fly my ship');
    const today = this.$('.time-today');
    today.hidden = !s.today;
    if (s.today) setText(today.querySelector('span')!, s.today);
    this.renderMissions(s.missions ?? null);
    this.$('.walk-fab').hidden = !s.canWalk;
    setText(this.$('.status'), s.status);
    this.renderLive(s);
    this.renderWatch(s);
    this.renderCard(s);
    this.showSlot();
  }

  /** Save this scene: its name, to type over or keep (the one it would be given, chosen), Save and Cancel. */
  private openSaveForm(): void {
    this.saveField.value = this.host.saveName();
    this.saveForm.hidden = false;
    this.saveField.focus();
    this.saveField.select();
  }

  private closeSaveForm(): void {
    this.saveForm.hidden = true;
    this.saveField.blur();
    this.$('.more').classList.remove('typing');
  }

  /** Saved under the name typed: one line, spaces at either end and runs of them made one, at most 60 characters. */
  private submitSave(): void {
    const name = this.saveField.value.replace(/\s+/g, ' ').trim().slice(0, 60);
    this.closeSaveForm();
    this.host.saveScene(name);
  }

  /**
   * The scenes saved on this device, newest first, under Save this scene in More: each opens with a
   * tap; its delete button asks once more ("Delete?") before it forgets it. Names and dates are
   * put in as text, never as markup (a save's name came from a scene, which may have come from a link).
   */
  setSaves(list: readonly { id: string; name: string; detail: string }[]): void {
    const box = this.$('.more .saves');
    box.replaceChildren(...list.map((s) => {
      const row = document.createElement('div');
      row.className = 'save-row';
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'row';
      open.dataset.saveOpen = s.id;
      const text = document.createElement('span');
      text.className = 'row-text';
      const b = document.createElement('b'), small = document.createElement('small');
      b.textContent = s.name;
      small.textContent = s.detail;
      text.append(b, small);
      open.append(text);
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'icon-btn save-delete';
      del.dataset.saveDelete = s.id;
      del.setAttribute('aria-label', `Delete ${s.name}`);
      del.innerHTML = ICON.close;
      row.append(open, del);
      return row;
    }));
  }

  /**
   * A notice over the panels that stays until it is closed or another takes its place (night at a
   * place, and the way on to its sunrise): its words, and the action its button asks for (null: none).
   */
  notice(text: string, action: HudAction | null = null, label = ''): void {
    const el = this.$('.hud-notice');
    setText(el.querySelector('span')!, text);
    const b = el.querySelector<HTMLElement>('.notice-act')!;
    b.hidden = !action;
    if (action) { b.dataset.act = action; setText(b, label); }
    el.hidden = false;
  }

  clearNotice(): void {
    this.$('.hud-notice').hidden = true;
  }

  /**
   * Two worlds have met (live physics): who hit whom and how fast, the energy and what it compares
   * with, and, smaller, the prediction and what is not simulated (Powers.impactWords). Above the
   * card until it is closed, another hit takes its place, or the change is undone (null). It takes
   * room: an open panel of the card folds away where there is not room for both, and where there
   * is still not (a phone on its side, a watch's chip up too) it shows its first line, with More.
   */
  impact(w: { head: string; energy: string; holds: string; foretold: string; simulated: string } | null): void {
    const el = this.$('.hud-impact');
    el.hidden = !w;
    el.classList.remove('brief');
    if (!w) return;
    setText(el.querySelector('b')!, w.head);
    setText(el.querySelector('span')!, `${w.energy} ${w.holds}`);
    setText(el.querySelector('small')!, `${w.foretold} ${w.simulated}`);
    this.makeRoom();
    const card = this.$('.card');
    if (card.offsetParent && (card.scrollHeight > card.clientHeight + 1 || card.getBoundingClientRect().bottom > window.innerHeight)) el.classList.add('brief');
  }

  /** The missions in the More sheet: how many are done, and the list (rebuilt only when it changes). */
  private renderMissions(m: HudState['missions']): void {
    const box = this.$('.more .missions');
    box.hidden = !m;
    if (!m) return;
    setText(box.querySelector('summary small')!, `${m.done} of ${m.total} done · goals to fly to`);
    const key = m.items.map((i) => `${i.done ? 1 : 0}${i.title}`).join('\n');
    if (key === this.missionsKey) return;
    this.missionsKey = key;
    box.querySelector('ul')!.innerHTML = m.items.map((i) => `<li class="${i.done ? 'done' : ''}"><b>${i.done ? '✓ ' : ''}${escapeHtml(i.title)}</b><small>${escapeHtml(i.detail)}</small></li>`).join('');
  }
  private missionsKey = '';
  /** Watching what a change does: the chip above the panel, with Stop while it runs, and Replay once it is over. */
  private renderWatch(s: HudState): void {
    const chip = this.$('.hud-watch'), w = s.watch;
    chip.hidden = !w;
    if (!w) return;
    chip.classList.toggle('ended', w.ended);
    chip.classList.toggle('offer', !!w.offer);
    // (a link's galaxies gone through again: how far, and Skip)
    chip.classList.toggle('skip', !!w.skip);
    setText(this.$('.watch-text'), w.text);
    // (offered: the button says what it shows, "Watch what it does", or a galaxy's "Watch its future")
    setText(this.$('.watch-start span'), w.offer ? w.text : 'Watch what it does');
    this.$('.watch-replay').hidden = !w.ended || !w.replay;
  }

  /** In the ship, the Time sheet says how fast each clock runs, and why the warp is not what was asked. */
  private renderShipTime(ship: HudState['ship']): void {
    const box = this.$('.ship-time');
    box.hidden = !ship;
    if (!ship) return;
    const list = box.querySelector('dl')!;
    if (list.children.length !== ship.rows.length) list.innerHTML = ship.rows.map(() => '<div><dt></dt><dd></dd></div>').join('');
    ship.rows.forEach(([k, v], i) => { setText(list.children[i].firstElementChild!, k); setText(list.children[i].lastElementChild!, v); });
    const why = box.querySelector('p')!;
    why.hidden = !ship.why;
    setText(why, ship.why);
  }

  /**
   * Live physics: a small pill at the top ("Live", and since when), which opens its own sheet: when it began, Undo, the way
   * back, what has happened and what is left out. Just after the real Solar System has come back, the pill says so for a
   * moment, and is Undo: the changed world can be had back.
   */
  private renderLive(s: HudState): void {
    const live = s.live, after = !live && (s.realAgain || s.holeUndo);
    this.el.toggleAttribute('data-live', !!live || after);
    const mark = this.$('.live-mark'), what = this.$('.live-what');
    mark.hidden = !live && !after;
    mark.classList.toggle('after', after);
    // (the pill is no wider than the chip of the place beside it: measured only while the pill is shown, a layout read)
    if (!mark.hidden) {
      const place = this.$('.chip.place').getBoundingClientRect().width;
      if (place > 0 && place !== this.pillMax) { this.pillMax = place; mark.style.setProperty('--pill-max', `${place.toFixed(1)}px`); }
    }
    // (after: the pill is the Undo button itself)
    what.toggleAttribute('data-live', !after);
    if (after) what.dataset.act = 'undo'; else delete what.dataset.act;
    this.$('.live-undo').hidden = !s.undo;
    this.$('.live-back').hidden = !live;
    const sheet = this.$('.live-sheet');
    sheet.hidden = !live;
    if (!live && this.sheet === 'live') this.closeSheet();
    if (after) {
      setText(this.$('.live-what b'), 'Undo');
      setText(this.$('.live-what small'), s.realAgain ? 'real again' : 'mass changed');
      this.$('.live-what small').hidden = false;
      what.setAttribute('aria-label', s.realAgain ? `Undo: ${s.realWhat}, and the change is taken back` : "Undo: the change of a black hole's mass is taken back");
    }
    if (!live) return;
    what.setAttribute('aria-label', 'Live physics: what is simulated, and what has happened');
    setText(this.$('.live-what b'), 'Live');
    setText(this.$('.live-what small'), live.mark);
    this.$('.live-what small').hidden = !live.mark;
    // (shorter, 1 Dec 2026: "make it simple"; it was "everything here moves under its own gravity: each world pulls on every other, and
    // nothing is on its catalogued path any more")
    const what2 = live.where ? `${live.where} and its planets pull on each other: none follows its recorded orbit any more. Everything else stays real.` : 'every world here pulls on every other: none follows its recorded path any more.';
    setText(this.$('.live-about'), live.about ?? `Since ${live.since} ${what2}${live.rails ? ` Carried on rails while time runs this fast: ${live.rails}.` : ''}`);
    setText(this.$('.live-back small'), live.back ?? 'Puts the real Solar System back, as it was');
    const key = live.log.map((e) => `${e.day}\n${e.text}`).join('\n');
    if (key !== this.logKey) {
      this.logKey = key;
      this.$('.live-log').innerHTML = live.log.length
        ? live.log.map((e) => `<p><small>${escapeHtml(e.day)}</small>${escapeHtml(e.text)}</p>`).join('')
        : `<p class="quiet">${escapeHtml(live.quiet ?? 'Nothing has collided, been thrown out or been captured yet.')}</p>`;
    }
    const left = live.leftOut.join('\n');
    if (left !== this.leftOutKey) {
      this.leftOutKey = left;
      this.$('.live-left ul').innerHTML = live.leftOut.map((t) => `<li>${escapeHtml(t)}</li>`).join('');
    }
  }
  /** the width the live pill was last given as its most (the place chip's) */
  private pillMax = 0;

  private renderCard(s: HudState): void {
    const sel = s.selection;
    if (!sel) { this.selectionKey = null; return; }
    const card = this.$('.card');
    if (sel.key !== this.selectionKey) {
      // something new was chosen: its card takes the panel
      this.selectionKey = sel.key;
      this.details = false;
      this.info = false;
      this.science = false;
      this.warmthFolded = false;
      this.power = null;
      this.powerReason = null;
      this.pictureStale = true;
      if (!this.moved) this.closeSheet();
      this.moved = false;
    }
    // (Create: its card opens at Add, once the card is of what it was asked for)
    if (this.wantAdd && sel.key === this.wantAdd) {
      this.wantAdd = null;
      this.endMove();
      this.details = false;
      this.info = false;
      // (and where nothing can be added now, it says why)
      if (sel.powers.add.works) { this.power = 'add'; this.powerReason = null; } else { this.power = null; this.powerReason = 'add'; }
    }
    // (every time: a catalogue star's name or number arrives after it is chosen)
    setText(card.querySelector('h2')!, sel.name);
    const pictureKey = JSON.stringify(sel.picture ?? null);
    if (this.pictureStale || pictureKey !== this.pictureKey) {
      this.pictureStale = false;
      this.pictureKey = pictureKey;
      card.querySelector('.thumb')!.outerHTML = this.thumb(sel.picture);
    }
    setText(card.querySelector('.card-title p')!, sel.detail);
    const warmth = card.querySelector<HTMLElement>('.card-warmth')!;
    setText(warmth, sel.warmth);
    warmth.classList.toggle('live', !!s.live);
    warmth.hidden = this.warmthFolded;
    setText(card.querySelector('[data-act="go"] span')!, sel.here ? (sel.land ?? 'Recentre') : 'Go there');
    card.querySelector<HTMLElement>('[data-act="go"]')!.hidden = !!sel.nowhere;
    // every power is present: one that cannot work is dimmed, and a tap explains why
    const powers = card.querySelector<HTMLElement>('.card-powers')!;
    powers.hidden = false;
    const massButton = powers.querySelector<HTMLElement>('[data-power="mass"]')!;
    const sizeButton = powers.querySelector<HTMLElement>('[data-power="size"]')!;
    const addButton = powers.querySelector<HTMLElement>('[data-power="add"]')!;
    const moveButton = powers.querySelector<HTMLElement>('[data-act="move"]')!;
    const removeButton = powers.querySelector<HTMLElement>('[data-act="remove"]')!;
    const buttons: [PowerName, HTMLElement][] = [['mass', massButton], ['size', sizeButton], ['move', moveButton], ['add', addButton], ['remove', removeButton]];
    for (const [name, button] of buttons) {
      button.hidden = false;
      button.setAttribute('aria-disabled', String(!sel.powers[name].works));
    }
    if (this.powerReason && sel.powers[this.powerReason].works) this.powerReason = null;
    const reasonStatus = this.powerReason ? sel.powers[this.powerReason] : null;
    const reason = card.querySelector<HTMLElement>('.power-reason')!;
    reason.hidden = !reasonStatus || reasonStatus.works;
    setText(reason, reasonStatus && !reasonStatus.works ? reasonStatus.reason : '');
    const moving = sel.move?.on ?? false;
    moveButton.setAttribute('aria-expanded', String(moving));
    // (one panel at a time: moving it takes the place of its mass, of what can be added and of its details)
    if (moving || (this.power === 'mass' && !sel.powers.mass.works) || (this.power === 'size' && !sel.powers.size.works) || (this.power === 'add' && !sel.powers.add.works)) this.power = null;
    if (moving) { this.details = false; this.info = false; }
    massButton.setAttribute('aria-expanded', String(this.power === 'mass'));
    sizeButton.setAttribute('aria-expanded', String(this.power === 'size'));
    addButton.setAttribute('aria-expanded', String(this.power === 'add'));
    const addPanel = card.querySelector<HTMLElement>('[data-panel="add"]')!;
    addPanel.hidden = this.power !== 'add';
    if (this.power === 'add') {
      for (const kind of ['moon', 'planet', 'star', 'hole', 'spiral', 'elliptical', 'dwarf'] as const) addPanel.querySelector<HTMLElement>(`[data-act="add-${kind}"]`)!.hidden = !sel.add.includes(kind);
      const galaxies = sel.add.includes('spiral');
      addPanel.querySelector<HTMLElement>('[data-hint="worlds"]')!.hidden = galaxies;
      addPanel.querySelector<HTMLElement>('[data-hint="galaxies"]')!.hidden = !galaxies;
    }
    const movePanel = card.querySelector<HTMLElement>('[data-panel="move"]')!;
    movePanel.hidden = !moving;
    if (sel.move && moving) {
      const { how, placing } = sel.move;
      setText(movePanel.querySelector('.move-plane')!, sel.move.plane);
      setText(movePanel.querySelector('.power-now')!, sel.move.orbit);
      setText(movePanel.querySelector('.power-ahead')!, sel.move.ahead);
      // (a world just made, being put in place: its mass, Done, and how a finger puts it; otherwise the choice of what it does where it is left)
      movePanel.querySelector<HTMLElement>('.hint-move')!.hidden = placing || how === 'throw';
      movePanel.querySelector<HTMLElement>('.hint-throw')!.hidden = placing || how !== 'throw';
      movePanel.querySelector<HTMLElement>('.hint-place')!.hidden = !placing;
      movePanel.querySelector<HTMLElement>('.seg')!.hidden = placing;
      for (const h of ['keep', 'circle', 'throw'] as const) movePanel.querySelector(`[data-act="move-${h}"]`)!.setAttribute('aria-pressed', String(how === h));
      const place = movePanel.querySelector<HTMLElement>('.placing')!;
      place.hidden = !sel.place;
      // (a world just made opens the panel at its top, Done, how to put it and its mass first, wherever the panel was scrolled to
      // for the last one: its mass slider was out of sight, scrolled past)
      const placeKey = sel.place ? sel.key : null;
      if (placeKey !== this.placeKey) { this.placeKey = placeKey; if (placeKey) movePanel.scrollTop = 0; }
      if (!sel.place) { this.sayName(''); this.sayMass(''); this.sayLine('.size-says', ''); this.sizeOpen = false; }
      if (sel.place) {
        // (the name it has, unless the field is being typed in or the line under it is saying why the last was refused)
        if (!this.naming && !place.querySelector<HTMLElement>('.name-says')!.textContent && this.nameField.value !== sel.place.name) this.nameField.value = sel.place.name;
        if (!this.naming && !place.querySelector<HTMLElement>('.name-says')!.textContent) this.nameWas = sel.place.name;
        setText(place.querySelector('.power-read b')!, sel.place.mass);
        setText(place.querySelector('.power-read small')!, sel.place.what);
        // (its mass as a number, in the unit of what it is, unless it is being typed or the line under it says why the last was refused)
        if (!this.massing && !place.querySelector<HTMLElement>('.mass-says')!.textContent) { this.massField.value = sel.place.amount; this.massWas = sel.place.amount; }
        setText(place.querySelector('.mass-unit')!, sel.place.unit);
        place.querySelector<HTMLElement>('.type-row')!.hidden = sel.place.type === null;
        if (sel.place.type !== null) place.querySelector<HTMLSelectElement>('.type-select')!.value = sel.place.type;
        place.querySelector<HTMLElement>('.size-row')!.hidden = !sel.place.canSize;
        this.sizeSet = sel.place.sizeByHand !== null;
        const by = place.querySelector<HTMLElement>('.size-by')!, hand = place.querySelector<HTMLElement>('.size-hand')!;
        by.hidden = !(this.sizeOpen || this.sizeSet);
        setText(hand, this.sizeOpen || this.sizeSet ? 'Size from mass' : 'Set size');
        hand.setAttribute('aria-pressed', String(this.sizeOpen || this.sizeSet));
        if (!this.sizing2 && !place.querySelector<HTMLElement>('.size-says')!.textContent) { this.sizeField.value = sel.place.sizeByHand ?? sel.place.radius; this.sizeWas = this.sizeField.value; }
        place.querySelector<HTMLElement>('.new-look')!.hidden = !sel.place.newLook;
        const rings = place.querySelector<HTMLElement>('.made-rings')!;
        rings.hidden = sel.place.rings === null;
        rings.setAttribute('aria-pressed', String(!!sel.place.rings));
        setText(rings, sel.place.rings ? 'Remove rings' : 'Add rings');
        place.querySelector<HTMLElement>('.hue-row')!.hidden = sel.place.hue === null;
        if (sel.place.hue !== null && !this.hueSliding && Number(this.hueSlider.value) !== Math.round(sel.place.hue * 256)) this.hueSlider.value = String(Math.round(sel.place.hue * 256));
        if (!this.placeSliding && Math.abs(Number(this.placeSlider.value) - sel.place.slider) > 0.002) this.placeSlider.value = String(sel.place.slider);
        this.showPortrait(place.querySelector<HTMLCanvasElement>('.portrait')!, sel.place.portrait);
      }
    }
    // (while a world is made the card keeps to what making it needs: Look at and Share wait until Done)
    card.classList.toggle('making', !!sel.move && moving && !!sel.place);
    const panel = card.querySelector<HTMLElement>('[data-panel="mass"]')!;
    panel.hidden = this.power !== 'mass';
    if (sel.mass && this.power === 'mass') {
      setText(panel.querySelector('.power-read b')!, sel.mass.words);
      setText(panel.querySelector('.power-read small')!, sel.mass.times);
      setText(panel.querySelector('.mass-says')!, sel.mass.says);
      // (its reach: a thousand times either way, or a real black hole's tenth to ten times)
      const reach = sel.mass.decades ?? 3, ends = panel.querySelectorAll<HTMLElement>('.slider-ends > span:not(.mass-says)');
      if (this.slider.max !== String(reach)) {
        this.slider.max = String(reach);
        this.slider.min = String(-reach);
        this.slider.setAttribute('aria-label', reach === 3 ? 'Its mass, from a thousandth of its real mass to a thousand times it' : 'Its mass, from a tenth of its measured mass to ten times it');
        setText(ends[0], reach === 3 ? '÷ 1,000' : '÷ 10');
        setText(ends[1], reach === 3 ? '× 1,000' : '× 10');
      }
      if (!this.sliding && Math.abs(Number(this.slider.value) - sel.mass.slider) > 0.004) this.slider.value = String(sel.mass.slider);
      const theory = panel.querySelector<HTMLElement>('.theory')!;
      theory.hidden = !sel.mass.theory;
      setText(theory.querySelector('span')!, sel.mass.theory);
    }
    // its size: the radius, its slider, and whether it follows the mass
    const sizePanel = card.querySelector<HTMLElement>('[data-panel="size"]')!;
    sizePanel.hidden = this.power !== 'size';
    if (sel.size && this.power === 'size') {
      setText(sizePanel.querySelector('.power-read b')!, sel.size.words);
      setText(sizePanel.querySelector('.power-read small')!, sel.size.times);
      sizePanel.querySelector('.size-link')!.setAttribute('aria-pressed', String(sel.size.linked));
      if (!this.sizing && Math.abs(Number(this.sizeSlider.value) - sel.size.slider) > 0.002) this.sizeSlider.value = String(sel.size.slider);
    }
    const facts = card.querySelector<HTMLElement>('.facts')!;
    facts.hidden = !this.info;
    // (folded, the card is a bar: its name, a line, Go there. Opened: its powers, and Look at, Share and Info; the facts are under Info)
    const open = this.details || this.info || this.power !== null || this.powerReason !== null || moving;
    card.classList.toggle('open', open);
    card.querySelector('[data-details]')!.setAttribute('aria-expanded', String(open));
    card.querySelector('[data-info]')!.setAttribute('aria-expanded', String(this.info));
    if (!this.info) return;
    // the plain lines first; every fact as measured under More science
    const plainKey = sel.plain.map((r) => r.join('\t')).join('\n');
    if (plainKey !== this.plainKey) {
      this.plainKey = plainKey;
      facts.querySelector('.plain')!.innerHTML = sel.plain.map(([k, v]) => `<li><span>${escapeHtml(k)}</span><b>${escapeHtml(v)}</b></li>`).join('');
    }
    facts.querySelector<HTMLElement>('.science')!.hidden = !this.science;
    facts.querySelector('[data-science]')!.setAttribute('aria-expanded', String(this.science));
    setText(facts.querySelector('[data-science] span')!, this.science ? 'Less science' : 'More science');
    // another body's facts open at their top (a hidden list keeps where it was scrolled to)
    if (this.factsKey !== sel.key) { this.factsKey = sel.key; facts.scrollTop = 0; }
    // the facts: rebuilt when their headings change, otherwise only the values are refreshed
    const keys = sel.rows.map((r) => r[0]).join('\n');
    if (keys !== this.factKeys) {
      this.factKeys = keys;
      const list = facts.querySelector('dl')!;
      list.innerHTML = sel.rows.map(([k]) => `<div><dt>${escapeHtml(k)}</dt><dd></dd></div>`).join('');
      this.factValues = [...list.querySelectorAll<HTMLElement>('dd')];
    }
    sel.rows.forEach((r, i) => setText(this.factValues[i], r[1]));
    // what is worked out from them: a line each, which opens to show its working (and stays open while the numbers move)
    const worked = facts.querySelector<HTMLElement>('.worked')!;
    worked.hidden = sel.worked.length === 0;
    const labels = sel.worked.map((w) => w.label).join('\n');
    if (labels !== this.workedKeys) {
      this.workedKeys = labels;
      const rows = worked.querySelector('.worked-rows')!;
      rows.innerHTML = sel.worked.map((w) => `<details><summary><span>${escapeHtml(w.label)}</span><b></b>${ICON.chevron}</summary><code></code></details>`).join('');
      this.workedValues = [...rows.querySelectorAll<HTMLElement>('details')].map((d) => [d.querySelector('b')!, d.querySelector('code')!]);
    }
    sel.worked.forEach((w, i) => { setText(this.workedValues[i][0], w.text); setText(this.workedValues[i][1], w.math); });
  }

  /** One panel at a time: the open sheet, else the card of the selection. */
  private showSlot(): void {
    const show = this.sheet ?? (this.state?.selection ? 'card' : null);
    for (const s of this.slot.children) s.classList.toggle('on', (s as HTMLElement).dataset.sheet === show);
    this.el.dataset.sheet = show ?? 'none';
    const tab = this.sheet === 'explore' ? (this.typing ? 'search' : 'explore') : this.sheet;
    for (const b of this.el.querySelectorAll<HTMLElement>('.hud-tabs [data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  }

  // ------------------------------------------------------------------ lists
  /** The Explore sheet's list: what matches the text typed, or the chosen section. */
  private renderList(): void {
    const q = this.input.value.trim();
    this.cats.hidden = q !== '';
    for (const b of this.cats.children) {
      const on = (b as HTMLElement).dataset.cat === this.category;
      b.setAttribute('aria-selected', String(on));
      // (the chosen section stays in sight in the row of sections)
      if (on && !q) this.cats.scrollTo({ left: (b as HTMLElement).offsetLeft - (this.cats.clientWidth - (b as HTMLElement).offsetWidth) / 2 });
    }
    const items = q ? this.host.searchItems(q) : this.host.browse(this.category);
    this.list.innerHTML = items.length
      ? items.map((d) => `<button class="row" type="button" role="listitem" data-id="${escapeHtml(d.id)}">${this.thumb(d.picture)}<span class="row-text"><b>${escapeHtml(d.label)}</b><small>${escapeHtml(d.detail)}</small></span>${ICON.chevron}</button>`).join('')
      : `<p class="empty">${q ? 'Nothing by that name' : 'Loading…'}</p>`;
    this.list.scrollTop = 0;
  }

  /** A destination's picture: a world's photograph, or a shape in its colour. */
  /**
   * On a phone on its side with little height (under about 320 px, less the safe areas), five tabs a thumb high do
   * not fit the column beside the card: Create waits there (each card keeps its Add). Looked at again when the size
   * of the view changes.
   */
  private fitTabs(): void {
    const W = window.innerWidth, H = window.innerHeight;
    if (W === this.tabsFor[0] && H === this.tabsFor[1]) return;
    this.tabsFor = [W, H];
    const create = this.$('.hud-tabs [data-tab="create"]'), tabs = this.$('.hud-tabs');
    create.hidden = false;
    const column = getComputedStyle(tabs).flexDirection === 'column';
    create.hidden = column && tabs.getBoundingClientRect().height > this.$('.hud-dock').getBoundingClientRect().height + 0.5;
  }
  /** the size of the view the tabs were last fitted to */
  private tabsFor: [number, number] = [0, 0];

  /** Create: the card of `key` (chosen now, or already) opens at Add, the list of what can be made. */
  openAdd(key: string): void {
    this.closeSheet();
    this.wantAdd = key;
    if (this.state) this.renderCard(this.state);
  }

  /** The picture of the world being made, drawn afresh when it is of another look (its rows come bottom first). */
  private showPortrait(canvas: HTMLCanvasElement, shot: { key: string; width: number; height: number; pixels: Uint8Array } | null): void {
    canvas.hidden = !shot;
    if (!shot || shot.key === this.portraitKey) return;
    this.portraitKey = shot.key;
    canvas.width = shot.width;
    canvas.height = shot.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(shot.width, shot.height), row = shot.width * 4;
    for (let y = 0; y < shot.height; y++) img.data.set(shot.pixels.subarray((shot.height - 1 - y) * row, (shot.height - y) * row), y * row);
    ctx.putImageData(img, 0, 0);
  }

  private thumb(p?: Picture): string {
    if (!p) return '<span class="thumb plain"></span>';
    const cell = p.world ? this.thumbs?.bodies[p.world] : undefined;
    if (cell && this.thumbs) {
      const { cols, rows } = this.thumbs;
      return `<span class="thumb photo" style="background-position:${(cell[0] / (cols - 1)) * 100}% ${(cell[1] / (rows - 1)) * 100}%"></span>`;
    }
    const c = (k: number) => `rgb(${p.tint.map((v) => Math.round(255 * Math.min(1, v * k))).join(' ')})`;
    return `<span class="thumb ${p.shape}" style="--lit:${c(1.25)};--tint:${c(1)};--dark:${c(0.18)}"></span>`;
  }

  private pick(id: string): void {
    this.closeSheet();
    // (where it was picked from: a section of places, or what was typed)
    this.host.pickDestination(id, this.input.value.trim() ? undefined : this.category);
  }

  // ------------------------------------------------------------------ input
  private click(e: MouseEvent): void {
    const t = e.target as HTMLElement;
    const b = t.closest<HTMLElement>('button');
    if (!b || !this.el.contains(b)) return;
    // a button pressed with a pointer does not keep the keyboard: Space is "pause", not "press again"
    if (e.detail > 0) b.blur();
    const d = b.dataset;
    const requestedPower = (d.power ?? (d.act === 'move' || d.act === 'remove' ? d.act : undefined)) as PowerName | undefined;
    if (requestedPower && this.state?.selection) {
      const status = this.state.selection.powers[requestedPower];
      if (!status.works) {
        this.endMove();
        this.power = null;
        this.details = true;
        this.info = false;
        this.powerReason = requestedPower;
        this.renderCard(this.state);
        return;
      }
    }
    if (d.id !== undefined) this.pick(d.id);
    else if (d.cat) { this.category = d.cat as Category; this.renderList(); }
    else if (d.tab) this.tab(d.tab);
    else if ('close' in d) this.closeSheet();
    else if ('details' in d) {
      // (the name, or its chevron: opens the card, or folds whatever is open back to its bar)
      const opened = this.$('.card').classList.contains('open');
      this.endMove();
      this.details = !opened;
      this.info = false;
      this.science = false;
      this.power = null;
      this.powerReason = null;
      if (this.state) this.renderCard(this.state);
    }
    else if ('info' in d) { this.endMove(); this.info = !this.info; if (!this.info) this.science = false; this.power = null; this.powerReason = null; this.details = true; if (this.state) this.renderCard(this.state); }
    else if ('science' in d) { this.science = !this.science; if (this.state) this.renderCard(this.state); }
    else if (d.power) { this.endMove(); this.power = this.power === d.power ? null : (d.power as 'mass' | 'size' | 'add'); this.powerReason = null; this.details = true; this.info = false; this.science = false; if (this.state) this.renderCard(this.state); }
    else if ('noticeClose' in d) this.clearNotice();
    else if ('impactClose' in d) this.impact(null);
    else if ('impactMore' in d) this.$('.hud-impact').classList.remove('brief');
    else if ('help' in d) {
      // (How to move folds open under its row, and shut again: the help no longer waits at the bottom of More, 1 Dec 2026)
      const fold = this.$('.more .help-fold'), open = fold.hidden;
      fold.hidden = !open;
      b.setAttribute('aria-expanded', String(open));
      if (open) b.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    else if ('massReal' in d) { this.slider.value = '0'; this.host.massHeld(true); this.host.setMass(0); this.host.massHeld(false); }
    else if ('sizeReal' in d) { this.sizeSlider.value = '0'; this.host.sizeHeld(true); this.host.setSize(0); this.host.sizeHeld(false); }
    else if ('live' in d) { if (this.state?.live) { if (this.sheet === 'live') this.closeSheet(); else this.openSheet('live'); } }
    else if ('coach' in d) { this.coach.hidden = true; store('coached'); }
    else if ('saveName' in d) this.submitSave();
    else if ('saveCancel' in d) this.closeSaveForm();
    else if (d.saveOpen) this.host.openSave(d.saveOpen);
    else if (d.saveDelete) {
      // (asked once more: a second tap on it deletes)
      if (b.classList.contains('armed')) this.host.deleteSave(d.saveDelete);
      else { b.classList.add('armed'); b.textContent = 'Delete?'; }
    }
    else if ('fullscreen' in d) void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => this.toast('Full screen is not available here'));
    // (Save this scene asks for its name first)
    else if (d.act === 'save') this.openSaveForm();
    else if (d.act) {
      if (d.act === 'move' || d.act === 'remove') this.powerReason = null;
      if (b.classList.contains('notice-act')) this.clearNotice();
      // (nothing is left open behind the picture, or the cockpit; a picture saved shows the view it saved)
      if (d.act === 'photo' || d.act === 'ship' || d.act === 'ship-go' || d.act === 'screenshot' || d.act === 'free') this.closeSheet();
      this.host.act(d.act as HudAction);
    }
  }

  /** Another panel of the card is opened: if the world was being moved (or put in place), that is over. */
  private endMove(): void {
    const move = this.state?.selection?.move;
    if (!move?.on) return;
    this.host.act('move');
    // (the card is drawn again at once, before the app's next word: as it now is, the world no longer moved, or the
    // panel just opened would close again)
    move.on = false;
  }

  private tab(name: string): void {
    // (Create is no sheet of its own: it opens the card of what can take something new, at its Add)
    if (name === 'create') { this.host.act('create'); return; }
    if (name === 'search') {
      if (this.sheet === 'explore' && this.typing) this.closeSheet();
      else this.openSearch();
    } else if (name === 'explore') {
      if (this.sheet === 'explore' && !this.typing) this.closeSheet();
      else this.openExplore();
    } else if (this.sheet === name) this.closeSheet();
    else this.openSheet(name as Sheet);
  }

  private setTyping(on: boolean): void {
    if (this.typing === on) return;
    this.typing = on;
    this.$('.explore').classList.toggle('typing', on);
    this.showSlot();
  }

  private leaveSearch(): void {
    this.input.blur();
    this.input.value = '';
    this.setTyping(false);
  }

  /** A sheet is pulled down by its handle or its heading to close it. */
  private swipeToClose(sheet: HTMLElement): void {
    const handles = sheet.querySelectorAll<HTMLElement>('.sheet-grab, .sheet-head h2');
    let y0 = 0, id = -1;
    const end = (close: boolean) => {
      id = -1;
      sheet.style.transform = '';
      sheet.style.transition = '';
      if (close) this.closeSheet();
    };
    for (const h of handles) {
      h.addEventListener('pointerdown', (e) => { id = e.pointerId; y0 = e.clientY; h.setPointerCapture(id); sheet.style.transition = 'none'; });
      h.addEventListener('pointermove', (e) => { if (e.pointerId === id) sheet.style.transform = `translateY(${Math.max(0, e.clientY - y0)}px)`; });
      h.addEventListener('pointerup', (e) => { if (e.pointerId === id) end(e.clientY - y0 > 60); });
      h.addEventListener('pointercancel', () => end(false));
    }
  }

  /** The on-screen keyboard covers the bottom of the page: the search sheet is sized to what is left above it. */
  private trackKeyboard(): void {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;
    const fit = () => this.el.style.setProperty('--visible-height', `${vv.height}px`);
    vv.addEventListener('resize', fit);
    fit();
  }
}

function setText(el: Element, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

/** "YYYY-MM-DD HH:MM:SS UTC" -> the day and the time of day */
function splitDate(date: string): [string, string] {
  const i = date.indexOf(' ');
  return [date.slice(0, i), date.slice(i + 1).replace(' UTC', '')];
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-10-01" -> "1 October 2026" (years before 1 keep their sign: "-0500" -> "-500") */
function longDay(day: string, months = MONTHS): string {
  const m = /^(-?\d+)-(\d\d)-(\d\d)$/.exec(day);
  if (!m) return day;
  return `${Number(m[3])} ${months[Number(m[2]) - 1] ?? m[2]} ${Number(m[1])}`;
}

function shortDay(day: string): string {
  return longDay(day, MONTHS.map((n) => n.slice(0, 3)));
}

function stored(key: string): boolean {
  try { return localStorage.getItem(`${STORAGE_PREFIX}-${key}`) === '1'; } catch { return false; }
}

function store(key: string): void {
  try { localStorage.setItem(`${STORAGE_PREFIX}-${key}`, '1'); } catch { /* private browsing: shown again next time */ }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
