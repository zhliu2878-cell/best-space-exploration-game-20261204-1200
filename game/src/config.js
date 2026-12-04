// Starlight Surveyor — every number the game tunes lives here.
// The view is a fixed 1280x720 logical stage; the renderer stretches it to
// fit the window, so nothing below depends on the real screen size.
// The Reach itself is one square star system, 6400 units on a side.
export const VIEW = { width: 1280, height: 720 };
export const WORLD = { size: 6400, starRadius: 170 };

// One simulation tick: the world advances in 60ths of a second.
export const STEP = 1 / 60;

// The Kestrel: how she turns, burns and takes a hit. Fuel is the run's
// real currency — thrust is the only thing that spends it, and stations are
// the only thing that gives it back.
export const SHIP = {
  radius: 16,
  turnSpeed: 3.4, // radians per second
  thrust: 260, // acceleration in units per second squared
  maxSpeed: 420,
  fuelBurn: 3.8, // fuel per second of thrust
  fuelMax: 100,
  hullMax: 100,
  scanRange: 190, // how far from a body's surface a scan still works
  scanTime: 2.5, // seconds of holding the scan to chart one site
  dockRange: 130, // distance from a station centre that counts as docked
};

// The survey itself: chart every world before the clock dies.
export const MISSION = {
  duration: 270, // seconds on the mission clock
  planets: 8,
  anomalies: 3,
};

// Station Bay refits, bought while docked. Each one costs credits plus one
// cargo — the survey's earnings buy the rest of the run.
export const UPGRADES = [
  { id: 'tank', name: 'Aux Fuel Tank', key: '1', cost: { credits: 120, ore: 20 }, desc: 'Fuel capacity +40, tank refilled' },
  { id: 'scanner', name: 'Deep-Range Scanner', key: '2', cost: { credits: 140, data: 25 }, desc: 'Scan 2.5s → 1.4s, range +55' },
  { id: 'thrusters', name: 'Vector Thrusters', key: '3', cost: { credits: 160, ore: 30 }, desc: 'Thrust & top speed +20%' },
];

// Eight world flavours. `ore`/`data` are what a completed scan pays out;
// `blurb` is the line the discovery log prints when the world is charted.
export const PLANET_TYPES = {
  ember: { name: 'Ember', color: '#e8632c', glow: '#ff9a4d', ore: 26, data: 8, blurb: 'Basalt plains, still warm from the star.' },
  verdant: { name: 'Verdant', color: '#4da34d', glow: '#8fe388', ore: 14, data: 16, blurb: 'Lichen seas under a thin green sky.' },
  frost: { name: 'Frost', color: '#bcd8e8', glow: '#e8f4ff', ore: 18, data: 12, blurb: 'Ice canyons glittering with trapped gas.' },
  rust: { name: 'Rust', color: '#b0502e', glow: '#e08a5a', ore: 30, data: 6, blurb: 'Iron dunes and a dead riverbed.' },
  tide: { name: 'Tide', color: '#3f8fd2', glow: '#7cc4f2', ore: 10, data: 20, blurb: 'A world ocean, one island, endless rain.' },
  ringed: { name: 'Halo', color: '#d8b25e', glow: '#f2d894', ore: 22, data: 14, blurb: 'A gas giant wearing a ring of bright ice.' },
  ash: { name: 'Ash', color: '#8a8a92', glow: '#c9c9d4', ore: 34, data: 4, blurb: 'Grey dust, old craters, a silent beacon.' },
  bloom: { name: 'Bloom', color: '#a86fd2', glow: '#d3a6f2', ore: 12, data: 24, blurb: 'Spore clouds drift over violet reefs.' },
};

export const STATIONS = [
  { name: 'Haven Station', blurb: 'Home port. Refuel and repair here.' },
  { name: 'Farwatch Outpost', blurb: 'A listening post at the edge of the Reach.' },
];

export const ANOMALY_NAMES = ['Whisper Signal', 'Derelict Ark', 'Starlight Choir'];

// Interface colours. `space` is the void behind everything; `panel` is the
// translucent dark the HUD cards sit on.
export const PALETTE = {
  space: '#05060f',
  panel: 'rgba(10, 16, 32, 0.82)',
  panelEdge: '#2c3d63',
  text: '#e8eefc',
  muted: '#93a3c4',
  accent: '#ffd166',
  fuel: '#ffb454',
  hull: '#5ee08a',
  ore: '#e8a34d',
  data: '#6fc3ff',
  relic: '#d3a6f2',
  danger: '#ff5d5d',
  scan: '#7cf2c8',
};

export const BEST_KEY = 'starlight-surveyor.best';
export const DEFAULT_SEED = 7;

// The on-screen SCAN button, in view coordinates. One rectangle, three
// users: the renderer draws it, the click router checks it, and the mouse
// input only scans while the pointer is held on it.
export const SCAN_BUTTON = { x: VIEW.width - 228, y: VIEW.height - 306, w: 120, h: 34 };
