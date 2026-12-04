// The star system and the rules of the survey: one ship, eight planets, two
// stations, three anomalies, two asteroid belts. Everything is seeded, so
// the same seed always builds the same Reach.
import { MISSION, PLANET_TYPES, SHIP, STATIONS, ANOMALY_NAMES, UPGRADES, VIEW, WORLD } from './config.js';
import { createRandom, pick, range } from './random.js';

// Event flags stepWorld hands back each tick, for sounds and UI.
export const EVENT_NONE = 0;
export const EVENT_DISCOVERY = 1;
export const EVENT_DOCKED = 2;
export const EVENT_HIT = 4;
export const EVENT_OVER = 8;

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSE = 'pause';
export const SCREEN_WIN = 'win';
export const SCREEN_LOSE = 'lose';

const PLANET_KEYS = Object.keys(PLANET_TYPES);
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
const BELT_RADII = [1500, 2650];

function gapBetween(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

// One planet on its orbit ring: the eight worlds sit on widening rings
// around the star, each with its own size, surface marks and payout.
function buildPlanet(random, typeKey, index) {
  const type = PLANET_TYPES[typeKey];
  const angle = (index / MISSION.planets) * Math.PI * 2 + range(random, -0.25, 0.25);
  const orbit = 620 + index * 300 + range(random, -60, 60);
  const radius = typeKey === 'ringed' ? range(random, 58, 72) : range(random, 34, 52);
  const marks = [];
  for (let i = 0; i < 14; i += 1) {
    marks.push({
      angle: random() * Math.PI * 2,
      dist: random() * 0.75,
      size: range(random, 2, 6),
      shade: random() > 0.5 ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.18)',
    });
  }
  return {
    kind: 'planet',
    id: `planet-${index}`,
    typeKey,
    name: `${type.name} ${ROMAN[index]}`,
    x: WORLD.size / 2 + Math.cos(angle) * orbit,
    y: WORLD.size / 2 + Math.sin(angle) * orbit,
    radius,
    orbit,
    angle,
    scanned: false,
    ore: type.ore,
    data: type.data,
    blurb: type.blurb,
    spots: marks,
    ring: typeKey === 'ringed',
  };
}

function anomalyBlurb(index) {
  if (index === 0) return 'A signal repeating in prime numbers. Someone counted here.';
  if (index === 1) return 'A hollow ark, cold for a thousand years. One relic aboard.';
  return 'Light folding into chords. The crew calls it singing.';
}

// An anomaly goes in by rejection sampling (up to 40 tries): it must sit
// clear of every planet's surface, every station's dock and every other
// anomaly, and preferably clear of the two belt cores, so no site is ever
// buried in a rock field or parked on top of another objective.
function buildAnomaly(random, index, planets, stationSpots, placed) {
  let fallback = null;
  let fallbackGap = -1;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const angle = random() * Math.PI * 2;
    const orbit = range(random, 900, 2900);
    const x = WORLD.size / 2 + Math.cos(angle) * orbit;
    const y = WORLD.size / 2 + Math.sin(angle) * orbit;
    let gap = Infinity;
    for (const planet of planets) {
      gap = Math.min(gap, gapBetween(planet.x, planet.y, x, y) - planet.radius);
    }
    if (gap < 260) continue;
    let clear = true;
    for (const spot of stationSpots) {
      if (gapBetween(spot.x, spot.y, x, y) < 260) { clear = false; break; }
    }
    if (!clear) continue;
    for (const other of placed) {
      if (gapBetween(other.x, other.y, x, y) < 500) { clear = false; break; }
    }
    if (!clear) continue;
    const anomaly = {
      kind: 'anomaly',
      id: `anomaly-${index}`,
      name: ANOMALY_NAMES[index % ANOMALY_NAMES.length],
      x, y,
      radius: 26,
      scanned: false,
      data: 30,
      relic: index === 1 ? 1 : 0,
      blurb: anomalyBlurb(index),
      pulse: random() * Math.PI * 2,
    };
    // A spot clear of the belt cores is worth keeping at once; otherwise
    // keep the clearest candidate and let a later attempt beat it.
    let beltClear = true;
    for (const belt of BELT_RADII) {
      if (Math.abs(orbit - belt) < 70) beltClear = false;
    }
    if (beltClear) return anomaly;
    if (gap > fallbackGap) { fallbackGap = gap; fallback = anomaly; }
  }
  if (fallback) return fallback;
  // Second pass, relaxed: keep the hard clearances small so a site always lands.
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const angle = random() * Math.PI * 2;
    const orbit = range(random, 900, 2900);
    const x = WORLD.size / 2 + Math.cos(angle) * orbit;
    const y = WORLD.size / 2 + Math.sin(angle) * orbit;
    let clear = true;
    for (const planet of planets) {
      if (gapBetween(planet.x, planet.y, x, y) - planet.radius < 150) { clear = false; break; }
    }
    if (!clear) continue;
    for (const spot of stationSpots) {
      if (gapBetween(spot.x, spot.y, x, y) < 150) { clear = false; break; }
    }
    if (!clear) continue;
    for (const other of placed) {
      if (gapBetween(other.x, other.y, x, y) < 300) { clear = false; break; }
    }
    if (!clear) continue;
    return {
      kind: 'anomaly',
      id: `anomaly-${index}`,
      name: ANOMALY_NAMES[index % ANOMALY_NAMES.length],
      x, y, radius: 26, scanned: false, data: 30, relic: index === 1 ? 1 : 0,
      blurb: anomalyBlurb(index),
      pulse: random() * Math.PI * 2,
    };
  }
  // Last resort: a fixed open-water spot (the game still works if it is near a lane).
  return {
    kind: 'anomaly',
    id: `anomaly-${index}`,
    name: ANOMALY_NAMES[index % ANOMALY_NAMES.length],
    x: WORLD.size / 2 + Math.cos(index * 2.1) * 1200,
    y: WORLD.size / 2 + Math.sin(index * 2.1) * 1200,
    radius: 26, scanned: false, data: 30, relic: index === 1 ? 1 : 0,
    blurb: 'A faint source, far from the lanes.',
    pulse: random() * Math.PI * 2,
  };
}

