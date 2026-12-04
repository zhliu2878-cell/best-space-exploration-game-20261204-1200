// world.js — the whole simulation: building the seeded system, flying the ship,
// scanning, docking, the Station Bay, and the autopilot. Pure logic: no DOM,
// no canvas, no Audio, no Math.random. The browser loop and the headless
// Node harness both drive it through createWorld / driveSurvey / stepWorld.
import { TUNE } from './tuning.js';
import { makeRng, range, whole, pick } from './seed.js';

const CX = TUNE.worldSize / 2;
const CY = TUNE.worldSize / 2;
const TAU = Math.PI * 2;

const PLANET_NAMES = ['Ember I', 'Cinder II', 'Frost III', 'Rust IV', 'Verdant V', 'Halo VI', 'Tide VII', 'Pale VIII'];
const PLANET_FLAVORS = [
  'Ember I — basalt plains, still warm from the star.',
  'Cinder II — ash dunes under a thin grey sky.',
  'Frost III — ice canyons glittering with trapped gas.',
  'Rust IV — ancient riverbeds, dry for a billion years.',
  'Verdant V — cloud bands over a green ocean world.',
  'Halo VI — a ringed giant, shepherd moons in tow.',
  'Tide VII — a locked world, one face forever burning.',
  'Pale VIII — a quiet ice ball at the edge of the Reach.',
];
const PLANET_COLORS = ['#c96a3b', '#8a7d6b', '#9fc4d8', '#b5563a', '#5f9e6a', '#d8b25e', '#7a6a9e', '#cfd6dd'];

const ANOMALY_DEFS = [
  { name: 'Whisper Signal', kind: 'whisper', flavor: 'Whisper Signal — a repeating pulse, counting down to nothing.' },
  { name: 'Derelict Ark', kind: 'derelict', relic: 1, flavor: 'Derelict Ark — a hollow ark, cold for a thousand years.' },
  { name: 'Starlight Choir', kind: 'choir', flavor: 'Starlight Choir — a faint source, singing in harmonics.' },
];

const STATION_NAMES = ['Haven Station', 'Farwatch Outpost'];

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

function addLog(state, text) {
  state.log.unshift(text);
  if (state.log.length > 7) state.log.length = 7;
}

// ---- effective stats (upgrades applied) -----------------------------------

export function effScanRange(state) {
  return TUNE.scanRange + (state.upgrades.scanner ? TUNE.scanRangeBonus : 0);
}

export function effScanTime(state) {
  return state.upgrades.scanner ? TUNE.scanTimeFast : TUNE.scanTime;
}

export function effMaxSpeed(state) {
  return TUNE.maxSpeed * (state.upgrades.thrusters ? TUNE.thrusterBoost : 1);
}

export function effThrust(state) {
  return TUNE.thrustAccel * (state.upgrades.thrusters ? TUNE.thrusterBoost : 1);
}

export function fuelMax(state) {
  return TUNE.fuelMax + (state.upgrades.tank ? TUNE.tankFuelBonus : 0);
}

export function chartedCount(state) {
  return state.sites.filter((s) => s.charted).length;
}

export function siteById(state, id) {
  return state.sites.find((s) => s.id === id) || state.stations.find((s) => s.id === id) || null;
}

export function nearestStation(state, x, y) {
  let best = null;
  let bestD = Infinity;
  for (const st of state.stations) {
    const d = dist(x, y, st.x, st.y);
    if (d < bestD) { bestD = d; best = st; }
  }
  return { station: best, dist: bestD };
}

// ---- world generation -------------------------------------------------------

