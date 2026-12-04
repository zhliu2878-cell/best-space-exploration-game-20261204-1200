// Starlight Surveyor: boot, the fixed-step game loop, the screen state
// machine and the click handling (launch, autopilot waypoint, scan button,
// retry).
// `?shot=start|survey|scan|complete` freezes a deterministic frame for the
// entry's screenshots; `?autoplay=1` starts a survey with the autopilot
// flying; `?seed=N` rebuilds the Reach from another seed.
import { BEST_KEY, DEFAULT_SEED, STEP, VIEW, WORLD } from './config.js';
import { createAudio } from './audio.js';
import { createInput } from './input.js';
import { render, resizeCanvas, bayButtonAt, classifyClick, minimapWaypoint } from './render.js';
import { stageShot, pickSurveyTarget } from './shots.js';
import {
  EVENT_DISCOVERY, EVENT_DOCKED, EVENT_HIT, EVENT_OVER,
  SCREEN_LOSE, SCREEN_PAUSE, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN,
  buyUpgrade, createWorld, fuelToReachStation, nearestStation, resetWorld, scannableTarget, stepWorld, surveyPercent,
} from './world.js';

const params = new URLSearchParams(window.location.search);
const seed = Number(params.get('seed') || DEFAULT_SEED) || DEFAULT_SEED;
const shotMode = params.get('shot');
const autoplay = params.get('autoplay') === '1';

const canvas = document.getElementById('game');
canvas.width = VIEW.width;
canvas.height = VIEW.height;
const ctx = canvas.getContext('2d');
const audio = createAudio();
const state = createWorld(seed);
// Debug handle for automated play-testing (read-only state inspection).
window.__gameState = state;

let best = 0;
try { best = Number(window.localStorage.getItem(BEST_KEY) || 0) || 0; } catch (error) { best = 0; }
let screen = SCREEN_TITLE;
let pauseDirty = true; // the pause screen is redrawn only when it changes
let thrustWasOn = false;
let scanPinged = false; // the scan's opening ping, once per scan
let scanQuartile = 0; // last 25% mark the scan ticked at

function saveBest() {
  const percent = surveyPercent(state);
  if (percent > best) {
    best = percent;
    try { window.localStorage.setItem(BEST_KEY, String(best)); } catch (error) { /* private mode */ }
  }
}

function launch() {
  audio.unlock();
  if (screen === SCREEN_TITLE) {
    resetWorld(state);
    state.screen = SCREEN_PLAY;
    screen = SCREEN_PLAY;
    audio.blip();
  }
}

function togglePause() {
  if (screen === SCREEN_PLAY) {
    screen = SCREEN_PAUSE;
    state.screen = SCREEN_PAUSE;
    audio.setThrust(false);
    // The engine sound's on/off latch must follow the pause, or resuming
    // with W held leaves the thrust silent for good.
    thrustWasOn = false;
    pauseDirty = true;
  } else if (screen === SCREEN_PAUSE) {
    screen = SCREEN_PLAY;
    state.screen = SCREEN_PLAY;
  }
}

function restart() {
  if (screen === SCREEN_WIN || screen === SCREEN_LOSE) {
    saveBest();
    resetWorld(state);
    state.screen = SCREEN_PLAY;
    screen = SCREEN_PLAY;
    audio.blip();
  }
}

// Enter/Space confirms whatever the screen offers: launch on the title,
// restart on an end screen, nothing mid-flight.
function confirm() {
  if (screen === SCREEN_TITLE) launch();
  else if (screen === SCREEN_WIN || screen === SCREEN_LOSE) restart();
}

// N builds a fresh Reach from a random seed, on the title or an end screen.
function newSystem() {
  if (screen !== SCREEN_TITLE && screen !== SCREEN_WIN && screen !== SCREEN_LOSE) return;
  state.seed = 1 + Math.floor(Math.random() * 99998);
  resetWorld(state);
  state.screen = screen;
  audio.blip();
}

function buy(index) {
  if (screen !== SCREEN_PLAY || !state.dockedAt) return;
  if (buyUpgrade(state, index)) audio.discovery();
  else audio.blip();
}

// A view-space point as a world point, through the current camera.
function worldPoint(viewX, viewY) {
  const cameraX = Math.max(0, Math.min(WORLD.size - VIEW.width, state.ship.x - VIEW.width / 2));
  const cameraY = Math.max(0, Math.min(WORLD.size - VIEW.height, state.ship.y - VIEW.height / 2));
  return { x: viewX + cameraX, y: viewY + cameraY };
}

