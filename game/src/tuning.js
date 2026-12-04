// tuning.js — every number that shapes how Starlight Surveyor plays.
// One flat table so a balance change is a single edit, never a hunt.
export const TUNE = {
  worldSize: 6400,
  viewW: 1280,
  viewH: 720,

  clockSeconds: 270,
  fuelMax: 100,
  fuelBurn: 3.8, // per second of thrust
  hullMax: 100,

  starRadius: 170,
  coronaRadius: 280, // star radius + 110: inside this the hull cooks
  coronaDamage: 8, // hull per second inside the corona
  coronaShove: 150, // outward push, units per second squared

  scanRange: 190, // from a site's surface, not its centre
  scanRangeBonus: 55,
  scanTime: 2.5, // seconds of holding to chart a site
  scanTimeFast: 1.4,
  scanDecay: 0.45, // progress lost per second when the hold breaks
  scanSlack: 25, // extra range tolerated while a scan is already running

  dockRange: 130,
  dockSpeed: 90, // must be slower than this to dock
  dockFuelRate: 25, // fuel per second while docked
  dockRepairRate: 20, // hull per second while docked
  dockedReadyFuel: 96, // autopilot only leaves once fuel is at least this
  dockedReadyHull: 96,

  maxSpeed: 420,
  thrustAccel: 260,
  turnRate: 3.4, // radians per second
  brakeDecel: 320,
  shipRadius: 14,

  hitDamage: 14,
  hitImmunity: 1.2, // seconds of protection after one asteroid strike
  beltRadii: [1500, 2650],
  beltWidth: 130,
  rocksPerBelt: 70,

  planetScore: 100,
  anomalyScore: 150,
  relicBonus: 500, // each relic, in the win breakdown
  timeBonusPerSecond: 2,

  // Station Bay prices, all paid at a station while docked.
  tankCost: { credits: 120, ore: 20 },
  tankFuelBonus: 40,
  scannerCost: { credits: 140, data: 25 },
  thrusterCost: { credits: 160, ore: 30 },
  thrusterBoost: 1.2, // thrust and top speed multiplier

  lowFuelAt: 35, // below this the autopilot heads for a station
  refuelAt: 55, // below this the survey driver refuels before starting a leg
};

// Layout of the fixed HUD pieces, in 1280x720 logical pixels.
export const LAYOUT = {
  hudH: 56,
  logX: 16,
  logY: 64,
  logW: 420,
  logMaxLines: 5,
  minimap: { x: 1056, y: 452, w: 200, h: 200 },
  scanButton: { x: 1024, y: 398, w: 132, h: 34 },
};