function placePlanets(rng) {
  const orbits = [560, 920, 1280, 1660, 2020, 2380, 2720, 3060];
  const placed = [];
  for (let i = 0; i < 8; i++) {
    let planet = null;
    for (let attempt = 0; attempt < 40 && !planet; attempt++) {
      const angle = rng() * TAU;
      const orbit = orbits[i] + range(rng, -110, 110);
      if (TUNE.beltRadii.some((b) => Math.abs(orbit - b) < 170)) continue;
      const x = CX + Math.cos(angle) * orbit;
      const y = CY + Math.sin(angle) * orbit;
      if (placed.some((p) => dist(x, y, p.x, p.y) < 340)) continue;
      const radius = i === 5 ? 58 + rng() * 8 : 34 + rng() * 30;
      planet = {
        id: `planet-${i}`,
        kind: 'planet',
        name: PLANET_NAMES[i],
        flavor: PLANET_FLAVORS[i],
        x, y, radius,
        color: PLANET_COLORS[i],
        ring: i === 5,
        charted: false,
        reward: { ore: whole(rng, 10, 26), data: whole(rng, 6, 16), credits: whole(rng, 30, 60), relic: 0 },
        // Baked look, decided once at generation time.
        craterSeed: Math.floor(rng() * 1e9),
        hueJitter: range(rng, -8, 8),
      };
    }
    if (!planet) {
      // Fallback: accept the orbit slot as-is rather than lose a planet.
      const angle = rng() * TAU;
      const orbit = orbits[i];
      planet = {
        id: `planet-${i}`, kind: 'planet', name: PLANET_NAMES[i], flavor: PLANET_FLAVORS[i],
        x: CX + Math.cos(angle) * orbit, y: CY + Math.sin(angle) * orbit,
        radius: i === 5 ? 60 : 40, color: PLANET_COLORS[i], ring: i === 5, charted: false,
        reward: { ore: 14, data: 10, credits: 40, relic: 0 },
        craterSeed: Math.floor(rng() * 1e9), hueJitter: 0,
      };
    }
    placed.push(planet);
  }
  return placed;
}

function placeStations(rng, planets) {
  const scoreSpot = (x, y) => {
    let nearestPlanet = Infinity;
    for (const p of planets) nearestPlanet = Math.min(nearestPlanet, dist(x, y, p.x, p.y) - p.radius);
    const fromStar = dist(x, y, CX, CY) - TUNE.starRadius;
    const dc = dist(x, y, CX, CY);
    const fromBelt = Math.min(...TUNE.beltRadii.map((b) => Math.abs(dc - b)));
    return Math.min(nearestPlanet, fromStar, fromBelt);
  };
  const spots = [];
  for (let i = 0; i < 28; i++) {
    const angle = rng() * TAU;
    const r = range(rng, 900, 3000);
    // Never near the star: a station inside the corona is a trap, not a refuge.
    if (r < 1000) continue;
    spots.push({ x: CX + Math.cos(angle) * r, y: CY + Math.sin(angle) * r });
  }
  spots.sort((a, b) => scoreSpot(b.x, b.y) - scoreSpot(a.x, a.y));
  const first = spots[0];
  const second = spots.find((s) => dist(s.x, s.y, first.x, first.y) >= 1800) || spots[1];
  return [first, second].map((s, i) => ({
    id: `station-${i}`,
    kind: 'station',
    name: STATION_NAMES[i],
    x: s.x, y: s.y, radius: 26,
  }));
}

function placeAnomalies(rng, planets, stations) {
  const placed = [];
  for (const def of ANOMALY_DEFS) {
    let spot = null;
    for (let attempt = 0; attempt < 40 && !spot; attempt++) {
      const angle = rng() * TAU;
      const orbit = range(rng, 700, 3100);
      const x = CX + Math.cos(angle) * orbit;
      const y = CY + Math.sin(angle) * orbit;
      const dc = dist(x, y, CX, CY);
      if (TUNE.beltRadii.some((b) => Math.abs(dc - b) < 70)) continue;
      if (planets.some((p) => dist(x, y, p.x, p.y) - p.radius < 260)) continue;
      if (stations.some((s) => dist(x, y, s.x, s.y) < 260)) continue;
      if (placed.some((a) => dist(x, y, a.x, a.y) < 500)) continue;
      spot = { x, y };
    }
    if (!spot) {
      // Relaxed fallback: far from the star, away from whatever is nearest.
      const angle = rng() * TAU;
      spot = { x: CX + Math.cos(angle) * 2900, y: CY + Math.sin(angle) * 2900 };
    }
    placed.push({
      id: `anomaly-${def.kind}`,
      kind: 'anomaly',
      anomalyKind: def.kind,
      name: def.name,
      flavor: def.flavor,
      x: spot.x, y: spot.y, radius: 42,
      color: '#c98ae0',
      charted: false,
      reward: {
        ore: 0,
        data: whole(rng, 20, 40),
        credits: whole(rng, 50, 90),
        relic: def.relic || 0,
      },
    });
  }
  return placed;
}

