// Every pixel the player sees: the star system, the ship, the HUD and the
// screens. Planets are painted once onto offscreen sprites when a world is
// built; each frame then draws the visible slice of the Reach plus the
// interface panels on top.
import { PALETTE, PLANET_TYPES, SCAN_BUTTON, SHIP, UPGRADES, VIEW, WORLD } from './config.js';
import { SCREEN_LOSE, SCREEN_PAUSE, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN, canCoastToStation, clockText, scannableTarget, surveyPercent } from './world.js';

// Planet sprites, keyed by seed and planet id, so a new system never draws
// the previous system's worlds.
const planetSprites = new Map();

// A radial glow baked once onto an offscreen canvas, then stamped with
// drawImage wherever it is needed. Building the gradient every frame is the
// most expensive thing the background does — and a glow is a glow at any scale.
function glowCanvas(stops, radius) {
  const size = Math.ceil(radius * 2);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  const gradient = g.createRadialGradient(radius, radius, 0, radius, radius, radius);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  g.fillStyle = gradient;
  g.fillRect(0, 0, size, size);
  return canvas;
}

// The Veil Star: halo and core in one sprite, since its light never changes.
const STAR_HALO = WORLD.starRadius * 2.4;
const starArt = (() => {
  const size = Math.ceil(STAR_HALO * 2);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  const c = STAR_HALO;
  const halo = g.createRadialGradient(c, c, 0, c, c, STAR_HALO);
  halo.addColorStop(0, 'rgba(255,214,120,0.55)');
  halo.addColorStop(0.35, 'rgba(255,150,60,0.16)');
  halo.addColorStop(1, 'rgba(255,150,60,0)');
  g.fillStyle = halo;
  g.beginPath();
  g.arc(c, c, STAR_HALO, 0, Math.PI * 2);
  g.fill();
  const core = g.createRadialGradient(c - 40, c - 40, 10, c, c, WORLD.starRadius);
  core.addColorStop(0, '#fff6d8');
  core.addColorStop(0.6, '#ffb347');
  core.addColorStop(1, '#e8632c');
  g.fillStyle = core;
  g.beginPath();
  g.arc(c, c, WORLD.starRadius, 0, Math.PI * 2);
  g.fill();
  return canvas;
})();

// The ship's soft glow, one sprite stamped under the hull.
const shipGlow = glowCanvas([[0, 'rgba(124,242,200,0.20)'], [1, 'rgba(124,242,200,0)']], 44);

// Nebula glows, one sprite per colour, drawn scaled to the nebula's radius.
const nebulaArt = new Map();
function nebulaFor(color) {
  let sprite = nebulaArt.get(color);
  if (!sprite) {
    sprite = glowCanvas([[0, color], [1, 'rgba(0,0,0,0)']], 128);
    nebulaArt.set(color, sprite);
  }
  return sprite;
}

function rgbParts(hex) {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function shadeUp(hex, amount) {
  const [r, g, b] = rgbParts(hex);
  const mix = (c) => Math.round(c + (255 - c) * amount);
  return `rgb(${mix(r)},${mix(g)},${mix(b)})`;
}

function shadeDown(hex, amount) {
  const [r, g, b] = rgbParts(hex);
  const mix = (c) => Math.round(c * (1 - amount));
  return `rgb(${mix(r)},${mix(g)},${mix(b)})`;
}

// A planet's baked sprite: atmosphere glow, ring (far half behind the body,
// near half in front), lit body with surface marks, night-side shading and a
// rim light on the star-facing side.
function planetArt(planet, seed) {
  const cached = planetSprites.get(`${seed}:${planet.id}`);
  if (cached) return cached;
  const type = PLANET_TYPES[planet.typeKey];
  // The ring's outer ellipse reaches ~2.0 radii sideways once rotated, so a
  // ringed planet's canvas needs room proportional to its radius, not a flat
  // 34 px, or the ring is sliced off at the edges.
  const pad = planet.ring ? Math.ceil(planet.radius * 1.25) + 12 : 12;
  const size = (planet.radius + pad) * 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const r = planet.radius;
  // The light comes from the Veil Star at the centre of the Reach, so the
  // lit side of every planet faces the star instead of a fixed top-left.
  const toStarX = WORLD.size / 2 - planet.x;
  const toStarY = WORLD.size / 2 - planet.y;
  const toStarLen = Math.hypot(toStarX, toStarY) || 1;
  const lx = toStarX / toStarLen;
  const ly = toStarY / toStarLen;
  // Atmosphere glow.
  const [gr, gg, gb] = rgbParts(type.glow);
  const glow = g.createRadialGradient(cx, cy, r * 0.7, cx, cy, r + pad);
  glow.addColorStop(0, `rgba(${gr},${gg},${gb},0.30)`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, size, size);
  // The ring's far half goes behind the planet, the near half in front of
  // it: two arcs around the body, not one ellipse drawn over the top.
  const ringBack = () => {
    g.save();
    g.translate(cx, cy);
    g.rotate(-0.42);
    g.strokeStyle = 'rgba(240,220,170,0.75)';
    g.lineWidth = 7;
    g.beginPath();
    g.ellipse(0, 0, r * 1.85, r * 0.5, 0, Math.PI, Math.PI * 2);
    g.stroke();
    g.strokeStyle = 'rgba(240,220,170,0.35)';
    g.lineWidth = 3;
    g.beginPath();
    g.ellipse(0, 0, r * 2.15, r * 0.62, 0, Math.PI, Math.PI * 2);
    g.stroke();
    g.restore();
  };
  const ringFront = () => {
    g.save();
    g.translate(cx, cy);
    g.rotate(-0.42);
    g.strokeStyle = 'rgba(240,220,170,0.75)';
    g.lineWidth = 7;
    g.beginPath();
    g.ellipse(0, 0, r * 1.85, r * 0.5, 0, 0, Math.PI);
    g.stroke();
    g.strokeStyle = 'rgba(240,220,170,0.35)';
    g.lineWidth = 3;
    g.beginPath();
    g.ellipse(0, 0, r * 2.15, r * 0.62, 0, 0, Math.PI);
    g.stroke();
    g.restore();
  };
  if (planet.ring) ringBack();
  const body = g.createRadialGradient(cx + lx * r * 0.35, cy + ly * r * 0.4, r * 0.1, cx, cy, r);
  body.addColorStop(0, shadeUp(type.color, 0.45));
  body.addColorStop(0.55, type.color);
  body.addColorStop(1, shadeDown(type.color, 0.45));
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fillStyle = body;
  g.fill();
  // Surface marks.
  for (const spot of planet.spots) {
    const sx = cx + Math.cos(spot.angle) * spot.dist * r;
    const sy = cy + Math.sin(spot.angle) * spot.dist * r;
    g.beginPath();
    g.arc(sx, sy, spot.size, 0, Math.PI * 2);
    g.fillStyle = spot.shade;
    g.fill();
  }
  // Night side shading, away from the star.
  const shade = g.createLinearGradient(cx + lx * r, cy + ly * r, cx - lx * r, cy - ly * r);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,10,0.42)');
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fillStyle = shade;
  g.fill();
  if (planet.ring) ringFront();
  // Rim light on the star-facing side.
  const rimAngle = Math.atan2(ly, lx);
  g.beginPath();
  g.arc(cx, cy, r - 0.5, rimAngle - 0.8, rimAngle + 0.8);
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  g.lineWidth = 2;
  g.stroke();
  const sprite = { canvas, size, pad };
  planetSprites.set(`${seed}:${planet.id}`, sprite);
  return sprite;
}