// One rock in a belt. Its outline is baked once — 7 to 9 vertices at fixed
// fractions of its radius — so no two rocks share a silhouette and the frame
// never pays cos/sin per vertex per frame.
function buildRock(random, belt) {
  const angle = random() * Math.PI * 2;
  const orbit = range(random, belt - 90, belt + 90);
  const vertexCount = 7 + Math.floor(random() * 3);
  const verts = [];
  for (let i = 0; i < vertexCount; i += 1) verts.push(0.7 + random() * 0.35);
  return {
    x: WORLD.size / 2 + Math.cos(angle) * orbit,
    y: WORLD.size / 2 + Math.sin(angle) * orbit,
    radius: range(random, 8, 22),
    angle,
    orbit,
    speed: range(random, 0.02, 0.05) * (random() > 0.5 ? 1 : -1),
    spin: range(random, -1, 1),
    rot: random() * Math.PI * 2,
    shade: pick(random, ['#6b6f7d', '#7d7468', '#5d6675']),
    verts,
  };
}

export function createWorld(seed) {
  const random = createRandom(seed);
  const centre = WORLD.size / 2;
  const planets = PLANET_KEYS.map((key, index) => buildPlanet(random, key, index));
  // Stations sit where the search finds the emptiest water: candidate spots
  // are scored by their distance to the nearest planet, so no planet crowds
  // a dock and no approach path runs through a station.
  const stationSpots = [];
  for (let index = 0; index < STATIONS.length; index += 1) {
    let bestSpot = null;
    let bestScore = -1;
    for (let a = 0; a < 32; a += 1) {
      for (const orbit of [1050, 1750, 2350, 3050]) {
        const angle = (a / 32) * Math.PI * 2;
        const x = centre + Math.cos(angle) * orbit;
        const y = centre + Math.sin(angle) * orbit;
        let score = Infinity;
        for (const planet of planets) score = Math.min(score, gapBetween(planet.x, planet.y, x, y) - planet.radius);
        for (const spot of stationSpots) score = Math.min(score, gapBetween(spot.x, spot.y, x, y));
        if (score > bestScore) { bestScore = score; bestSpot = { x, y }; }
      }
    }
    stationSpots.push(bestSpot);
  }
  const stations = STATIONS.map((station, index) => ({
    kind: 'station',
    id: `station-${index}`,
    name: station.name,
    x: stationSpots[index].x,
    y: stationSpots[index].y,
    radius: 34,
    blurb: station.blurb,
  }));
  // Anomalies are placed after the stations, so the rejection sampling can
  // keep them clear of the docks as well as the planets and each other.
  const anomalies = [];
  for (let i = 0; i < MISSION.anomalies; i += 1) {
    anomalies.push(buildAnomaly(random, i, planets, stationSpots, anomalies));
  }
  const asteroids = [];
  for (let i = 0; i < 46; i += 1) asteroids.push(buildRock(random, 1500));
  for (let i = 0; i < 40; i += 1) asteroids.push(buildRock(random, 2650));
  const stars = [];
  for (let i = 0; i < 650; i += 1) {
    stars.push({ x: random() * WORLD.size, y: random() * WORLD.size, size: range(random, 0.8, 2.6), twinkle: random() * Math.PI * 2 });
  }
  // Three parallax starfields, tiled across the viewport and drifting at a
  // fraction of the camera: far, mid and near, so flying feels like depth.
  const parallax = [
    { factor: 0.15, stars: [] },
    { factor: 0.35, stars: [] },
    { factor: 0.65, stars: [] },
  ];
  const parallaxCounts = [180, 90, 40];
  const parallaxColors = ['#e6eeff', '#cfe0ff', '#ffe9c4'];
  parallax.forEach((layer, layerIndex) => {
    for (let i = 0; i < parallaxCounts[layerIndex]; i += 1) {
      layer.stars.push({
        x: random() * VIEW.width, y: random() * VIEW.height,
        size: range(random, 0.8, 2.2), twinkle: random() * Math.PI * 2,
        color: pick(random, parallaxColors),
      });
    }
  });
  const nebulae = [];
  for (let i = 0; i < 18; i += 1) {
    nebulae.push({
      x: random() * WORLD.size, y: random() * WORLD.size,
      radius: range(random, 500, 1100),
      color: pick(random, ['rgba(88,60,180,0.24)', 'rgba(30,110,160,0.24)', 'rgba(170,60,110,0.20)', 'rgba(40,140,120,0.20)', 'rgba(120,80,200,0.28)', 'rgba(30,90,150,0.18)']),
    });
  }

  // The ship starts beside the home station, on its starward side.
  const homeDx = centre - stations[0].x;
  const homeDy = centre - stations[0].y;
  const homeDist = Math.hypot(homeDx, homeDy) || 1;

  const state = {
    seed,
    time: 0,
    clock: MISSION.duration,
    screen: SCREEN_TITLE,
    ship: {
      x: stations[0].x + (homeDx / homeDist) * 170,
      y: stations[0].y + (homeDy / homeDist) * 170,
      vx: 0, vy: 0, angle: -Math.PI / 2,
      radius: SHIP.radius,
      fuel: SHIP.fuelMax, hull: SHIP.hullMax,
      thrusting: false, invulnerable: 0,
      // Upgradeable ship stats: the Station Bay raises these, the base
      // constants in config.js stay the starting values.
      fuelMax: SHIP.fuelMax,
      scanTime: SHIP.scanTime,
      scanRange: SHIP.scanRange,
      thrustMul: 1,
      maxSpeedMul: 1,
      upgrades: { tank: false, scanner: false, thrusters: false },
      trail: [], // recent positions, for the engine trail
    },
    planets, anomalies, stations, asteroids, stars, parallax, nebulae,
    starName: 'Veil Star',
    resources: { ore: 0, data: 0, relics: 0, credits: 120 },
    score: 0,
    surveyed: 0,
    totalTargets: MISSION.planets + MISSION.anomalies,
    log: [],
    scan: null, // { target, progress }
    waypoint: null, // { x, y, kind? } set by clicking the map
    dockedAt: null,
    leadTarget: null, // anomaly id the signal lead points to (see completeScan)
    lastDockLogAt: -100,
    lastHeatLogAt: -100,
    loseReason: '',
    events: EVENT_NONE,
    shake: 0, // impact screen shake, decays to 0
    sparks: [], // { x, y, vx, vy, life } impact particles
    finalBonuses: null, // { time, resources, relics } filled in on a win
  };
  logEntry(state, `Survey of the Veil Reach begins. ${state.totalTargets} sites to chart.`);
  logEntry(state, 'Haven Station refuels and repairs the Kestrel for free.');
  return state;
}