function makeBelts(rng) {
  return TUNE.beltRadii.map((beltR) => {
    const rocks = [];
    for (let i = 0; i < TUNE.rocksPerBelt; i++) {
      const angle = rng() * TAU;
      const r = beltR + range(rng, -TUNE.beltWidth, TUNE.beltWidth);
      const verts = [];
      const n = 7 + Math.floor(rng() * 3);
      for (let v = 0; v < n; v++) verts.push(0.72 + rng() * 0.45);
      rocks.push({
        x: CX + Math.cos(angle) * r,
        y: CY + Math.sin(angle) * r,
        r: 10 + rng() * 16,
        verts,
        rot: rng() * TAU,
        shade: 0.75 + rng() * 0.45,
      });
    }
    return { radius: beltR, rocks };
  });
}

export function createWorld(seed) {
  const rng = makeRng(seed);
  const planets = placePlanets(rng);
  const stations = placeStations(rng, planets);
  const anomalies = placeAnomalies(rng, planets, stations);
  const sites = [...planets, ...anomalies];

  // Parallax starfield: three layers, each star fixed in world space.
  const stars = [];
  const layerCounts = [180, 90, 40];
  const layerTints = ['#dfe8ff', '#cfe0ff', '#ffe9c4'];
  layerCounts.forEach((count, layer) => {
    for (let i = 0; i < count; i++) {
      stars.push({
        x: rng() * TUNE.worldSize,
        y: rng() * TUNE.worldSize,
        layer,
        size: 0.6 + rng() * (layer === 2 ? 1.8 : 1.1),
        tint: pick(rng, layerTints),
        twinkle: rng() * TAU,
      });
    }
  });
  const nebulae = [];
  const nebulaHues = [68, 210, 275, 320, 190];
  for (let i = 0; i < 18; i++) {
    nebulae.push({
      x: rng() * TUNE.worldSize,
      y: rng() * TUNE.worldSize,
      r: 220 + rng() * 320,
      hue: pick(rng, nebulaHues),
      alpha: 0.16 + rng() * 0.1,
    });
  }

  // Spawn starward of the home station, facing it.
  const home = stations[0];
  const toStar = Math.atan2(CY - home.y, CX - home.x);
  const spawnX = home.x + Math.cos(toStar) * 230;
  const spawnY = home.y + Math.sin(toStar) * 230;

  const state = {
    seed,
    screen: 'title',
    time: 0,
    clock: TUNE.clockSeconds,
    ship: {
      x: spawnX, y: spawnY, vx: 0, vy: 0,
      angle: Math.atan2(home.y - spawnY, home.x - spawnX),
      fuel: TUNE.fuelMax, hull: TUNE.hullMax, radius: TUNE.shipRadius,
    },
    sites,
    stations,
    belts: makeBelts(rng),
    stars,
    nebulae,
    log: [],
    score: 0,
    ore: 0,
    data: 0,
    relics: 0,
    credits: 120,
    waypoint: null,
    scan: null,
    scanTickMark: 0,
    dockedAt: null,
    dockLogAt: -100,
    upgrades: { tank: false, scanner: false, thrusters: false },
    hitImmunity: 0,
    corona: false,
    coronaLogAt: -100,
    shake: 0,
    sparks: [],
    trail: [],
    events: [],
    loseReason: '',
    winBreakdown: null,
    winTotal: 0,
    bestSurvey: 0,
    frozen: false,
  };
  addLog(state, 'Survey of the Veil Reach begins. 11 sites to chart.');
  addLog(state, 'Haven Station refuels and repairs the Kestrel for free.');
  return state;
}

