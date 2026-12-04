// main.js — boot, the frame loop, and the screen state machine.
// The simulation lives in world.js; this file only wires input, sound and
// rendering together and handles the title / pause / win / lose screens.
import { TUNE, LAYOUT } from './tuning.js';
import { createWorld, stepWorld, driveSurvey, chartedCount, buyUpgrade, waypointFor, effScanRange } from './world.js';
import { render, cameraFor, screenToWorld } from './view.js';
import { makeControls } from './controls.js';
import { makeSound } from './sound.js';
import { stageShot } from './staging.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const sound = makeSound();

const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed')) || 7;
const shotName = params.get('shot');
const autoplay = params.get('autoplay') === '1';

let state = createWorld(seed);
state.bestSurvey = loadBest();

function loadBest() {
  try {
    return Number(localStorage.getItem('starlight-best') || 0) || 0;
  } catch {
    return 0;
  }
}

function saveBest() {
  try {
    localStorage.setItem('starlight-best', String(state.bestSurvey));
  } catch { /* private mode etc: best survey is a nicety, not a requirement */ }
}

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = TUNE.viewW * dpr;
  canvas.height = TUNE.viewH * dpr;
  canvas.style.width = `${TUNE.viewW}px`;
  canvas.style.height = `${TUNE.viewH}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

function freshWorld(newSeed, startPlaying) {
  seed = newSeed;
  const best = state.bestSurvey;
  state = createWorld(newSeed);
  state.bestSurvey = best;
  if (startPlaying) state.screen = 'play';
  sound.resetThrust();
}

function restart() {
  freshWorld(seed, true);
}

function confirm() {
  if (state.screen === 'title') {
    state.screen = 'play';
    sound.unlock();
  } else if (state.screen === 'win' || state.screen === 'lose') {
    restart();
  }
}

function togglePause() {
  if (state.screen === 'play') {
    state.screen = 'pause';
    sound.setThrust(false);
    sound.resetThrust();
  } else if (state.screen === 'pause') {
    state.screen = 'play';
  }
}

function toggleMute() {
  sound.setMuted(!sound.isMuted());
}

// Click classification: minimap, SCAN button, a site marker, or open space.
function nearestSiteAt(sx, sy) {
  const cam = cameraFor(state);
  let best = null;
  let bestD = 48;
  const all = [...state.sites, ...state.stations];
  for (const site of all) {
    const px = site.x - cam.x;
    const py = site.y - cam.y;
    const d = Math.hypot(sx - px, sy - py);
    if (d < bestD) { bestD = d; best = site; }
  }
  return best;
}

function scannableNow() {
  for (const site of state.sites) {
    if (site.charted) continue;
    const d = Math.hypot(state.ship.x - site.x, state.ship.y - site.y) - site.radius;
    if (d <= effScanRange(state)) return site;
  }
  return null;
}

function onClick(sx, sy) {
  if (state.screen === 'title' || state.screen === 'win' || state.screen === 'lose') {
    confirm();
    return;
  }
  if (state.screen !== 'play') return;
  const mm = LAYOUT.minimap;
  if (sx >= mm.x && sx <= mm.x + mm.w && sy >= mm.y && sy <= mm.y + mm.h) {
    const w = screenToWorld(state, sx, sy);
    state.waypoint = { x: w.x, y: w.y, siteId: null };
    return;
  }
  const b = LAYOUT.scanButton;
  if (sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h) {
    if (scannableNow()) controls.mouse.scanMouse = true;
    return;
  }
  const site = nearestSiteAt(sx, sy);
  if (site) {
    state.waypoint = waypointFor(state, site);
    return;
  }
  const w = screenToWorld(state, sx, sy);
  state.waypoint = { x: w.x, y: w.y, siteId: null };
}

const controls = makeControls(canvas, {
  unlock: () => sound.unlock(),
  confirm,
  pause: togglePause,
  mute: toggleMute,
  restart,
  newSystem: () => freshWorld((Math.random() * 1e9) | 0, state.screen === 'play'),
  buy: (i) => {
    if (state.screen === 'play' && state.dockedAt) {
      if (!buyUpgrade(state, i)) sound.denied();
    }
  },
  click: onClick,
  scanReleased: () => {},
});

// Manual steering cancels the waypoint the moment a movement key goes down.
let waypointClearedByKeys = false;
function pollManual() {
  const ctl = controls.poll();
  if (ctl.manual && state.waypoint) {
    state.waypoint = null;
    waypointClearedByKeys = true;
  } else if (!ctl.manual) {
    waypointClearedByKeys = false;
  }
  return ctl;
}

function handleEvents() {
  let thrusting = false;
  for (const ev of state.events) {
    if (ev.type === 'thrust') thrusting = true;
    else if (ev.type === 'chart') sound.charted();
    else if (ev.type === 'dock') sound.docked();
    else if (ev.type === 'hit') sound.hit();
    else if (ev.type === 'buy') sound.buy();
    else if (ev.type === 'scanTick') sound.scanTick();
    else if (ev.type === 'win') sound.fanfare();
  }
  sound.setThrust(thrusting && state.screen === 'play');
  // Best survey tracks the furthest the player has got.
  const pct = Math.round((chartedCount(state) / state.sites.length) * 100);
  if (pct > state.bestSurvey) {
    state.bestSurvey = pct;
    saveBest();
  }
  const label = state.screen === 'win'
    ? `Survey complete. Score ${state.winTotal}.`
    : state.screen === 'lose'
      ? `Mission failed. ${state.loseReason}`
      : `Survey ${pct} percent. Score ${state.score}. Fuel ${Math.round(state.ship.fuel)} percent.`;
  if (statusEl.textContent !== label) statusEl.textContent = label;
}

// ---- boot: staged screenshot, autoplay, or the title screen -----------------

if (shotName) {
  stageShot(state, shotName);
} else if (autoplay) {
  state.screen = 'play';
}

let last = performance.now();
let firstFrame = true;

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!state.frozen && state.screen === 'play') {
    const ctl = autoplay ? driveSurvey(state) : pollManual();
    stepWorld(state, ctl, dt);
    handleEvents();
  } else {
    sound.setThrust(false);
  }
  render(state, ctx);
  if (firstFrame) {
    firstFrame = false;
    window.__shotReady = true;
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