function onClick(viewX, viewY) {
  audio.unlock();
  if (screen === SCREEN_TITLE) { launch(); return; }
  if (screen === SCREEN_WIN || screen === SCREEN_LOSE) { restart(); return; }
  if (screen !== SCREEN_PLAY) return;
  // Route the click by where it landed: the SCAN button is held by the
  // mouse input (not a waypoint), the Station Bay buys upgrades, a minimap
  // click flies there (snapping to the marker that was clicked), and the
  // other HUD panels are interface, not space.
  const where = classifyClick(state, viewX, viewY);
  if (where === 'scan' || where === 'panel') return;
  if (where === 'bay') {
    const index = bayButtonAt(state, viewX, viewY);
    if (index >= 0) buy(index);
    return;
  }
  if (where === 'minimap') {
    state.waypoint = minimapWaypoint(state, viewX, viewY);
    audio.blip();
    return;
  }
  const point = worldPoint(viewX, viewY);
  state.waypoint = point;
  audio.blip();
}

const input = createInput(canvas, {
  onConfirm: confirm,
  onPause: togglePause,
  onRestart: restart,
  onMute: () => { audio.toggleMute(); },
  onNewSystem: newSystem,
  onBuy: buy,
  onClick,
  canScan: () => scannableTarget(state) !== null && !state.dockedAt,
});

// --- Deterministic screenshot states -------------------------------------
if (shotMode) {
  const staged = stageShot(shotMode, state);
  screen = staged.screen;
  best = staged.best;
} else if (autoplay) {
  state.screen = SCREEN_PLAY;
  screen = SCREEN_PLAY;
}

// --- Autoplay: the survey drives itself ----------------------------------
// Docked means wait for the service to finish; in scan range means hold
// still and scan instead of re-aiming the waypoint every frame. Low on fuel
// means divert to a station at once, even mid-route — waiting for the
// current waypoint to clear first is how the ship runs dry between planets.
function driveAutoplay() {
  const scannable = scannableTarget(state);
  const needFuel = state.ship.fuel < fuelToReachStation(state) && !state.dockedAt;
  if (state.dockedAt && (state.ship.fuel < 96 || state.ship.hull < 96)) {
    state.waypoint = null;
    input.brake = false;
  } else if (scannable && !needFuel) {
    state.waypoint = null;
    const speed = Math.hypot(state.ship.vx, state.ship.vy);
    input.brake = speed > 20;
  } else if (needFuel) {
    const station = nearestStation(state).station;
    state.waypoint = { x: station.x, y: station.y, kind: 'station' };
    input.brake = false;
  } else {
    input.brake = false;
    if (!state.waypoint) {
      const target = pickSurveyTarget(state);
      if (target) state.waypoint = { x: target.x, y: target.y, kind: target.kind };
    }
  }
  input.scan = scannable !== null;
}

// --- Fixed-step loop -------------------------------------------------------
let last = performance.now();
let accumulator = 0;

function frame(now) {
  const elapsed = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!shotMode && screen === SCREEN_PLAY) {
    accumulator += elapsed;
    if (autoplay) driveAutoplay();
    while (accumulator >= STEP) {
      accumulator -= STEP;
      const events = stepWorld(state, input, STEP);
      if (events & EVENT_DISCOVERY) audio.discovery();
      if (events & EVENT_DOCKED) audio.docked();
      if (events & EVENT_HIT) { audio.thud(); audio.alarm(); }
      if (events & EVENT_OVER) {
        audio.setThrust(false);
        thrustWasOn = false;
        if (state.screen === SCREEN_WIN) audio.fanfare();
        else audio.alarm();
        saveBest();
      }
      screen = state.screen;
    }
    // Scan sounds: a ping when a scan starts, a tick at each 25% mark.
    if (state.scan) {
      if (!scanPinged) { audio.scanPing(); scanPinged = true; }
      const quartile = Math.floor(state.scan.progress * 4);
      if (quartile > scanQuartile) { audio.scanTick(); scanQuartile = quartile; }
    } else {
      scanPinged = false;
      scanQuartile = 0;
    }
    const thrustOn = state.ship.thrusting && screen === SCREEN_PLAY;
    if (thrustOn !== thrustWasOn) {
      audio.setThrust(thrustOn);
      thrustWasOn = thrustOn;
    }
  } else if (screen === SCREEN_TITLE || screen === SCREEN_WIN || screen === SCREEN_LOSE) {
    // Let the starfield shimmer behind the title and end screens.
    state.time += elapsed;
  }
  // A paused game is a still frame: the starfield does not advance while
  // paused, so draw it once and skip the redraw until something changes.
  if (screen === SCREEN_PAUSE) {
    if (pauseDirty) {
      render(ctx, state, best);
      pauseDirty = false;
    }
  } else {
    render(ctx, state, best);
  }
  requestAnimationFrame(frame);
}

resizeCanvas(canvas);
window.addEventListener('resize', () => { resizeCanvas(canvas); pauseDirty = true; });
requestAnimationFrame(frame);