// ---- autopilot ---------------------------------------------------------------

function rocksNear(state, x, y, range) {
  const found = [];
  for (const belt of state.belts) {
    for (const rock of belt.rocks) {
      const dx = rock.x - x;
      const dy = rock.y - y;
      if (dx * dx + dy * dy < range * range) found.push(rock);
    }
  }
  return found;
}

// Steering toward the waypoint: velocity matching against a stopping-distance
// speed plan, brake-first turning, and a sideways nudge around rocks ahead.
export function autoPilotControl(state) {
  const ship = state.ship;
  const wp = state.waypoint;
  if (!wp) return { thrust: false, left: false, right: false, brake: false };
  const dx = wp.x - ship.x;
  const dy = wp.y - ship.y;
  const distTo = Math.hypot(dx, dy);
  const speed = Math.hypot(ship.vx, ship.vy);

  // Steer as a direction vector so obstacles can bend it smoothly.
  let hx = dx / Math.max(1, distTo);
  let hy = dy / Math.max(1, distTo);
  // The star bends the course around it: a growing radial push inside 700
  // units, so the ship arcs past instead of flying in and orbiting.
  const dStar = dist(ship.x, ship.y, CX, CY);
  if (dStar < 700) {
    const w = ((700 - dStar) / 700) * 2.2;
    hx += ((ship.x - CX) / dStar) * w;
    hy += ((ship.y - CY) / dStar) * w;
    const len = Math.hypot(hx, hy) || 1;
    hx /= len;
    hy /= len;
  }
  // Nudge the course sideways around any rock that actually blocks the path
  // to the waypoint. The corridor is measured from the waypoint direction,
  // not from where the ship happens to be pointing: measuring from the ship's
  // heading makes the target flip every frame and the ship shiver in place.
  for (const rock of rocksNear(state, ship.x, ship.y, 320)) {
    const rx = rock.x - ship.x;
    const ry = rock.y - ship.y;
    const along = rx * hx + ry * hy;
    if (along <= 0 || along > 300) continue;
    const cross = hx * ry - hy * rx;
    if (Math.abs(cross) < rock.r + 70) {
      const strength = (1 - along / 300) * 0.7;
      const side = cross > 0 ? -1 : 1;
      // Perpendicular to the course, away from the rock.
      const px = -hy;
      const py = hx;
      hx += px * side * strength;
      hy += py * side * strength;
      const len = Math.hypot(hx, hy) || 1;
      hx /= len;
      hy /= len;
    }
  }
  // Velocity matching: the speed the ship should be closing at is the one it
  // can still brake from before the waypoint, from the stopping distance.
  // That kills the overshoot-and-orbit loop a distance-only controller gets
  // into: a ship flying away from the target brakes first, then turns.
  let desired = Math.min(
    effMaxSpeed(state),
    Math.sqrt(2 * TUNE.brakeDecel * Math.max(0, distTo - 50)),
  );
  const heading = Math.atan2(hy, hx);
  const rawDiff = wrapAngle(heading - ship.angle);
  if (Math.abs(rawDiff) > 0.9) desired = Math.min(desired, 160);
  const wantVx = hx * desired;
  const wantVy = hy * desired;
  const dvx = wantVx - ship.vx;
  const dvy = wantVy - ship.vy;
  const dv = Math.hypot(dvx, dvy);
  if (dv < 12) return { thrust: false, left: false, right: false, brake: speed > desired + 10 };
  const steerTo = Math.atan2(dvy, dvx);
  const diff = wrapAngle(steerTo - ship.angle);
  const misaligned = Math.abs(diff) > 0.6;
  // Brake while turning around or while faster than the plan allows: braking
  // always eats the wrong-way velocity, which is what an overshoot needs.
  const brake = misaligned || speed > desired + 10;
  return {
    thrust: !brake && Math.abs(diff) < 0.55,
    left: diff < -0.08,
    right: diff > 0.08,
    brake,
  };
}