// The camera keeps the ship centred, clamped inside the Reach.
function viewCamera(state) {
  const ship = state.ship;
  const x = Math.max(0, Math.min(WORLD.size - VIEW.width, ship.x - VIEW.width / 2));
  const y = Math.max(0, Math.min(WORLD.size - VIEW.height, ship.y - VIEW.height / 2));
  return { x, y };
}

function paintBackground(ctx, state, camera) {
  ctx.fillStyle = PALETTE.space;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  // Parallax starfields: three layers tiled across the viewport, drifting
  // at a fraction of the camera, so the Reach has depth instead of a flat sheet.
  const wrap = (value, size) => ((value % size) + size) % size;
  for (const layer of state.parallax) {
    for (const star of layer.stars) {
      const sx = wrap(star.x - camera.x * layer.factor, VIEW.width);
      const sy = wrap(star.y - camera.y * layer.factor, VIEW.height);
      const twinkle = 0.55 + 0.45 * Math.sin(state.time * 1.5 + star.twinkle);
      ctx.globalAlpha = 0.85 * twinkle;
      ctx.fillStyle = star.color;
      ctx.fillRect(sx, sy, star.size, star.size);
    }
  }
  ctx.globalAlpha = 1;
  for (const nebula of state.nebulae) {
    const sx = nebula.x - camera.x;
    const sy = nebula.y - camera.y;
    if (sx < -nebula.radius || sx > VIEW.width + nebula.radius || sy < -nebula.radius || sy > VIEW.height + nebula.radius) continue;
    const sprite = nebulaFor(nebula.color);
    ctx.drawImage(sprite, sx - nebula.radius, sy - nebula.radius, nebula.radius * 2, nebula.radius * 2);
  }
  // World stars: fixed colours by brightness bucket, alpha for the twinkle
  // — no per-star rgba string built every frame.
  for (const star of state.stars) {
    const sx = star.x - camera.x;
    const sy = star.y - camera.y;
    if (sx < 0 || sx > VIEW.width || sy < 0 || sy > VIEW.height) continue;
    const twinkle = 0.55 + 0.45 * Math.sin(state.time * 1.5 + star.twinkle);
    ctx.globalAlpha = 0.85 * twinkle;
    ctx.fillStyle = star.size < 1.4 ? '#e6eeff' : star.size < 2.0 ? '#cfe0ff' : '#ffe9c4';
    ctx.fillRect(sx, sy, star.size, star.size);
  }
  ctx.globalAlpha = 1;
  // Orbit rings, faint, so the map reads as a system. A ring is only drawn
  // when its circle can touch the viewport.
  const starX = WORLD.size / 2 - camera.x;
  const starY = WORLD.size / 2 - camera.y;
  ctx.strokeStyle = 'rgba(150,175,230,0.16)';
  ctx.lineWidth = 1;
  for (const planet of state.planets) {
    if (starX + planet.orbit < 0 || starX - planet.orbit > VIEW.width ||
        starY + planet.orbit < 0 || starY - planet.orbit > VIEW.height) continue;
    ctx.beginPath();
    ctx.arc(starX, starY, planet.orbit, 0, Math.PI * 2);
    ctx.stroke();
  }
  // The Veil Star, stamped from its cached sprite (skipped when offscreen).
  if (starX >= -STAR_HALO && starX <= VIEW.width + STAR_HALO &&
      starY >= -STAR_HALO && starY <= VIEW.height + STAR_HALO) {
    ctx.drawImage(starArt, starX - STAR_HALO, starY - STAR_HALO);
    // The corona line: inside this ring the star burns the hull.
    ctx.strokeStyle = 'rgba(255,93,93,0.30)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([8, 10]);
    ctx.beginPath();
    ctx.arc(starX, starY, WORLD.starRadius + 110, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

// A centred text label on a small dark chip, so names stay readable over
// bright planets and nebulae.
function paintTag(ctx, text, x, y, color) {
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(5,8,18,0.7)';
  const width = ctx.measureText(text).width;
  ctx.fillRect(x - width / 2 - 6, y - 11, width + 12, 17);
  ctx.fillStyle = color || PALETTE.text;
  ctx.fillText(text, x, y + 2);
}

function paintStation(ctx, state, station, camera) {
  const sx = station.x - camera.x;
  const sy = station.y - camera.y;
  if (sx < -160 || sx > VIEW.width + 160 || sy < -160 || sy > VIEW.height + 160) return;
  // The dock ring: slow down inside it to dock. It pulses while the ship
  // is being serviced here.
  const dockedHere = state.dockedAt === station;
  ctx.strokeStyle = dockedHere ? 'rgba(124,242,200,0.9)' : 'rgba(200,210,232,0.45)';
  ctx.lineWidth = dockedHere ? 2.5 : 1.5;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.arc(sx, sy, SHIP.dockRange, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(state.time * 0.25);
  ctx.fillStyle = '#c8d2e8';
  ctx.fillRect(-26, -6, 52, 12);
  ctx.fillStyle = '#5f7fb8';
  ctx.fillRect(-8, -20, 16, 40);
  ctx.fillStyle = '#ffd166';
  ctx.beginPath();
  ctx.arc(0, 0, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  paintTag(ctx, station.name, sx, sy - 34, '#c8d2e8');
}

function paintShip(ctx, state, camera) {
  const ship = state.ship;
  const sx = ship.x - camera.x;
  const sy = ship.y - camera.y;
  // Engine trail: the wake behind the ship, fading with age.
  if (ship.trail.length > 1) {
    for (let i = 1; i < ship.trail.length; i += 1) {
      const alpha = 0.45 * (1 - i / ship.trail.length);
      ctx.strokeStyle = `rgba(124,196,242,${alpha.toFixed(2)})`;
      ctx.lineWidth = 2.5 * (1 - i / ship.trail.length) + 0.5;
      ctx.beginPath();
      ctx.moveTo(ship.trail[i - 1].x - camera.x, ship.trail[i - 1].y - camera.y);
      ctx.lineTo(ship.trail[i].x - camera.x, ship.trail[i].y - camera.y);
      ctx.stroke();
    }
  }
  // Soft glow so the ship is easy to find against the dark.
  ctx.drawImage(shipGlow, sx - 44, sy - 44);
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(ship.angle);
  if (ship.thrusting) {
    // Deterministic flicker (a sine of the clock), so a screenshot frame
    // never catches a random flame length.
    const flicker = 14 + Math.sin(state.time * 47) * 5;
    const flame = ctx.createLinearGradient(-14, 0, -14 - flicker, 0);
    flame.addColorStop(0, 'rgba(255,220,120,0.95)');
    flame.addColorStop(1, 'rgba(255,110,40,0)');
    ctx.fillStyle = flame;
    ctx.beginPath();
    ctx.moveTo(-12, -5);
    ctx.lineTo(-14 - flicker, 0);
    ctx.lineTo(-12, 5);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#dfe6f5';
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(20, 0);
  ctx.lineTo(-12, -11);
  ctx.lineTo(-6, 0);
  ctx.lineTo(-12, 11);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#3f6fd2';
  ctx.beginPath();
  ctx.moveTo(14, 0);
  ctx.lineTo(-4, -6);
  ctx.lineTo(-4, 6);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#7cf2c8';
  ctx.beginPath();
  ctx.arc(6, 0, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // Velocity vector: a faint arrow along the drift, so the pilot can see
  // where the ship is actually going in drag-free space.
  const speed = Math.hypot(ship.vx, ship.vy);
  if (speed > 30) {
    const vx = ship.vx / speed;
    const vy = ship.vy / speed;
    const len = Math.min(80, speed * 0.25);
    ctx.strokeStyle = 'rgba(232,238,252,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sx + vx * 22, sy + vy * 22);
    ctx.lineTo(sx + vx * (22 + len), sy + vy * (22 + len));
    ctx.stroke();
    const ax = sx + vx * (22 + len);
    const ay = sy + vy * (22 + len);
    ctx.fillStyle = 'rgba(232,238,252,0.5)';
    ctx.beginPath();
    ctx.moveTo(ax + vx * 8, ay + vy * 8);
    ctx.lineTo(ax - vy * 5, ay + vx * 5);
    ctx.lineTo(ax + vy * 5, ay - vx * 5);
    ctx.closePath();
    ctx.fill();
  }
  // Blinking red ring while the hull is briefly invulnerable after a hit.
  if (ship.invulnerable > 0 && Math.floor(state.time * 12) % 2 === 0) {
    ctx.strokeStyle = 'rgba(255,93,93,0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx, sy, SHIP.radius + 8, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function paintSparks(ctx, state, camera) {
  for (const spark of state.sparks) {
    const sx = spark.x - camera.x;
    const sy = spark.y - camera.y;
    if (sx < 0 || sx > VIEW.width || sy < 0 || sy > VIEW.height) continue;
    ctx.fillStyle = `rgba(255,180,80,${Math.max(0, spark.life * 2).toFixed(2)})`;
    ctx.fillRect(sx - 1.5, sy - 1.5, 3, 3);
  }
}

function paintScan(ctx, state, camera) {
  if (!state.scan) return;
  const target = state.scan.target;
  const sx = target.x - camera.x;
  const sy = target.y - camera.y;
  const progress = state.scan.progress;
  // The scan beam: a fan of light from the ship to the body, with motes
  // drifting along it, so the scan reads as something the ship is doing.
  const shipSx = state.ship.x - camera.x;
  const shipSy = state.ship.y - camera.y;
  const beam = ctx.createLinearGradient(shipSx, shipSy, sx, sy);
  beam.addColorStop(0, 'rgba(124,242,200,0.55)');
  beam.addColorStop(1, 'rgba(124,242,200,0.06)');
  ctx.strokeStyle = beam;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(shipSx, shipSy);
  ctx.lineTo(sx, sy);
  ctx.stroke();
  for (let i = 0; i < 5; i += 1) {
    const t = (state.time * 0.7 + i / 5) % 1;
    const mx = shipSx + (sx - shipSx) * t;
    const my = shipSy + (sy - shipSy) * t;
    ctx.fillStyle = 'rgba(220,255,240,0.85)';
    ctx.beginPath();
    ctx.arc(mx, my, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  const radius = target.radius + 26 + Math.sin(state.time * 6) * 4;
  ctx.strokeStyle = PALETTE.scan;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(sx, sy, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(sx, sy, radius + 8, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
  ctx.stroke();
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.scan;
  ctx.fillText(`SCANNING ${target.name.toUpperCase()} ${Math.round(progress * 100)}%`, sx, sy - radius - 16);
}

function paintWaypoint(ctx, state, camera) {
  if (!state.waypoint) return;
  const sx = state.waypoint.x - camera.x;
  const sy = state.waypoint.y - camera.y;
  ctx.strokeStyle = PALETTE.accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(sx, sy, 12 + Math.sin(state.time * 5) * 2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(sx - 18, sy);
  ctx.lineTo(sx - 6, sy);
  ctx.moveTo(sx + 6, sy);
  ctx.lineTo(sx + 18, sy);
  ctx.moveTo(sx, sy - 18);
  ctx.lineTo(sx, sy - 6);
  ctx.moveTo(sx, sy + 6);
  ctx.lineTo(sx, sy + 18);
  ctx.stroke();
}

// --- Shared HUD geometry -------------------------------------------------
// The minimap rectangle and the click routing live here, next to the
// drawing, so the renderer and the input handler can never disagree about
// where a panel is: a minimap click used to be read as a main-viewport
// click, which put the waypoint thousands of units from the station that
// was clicked.

// The minimap's rectangle in view coordinates, with its world scale.
export function minimapRect() {
  const size = 196;
  return {
    x0: VIEW.width - size - 16,
    y0: VIEW.height - size - 16,
    size,
    scale: size / WORLD.size,
  };
}

// A minimap click (view coordinates) as a world point, clamped inside the Reach.
export function minimapWorldPoint(viewX, viewY) {
  const { x0, y0, scale } = minimapRect();
  return {
    x: Math.max(0, Math.min(WORLD.size, (viewX - x0) / scale)),
    y: Math.max(0, Math.min(WORLD.size, (viewY - y0) / scale)),
  };
}

// Is a view point inside the minimap panel (including its border)?
export function pointInMinimap(viewX, viewY) {
  const { x0, y0, size } = minimapRect();
  return viewX >= x0 - 8 && viewX <= x0 + size + 8 && viewY >= y0 - 8 && viewY <= y0 + size + 8;
}

// A minimap click as an autopilot waypoint: a click on a marker snaps to
// that site (stations first), a click on empty map uses the minimap's own scale.
export function minimapWaypoint(state, viewX, viewY) {
  const point = minimapWorldPoint(viewX, viewY);
  const snapRadius = 8 / minimapRect().scale; // 8 view pixels, in world units
  for (const group of [state.stations, [...state.planets, ...state.anomalies]]) {
    let best = null;
    let bestDistance = Infinity;
    for (const site of group) {
      const d = Math.hypot(site.x - point.x, site.y - point.y);
      if (d < bestDistance) { bestDistance = d; best = site; }
    }
    if (best && bestDistance < snapRadius) return { x: best.x, y: best.y, kind: best.kind };
  }
  return point;
}

// The discovery log's rectangle, so the click handler knows where it is.
// The panel shows at most 5 entries, so its height is counted from the same 5.
export function logPanelRect(state) {
  return { x: 16, y: 84, w: 430, h: 26 + Math.min(5, state.log.length) * 20 };
}

// The Station Bay panel, shown while docked: three upgrade rows under a header.
// Shared by the drawing, the click handler and the buy keys.
export function bayRect() {
  return { x: 16, y: 452, w: 380, h: 204 };
}

// Which upgrade row (0, 1, 2) a view point falls on while docked, or -1.
export function bayButtonAt(state, viewX, viewY) {
  if (!state.dockedAt) return -1;
  const bay = bayRect();
  const rowY = bay.y + 34;
  const rowH = 52;
  if (viewX < bay.x + 8 || viewX > bay.x + bay.w - 8) return -1;
  for (let i = 0; i < UPGRADES.length; i += 1) {
    if (viewY >= rowY + i * rowH && viewY < rowY + (i + 1) * rowH - 4) return i;
  }
  return -1;
}

// Classify a click in view coordinates: 'scan' (the SCAN button, only while
// it is actually shown), 'bay' (the Station Bay while docked), 'minimap',
// 'panel' (top bar, log, hint strip — interface, not space) or 'world'.
export function classifyClick(state, viewX, viewY) {
  const target = scannableTarget(state);
  if (target && !state.dockedAt &&
      viewX >= SCAN_BUTTON.x && viewX <= SCAN_BUTTON.x + SCAN_BUTTON.w &&
      viewY >= SCAN_BUTTON.y && viewY <= SCAN_BUTTON.y + SCAN_BUTTON.h) return 'scan';
  if (state.dockedAt) {
    const bay = bayRect();
    if (viewX >= bay.x && viewX <= bay.x + bay.w && viewY >= bay.y && viewY <= bay.y + bay.h) return 'bay';
  }
  if (pointInMinimap(viewX, viewY)) return 'minimap';
  if (viewY < 64) return 'panel';
  const log = logPanelRect(state);
  if (viewX >= log.x && viewX <= log.x + log.w && viewY >= log.y && viewY <= log.y + log.h) return 'panel';
  if (viewY >= VIEW.height - 40) return 'panel';
  return 'world';
}

function paintMinimap(ctx, state) {
  const { x0, y0, size, scale } = minimapRect();
  ctx.fillStyle = PALETTE.panel;
  ctx.fillRect(x0 - 8, y0 - 8, size + 16, size + 16);
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.lineWidth = 1;
  ctx.strokeRect(x0 - 8, y0 - 8, size + 16, size + 16);
  // The two asteroid belts, faint, so routes can be planned around them.
  ctx.strokeStyle = 'rgba(150,175,230,0.20)';
  for (const belt of [1500, 2650]) {
    ctx.beginPath();
    ctx.arc(x0 + WORLD.size / 2 * scale, y0 + WORLD.size / 2 * scale, belt * scale, 0, Math.PI * 2);
    ctx.stroke();
  }
  // The waypoint line: ship to waypoint, so the autopilot's plan is visible.
  if (state.waypoint) {
    ctx.strokeStyle = 'rgba(255,209,102,0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0 + state.ship.x * scale, y0 + state.ship.y * scale);
    ctx.lineTo(x0 + state.waypoint.x * scale, y0 + state.waypoint.y * scale);
    ctx.stroke();
  }
  ctx.fillStyle = '#ffb347';
  ctx.beginPath();
  ctx.arc(x0 + WORLD.size / 2 * scale, y0 + WORLD.size / 2 * scale, 4, 0, Math.PI * 2);
  ctx.fill();
  for (const planet of state.planets) {
    ctx.fillStyle = planet.scanned ? '#5ee08a' : PLANET_TYPES[planet.typeKey].color;
    ctx.beginPath();
    ctx.arc(x0 + planet.x * scale, y0 + planet.y * scale, planet.scanned ? 3 : 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const anomaly of state.anomalies) {
    const isLead = anomaly.id === state.leadTarget;
    ctx.fillStyle = anomaly.scanned ? '#5ee08a' : isLead ? '#ff7ad9' : '#d3a6f2';
    ctx.beginPath();
    ctx.arc(x0 + anomaly.x * scale, y0 + anomaly.y * scale, isLead ? 4.5 : 3, 0, Math.PI * 2);
    ctx.fill();
    if (isLead && !anomaly.scanned) {
      // The lead's pulsing ring, so it reads as a live signal, not a dot.
      ctx.strokeStyle = `rgba(255,122,217,${(0.5 + 0.4 * Math.sin(state.time * 4)).toFixed(2)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x0 + anomaly.x * scale, y0 + anomaly.y * scale, 8, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  // Stations are diamonds (◆), the lead is a magenta star (✦): two symbols,
  // two colours, no overlap with each other anywhere in the game.
  for (const station of state.stations) {
    const px = x0 + station.x * scale;
    const py = y0 + station.y * scale;
    ctx.fillStyle = '#7cf2c8';
    ctx.beginPath();
    ctx.moveTo(px, py - 5);
    ctx.lineTo(px + 5, py);
    ctx.lineTo(px, py + 5);
    ctx.lineTo(px - 5, py);
    ctx.closePath();
    ctx.fill();
  }
  // The viewport box, at the camera's true position and scale — not a fixed
  // 16×12 box on the ship, which drifted off the map at the edges.
  const camera = viewCamera(state);
  ctx.strokeStyle = 'rgba(232,238,252,0.5)';
  ctx.strokeRect(x0 + camera.x * scale, y0 + camera.y * scale, VIEW.width * scale, VIEW.height * scale);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(x0 + state.ship.x * scale, y0 + state.ship.y * scale, 3, 0, Math.PI * 2);
  ctx.fill();
  // Two legend items, right-aligned with room to spare at the canvas edge.
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillStyle = PALETTE.muted;
  ctx.fillText('◆ station  ·  ✦ lead', VIEW.width - 16, y0 - 12);
}

// Truncate a line to a pixel width with an ellipsis, never squashing it:
// canvas fillText with a maxWidth argument compresses the glyphs sideways.
function clipText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.floor((low + high + 1) / 2);
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= maxWidth) low = mid;
    else high = mid - 1;
  }
  return `${text.slice(0, low)}…`;
}

function paintBay(ctx, state) {
  if (!state.dockedAt) return;
  const bay = bayRect();
  ctx.fillStyle = PALETTE.panel;
  ctx.fillRect(bay.x, bay.y, bay.w, bay.h);
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.lineWidth = 1;
  ctx.strokeRect(bay.x, bay.y, bay.w, bay.h);
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.accent;
  ctx.fillText(`STATION BAY — ${state.dockedAt.name}`, bay.x + 12, bay.y + 20);
  const ship = state.ship;
  UPGRADES.forEach((upgrade, index) => {
    const rowY = bay.y + 34 + index * 52;
    const owned = ship.upgrades[upgrade.id];
    const cost = upgrade.cost;
    const resourceKey = cost.ore ? 'ore' : 'data';
    const resourceCost = cost.ore || cost.data || 0;
    const afford = state.resources.credits >= cost.credits && state.resources[resourceKey] >= resourceCost;
    ctx.fillStyle = owned ? 'rgba(94,224,138,0.10)' : afford ? 'rgba(124,242,200,0.07)' : 'rgba(0,0,0,0.25)';
    ctx.fillRect(bay.x + 8, rowY, bay.w - 16, 48);
    ctx.strokeStyle = owned ? 'rgba(94,224,138,0.5)' : 'rgba(255,255,255,0.18)';
    ctx.strokeRect(bay.x + 8, rowY, bay.w - 16, 48);
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = owned ? '#5ee08a' : PALETTE.text;
    ctx.fillText(`[${upgrade.key}] ${upgrade.name}`, bay.x + 16, rowY + 19);
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText(upgrade.desc, bay.x + 16, rowY + 37);
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillStyle = owned ? '#5ee08a' : afford ? PALETTE.accent : PALETTE.danger;
    ctx.fillText(owned ? 'OWNED' : `${cost.credits} cr + ${resourceCost} ${resourceKey}`, bay.x + bay.w - 16, rowY + 19);
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText(owned ? '' : `have ${state.resources.credits} cr · ${state.resources[resourceKey]} ${resourceKey}`, bay.x + bay.w - 16, rowY + 37);
  });
}

// A labelled meter: dark trough, coloured fill, outline, label left and
// value right, drawn inside the bar itself.
function meterBar(ctx, x, y, width, height, fraction, color, label, text) {
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(x, y, width, height);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, width * Math.max(0, Math.min(1, fraction)), height);
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, width, height);
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.text;
  ctx.fillText(label, x + 6, y + height - 5);
  ctx.textAlign = 'right';
  ctx.fillText(text, x + width - 6, y + height - 5);
}

function paintHud(ctx, state) {
  const ship = state.ship;
  // Top bar.
  ctx.fillStyle = PALETTE.panel;
  ctx.fillRect(0, 0, VIEW.width, 64);
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.beginPath();
  ctx.moveTo(0, 64.5);
  ctx.lineTo(VIEW.width, 64.5);
  ctx.stroke();
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.accent;
  ctx.fillText('SSV KESTREL', 16, 24);
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillStyle = PALETTE.muted;
  ctx.fillText(`Survey ${surveyPercent(state)}%  ·  ${state.surveyed}/${state.totalTargets} sites  ·  Score ${state.score}`, 16, 46);
  meterBar(ctx, 300, 12, 170, 20, ship.fuel / ship.fuelMax, PALETTE.fuel, 'FUEL', `${Math.round(ship.fuel)}%`);
  meterBar(ctx, 300, 36, 170, 20, ship.hull / SHIP.hullMax, PALETTE.hull, 'HULL', `${Math.round(ship.hull)}%`);
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.fillStyle = PALETTE.text;
  ctx.textAlign = 'left';
  ctx.fillText(`⬡ Ore ${state.resources.ore}`, 500, 27);
  ctx.fillStyle = PALETTE.data;
  ctx.fillText(`◈ Data ${state.resources.data}`, 500, 49);
  ctx.fillStyle = PALETTE.relic;
  ctx.fillText(`✦ Relics ${state.resources.relics}`, 660, 27);
  ctx.fillStyle = PALETTE.accent;
  ctx.fillText(`◉ ${state.resources.credits} cr`, 660, 49);
  ctx.textAlign = 'right';
  ctx.fillStyle = state.clock < 60 ? PALETTE.danger : PALETTE.text;
  ctx.font = '700 22px system-ui, sans-serif';
  ctx.fillText(`⏱ ${clockText(state)}`, VIEW.width - 16, 30);
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillStyle = PALETTE.muted;
  ctx.fillText('mission clock', VIEW.width - 16, 50);

  // Discovery log, left edge.
  const log = logPanelRect(state);
  const logX = log.x;
  const logY = log.y;
  ctx.fillStyle = PALETTE.panel;
  const logHeight = log.h;
  ctx.fillRect(logX, logY, log.w, logHeight);
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.strokeRect(logX, logY, log.w, logHeight);
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.accent;
  ctx.fillText('DISCOVERY LOG', logX + 10, logY + 17);
  ctx.font = '12px system-ui, sans-serif';
  state.log.slice(0, 5).forEach((entry, index) => {
    ctx.fillStyle = index === 0 ? PALETTE.text : PALETTE.muted;
    ctx.fillText(clipText(ctx, `› ${entry.text}`, 410), logX + 10, logY + 38 + index * 20);
  });

  paintMinimap(ctx, state);
  paintBay(ctx, state);

  // Context hint along the bottom.
  const target = scannableTarget(state);
  const inCorona = Math.hypot(ship.x - WORLD.size / 2, ship.y - WORLD.size / 2) < WORLD.starRadius + 110;
  let hint = '';
  if (state.dockedAt) hint = `Docked at ${state.dockedAt.name} — refuelling & repairing. Buy upgrades below, fly out when ready.`;
  else if (inCorona) hint = '⚠ CORONA HEAT — pull away from the star!';
  else if (ship.fuel <= 0 && canCoastToStation(state)) hint = 'Out of fuel — drifting toward a station. Brake (S) to slow down and dock.';
  else if (target) hint = `In scan range of ${target.name} — hold E (or hold SCAN) to chart it.`;
  else if (state.waypoint) hint = 'Autopilot engaged — click anywhere to retarget, or steer with ← →.';
  else hint = 'W / ↑ thrust · ← → steer · S brake · E scan · click a planet to autopilot · P pause';
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(5,8,18,0.65)';
  const hintWidth = ctx.measureText(hint).width;
  ctx.fillRect(VIEW.width / 2 - hintWidth / 2 - 12, VIEW.height - 34, hintWidth + 24, 24);
  ctx.fillStyle = PALETTE.text;
  ctx.fillText(hint, VIEW.width / 2, VIEW.height - 17);

  // Scan button, bottom-right above the minimap.
  if (target && !state.dockedAt) {
    const bx = SCAN_BUTTON.x;
    const by = SCAN_BUTTON.y;
    ctx.fillStyle = state.scan ? '#1d5c46' : '#0f7a54';
    ctx.fillRect(bx, by, SCAN_BUTTON.w, SCAN_BUTTON.h);
    ctx.strokeStyle = PALETTE.scan;
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, SCAN_BUTTON.w, SCAN_BUTTON.h);
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(state.scan ? 'SCANNING…' : 'HOLD SCAN  [E]', bx + SCAN_BUTTON.w / 2, by + 22);
  }
  // Low fuel warning, as a bottom alert bar above the hint strip: clear of
  // the log panel up top and of the minimap on the right.
  if (ship.fuel < 20 && !state.dockedAt) {
    const warn = '⚠ LOW FUEL — reach a station (◆ on the map)';
    ctx.font = '700 15px system-ui, sans-serif';
    const warnWidth = ctx.measureText(warn).width;
    ctx.fillStyle = Math.floor(state.time * 4) % 2 === 0 ? 'rgba(255,93,93,0.9)' : 'rgba(255,180,84,0.9)';
    ctx.fillRect(VIEW.width / 2 - warnWidth / 2 - 14, VIEW.height - 66, warnWidth + 28, 26);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#14060a';
    ctx.fillText(warn, VIEW.width / 2, VIEW.height - 48);
  }
}

function paintTitle(ctx, state, best) {
  ctx.fillStyle = 'rgba(4,6,14,0.60)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.accent;
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.fillText('A SURVEY OF THE VEIL REACH', VIEW.width / 2, 150);
  ctx.fillStyle = PALETTE.text;
  ctx.font = '800 64px system-ui, sans-serif';
  ctx.fillText('STARLIGHT', VIEW.width / 2, 225);
  ctx.fillText('SURVEYOR', VIEW.width / 2, 295);
  ctx.fillStyle = PALETTE.muted;
  ctx.font = '17px system-ui, sans-serif';
  ctx.fillText('Pilot the survey ship Kestrel. Chart 8 planets and 3 anomalies before the clock runs out.', VIEW.width / 2, 340);
  ctx.fillText('Fuel is a decision: every burn costs, and only the stations give it back.', VIEW.width / 2, 366);
  ctx.fillStyle = PALETTE.text;
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillText('W / ↑ thrust      ← → steer      S brake      E scan      click a planet to autopilot', VIEW.width / 2, 420);
  ctx.fillText('Hold E near a planet to scan it · dock at ◆ stations to refuel & repair · mind the asteroids', VIEW.width / 2, 448);
  ctx.fillStyle = Math.floor(state.time * 2) % 2 === 0 ? PALETTE.accent : PALETTE.text;
  ctx.font = '700 22px system-ui, sans-serif';
  ctx.fillText('— Press ENTER or click to launch —', VIEW.width / 2, 520);
  ctx.fillStyle = PALETTE.muted;
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillText('Press N for a new star system', VIEW.width / 2, 552);
  if (best > 0) {
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillText(`Best survey so far: ${best}%`, VIEW.width / 2, 584);
  }
}

function paintPause(ctx) {
  ctx.fillStyle = 'rgba(4,6,14,0.66)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.text;
  ctx.font = '800 52px system-ui, sans-serif';
  ctx.fillText('PAUSED', VIEW.width / 2, 330);
  ctx.font = '600 17px system-ui, sans-serif';
  ctx.fillStyle = PALETTE.muted;
  ctx.fillText('Press P or Esc to resume · M to mute', VIEW.width / 2, 372);
}

function paintEnd(ctx, state, won, best) {
  ctx.fillStyle = 'rgba(4,6,14,0.78)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  // A dark card behind the text, so no planet or starfield shows through
  // the numbers.
  ctx.fillStyle = 'rgba(8,12,26,0.92)';
  ctx.fillRect(VIEW.width / 2 - 330, 140, 660, 360);
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(VIEW.width / 2 - 330, 140, 660, 360);
  ctx.textAlign = 'center';
  ctx.fillStyle = won ? PALETTE.scan : PALETTE.danger;
  ctx.font = '800 52px system-ui, sans-serif';
  ctx.fillText(won ? 'SURVEY COMPLETE' : 'SURVEY FAILED', VIEW.width / 2, 210);
  ctx.fillStyle = PALETTE.text;
  ctx.font = '18px system-ui, sans-serif';
  if (won) ctx.fillText('Every world in the Veil Reach is charted. The Kestrel comes home a legend.', VIEW.width / 2, 256);
  else ctx.fillText(state.loseReason, VIEW.width / 2, 256);
  ctx.font = '700 20px system-ui, sans-serif';
  ctx.fillText(`Sites charted  ${state.surveyed}/${state.totalTargets}   ·   Score ${state.score}`, VIEW.width / 2, 320);
  ctx.font = '600 17px system-ui, sans-serif';
  ctx.fillStyle = PALETTE.muted;
  ctx.fillText(`Ore ${state.resources.ore}   ·   Data ${state.resources.data}   ·   Relics ${state.resources.relics}   ·   Credits ${state.resources.credits}`, VIEW.width / 2, 352);
  if (won && state.finalBonuses) {
    ctx.fillStyle = PALETTE.accent;
    ctx.font = '600 16px system-ui, sans-serif';
    ctx.fillText(`Time bonus +${state.finalBonuses.time}   ·   Resources +${state.finalBonuses.resources}   ·   Relics +${state.finalBonuses.relics}`, VIEW.width / 2, 384);
  }
  ctx.fillStyle = PALETTE.text;
  ctx.fillText(`Best survey: ${best}%`, VIEW.width / 2, 420);
  ctx.fillStyle = Math.floor(state.time * 2) % 2 === 0 ? PALETTE.accent : PALETTE.text;
  ctx.font = '700 20px system-ui, sans-serif';
  ctx.fillText('— Press R / ENTER or click to survey again —', VIEW.width / 2, 466);
  ctx.fillStyle = PALETTE.muted;
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillText('Press N for a new star system', VIEW.width / 2, 494);
}

// An offscreen objective's edge arrow: a triangle on the viewport rim
// pointing at it, so the pilot is never flying blind across the Reach.
function paintEdgeArrow(ctx, state, camera, tx, ty, color, label) {
  const sx = tx - camera.x;
  const sy = ty - camera.y;
  if (sx > 40 && sx < VIEW.width - 40 && sy > 80 && sy < VIEW.height - 60) return;
  const cx = VIEW.width / 2;
  const cy = VIEW.height / 2;
  const ang = Math.atan2(sy - cy, sx - cx);
  const ex = cx + Math.cos(ang) * (VIEW.width / 2 - 30);
  const ey = cy + Math.sin(ang) * (VIEW.height / 2 - 30);
  const px = Math.max(24, Math.min(VIEW.width - 24, ex));
  const py = Math.max(72, Math.min(VIEW.height - 48, ey));
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(ang);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(14, 0);
  ctx.lineTo(-8, -9);
  ctx.lineTo(-8, 9);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = color;
  ctx.fillText(label, px, py + 22);
}

export function render(ctx, state, best) {
  const camera = viewCamera(state);
  // Impact shake, deterministic (sines of the clock), so a screenshot frame
  // never catches a random offset.
  if (state.shake > 0) {
    camera.x += Math.sin(state.time * 47) * state.shake;
    camera.y += Math.cos(state.time * 39) * state.shake;
  }
  paintBackground(ctx, state, camera);
  // Asteroids, each with its own baked outline and a lit edge on the
  // star-facing side.
  for (const rock of state.asteroids) {
    const sx = rock.x - camera.x;
    const sy = rock.y - camera.y;
    if (sx < -40 || sx > VIEW.width + 40 || sy < -40 || sy > VIEW.height + 40) continue;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(rock.rot);
    ctx.fillStyle = rock.shade;
    ctx.beginPath();
    for (let i = 0; i < rock.verts.length; i += 1) {
      const a = (i / rock.verts.length) * Math.PI * 2;
      const rr = rock.radius * rock.verts[i];
      if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    const toStar = Math.atan2(WORLD.size / 2 - rock.y, WORLD.size / 2 - rock.x);
    ctx.strokeStyle = 'rgba(255,240,200,0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx, sy, rock.radius * 0.92, toStar - 0.6, toStar + 0.6);
    ctx.stroke();
  }
  // Stations.
  for (const station of state.stations) paintStation(ctx, state, station, camera);
  // Planets (culled when the whole sprite is offscreen).
  for (const planet of state.planets) {
    const sprite = planetArt(planet, state.seed);
    const sx = planet.x - camera.x - sprite.size / 2;
    const sy = planet.y - camera.y - sprite.size / 2;
    if (sx > VIEW.width || sx + sprite.size < 0 || sy > VIEW.height || sy + sprite.size < 0) continue;
    ctx.drawImage(sprite.canvas, sx, sy);
    if (planet.scanned) {
      ctx.strokeStyle = 'rgba(94,224,138,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(planet.x - camera.x, planet.y - camera.y, planet.radius + 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#5ee08a';
      ctx.font = '700 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✓ CHARTED', planet.x - camera.x, planet.y - camera.y - planet.radius - 14);
    } else {
      paintTag(ctx, planet.name, planet.x - camera.x, planet.y - camera.y - planet.radius - 12, '#dfe6f5');
    }
  }
  // Anomalies (culled when offscreen, ring and label included). Each of the
  // three looks different: ripples, a wreck, a harmonic ring.
  for (const anomaly of state.anomalies) {
    const sx = anomaly.x - camera.x;
    const sy = anomaly.y - camera.y;
    if (sx < -60 || sx > VIEW.width + 60 || sy < -60 || sy > VIEW.height + 60) continue;
    const pulse = 1 + 0.18 * Math.sin(anomaly.pulse * 3);
    if (anomaly.name === 'Whisper Signal') {
      // Pulsing concentric ripples, expanding and fading.
      for (let k = 0; k < 2; k += 1) {
        const phase = (state.time * 20 + k * 26) % 52;
        ctx.strokeStyle = `rgba(211,166,242,${(0.7 * (1 - phase / 52)).toFixed(2)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, anomaly.radius + phase, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (anomaly.name === 'Derelict Ark') {
      // A broken hull: an elongated outline with a blinking amber light.
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(0.5);
      ctx.strokeStyle = anomaly.scanned ? 'rgba(94,224,138,0.9)' : 'rgba(211,166,242,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-26, -6);
      ctx.lineTo(-10, -10);
      ctx.lineTo(18, -8);
      ctx.lineTo(26, 0);
      ctx.lineTo(14, 8);
      ctx.lineTo(-14, 6);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
      if (Math.floor(state.time * 2) % 2 === 0) {
        ctx.fillStyle = '#ffb347';
        ctx.beginPath();
        ctx.arc(sx + 10, sy - 6, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Starlight Choir: a rotating harmonic ring of three arcs.
      for (let k = 0; k < 3; k += 1) {
        const start = state.time * 0.8 + (k * Math.PI * 2) / 3;
        ctx.strokeStyle = 'rgba(211,166,242,0.85)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, anomaly.radius + 10, start, start + 1.1);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = anomaly.scanned ? 'rgba(94,224,138,0.9)' : 'rgba(211,166,242,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx, sy, anomaly.radius * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = anomaly.scanned ? '#5ee08a' : '#d3a6f2';
    ctx.beginPath();
    ctx.arc(sx, sy, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(anomaly.scanned ? `✓ ${anomaly.name}` : `? ${anomaly.name}`, sx, sy - anomaly.radius - 12);
    // The signal lead: a gold ring and a tag, so the next destination reads
    // on the map as well as in the log.
    if (anomaly.id === state.leadTarget) {
      ctx.strokeStyle = 'rgba(255,209,102,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx, sy, anomaly.radius + 14 + Math.sin(state.time * 4) * 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = PALETTE.accent;
      ctx.font = '700 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✦ LEAD', sx, sy - anomaly.radius - 28);
    }
  }
  paintWaypoint(ctx, state, camera);
  paintShip(ctx, state, camera);
  paintSparks(ctx, state, camera);
  paintScan(ctx, state, camera);
  // One edge arrow, highest priority first: the waypoint, the signal lead,
  // or the nearest station when the tanks are nearly dry.
  if (state.waypoint) {
    paintEdgeArrow(ctx, state, camera, state.waypoint.x, state.waypoint.y, PALETTE.accent, 'WAYPOINT');
  } else if (state.leadTarget) {
    const lead = state.anomalies.find((a) => a.id === state.leadTarget);
    if (lead && !lead.scanned) paintEdgeArrow(ctx, state, camera, lead.x, lead.y, '#ff7ad9', '✦ LEAD');
  } else if (state.ship.fuel < 20) {
    let nearest = null;
    let nearestD = Infinity;
    for (const station of state.stations) {
      const d = Math.hypot(station.x - state.ship.x, station.y - state.ship.y);
      if (d < nearestD) { nearestD = d; nearest = station; }
    }
    if (nearest) paintEdgeArrow(ctx, state, camera, nearest.x, nearest.y, '#7cf2c8', nearest.name.toUpperCase());
  }
  if (state.screen === SCREEN_PLAY || state.screen === SCREEN_PAUSE) paintHud(ctx, state);
  if (state.screen === SCREEN_TITLE) paintTitle(ctx, state, best);
  if (state.screen === SCREEN_PAUSE) paintPause(ctx);
  if (state.screen === SCREEN_WIN) paintEnd(ctx, state, true, best);
  if (state.screen === SCREEN_LOSE) paintEnd(ctx, state, false, best);
}

export function resizeCanvas(canvas) {
  // HiDPI: the backing store is scaled by the device pixel ratio (capped at
  // 2), the logical coordinates stay 1280×720, so text and thin lines stay
  // crisp on retina screens instead of going soft.
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = VIEW.width * dpr;
  canvas.height = VIEW.height * dpr;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const scale = Math.min(window.innerWidth / VIEW.width, window.innerHeight / VIEW.height);
  canvas.style.width = `${Math.floor(VIEW.width * scale)}px`;
  canvas.style.height = `${Math.floor(VIEW.height * scale)}px`;
}