export function logEntry(state, text) {
  state.log.unshift({ time: state.time, text });
  if (state.log.length > 7) state.log.length = 7;
}

function formatClock(seconds) {
  const left = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(left / 60);
  const rest = left % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

export function clockText(state) {
  return formatClock(state.clock);
}

export function surveyPercent(state) {
  return Math.round((state.surveyed / state.totalTargets) * 100);
}

export function nearestStation(state) {
  let best = null;
  let bestDistance = Infinity;
  for (const station of state.stations) {
    const d = gapBetween(state.ship.x, state.ship.y, station.x, station.y);
    if (d < bestDistance) { bestDistance = d; best = station; }
  }
  return { station: best, distance: bestDistance };
}

// Estimated fuel to reach the nearest station and dock. A clean test flight
// costs ~5 fuel per 1,000 units, but a real divert is never clean: the ship
// may be flying away from the station at full speed, may have to cross a
// belt, and the arrival controller brakes and re-accelerates. The estimate
// therefore charges ~8 fuel per 1,000 units plus a base allowance for the
// turn-around and the approach. A fixed fuel number cannot do this: the
// station can be 400 units away or 6,700, and the same 50 fuel is plenty for
// one and fatal for the other.
export function fuelToReachStation(state) {
  const { distance } = nearestStation(state);
  return (distance / 1000) * 8 + 20;
}

// Can the ship still drift into a station's service radius on its current
// velocity? Space has no drag, so an unfuelled ship keeps its velocity: a
// straight drift ray that passes within dock range of a station can still
// save it, because braking costs no fuel and the pilot can slow down to
// dock. Dead in the water, or drifting past every station, means stranded.
// Two extra guards: already inside a service circle means braking alone
// saves it, and the drift must arrive before the mission clock runs out, or
// the pilot would be left waiting out the clock.
export function canCoastToStation(state) {
  const ship = state.ship;
  for (const station of state.stations) {
    if (gapBetween(station.x, station.y, ship.x, ship.y) < SHIP.dockRange) return true;
  }
  const speed = Math.hypot(ship.vx, ship.vy);
  if (speed < 1) return false;
  for (const station of state.stations) {
    const dx = station.x - ship.x;
    const dy = station.y - ship.y;
    const along = (dx * ship.vx + dy * ship.vy) / speed;
    if (along < 0) continue; // the station is behind the drift
    const closestSq = dx * dx + dy * dy - along * along;
    if (closestSq < SHIP.dockRange * SHIP.dockRange && along / speed < state.clock) return true;
  }
  return false;
}

// The nearest uncharted body within scan reach of the ship, if any.
export function scannableTarget(state) {
  const ship = state.ship;
  let best = null;
  let bestDistance = Infinity;
  for (const target of [...state.planets, ...state.anomalies]) {
    if (target.scanned) continue;
    const d = gapBetween(ship.x, ship.y, target.x, target.y) - target.radius;
    if (d < ship.scanRange && d < bestDistance) { bestDistance = d; best = target; }
  }
  return best;
}

function farthestUnchartedAnomaly(state) {
  const ship = state.ship;
  let best = null;
  let bestDistance = -1;
  for (const anomaly of state.anomalies) {
    if (anomaly.scanned) continue;
    const d = gapBetween(anomaly.x, anomaly.y, ship.x, ship.y);
    if (d > bestDistance) { bestDistance = d; best = anomaly; }
  }
  return best;
}

function completeScan(state, target) {
  target.scanned = true;
  state.surveyed += 1;
  state.resources.ore += target.ore || 0;
  state.resources.data += target.data || 0;
  state.resources.relics += target.relic || 0;
  const payout = 40 + (target.data || 0) * 2 + (target.ore || 0);
  state.resources.credits += payout;
  state.score += 100 + (target.data || 0) * 5 + (target.relic || 0) * 250;
  // The signal lead: charting an anomaly triangulates the farthest still-
  // uncharted one, and charting that lead pays a data bonus. The log says
  // what was found and where to go next, so a discovery changes the route:
  // follow the lead for the bonus, or chart the nearest body and save time.
  let leadBonus = 0;
  let leadNext = null;
  if (target.kind === 'anomaly') {
    if (state.leadTarget === target.id) {
      leadBonus = Math.round((target.data || 0) * 0.5);
      state.resources.data += leadBonus;
      state.score += 50;
    }
    leadNext = farthestUnchartedAnomaly(state);
    state.leadTarget = leadNext ? leadNext.id : null;
  }
  const found = target.kind === 'planet'
    ? `+${target.ore} ore, +${target.data} data`
    : `+${target.data} data${target.relic ? ', +1 RELIC' : ''}${leadBonus ? `, +${leadBonus} LEAD BONUS` : ''}`;
  logEntry(state, `Charted ${target.name} — ${target.blurb} (${found}, +${payout} cr)`);
  if (leadNext) {
    logEntry(state, `The ${target.name} signal triangulates ${leadNext.name} — a faint source, far away. Chart it for a data bonus.`);
  }
  state.scan = null;
  state.events |= EVENT_DISCOVERY;
  if (state.surveyed >= state.totalTargets) {
    // The win settles the score: time left, resources gathered and relics
    // recovered all count, and the breakdown is shown on the end screen.
    const timeBonus = Math.round(state.clock) * 2;
    const resourceBonus = state.resources.ore + state.resources.data * 2 +
      Math.floor(state.resources.credits / 10);
    const relicBonus = state.resources.relics * 500;
    state.score += timeBonus + resourceBonus + relicBonus;
    state.finalBonuses = { time: timeBonus, resources: resourceBonus, relics: relicBonus };
    state.screen = SCREEN_WIN;
    state.events |= EVENT_OVER;
  }
}

function collideShipWithAsteroids(state) {
  const ship = state.ship;
  if (ship.invulnerable > 0) return;
  // The collision radius is the configured one, never a ship field that may
  // be missing: an undefined radius made the threshold NaN and asteroids
  // harmless.
  const radius = SHIP.radius;
  for (const rock of state.asteroids) {
    const d = gapBetween(ship.x, ship.y, rock.x, rock.y);
    if (d < radius + rock.radius) {
      ship.hull -= 14;
      ship.invulnerable = 1.2;
      // Bounce the ship away from the rock.
      const nx = (ship.x - rock.x) / (d || 1);
      const ny = (ship.y - rock.y) / (d || 1);
      ship.vx = nx * 220;
      ship.vy = ny * 220;
      ship.x = rock.x + nx * (radius + rock.radius + 2);
      ship.y = rock.y + ny * (radius + rock.radius + 2);
      // Impact feedback: a short screen shake and a burst of sparks.
      state.shake = 8;
      for (let i = 0; i < 10; i += 1) {
        const a = (i / 10) * Math.PI * 2 + state.time;
        state.sparks.push({
          x: ship.x, y: ship.y,
          vx: Math.cos(a) * (60 + i * 12), vy: Math.sin(a) * (60 + i * 12),
          life: 0.5,
        });
      }
      logEntry(state, `Hull hit by an asteroid — ${Math.max(0, Math.round(ship.hull))}% hull left.`);
      state.events |= EVENT_HIT;
      if (ship.hull <= 0) {
        ship.hull = 0;
        state.screen = SCREEN_LOSE;
        state.loseReason = 'The Kestrel broke apart in the asteroid belt.';
        state.events |= EVENT_OVER;
      }
      return;
    }
  }
}

// A rock dead ahead, close enough to hit: steer around it. Returns -1, 0 or
// 1 — the turn direction away from the nearest rock inside a cone in front
// of the ship's heading — or 0 when the lane ahead is clear. Shared by the
// mouse autopilot and the screenshot autopilot, so both dodge the same way.
// Look ahead along the ship's velocity (or its nose when slow) and steer
// around the nearest rock the ship is actually going to hit. The lookahead
// grows with speed: at cruise the ship covers 200 units in half a second,
// which is no time to turn a fast velocity vector. The check is against the
// velocity ray, not the nose: turning the nose does nothing while the
// velocity still carries the ship into the rock.
function asteroidAvoidance(state, headingAngle) {
  const ship = state.ship;
  const speed = Math.hypot(ship.vx, ship.vy);
  const dirAngle = speed > 30 ? Math.atan2(ship.vy, ship.vx) : headingAngle;
  const lookahead = 180 + speed;
  const dirX = Math.cos(dirAngle);
  const dirY = Math.sin(dirAngle);
  let bestAlong = Infinity;
  let bestSide = 0;
  for (const rock of state.asteroids) {
    const dx = rock.x - ship.x;
    const dy = rock.y - ship.y;
    const d = Math.hypot(dx, dy);
    if (d > lookahead || d < 1) continue;
    // Along-track distance: how far ahead the rock sits on the ship's path.
    const along = dx * dirX + dy * dirY;
    if (along < 0) continue; // behind the ship
    // Cross-track distance: how far the rock sits off the ship's path.
    const cross = dirX * dy - dirY * dx;
    const clearance = Math.abs(cross) - rock.radius - SHIP.radius;
    if (clearance < 40 && along < bestAlong) {
      bestAlong = along;
      bestSide = cross;
    }
  }
  if (bestSide === 0) return 0;
  // The rock is off the path to one side: turn the other way. (Cross > 0
  // means the rock is clockwise from the direction of travel, so turn
  // counter-clockwise, and vice versa.)
  return bestSide > 0 ? -1 : 1;
}

// One arrival controller for every autopilot (mouse waypoint and screenshot
// runs share it, so their behaviour cannot drift apart). Steer toward a
// point and brake to a stop: the target speed comes from the braking
// distance, so the ship sheds speed as it closes in instead of arriving at
// 90 u/s and drifting straight past. `stopDist` is how close the ship needs
// to get (a station's dock approach wants more room than a planet's scan ring).
export function steerToPoint(state, tx, ty, stopDist) {
  const ship = state.ship;
  const dx = tx - ship.x;
  const dy = ty - ship.y;
  const dist = Math.hypot(dx, dy);
  const wanted = Math.atan2(dy, dx);
  let diff = wanted - ship.angle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const speed = Math.hypot(ship.vx, ship.vy);
  const maxSpeed = SHIP.maxSpeed * ship.maxSpeedMul;
  const velAngle = Math.atan2(ship.vy, ship.vx);
  let velDiff = wanted - velAngle;
  while (velDiff > Math.PI) velDiff -= Math.PI * 2;
  while (velDiff < -Math.PI) velDiff += Math.PI * 2;
  const needSteer = speed > 30 && Math.abs(velDiff) > 0.4;
  // Braking-distance speed: fast far away, creeping at the point. When the
  // velocity points the wrong way, the useful speed is halved: shed speed
  // first, then bend the vector, then re-accelerate. Thrusting at full speed
  // to bend a fast vector burns fuel for almost no turn, which is how the
  // ship used to run dry halfway to a station.
  const desired = Math.max(0, Math.min(maxSpeed, (dist - 40) * 0.9)) * (needSteer ? 0.5 : 1);
  // Brake first when too fast: in space nothing slows the ship down, so
  // excess speed has to be shed before the ship can steer at all. Braking
  // never thrusts at the same time.
  const brake = speed > desired + 10;
  let turn = Math.abs(diff) < 0.15 ? 0 : Math.sign(diff);
  const avoid = asteroidAvoidance(state, wanted);
  if (avoid !== 0) turn = avoid;
  // While dodging, thrust along the turned nose so the velocity actually
  // bends away from the rock: coasting keeps the old velocity and flies
  // straight into it. Dodging never brakes — the ship needs direction, not
  // less speed.
  const thrust = avoid !== 0
    ? speed < maxSpeed
    : !brake && Math.abs(diff) < 0.6 && speed < desired + 40 && (speed < desired || needSteer);
  return {
    turn,
    thrust,
    brake: avoid !== 0 ? false : brake,
    arrived: dist < stopDist,
  };
}

function steerAutopilot(state) {
  const ship = state.ship;
  const target = state.waypoint;
  if (!target) return { turn: 0, thrust: false, brake: false };
  // Arrival is a speed condition, not just a distance one: the waypoint
  // only clears once the ship is close AND slow, so it brakes to a stop on
  // the point instead of flashing past it at cruise speed. Stations want a
  // slower, closer arrival than open-space points.
  const isStation = target.kind === 'station';
  const stopDist = isStation ? 70 : 90;
  const stopSpeed = isStation ? 45 : 35;
  const speed = Math.hypot(ship.vx, ship.vy);
  const dist = gapBetween(target.x, target.y, ship.x, ship.y);
  if (dist < stopDist && speed < stopSpeed) {
    state.waypoint = null;
    return { turn: 0, thrust: false, brake: true };
  }
  const steer = steerToPoint(state, target.x, target.y, stopDist);
  return { turn: steer.turn, thrust: steer.thrust, brake: steer.brake };
}

/**
 * Advance the simulation one fixed step. `input` is { turn: -1|0|1, thrust,
 * brake, scan } from keyboard/mouse; autopilot overrides turn/thrust when a
 * waypoint is set. Returns an events bitmask for sounds and UI.
 */
export function stepWorld(state, input, dt) {
  state.events = EVENT_NONE;
  if (state.screen !== SCREEN_PLAY) return state.events;
  state.time += dt;
  state.clock -= dt;
  const ship = state.ship;
  if (ship.invulnerable > 0) ship.invulnerable -= dt;

  // Steering: autopilot (mouse waypoint) wins over keys while a waypoint is
  // set. A hand on the controls cancels it: steering, thrust or brake takes
  // over from the waypoint the moment the player touches it.
  if (input.turn !== 0 || input.thrust || input.brake) state.waypoint = null;
  let turn = input.turn;
  let thrust = input.thrust;
  let brake = input.brake;
  if (state.waypoint) {
    const auto = steerAutopilot(state);
    turn = auto.turn;
    thrust = auto.thrust;
    brake = auto.brake;
  }
  if (brake) {
    ship.vx *= Math.pow(0.12, dt);
    ship.vy *= Math.pow(0.12, dt);
    thrust = false;
  }
  ship.angle += turn * SHIP.turnSpeed * dt;
  ship.thrusting = false;
  if (thrust && ship.fuel > 0) {
    ship.vx += Math.cos(ship.angle) * SHIP.thrust * ship.thrustMul * dt;
    ship.vy += Math.sin(ship.angle) * SHIP.thrust * ship.thrustMul * dt;
    ship.fuel = Math.max(0, ship.fuel - SHIP.fuelBurn * dt);
    ship.thrusting = true;
  }
  const speed = Math.hypot(ship.vx, ship.vy);
  const maxSpeed = SHIP.maxSpeed * ship.maxSpeedMul;
  if (speed > maxSpeed) {
    ship.vx = (ship.vx / speed) * maxSpeed;
    ship.vy = (ship.vy / speed) * maxSpeed;
  }
  ship.x += ship.vx * dt;
  ship.y += ship.vy * dt;
  // Engine trail: the last few positions, for the wake behind the ship.
  ship.trail.unshift({ x: ship.x, y: ship.y });
  if (ship.trail.length > 36) ship.trail.length = 36;
  // Impact shake and sparks fade out.
  if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 32);
  for (const spark of state.sparks) {
    spark.x += spark.vx * dt;
    spark.y += spark.vy * dt;
    spark.life -= dt;
  }
  state.sparks = state.sparks.filter((spark) => spark.life > 0);
  // The Reach has an edge: bounce softly back inside.
  const margin = 120;
  if (ship.x < margin) { ship.x = margin; ship.vx = Math.abs(ship.vx) * 0.5; }
  if (ship.x > WORLD.size - margin) { ship.x = WORLD.size - margin; ship.vx = -Math.abs(ship.vx) * 0.5; }
  if (ship.y < margin) { ship.y = margin; ship.vy = Math.abs(ship.vy) * 0.5; }
  if (ship.y > WORLD.size - margin) { ship.y = WORLD.size - margin; ship.vy = -Math.abs(ship.vy) * 0.5; }

  for (const rock of state.asteroids) {
    rock.angle += rock.speed * dt;
    rock.rot += rock.spin * dt;
    rock.x = WORLD.size / 2 + Math.cos(rock.angle) * rock.orbit;
    rock.y = WORLD.size / 2 + Math.sin(rock.angle) * rock.orbit;
  }
  for (const anomaly of state.anomalies) anomaly.pulse += dt;

  // The Veil Star's corona: inside starRadius + 110 the hull burns and the
  // star's pressure pushes the ship back out. Planets orbit at 560+ from the
  // centre, so no survey route ever has to cross it — flying in is a choice.
  const centre = WORLD.size / 2;
  const starDist = gapBetween(ship.x, ship.y, centre, centre);
  if (starDist < WORLD.starRadius + 110) {
    ship.hull -= 10 * dt;
    const nx = (ship.x - centre) / (starDist || 1);
    const ny = (ship.y - centre) / (starDist || 1);
    ship.vx += nx * 300 * dt;
    ship.vy += ny * 300 * dt;
    if (state.time - state.lastHeatLogAt > 10) {
      logEntry(state, 'Corona heat — the star is burning the hull. Pull away!');
      state.lastHeatLogAt = state.time;
    }
    if (ship.hull <= 0) {
      ship.hull = 0;
      state.screen = SCREEN_LOSE;
      state.loseReason = 'The Kestrel burned up in the Veil Star’s corona.';
      state.events |= EVENT_OVER;
    }
  }
  if (state.screen !== SCREEN_PLAY) return state.events;

  // Docking: near a station, slow enough, and actually in need of service,
  // the ship refuels and repairs over time. The service gate keeps a full
  // ship from getting caught in a dock while it is trying to scan a nearby
  // planet; once docked it stays until it is nearly full. The speed gate
  // keeps a fast fly-by from counting as a dock.
  const near = nearestStation(state);
  const dockSpeed = Math.hypot(ship.vx, ship.vy);
  const needsService = ship.fuel < 95 || ship.hull < 95;
  const stayingDocked = state.dockedAt && (ship.fuel < 99.5 || ship.hull < 99.5);
  const wasDocked = state.dockedAt;
  state.dockedAt = near.distance < SHIP.dockRange && dockSpeed < 90 && (needsService || stayingDocked)
    ? near.station
    : null;
  if (state.dockedAt) {
    // Park the ship while it is serviced.
    ship.vx *= Math.pow(0.02, dt);
    ship.vy *= Math.pow(0.02, dt);
    if (!wasDocked && state.time - state.lastDockLogAt > 25) {
      logEntry(state, `Docked at ${state.dockedAt.name} — refuelling and repairs underway.`);
      state.lastDockLogAt = state.time;
      state.events |= EVENT_DOCKED;
    }
    ship.fuel = Math.min(ship.fuelMax, ship.fuel + 26 * dt);
    ship.hull = Math.min(SHIP.hullMax, ship.hull + 9 * dt);
    if (state.scan) state.scan = null;
  }

  // Scanning: hold the scan key (or the scan button) near an unscanned body.
  // Letting go, or drifting just out of range, does not wipe the progress
  // at once: it decays slowly, and the scan ring holds a 25-unit tolerance
  // while a scan is already running, so a one-frame slip does not cost a
  // 95% scan.
  let target = scannableTarget(state);
  if (!target && state.scan && !state.scan.target.scanned) {
    const scanned = state.scan.target;
    const d = gapBetween(ship.x, ship.y, scanned.x, scanned.y) - scanned.radius;
    if (d < ship.scanRange + 25) target = scanned;
  }
  if (input.scan && target && !state.dockedAt) {
    if (!state.scan || state.scan.target !== target) state.scan = { target, progress: 0 };
    state.scan.progress += dt / ship.scanTime;
    if (state.scan.progress >= 1) completeScan(state, target);
  } else if (state.scan) {
    state.scan.progress -= dt * 0.45;
    if (state.scan.progress <= 0) state.scan = null;
  }

  // A win on this step is final: the asteroid and fuel checks below must not
  // overwrite it on the same frame.
  if (state.screen !== SCREEN_PLAY) return state.events;

  collideShipWithAsteroids(state);

  // Out of fuel and unable to drift into any station's service radius means
  // stranded: say so at once instead of leaving the ship dead until the clock.
  if (ship.fuel <= 0 && !state.dockedAt && !canCoastToStation(state)) {
    state.screen = SCREEN_LOSE;
    state.loseReason = 'Out of fuel, adrift far from any station. The survey ends here.';
    state.events |= EVENT_OVER;
  }
  // The clock running out ends the survey.
  if (state.clock <= 0 && state.screen === SCREEN_PLAY) {
    state.clock = 0;
    state.screen = SCREEN_LOSE;
    state.loseReason = `Time ran out with ${state.surveyed} of ${state.totalTargets} sites charted.`;
    state.events |= EVENT_OVER;
  }
  return state.events;
}