// A waypoint for a site: stations take the centre (docking needs it), while
// survey sites take a standoff point outside the body so the ship stops in
// scan range instead of flying through the planet.
export function waypointFor(state, site) {
  if (site.kind === 'station') return { x: site.x, y: site.y, siteId: site.id };
  const ship = state.ship;
  const d = Math.max(1, dist(ship.x, ship.y, site.x, site.y));
  const stand = site.radius + 120;
  return {
    x: site.x + ((ship.x - site.x) / d) * stand,
    y: site.y + ((ship.y - site.y) / d) * stand,
    siteId: site.id,
  };
}

function nearestUncharted(state) {
  const ship = state.ship;
  let best = null;
  let bestD = Infinity;
  for (const site of state.sites) {
    if (site.charted) continue;
    const d = dist(ship.x, ship.y, site.x, site.y) - site.radius;
    if (d < bestD) { bestD = d; best = site; }
  }
  return best;
}

function nearestScannable(state) {
  const ship = state.ship;
  const rangeNow = effScanRange(state);
  for (const site of state.sites) {
    if (site.charted) continue;
    const d = dist(ship.x, ship.y, site.x, site.y) - site.radius;
    if (d <= rangeNow) return site;
  }
  return null;
}

// The survey driver: picks targets, refuels, buys upgrades, holds the scan.
// Used by ?autoplay=1, by the screenshot stager, and by the Node harness —
// one driver everywhere, so a headless win is the same win a player sees.
export function driveSurvey(state) {
  const idle = { manual: false, thrust: false, left: false, right: false, brake: false, scan: false };
  if (state.screen !== 'play') return idle;
  // Screenshot staging: fly to the preset waypoint, never retarget, never scan.
  if (state.driverHold) return idle;
  const ship = state.ship;

  if (state.dockedAt) {
    if (ship.fuel >= TUNE.dockedReadyFuel && ship.hull >= TUNE.dockedReadyHull) {
      buyUpgrade(state, 0);
      buyUpgrade(state, 1);
      buyUpgrade(state, 2);
      const next = nearestUncharted(state);
      if (next) {
        state.waypoint = waypointFor(state, next);
        return { manual: false, thrust: false, left: false, right: false, brake: false, scan: false };
      }
    }
    return idle;
  }

  // In scan range of something uncharted: stop and hold the scan.
  const target = nearestScannable(state);
  if (target) {
    state.waypoint = null;
    const speed = Math.hypot(ship.vx, ship.vy);
    return { manual: false, thrust: false, left: false, right: false, brake: speed > 30, scan: true };
  }

  let goal = null;
  // Refuelling is decided when a leg starts, never mid-leg: turning a fast
  // ship around halfway to a site burns more fuel than finishing the leg and
  // scanning (which costs none). Only a near-empty tank overrides a leg.
  const wpGoal = state.waypoint ? siteById(state, state.waypoint.siteId) : null;
  const enRouteToSite = !!wpGoal && wpGoal.kind !== 'station';
  if (!enRouteToSite && (ship.fuel < TUNE.refuelAt || ship.fuel < 15)) {
    const { station } = nearestStation(state, ship.x, ship.y);
    goal = station;
  } else if (enRouteToSite && ship.fuel >= 15) {
    return { manual: false, thrust: false, left: false, right: false, brake: false, scan: false };
  } else if (ship.fuel < 15) {
    const { station } = nearestStation(state, ship.x, ship.y);
    goal = station;
  } else {
    goal = nearestUncharted(state);
  }
  if (!goal) return idle;
  if (!state.waypoint || state.waypoint.siteId !== goal.id) {
    state.waypoint = waypointFor(state, goal);
  }
  return { manual: false, thrust: false, left: false, right: false, brake: false, scan: false };
}

// ---- Station Bay ---------------------------------------------------------------

const UPGRADES = [
  { key: 'tank', cost: TUNE.tankCost, name: 'Aux Fuel Tank' },
  { key: 'scanner', cost: TUNE.scannerCost, name: 'Deep-Range Scanner' },
  { key: 'thrusters', cost: TUNE.thrusterCost, name: 'Vector Thrusters' },
];

