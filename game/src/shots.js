// The screenshot scenes behind ?shot=start|survey|scan|complete. Each one
// plays the real rules forward from a fresh world for a fixed number of
// steps, steered by a simple autopilot (fly to the nearest uncharted body,
// scan it when in range, detour to a station when fuel runs low), so the
// frame is what a real game looks like and the same seed always gives the
// same frame. The survey scene flies to the ringed giant; the scan scene is
// caught mid-scan of a frost world; the complete scene surveys the whole Reach.
import { STEP, WORLD } from './config.js';
import { SCREEN_LOSE, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN, fuelToReachStation, resetWorld, scannableTarget, steerToPoint, stepWorld, surveyPercent } from './world.js';

const TICK = STEP;

function closestUncharted(state) {
  const ship = state.ship;
  let best = null;
  let bestDistance = Infinity;
  for (const target of [...state.planets, ...state.anomalies]) {
    if (target.scanned) continue;
    const d = Math.hypot(target.x - ship.x, target.y - ship.y);
    if (d < bestDistance) { bestDistance = d; best = target; }
  }
  return best;
}

function closestStation(state) {
  const ship = state.ship;
  let best = null;
  let bestDistance = Infinity;
  for (const station of state.stations) {
    const d = Math.hypot(station.x - ship.x, station.y - ship.y);
    if (d < bestDistance) { bestDistance = d; best = station; }
  }
  return best;
}

// Steer at one body for one tick. Docked and thirsty means sitting still
// while the station refuels the ship; otherwise aim at the body's centre
// and slow down as it gets close, so the ship settles just outside it
// (inside scan range) instead of orbiting it forever. The arrival
// controller is the game's own (shared with the mouse autopilot), so the
// screenshot runs steer, brake and dodge exactly like a player does.
function flyAt(state, target, allowScan = true) {
  const ship = state.ship;
  if (state.dockedAt && (ship.fuel < 95 || ship.hull < 95)) {
    return { turn: 0, thrust: false, brake: true, scan: false };
  }
  const stopDist = target.kind === 'station' ? 40 : (target.radius || 0) + 120;
  const steer = steerToPoint(state, target.x, target.y, stopDist);
  const scan = allowScan && scannableTarget(state) !== null;
  return { turn: steer.turn, thrust: steer.thrust, brake: steer.brake, scan };
}

// Play the world forward for up to `seconds`, re-picking the target each
// tick through `pickTarget`, and stop early when `stopWhen` says so.
function playFor(state, seconds, pickTarget, allowScan = true, stopWhen = null) {
  const steps = Math.round(seconds / TICK);
  for (let i = 0; i < steps; i += 1) {
    const target = pickTarget(state);
    if (!target) break;
    stepWorld(state, flyAt(state, target, allowScan), TICK);
    if (state.screen !== SCREEN_PLAY) break;
    if (stopWhen && stopWhen(state)) break;
  }
}

// Low on fuel: head for the nearest station; otherwise chart the nearest
// body. "Low" is distance-aware (see fuelToReachStation): the station can
// be 400 units away or 4,000, and the same fixed fuel number is plenty for
// one and fatal for the other.
export function pickSurveyTarget(state) {
  if (state.ship.fuel < fuelToReachStation(state) && !state.dockedAt) return closestStation(state);
  return closestUncharted(state);
}

// The shot scenes use the same picker under its short name.
function surveyTarget(state) {
  return pickSurveyTarget(state);
}

/**
 * Set `state` to the named scene and return the screen to draw over it and
 * the best survey percentage to show.
 */
export function stageShot(name, state) {
  resetWorld(state);
  state.screen = SCREEN_PLAY;
  if (name === 'survey') {
    // Fly to the nearest anomaly and hold just outside it: an uncharted
    // signal, pulsing, with the ship closing in. Scanning is off for this
    // scene, and the run stops as soon as the ship is in range, so the
    // frame shows the signal still uncharted instead of already charted.
    let anomaly = null;
    let bestDistance = Infinity;
    for (const candidate of state.anomalies) {
      const d = Math.hypot(candidate.x - state.ship.x, candidate.y - state.ship.y);
      if (d < bestDistance) { bestDistance = d; anomaly = candidate; }
    }
    playFor(state, 60, () => anomaly, false, (s) => {
      const d = Math.hypot(anomaly.x - s.ship.x, anomaly.y - s.ship.y);
      return d < anomaly.radius + 160;
    });
    return { screen: SCREEN_PLAY, best: 0 };
  }
  if (name === 'scan') {
    // Chart a world or two first, then fly to the nearest still-uncharted
    // body WITHOUT scanning, and freeze the frame mid-scan.
    playFor(state, 40, surveyTarget);
    // Top the tanks up before the approach: the opening leg can leave the
    // ship thirsty, and a staged frame that runs dry mid-approach freezes
    // on the lose screen instead of a scan.
    state.ship.fuel = 100;
    state.ship.hull = 100;
    let target = closestUncharted(state);
    if (!target) target = state.planets[0];
    // Approach in chunks until the ship is actually in scan range.
    for (let waited = 0; waited < 240 && !scannableTarget(state) && state.screen === SCREEN_PLAY; waited += 10) {
      playFor(state, 10, () => target, false);
    }
    const inRange = scannableTarget(state);
    if (inRange) {
      // Hold the scan for real: ~1.4 s of play, then freeze mid-scan.
      const holdSteps = Math.round(1.4 / TICK);
      for (let i = 0; i < holdSteps; i += 1) {
        stepWorld(state, { turn: 0, thrust: false, brake: true, scan: true }, TICK);
        if (state.screen !== SCREEN_PLAY) break;
      }
    }
    return { screen: SCREEN_PLAY, best: 0 };
  }
  if (name === 'complete') {
    // Survey everything: the autopilot charts the whole Reach, refuelling on the way.
    playFor(state, 260, surveyTarget);
    return { screen: state.screen === SCREEN_WIN ? SCREEN_WIN : SCREEN_LOSE, best: surveyPercent(state) };
  }
  // start: a clean cover frame, staged, not played — the ship is put just
  // off the ringed giant, on the star side, already flying at it with its
  // trail behind it. The log still holds only the opening entries and the
  // tanks are full. Charting first (the old staging) filled the log, burned
  // the fuel down to a LOW FUEL warning and let the ship take hits on the
  // long flight over. The star itself cannot share the frame with the giant
  // on this seed (they are 2,149 units apart; the viewport is 1,280 wide),
  // so the cover leads with the ringed planet, the thrust trail and a clean log.
  const giant = state.planets.find((planet) => planet.typeKey === 'ringed');
  // Unit vector from the star (world centre) out to the giant.
  const dx = giant.x - WORLD.size / 2;
  const dy = giant.y - WORLD.size / 2;
  const dl = Math.hypot(dx, dy);
  const ux = dx / dl;
  const uy = dy / dl;
  state.ship.x = giant.x - ux * 500;
  state.ship.y = giant.y - uy * 500;
  state.ship.angle = Math.atan2(uy, ux);
  state.ship.vx = ux * 200;
  state.ship.vy = uy * 200;
  state.ship.fuel = 100;
  state.ship.hull = 100;
  playFor(state, 1.5, () => giant, false);
  return { screen: SCREEN_PLAY, best: 0 };
}