/**
 * Buy a Station Bay upgrade while docked. Returns true when the purchase
 * went through, false when the ship is not docked, already owns it, or
 * cannot pay. The costs are in credits plus one resource, so ore, data and
 * credits all matter to the final run, not just the clock.
 */
export function buyUpgrade(state, index) {
  const upgrade = UPGRADES[index];
  if (!upgrade || !state.dockedAt) return false;
  const ship = state.ship;
  if (ship.upgrades[upgrade.id]) return false;
  const cost = upgrade.cost;
  const resourceKey = cost.ore ? 'ore' : 'data';
  const resourceCost = cost.ore || cost.data || 0;
  if (state.resources.credits < cost.credits || state.resources[resourceKey] < resourceCost) {
    logEntry(state, `Station Bay: not enough for the ${upgrade.name} (needs ${cost.credits} cr + ${resourceCost} ${resourceKey}).`);
    return false;
  }
  state.resources.credits -= cost.credits;
  state.resources[resourceKey] -= resourceCost;
  ship.upgrades[upgrade.id] = true;
  if (upgrade.id === 'tank') {
    ship.fuelMax += 40;
    ship.fuel = ship.fuelMax;
  } else if (upgrade.id === 'scanner') {
    ship.scanTime = 1.4;
    ship.scanRange += 55;
  } else if (upgrade.id === 'thrusters') {
    ship.thrustMul = 1.2;
    ship.maxSpeedMul = 1.2;
  }
  logEntry(state, `Station Bay: fitted the ${upgrade.name} — ${upgrade.desc}.`);
  state.events |= EVENT_DOCKED;
  return true;
}

export function resetWorld(state) {
  const fresh = createWorld(state.seed);
  Object.keys(fresh).forEach((key) => { state[key] = fresh[key]; });
}