export function upgradeList(state) {
  return UPGRADES.map((u, i) => ({
    index: i,
    name: u.name,
    cost: u.cost,
    owned: state.upgrades[u.key],
    affordable:
      state.credits >= u.cost.credits &&
      state.ore >= (u.cost.ore || 0) &&
      state.data >= (u.cost.data || 0),
  }));
}

export function buyUpgrade(state, index) {
  if (!state.dockedAt) return false;
  const def = UPGRADES[index];
  if (!def || state.upgrades[def.key]) return false;
  if (state.credits < def.cost.credits) return false;
  if (state.ore < (def.cost.ore || 0)) return false;
  if (state.data < (def.cost.data || 0)) return false;
  state.credits -= def.cost.credits;
  state.ore -= def.cost.ore || 0;
  state.data -= def.cost.data || 0;
  state.upgrades[def.key] = true;
  if (def.key === 'tank') state.ship.fuel = fuelMax(state);
  addLog(state, `${def.name} installed at ${state.dockedAt.name}.`);
  state.events.push({ type: 'buy' });
  return true;
}

// ---- stranding -----------------------------------------------------------------

export function canCoastToStation(state) {
  const ship = state.ship;
  for (const st of state.stations) {
    if (dist(ship.x, ship.y, st.x, st.y) <= TUNE.dockRange) return true;
  }
  const speed = Math.hypot(ship.vx, ship.vy);
  if (speed < 5) return false;
  const vx = ship.vx / speed;
  const vy = ship.vy / speed;
  for (const st of state.stations) {
    const rx = st.x - ship.x;
    const ry = st.y - ship.y;
    const along = rx * vx + ry * vy;
    if (along <= 0) continue;
    const cx = rx - vx * along;
    const cy = ry - vy * along;
    if (Math.hypot(cx, cy) <= TUNE.dockRange && along / speed < state.clock) return true;
  }
  return false;
}

// ---- scoring ---------------------------------------------------------------------

function finishWin(state) {
  const timeBonus = Math.ceil(state.clock) * TUNE.timeBonusPerSecond;
  const resourceBonus = state.ore * 2 + state.data * 2 + Math.floor(state.credits / 5);
  const relicBonus = state.relics * TUNE.relicBonus;
  state.winBreakdown = { timeBonus, resourceBonus, relicBonus };
  state.winTotal = state.score + timeBonus + resourceBonus + relicBonus;
  state.screen = 'win';
  state.events.push({ type: 'win' });
  state.waypoint = null;
  state.scan = null;
}

function finishLose(state, reason) {
  state.screen = 'lose';
  state.loseReason = reason;
  state.events.push({ type: 'lose' });
  state.waypoint = null;
  state.scan = null;
}

function chartSite(state, site) {
  site.charted = true;
  const rw = site.reward;
  state.score += site.kind === 'anomaly' ? TUNE.anomalyScore : TUNE.planetScore;
  state.ore += rw.ore;
  state.data += rw.data;
  state.credits += rw.credits;
  state.relics += rw.relic;
  addLog(state, `Charted ${site.name} — ${site.flavor} (+${rw.ore} ore, +${rw.data} data, +${rw.credits} cr${rw.relic ? ', +1 relic' : ''}).`);
  state.events.push({ type: 'chart' });
  state.scan = null;
  state.scanTickMark = 0;
  if (chartedCount(state) === state.sites.length) finishWin(state);
}

// ---- one simulation step -----------------------------------------------------------

