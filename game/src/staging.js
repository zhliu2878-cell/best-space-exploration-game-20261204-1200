// staging.js — deterministic scene staging for the four screenshots and the
// shared autoplay driver. Every scene is produced by actually flying the
// simulation at a fixed 1/60 step, never by placing the ship by hand, so
// each screenshot is a genuine frame of the game.
import { driveSurvey, stepWorld, waypointFor } from './world.js';

const DT = 1 / 60;

function runSim(state, frames, stopWhen) {
  for (let i = 0; i < frames; i++) {
    if (state.screen !== 'play') return false;
    const ctl = driveSurvey(state);
    stepWorld(state, ctl, DT);
    if (stopWhen && stopWhen()) return true;
  }
  return false;
}

function shipSpeed(state) {
  return Math.hypot(state.ship.vx, state.ship.vy);
}

function surfaceDist(state, site) {
  return Math.hypot(state.ship.x - site.x, state.ship.y - site.y) - site.radius;
}

// Fly to a preset waypoint and stop there; the driver never retargets and
// never scans while driverHold is set.
function holdFlight(state, site, stopWhen) {
  state.driverHold = true;
  state.waypoint = waypointFor(state, site);
  const ok = runSim(state, 60 * 240, stopWhen);
  state.driverHold = false;
  return ok;
}

export function stageShot(state, name) {
  state.screen = 'play';
  const ringed = state.sites.find((s) => s.kind === 'planet' && s.ring);
  const nearestAnomaly = () => {
    let best = null;
    let bestD = Infinity;
    for (const site of state.sites) {
      if (site.kind !== 'anomaly' || site.charted) continue;
      const d = Math.hypot(state.ship.x - site.x, state.ship.y - site.y);
      if (d < bestD) { bestD = d; best = site; }
    }
    return best;
  };

  if (name === 'start') {
    // Approach the ringed planet and stop in scan range, log still clean.
    holdFlight(state, ringed, () => surfaceDist(state, ringed) <= 160 && shipSpeed(state) < 100);
  } else if (name === 'survey') {
    // Approach the nearest anomaly and stop short of scanning it.
    const anomaly = nearestAnomaly();
    if (anomaly) {
      holdFlight(state, anomaly, () => surfaceDist(state, anomaly) <= 150 && shipSpeed(state) < 100);
    }
  } else if (name === 'scan') {
    // Play for real until a planet is mid-scan at about 56 percent.
    runSim(state, 60 * 270, () => {
      if (!state.scan || state.scan.progress < 0.56) return false;
      const site = state.sites.find((s) => s.id === state.scan.siteId);
      return !!site && site.kind === 'planet';
    });
  } else if (name === 'complete') {
    // Play for real until the survey is won.
    runSim(state, 60 * 270, () => state.screen === 'win');
  } else {
    return false;
  }
  state.frozen = true;
  return true;
}