export function stepWorld(state, ctl, dt) {
  if (state.screen !== 'play' || state.frozen) return;
  const ship = state.ship;
  state.time += dt;
  state.clock -= dt;
  state.events.length = 0;
  if (state.hitImmunity > 0) state.hitImmunity -= dt;
  if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 24);

  // Steering: a waypoint flies the ship unless the player is driving.
  let move = ctl;
  if (state.waypoint && !ctl.manual) move = { ...ctl, ...autoPilotControl(state) };

  // Docked: refuel and repair; leaving needs thrust (player) or a fresh
  // waypoint once serviced (driver). Nothing moves while docked.
  if (state.dockedAt) {
    ship.fuel = Math.min(fuelMax(state), ship.fuel + TUNE.dockFuelRate * dt);
    ship.hull = Math.min(TUNE.hullMax, ship.hull + TUNE.dockRepairRate * dt);
    ship.vx = 0;
    ship.vy = 0;
    const ready = ship.fuel >= TUNE.dockedReadyFuel && ship.hull >= TUNE.dockedReadyHull;
    if ((ctl.manual && ctl.thrust) || (state.waypoint && ready)) {
      const station = state.dockedAt;
      state.dockedAt = null;
      const away = Math.atan2(ship.y - station.y, ship.x - station.x);
      ship.vx = Math.cos(away) * 60;
      ship.vy = Math.sin(away) * 60;
    } else {
      // Stay put; skip the rest of the step except the clock.
      if (state.clock <= 0) finishLose(state, 'The mission clock ran out while docked at the station.');
      return;
    }
  }

  // Rotation and thrust.
  if (move.left) ship.angle -= TUNE.turnRate * dt;
  if (move.right) ship.angle += TUNE.turnRate * dt;
  const thrusting = move.thrust && ship.fuel > 0;
  if (thrusting) {
    const a = effThrust(state);
    ship.vx += Math.cos(ship.angle) * a * dt;
    ship.vy += Math.sin(ship.angle) * a * dt;
    ship.fuel = Math.max(0, ship.fuel - TUNE.fuelBurn * dt);
    state.events.push({ type: 'thrust' });
  }
  if (move.brake) {
    const speed = Math.hypot(ship.vx, ship.vy);
    if (speed > 0) {
      const drop = Math.min(speed, TUNE.brakeDecel * dt);
      ship.vx -= (ship.vx / speed) * drop;
      ship.vy -= (ship.vy / speed) * drop;
    }
  }
  const speedNow = Math.hypot(ship.vx, ship.vy);
  const cap = effMaxSpeed(state);
  if (speedNow > cap) {
    ship.vx = (ship.vx / speedNow) * cap;
    ship.vy = (ship.vy / speedNow) * cap;
  }
  ship.x += ship.vx * dt;
  ship.y += ship.vy * dt;
  if (ship.x < 0) { ship.x = 0; ship.vx = Math.abs(ship.vx) * 0.4; }
  if (ship.x > TUNE.worldSize) { ship.x = TUNE.worldSize; ship.vx = -Math.abs(ship.vx) * 0.4; }
  if (ship.y < 0) { ship.y = 0; ship.vy = Math.abs(ship.vy) * 0.4; }
  if (ship.y > TUNE.worldSize) { ship.y = TUNE.worldSize; ship.vy = -Math.abs(ship.vy) * 0.4; }

  // Trail: one point per step, fading with age in the renderer.
  state.trail.push({ x: ship.x, y: ship.y, t: state.time });
  if (state.trail.length > 26) state.trail.shift();

  // Waypoint arrival: stations need a slow stop so the ship docks instead
  // of drifting past; survey sites clear once the ship is inside scan range.
  if (state.waypoint) {
    const goal = siteById(state, state.waypoint.siteId);
    const d = dist(ship.x, ship.y, state.waypoint.x, state.waypoint.y);
    const spd = Math.hypot(ship.vx, ship.vy);
    if (goal && goal.kind === 'station') {
      if (d < 90 && spd < 35) state.waypoint = null;
    } else if (goal) {
      if (d < 70 && spd < 100) state.waypoint = null;
    } else if (d < 60) {
      state.waypoint = null;
    }
  }

  // Docking: only when the ship actually needs service, and is slow.
  if (!state.dockedAt) {
    for (const st of state.stations) {
      const d = dist(ship.x, ship.y, st.x, st.y);
      const spd = Math.hypot(ship.vx, ship.vy);
      const needsService = ship.fuel < fuelMax(state) - 1 || ship.hull < TUNE.hullMax;
      if (d <= TUNE.dockRange && spd < TUNE.dockSpeed && needsService) {
        state.dockedAt = st;
        ship.vx = 0;
        ship.vy = 0;
        if (state.time - state.dockLogAt > 25) {
          state.dockLogAt = state.time;
          addLog(state, `Docked at ${st.name} — refuelling and repairs are free.`);
        }
        state.events.push({ type: 'dock' });
        break;
      }
    }
  }

  // Scanning: hold to build progress; letting go or drifting out decays it
  // smoothly instead of wiping it.
  const scanRangeNow = effScanRange(state);
  let scannable = null;
  for (const site of state.sites) {
    if (site.charted) continue;
    const d = dist(ship.x, ship.y, site.x, site.y) - site.radius;
    const limit = state.scan && state.scan.siteId === site.id ? scanRangeNow + TUNE.scanSlack : scanRangeNow;
    if (d <= limit) { scannable = site; break; }
  }
  if (ctl.scan && scannable) {
    if (!state.scan || state.scan.siteId !== scannable.id) {
      state.scan = { siteId: scannable.id, progress: 0 };
      state.scanTickMark = 0;
    }
    state.scan.progress += dt / effScanTime(state);
    const mark = Math.floor(state.scan.progress * 4);
    if (mark > state.scanTickMark) {
      state.scanTickMark = mark;
      state.events.push({ type: 'scanTick', progress: state.scan.progress });
    }
    if (state.scan.progress >= 1) {
      chartSite(state, scannable);
      if (state.screen === 'win') return; // win lands before any same-frame loss
    }
  } else if (state.scan) {
    state.scan.progress -= TUNE.scanDecay * dt;
    if (state.scan.progress <= 0) {
      state.scan = null;
      state.scanTickMark = 0;
    }
  }

  // Asteroid impacts: 14 hull, then 1.2 s of protection from repeat hits.
  if (state.hitImmunity <= 0) {
    for (const rock of rocksNear(state, ship.x, ship.y, 80)) {
      if (dist(ship.x, ship.y, rock.x, rock.y) < rock.r + ship.radius) {
        ship.hull -= TUNE.hitDamage;
        state.hitImmunity = TUNE.hitImmunity;
        state.shake = 9;
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * TAU;
          state.sparks.push({ x: ship.x, y: ship.y, vx: Math.cos(a) * 120, vy: Math.sin(a) * 120, life: 0.5 });
        }
        addLog(state, `Hull hit by an asteroid — ${Math.max(0, Math.round(ship.hull))}% hull left.`);
        state.events.push({ type: 'hit' });
        break;
      }
    }
  }

  // The star's corona: heat damage and an outward shove, with a warning.
  const dStar = dist(ship.x, ship.y, CX, CY);
  state.corona = dStar < TUNE.coronaRadius;
  if (state.corona) {
    ship.hull -= TUNE.coronaDamage * dt;
    const away = Math.atan2(ship.y - CY, ship.x - CX);
    ship.vx += Math.cos(away) * TUNE.coronaShove * dt;
    ship.vy += Math.sin(away) * TUNE.coronaShove * dt;
    if (state.time - state.coronaLogAt > 8) {
      state.coronaLogAt = state.time;
      addLog(state, 'Corona heat — the star is burning the hull. Pull away!');
    }
  }

  // Sparks age out; the trail is trimmed by the renderer by time.
  for (const s of state.sparks) {
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.life -= dt;
  }
  state.sparks = state.sparks.filter((s) => s.life > 0);

  // Losses, checked after the win above so a final scan is never stolen.
  if (ship.hull <= 0) {
    finishLose(state, 'The Kestrel broke apart. Hull integrity lost.');
    return;
  }
  if (ship.fuel <= 0 && !canCoastToStation(state)) {
    finishLose(state, 'Out of fuel — the Kestrel drifts dark, too far from any station.');
    return;
  }
  if (state.clock <= 0) {
    finishLose(state, 'The mission clock ran out with sites still uncharted.');
  }
}
