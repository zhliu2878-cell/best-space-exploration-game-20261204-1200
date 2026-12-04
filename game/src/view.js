// view.js — everything drawn on the canvas. World space for the system,
// screen space for the HUD. Rendering is deterministic: flicker comes from
// sin(state.time), never from Math.random, so a staged frame is stable.
import { TUNE, LAYOUT } from './tuning.js';
import { effScanRange, chartedCount, nearestStation, siteById } from './world.js';

const CX = TUNE.worldSize / 2;
const CY = TUNE.worldSize / 2;
const TAU = Math.PI * 2;
const VW = TUNE.viewW;
const VH = TUNE.viewH;

const spriteCache = new Map();

export function cameraFor(state) {
  const x = Math.max(0, Math.min(TUNE.worldSize - VW, state.ship.x - VW / 2));
  const y = Math.max(0, Math.min(TUNE.worldSize - VH, state.ship.y - VH / 2));
  return { x, y };
}

function worldToScreen(cam, x, y) {
  return { x: x - cam.x, y: y - cam.y };
}

export function screenToWorld(state, sx, sy) {
  const cam = cameraFor(state);
  return { x: sx + cam.x, y: sy + cam.y };
}

function onScreen(cam, x, y, margin) {
  return x > cam.x - margin && x < cam.x + VW + margin && y > cam.y - margin && y < cam.y + VH + margin;
}

function truncate(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(cut + '…').width > maxW) cut = cut.slice(0, -1);
  return cut + '…';
}

// ---- planet sprites ----------------------------------------------------------

function mulberry(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function planetSprite(state, planet) {
  const key = `${state.seed}:${planet.id}`;
  const hit = spriteCache.get(key);
  if (hit) return hit;
  const pad = planet.ring ? Math.ceil(planet.radius * 1.25) + 12 : 12;
  const size = (planet.radius + pad) * 2;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const c = cv.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const r = planet.radius;
  // Light comes from the star, so the lit side faces the system centre.
  const light = Math.atan2(CY - planet.y, CX - planet.x);
  const lx = Math.cos(light);
  const ly = Math.sin(light);

  if (planet.ring) {
    // Back half of the ring, behind the body.
    c.save();
    c.translate(cx, cy);
    c.rotate(-0.42);
    c.strokeStyle = 'rgba(232, 214, 160, 0.75)';
    c.lineWidth = 7;
    c.beginPath();
    c.ellipse(0, 0, r * 2.15, r * 0.52, 0, Math.PI, TAU);
    c.stroke();
    c.strokeStyle = 'rgba(232, 214, 160, 0.35)';
    c.lineWidth = 3;
    c.beginPath();
    c.ellipse(0, 0, r * 1.85, r * 0.44, 0, Math.PI, TAU);
    c.stroke();
    c.restore();
  }

  // Body: lit toward the star, shadowed away from it.
  const grad = c.createRadialGradient(cx - lx * r * 0.45, cy - ly * r * 0.45, r * 0.1, cx, cy, r * 1.05);
  grad.addColorStop(0, lighten(planet.color, 38));
  grad.addColorStop(0.55, planet.color);
  grad.addColorStop(1, shade(planet.color, -52));
  c.fillStyle = grad;
  c.beginPath();
  c.arc(cx, cy, r, 0, TAU);
  c.fill();
  // Craters and blotches, seeded per planet.
  const rng = mulberry(planet.craterSeed);
  for (let i = 0; i < 14; i++) {
    const a = rng() * TAU;
    const d = rng() * r * 0.72;
    const cr = 2 + rng() * r * 0.14;
    c.fillStyle = `rgba(0, 0, 0, ${0.1 + rng() * 0.16})`;
    c.beginPath();
    c.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, cr, 0, TAU);
    c.fill();
  }
  // Terminator: a soft dark wash on the far side.
  const dark = c.createRadialGradient(cx + lx * r * 0.7, cy + ly * r * 0.7, r * 0.2, cx + lx * r * 0.5, cy + ly * r * 0.5, r * 1.25);
  dark.addColorStop(0, 'rgba(0, 0, 10, 0.55)');
  dark.addColorStop(1, 'rgba(0, 0, 10, 0)');
  c.fillStyle = dark;
  c.beginPath();
  c.arc(cx, cy, r, 0, TAU);
  c.fill();

  if (planet.ring) {
    // Front half of the ring, in front of the body.
    c.save();
    c.translate(cx, cy);
    c.rotate(-0.42);
    c.strokeStyle = 'rgba(240, 224, 178, 0.9)';
    c.lineWidth = 7;
    c.beginPath();
    c.ellipse(0, 0, r * 2.15, r * 0.52, 0, 0, Math.PI);
    c.stroke();
    c.strokeStyle = 'rgba(240, 224, 178, 0.45)';
    c.lineWidth = 3;
    c.beginPath();
    c.ellipse(0, 0, r * 1.85, r * 0.44, 0, 0, Math.PI);
    c.stroke();
    c.restore();
  }
  spriteCache.set(key, { cv, half: size / 2 });
  return spriteCache.get(key);
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lighten(hex, amt) {
  const [r, g, b] = hexToRgb(hex);
  return `rgb(${Math.min(255, r + amt)}, ${Math.min(255, g + amt)}, ${Math.min(255, b + amt)})`;
}

function shade(hex, amt) {
  const [r, g, b] = hexToRgb(hex);
  return `rgb(${Math.max(0, r + amt)}, ${Math.max(0, g + amt)}, ${Math.max(0, b + amt)})`;
}

// ---- world drawing -----------------------------------------------------------

function drawStarfield(ctx, state, cam) {
  const layers = [0.15, 0.35, 0.65];
  const buckets = [[], [], []];
  for (const s of state.stars) buckets[s.layer].push(s);
  for (let layer = 0; layer < 3; layer++) {
    const par = layers[layer];
    const spanX = VW + 40;
    const spanY = VH + 40;
    for (const s of buckets[layer]) {
      let sx = (s.x - cam.x * par) % spanX;
      if (sx < 0) sx += spanX;
      let sy = (s.y - cam.y * par) % spanY;
      if (sy < 0) sy += spanY;
      const tw = 0.65 + 0.35 * Math.sin(state.time * 1.7 + s.twinkle);
      ctx.globalAlpha = tw;
      ctx.fillStyle = s.tint;
      ctx.fillRect(sx - 20, sy - 20, s.size, s.size);
    }
  }
  ctx.globalAlpha = 1;
}

function drawNebulae(ctx, state, cam) {
  for (const n of state.nebulae) {
    if (!onScreen(cam, n.x, n.y, n.r)) continue;
    const p = worldToScreen(cam, n.x, n.y);
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, n.r);
    g.addColorStop(0, `hsla(${n.hue}, 70%, 55%, ${n.alpha})`);
    g.addColorStop(1, `hsla(${n.hue}, 70%, 55%, 0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, n.r, 0, TAU);
    ctx.fill();
  }
}

function drawStar(ctx, state, cam) {
  const p = worldToScreen(cam, CX, CY);
  const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 420);
  glow.addColorStop(0, 'rgba(255, 214, 140, 0.55)');
  glow.addColorStop(0.4, 'rgba(255, 170, 80, 0.18)');
  glow.addColorStop(1, 'rgba(255, 170, 80, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(p.x, p.y, 420, 0, TAU);
  ctx.fill();
  const body = ctx.createRadialGradient(p.x - 30, p.y - 30, 10, p.x, p.y, TUNE.starRadius);
  body.addColorStop(0, '#fff6d8');
  body.addColorStop(0.6, '#ffd27a');
  body.addColorStop(1, '#ff9a3c');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(p.x, p.y, TUNE.starRadius, 0, TAU);
  ctx.fill();
  // Corona boundary: a warning ring at star radius + 110.
  ctx.strokeStyle = 'rgba(255, 120, 60, 0.5)';
  ctx.setLineDash([10, 8]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(p.x, p.y, TUNE.coronaRadius, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#ffb27a';
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Veil Star', p.x, p.y - TUNE.coronaRadius - 10);
}

function drawAnomaly(ctx, state, cam, site) {
  if (!onScreen(cam, site.x, site.y, 160)) return;
  const p = worldToScreen(cam, site.x, site.y);
  const t = state.time;
  ctx.textAlign = 'center';
  if (site.anomalyKind === 'whisper') {
    for (let i = 0; i < 3; i++) {
      const phase = ((t * 0.45 + i / 3) % 1);
      const rr = 26 + phase * 78;
      ctx.strokeStyle = `rgba(201, 138, 224, ${0.7 * (1 - phase)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, rr, 0, TAU);
      ctx.stroke();
    }
    ctx.fillStyle = '#e0aef2';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 5, 0, TAU);
    ctx.fill();
  } else if (site.anomalyKind === 'derelict') {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(0.5);
    ctx.strokeStyle = '#9aa7b5';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-46, -8);
    ctx.lineTo(-20, -16);
    ctx.lineTo(18, -14);
    ctx.lineTo(46, -4);
    ctx.lineTo(38, 10);
    ctx.lineTo(0, 14);
    ctx.lineTo(-38, 10);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-20, -16);
    ctx.lineTo(-14, 8);
    ctx.moveTo(18, -14);
    ctx.lineTo(12, 12);
    ctx.stroke();
    ctx.fillStyle = `rgba(255, 90, 90, ${0.4 + 0.6 * Math.abs(Math.sin(t * 2))})`;
    ctx.beginPath();
    ctx.arc(30, 0, 3, 0, TAU);
    ctx.fill();
    ctx.restore();
  } else {
    // Starlight Choir: a ring of notes turning slowly.
    ctx.strokeStyle = '#7ce0c8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 40, 0, TAU);
    ctx.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU + t * 0.5;
      const rr = i % 2 === 0 ? 40 : 52;
      ctx.fillStyle = i % 3 === 0 ? '#ffd166' : '#7ce0c8';
      ctx.beginPath();
      ctx.arc(p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr, 3, 0, TAU);
      ctx.fill();
    }
  }
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillStyle = site.charted ? '#5ec98a' : '#d9a5ec';
  ctx.fillText(site.charted ? `✓ ${site.name}` : `? ${site.name}`, p.x, p.y - 62);
}

function drawStation(ctx, state, cam, station) {
  if (!onScreen(cam, station.x, station.y, 200)) return;
  const p = worldToScreen(cam, station.x, station.y);
  const docked = state.dockedAt && state.dockedAt.id === station.id;
  // Dashed dock ring, pulsing while docked.
  ctx.strokeStyle = docked ? `rgba(124, 242, 200, ${0.7 + 0.3 * Math.sin(state.time * 4)})` : 'rgba(124, 242, 200, 0.45)';
  ctx.setLineDash([8, 7]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(p.x, p.y, TUNE.dockRange, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  // Slowly rotating structure.
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(state.time * 0.25);
  ctx.strokeStyle = '#8fe8c8';
  ctx.lineWidth = 2.5;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 12, Math.sin(a) * 12);
    ctx.lineTo(Math.cos(a) * 34, Math.sin(a) * 34);
    ctx.stroke();
    ctx.fillStyle = '#8fe8c8';
    ctx.beginPath();
    ctx.arc(Math.cos(a) * 34, Math.sin(a) * 34, 4, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = '#0e2a22';
  ctx.strokeStyle = '#8fe8c8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(p.x, p.y, 13, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#8fe8c8';
  ctx.beginPath();
  ctx.arc(p.x, p.y, 4, 0, TAU);
  ctx.fill();
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#a9f2d8';
  ctx.fillText(`◆ ${station.name}`, p.x, p.y - 44);
}

function drawAsteroids(ctx, state, cam) {
  for (const belt of state.belts) {
    for (const rock of belt.rocks) {
      if (!onScreen(cam, rock.x, rock.y, 60)) continue;
      const p = worldToScreen(cam, rock.x, rock.y);
      ctx.fillStyle = `rgb(${Math.round(122 * rock.shade)}, ${Math.round(114 * rock.shade)}, ${Math.round(104 * rock.shade)})`;
      ctx.strokeStyle = 'rgba(255, 240, 210, 0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < rock.verts.length; i++) {
        const a = rock.rot + (i / rock.verts.length) * TAU;
        const rr = rock.r * rock.verts[i];
        const px = p.x + Math.cos(a) * rr;
        const py = p.y + Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
}

function drawShip(ctx, state, cam) {
  const ship = state.ship;
  const p = worldToScreen(cam, ship.x, ship.y);
  // Trail: the last second of flight, fading out.
  if (state.trail.length > 1) {
    ctx.lineWidth = 2;
    for (let i = 1; i < state.trail.length; i++) {
      const a = state.trail[i];
      const b = state.trail[i - 1];
      const age = state.time - a.t;
      const alpha = Math.max(0, 0.5 - age * 0.5);
      if (alpha <= 0) continue;
      ctx.strokeStyle = `rgba(140, 220, 255, ${alpha})`;
      ctx.beginPath();
      ctx.moveTo(b.x - cam.x, b.y - cam.y);
      ctx.lineTo(a.x - cam.x, a.y - cam.y);
      ctx.stroke();
    }
  }
  // Faint velocity arrow, so drift is always visible.
  const speed = Math.hypot(ship.vx, ship.vy);
  if (speed > 40) {
    const len = Math.min(90, speed * 0.22);
    const ex = p.x + (ship.vx / speed) * len;
    const ey = p.y + (ship.vy / speed) * len;
    ctx.strokeStyle = 'rgba(220, 235, 255, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    const ha = Math.atan2(ship.vy, ship.vx);
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - Math.cos(ha - 0.4) * 8, ey - Math.sin(ha - 0.4) * 8);
    ctx.lineTo(ex - Math.cos(ha + 0.4) * 8, ey - Math.sin(ha + 0.4) * 8);
    ctx.closePath();
    ctx.fillStyle = 'rgba(220, 235, 255, 0.35)';
    ctx.fill();
  }
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(ship.angle);
  const thrusting = state.events.some((e) => e.type === 'thrust');
  if (thrusting) {
    const fl = 14 + 6 * Math.sin(state.time * 47);
    ctx.fillStyle = 'rgba(255, 170, 60, 0.9)';
    ctx.beginPath();
    ctx.moveTo(-12, -5);
    ctx.lineTo(-12 - fl, 0);
    ctx.lineTo(-12, 5);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#dfe8ff';
  ctx.strokeStyle = '#7cf2c8';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(20, 0);
  ctx.lineTo(-12, -11);
  ctx.lineTo(-6, 0);
  ctx.lineTo(-12, 11);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#2b6f8f';
  ctx.beginPath();
  ctx.arc(6, 0, 3.5, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawScan(ctx, state, cam) {
  if (!state.scan) return;
  const site = siteById(state, state.scan.siteId);
  if (!site) return;
  const ship = state.ship;
  const a = worldToScreen(cam, ship.x, ship.y);
  const b = worldToScreen(cam, site.x, site.y);
  // Beam from ship to target, dashes crawling toward the target.
  const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
  grad.addColorStop(0, 'rgba(124, 242, 200, 0.9)');
  grad.addColorStop(1, 'rgba(124, 242, 200, 0.25)');
  ctx.strokeStyle = grad;
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 6]);
  ctx.lineDashOffset = -state.time * 60;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.setLineDash([]);
  // Progress ring around the target.
  const rr = site.radius + 20;
  ctx.strokeStyle = 'rgba(124, 242, 200, 0.35)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(b.x, b.y, rr, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = '#7cf2c8';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(b.x, b.y, rr, -Math.PI / 2, -Math.PI / 2 + state.scan.progress * TAU);
  ctx.stroke();
  ctx.font = '700 14px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#7cf2c8';
  ctx.fillText(`SCANNING ${site.name.toUpperCase()} ${Math.floor(state.scan.progress * 100)}%`, b.x, b.y - rr - 28);
}

function drawWaypoint(ctx, state, cam) {
  if (!state.waypoint) return;
  const ship = state.ship;
  const a = worldToScreen(cam, ship.x, ship.y);
  const b = worldToScreen(cam, state.waypoint.x, state.waypoint.y);
  ctx.strokeStyle = 'rgba(255, 209, 102, 0.55)';
  ctx.setLineDash([5, 6]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(Math.PI / 4);
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 2;
  ctx.strokeRect(-7, -7, 14, 14);
  ctx.restore();
}

function drawEdgeIndicators(ctx, state, cam) {
  const ship = state.ship;
  const marks = [];
  if (state.waypoint) {
    const goal = siteById(state, state.waypoint.siteId);
    marks.push({ x: state.waypoint.x, y: state.waypoint.y, label: goal ? goal.name : 'Waypoint', color: '#ffd166' });
  }
  if (ship.fuel < TUNE.lowFuelAt && !state.dockedAt) {
    const { station, dist: d } = nearestStation(state, ship.x, ship.y);
    if (station) marks.push({ x: station.x, y: station.y, label: `${station.name} · ${Math.round(d)}`, color: '#8fe8c8' });
  }
  for (const m of marks) {
    const p = worldToScreen(cam, m.x, m.y);
    if (p.x > 30 && p.x < VW - 30 && p.y > 70 && p.y < VH - 30) continue;
    const cx = VW / 2;
    const cy = VH / 2;
    const ang = Math.atan2(p.y - cy, p.x - cx);
    const ex = cx + Math.cos(ang) * (VW / 2 - 34);
    const ey = cy + Math.sin(ang) * (VH / 2 - 34);
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(ang);
    ctx.fillStyle = m.color;
    ctx.beginPath();
    ctx.moveTo(12, 0);
    ctx.lineTo(-8, -8);
    ctx.lineTo(-8, 8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = m.color;
    ctx.fillText(m.label, ex, ey + 24);
  }
}

// ---- HUD ---------------------------------------------------------------------

function fmtClock(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function bar(ctx, x, y, w, h, frac, color, label) {
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w * Math.max(0, Math.min(1, frac)), h);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);
  ctx.fillStyle = '#0b0f1c';
  ctx.font = '700 11px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(label, x + 6, y + h - 4);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(frac * 100)}%`, x + w - 5, y + h - 4);
  ctx.textAlign = 'left';
}

function drawHud(ctx, state) {
  const ship = state.ship;
  ctx.fillStyle = 'rgba(6, 10, 22, 0.82)';
  ctx.fillRect(0, 0, VW, LAYOUT.hudH);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fillRect(0, LAYOUT.hudH, VW, 1);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd166';
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.fillText('SSV KESTREL', 16, 22);
  ctx.fillStyle = '#c7d2e8';
  ctx.font = '13px system-ui, sans-serif';
  const pct = Math.round((chartedCount(state) / state.sites.length) * 100);
  ctx.fillText(`Survey ${pct}%  ·  ${chartedCount(state)}/${state.sites.length} sites  ·  Score ${state.score}`, 16, 42);

  bar(ctx, 330, 12, 190, 16, ship.fuel / (TUNE.fuelMax + (state.upgrades.tank ? TUNE.tankFuelBonus : 0)), ship.fuel < 35 ? '#ff7a5c' : '#f5a623', 'FUEL');
  bar(ctx, 330, 32, 190, 16, ship.hull / TUNE.hullMax, ship.hull < 35 ? '#ff7a5c' : '#4ade80', 'HULL');

  ctx.fillStyle = '#c7d2e8';
  ctx.font = '13px system-ui, sans-serif';
  ctx.fillText(`⬡ Ore ${state.ore}`, 545, 22);
  ctx.fillStyle = '#7cc4ff';
  ctx.fillText(`◆ Data ${state.data}`, 545, 42);
  ctx.fillStyle = '#d9a5ec';
  ctx.fillText(`✦ Relics ${state.relics}`, 660, 22);
  ctx.fillStyle = '#ffd166';
  ctx.fillText(`● ${state.credits} cr`, 660, 42);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#fff';
  ctx.font = '700 20px system-ui, sans-serif';
  ctx.fillText(`◷ ${fmtClock(state.clock)}`, VW - 16, 24);
  ctx.fillStyle = '#8b98b0';
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText('mission clock', VW - 16, 42);
  ctx.textAlign = 'left';
}

function drawLog(ctx, state) {
  const lines = state.log.slice(0, LAYOUT.logMaxLines);
  const h = 26 + lines.length * 18;
  ctx.fillStyle = 'rgba(6, 10, 22, 0.78)';
  ctx.fillRect(LAYOUT.logX, LAYOUT.logY, LAYOUT.logW, h);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1;
  ctx.strokeRect(LAYOUT.logX, LAYOUT.logY, LAYOUT.logW, h);
  ctx.fillStyle = '#ffd166';
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.fillText('DISCOVERY LOG', LAYOUT.logX + 10, LAYOUT.logY + 17);
  ctx.font = '13px system-ui, sans-serif';
  lines.forEach((line, i) => {
    ctx.fillStyle = i === 0 ? '#e8eefc' : '#9aa7bd';
    ctx.fillText('› ' + truncate(ctx, line, LAYOUT.logW - 24), LAYOUT.logX + 10, LAYOUT.logY + 17 + (i + 1) * 18);
  });
}

function drawMinimap(ctx, state) {
  const mm = LAYOUT.minimap;
  const scale = mm.w / TUNE.worldSize;
  ctx.fillStyle = 'rgba(6, 10, 22, 0.8)';
  ctx.fillRect(mm.x, mm.y, mm.w, mm.h);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.lineWidth = 1;
  ctx.strokeRect(mm.x, mm.y, mm.w, mm.h);
  // Belt rings.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  for (const b of TUNE.beltRadii) {
    ctx.beginPath();
    ctx.arc(mm.x + mm.w / 2, mm.y + mm.h / 2, b * scale, 0, TAU);
    ctx.stroke();
  }
  // Star.
  ctx.fillStyle = '#ffd27a';
  ctx.beginPath();
  ctx.arc(mm.x + mm.w / 2, mm.y + mm.h / 2, 3, 0, TAU);
  ctx.fill();
  const dot = (x, y) => ({ x: mm.x + x * scale, y: mm.y + y * scale });
  for (const site of state.sites) {
    const p = dot(site.x, site.y);
    if (site.kind === 'planet') {
      ctx.fillStyle = site.charted ? '#5ec98a' : site.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, site.charted ? 2 : 3, 0, TAU);
      ctx.fill();
    } else {
      // Anomaly leads: a small magenta star.
      ctx.fillStyle = site.charted ? '#5ec98a' : '#e08ae0';
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-2.5, -2.5, 5, 5);
      ctx.restore();
    }
  }
  for (const st of state.stations) {
    const p = dot(st.x, st.y);
    ctx.fillStyle = '#8fe8c8';
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-3.5, -3.5, 7, 7);
    ctx.restore();
  }
  // Waypoint line.
  if (state.waypoint) {
    const a = dot(state.ship.x, state.ship.y);
    const b = dot(state.waypoint.x, state.waypoint.y);
    ctx.strokeStyle = 'rgba(255, 209, 102, 0.8)';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  // Ship.
  const sp = dot(state.ship.x, state.ship.y);
  ctx.fillStyle = '#fff';
  ctx.save();
  ctx.translate(sp.x, sp.y);
  ctx.rotate(state.ship.angle);
  ctx.beginPath();
  ctx.moveTo(6, 0);
  ctx.lineTo(-4, -4);
  ctx.lineTo(-4, 4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // True-scale viewport box, anchored at the camera, not the ship.
  const cam = cameraFor(state);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
  ctx.strokeRect(mm.x + cam.x * scale, mm.y + cam.y * scale, VW * scale, VH * scale);
  // Legend, right-aligned with room to spare.
  ctx.font = '11px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#8fe8c8';
  ctx.fillText('◆ station  ·  ✦ lead', mm.x + mm.w - 8, mm.y - 6);
  ctx.textAlign = 'left';
}

function drawScanButton(ctx, state) {
  // Only a real scan control while a scannable target exists.
  let scannable = null;
  for (const site of state.sites) {
    if (site.charted) continue;
    const d = Math.hypot(state.ship.x - site.x, state.ship.y - site.y) - site.radius;
    if (d <= effScanRange(state)) { scannable = site; break; }
  }
  if (!scannable) return null;
  const b = LAYOUT.scanButton;
  const scanning = !!state.scan;
  ctx.fillStyle = scanning ? '#2a9d7a' : '#1d7a5f';
  ctx.fillRect(b.x, b.y, b.w, b.h);
  ctx.strokeStyle = '#7cf2c8';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(b.x, b.y, b.w, b.h);
  ctx.fillStyle = '#fff';
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(scanning ? 'SCANNING…' : 'HOLD SCAN  [E]', b.x + b.w / 2, b.y + 22);
  ctx.textAlign = 'left';
  return b;
}

function drawStationBay(ctx, state) {
  if (!state.dockedAt) return;
  const x = 16;
  const y = 548;
  const w = 430;
  const h = 118;
  ctx.fillStyle = 'rgba(6, 10, 22, 0.88)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(124, 242, 200, 0.5)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);
  ctx.fillStyle = '#8fe8c8';
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillText(`STATION BAY — ${state.dockedAt.name}  (refuelling · repairs free)`, x + 12, y + 20);
  const rows = [
    { key: '1', name: 'Aux Fuel Tank', cost: '120 cr + 20 ore', desc: 'fuel capacity +40, tank refilled' },
    { key: '2', name: 'Deep-Range Scanner', cost: '140 cr + 25 data', desc: 'scan 2.5s → 1.4s, range +55' },
    { key: '3', name: 'Vector Thrusters', cost: '160 cr + 30 ore', desc: 'thrust & top speed +20%' },
  ];
  const owned = [state.upgrades.tank, state.upgrades.scanner, state.upgrades.thrusters];
  const afford = [
    state.credits >= 120 && state.ore >= 20,
    state.credits >= 140 && state.data >= 25,
    state.credits >= 160 && state.ore >= 30,
  ];
  rows.forEach((row, i) => {
    const ry = y + 44 + i * 24;
    ctx.fillStyle = owned[i] ? '#5ec98a' : afford[i] ? '#e8eefc' : '#6b7688';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(`[${row.key}] ${row.name} — ${row.cost} — ${row.desc}`, x + 12, ry);
    if (owned[i]) {
      ctx.fillStyle = '#5ec98a';
      ctx.fillText('INSTALLED', x + w - 78, ry);
    }
  });
}

function drawHint(ctx, state) {
  let text = 'W thrust · A/D turn · S brake · Click a site to autopilot · E scan · M mute · P pause';
  if (state.corona) text = 'Corona heat — the star is burning the hull. Pull away!';
  else if (state.dockedAt) text = `Docked at ${state.dockedAt.name} — buy upgrades with 1 / 2 / 3, thrust to leave.`;
  else {
    for (const site of state.sites) {
      if (site.charted) continue;
      const d = Math.hypot(state.ship.x - site.x, state.ship.y - site.y) - site.radius;
      if (d <= effScanRange(state)) {
        text = `In scan range of ${site.name} — hold E (or hold SCAN) to chart it.`;
        break;
      }
    }
  }
  ctx.font = '13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(232, 238, 252, 0.9)';
  ctx.fillText(text, VW / 2, VH - 18);
  ctx.textAlign = 'left';
}

function drawLowFuel(ctx, state) {
  if (state.ship.fuel >= TUNE.lowFuelAt || state.dockedAt) return;
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ff9a5c';
  ctx.fillText('⚠ LOW FUEL — head for the nearest station ◆', VW / 2, 100);
  ctx.textAlign = 'left';
}

// ---- screens -------------------------------------------------------------------

function card(ctx, w, h) {
  const x = (VW - w) / 2;
  const y = (VH - h) / 2;
  ctx.fillStyle = 'rgba(8, 12, 26, 0.96)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(124, 242, 200, 0.4)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);
  return { x, y };
}

function drawTitle(ctx, state) {
  ctx.fillStyle = 'rgba(4, 6, 14, 0.66)';
  ctx.fillRect(0, 0, VW, VH);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#7cf2c8';
  ctx.font = '700 54px system-ui, sans-serif';
  ctx.fillText('STARLIGHT SURVEYOR', VW / 2, 220);
  ctx.fillStyle = '#e8eefc';
  ctx.font = '17px system-ui, sans-serif';
  ctx.fillText('Chart all 11 sites of the Veil Reach before the mission clock runs out.', VW / 2, 258);
  ctx.fillStyle = '#c7d2e8';
  ctx.font = '14px system-ui, sans-serif';
  const lines = [
    'W / ↑ thrust      A D / ← → turn      S / ↓ brake',
    'Click a planet, anomaly or the minimap to set an autopilot waypoint',
    'Hold E (or the SCAN button) near a site to chart it',
    'Dock at a station to refuel and repair for free — and buy upgrades',
    'Fuel burns only while thrusting. Running dry far from a station strands the ship.',
    'N new star system      M mute      P pause      R restart',
  ];
  lines.forEach((line, i) => ctx.fillText(line, VW / 2, 300 + i * 26));
  if (state.bestSurvey > 0) {
    ctx.fillStyle = '#ffd166';
    ctx.fillText(`Best survey so far: ${state.bestSurvey}%`, VW / 2, 300 + lines.length * 26 + 8);
  }
  ctx.fillStyle = '#ffd166';
  ctx.font = '700 18px system-ui, sans-serif';
  ctx.fillText('— Press ENTER to launch —', VW / 2, 300 + lines.length * 26 + 44);
  ctx.fillStyle = '#8b98b0';
  ctx.font = '13px system-ui, sans-serif';
  ctx.fillText('Press N for a new star system', VW / 2, 300 + lines.length * 26 + 70);
  ctx.textAlign = 'left';
}

function drawPause(ctx) {
  ctx.fillStyle = 'rgba(4, 6, 14, 0.6)';
  ctx.fillRect(0, 0, VW, VH);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#e8eefc';
  ctx.font = '700 40px system-ui, sans-serif';
  ctx.fillText('PAUSED', VW / 2, VH / 2 - 10);
  ctx.font = '16px system-ui, sans-serif';
  ctx.fillStyle = '#c7d2e8';
  ctx.fillText('Press P to resume', VW / 2, VH / 2 + 26);
  ctx.textAlign = 'left';
}

function drawWin(ctx, state) {
  const b = state.winBreakdown || { timeBonus: 0, resourceBonus: 0, relicBonus: 0 };
  const c = card(ctx, 640, 340);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#7cf2c8';
  ctx.font = '700 42px system-ui, sans-serif';
  ctx.fillText('SURVEY COMPLETE', VW / 2, c.y + 62);
  ctx.fillStyle = '#e8eefc';
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillText('Every world in the Veil Reach is charted. The Kestrel comes home a legend.', VW / 2, c.y + 96);
  ctx.fillStyle = '#fff';
  ctx.font = '700 17px system-ui, sans-serif';
  ctx.fillText(`Sites charted  11/11  ·  Score ${state.winTotal}`, VW / 2, c.y + 134);
  ctx.fillStyle = '#c7d2e8';
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillText(`Ore ${state.ore}  ·  Data ${state.data}  ·  Relics ${state.relics}  ·  Credits ${state.credits}`, VW / 2, c.y + 164);
  ctx.fillStyle = '#ffd166';
  ctx.fillText(`Time bonus +${b.timeBonus}  ·  Resources +${b.resourceBonus}  ·  Relics +${b.relicBonus}`, VW / 2, c.y + 194);
  ctx.fillStyle = '#c7d2e8';
  ctx.fillText(`Best survey: ${Math.max(state.bestSurvey, 100)}%`, VW / 2, c.y + 224);
  ctx.fillStyle = '#ffd166';
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillText('— Press R / ENTER or click to survey again —', VW / 2, c.y + 264);
  ctx.fillStyle = '#8b98b0';
  ctx.font = '13px system-ui, sans-serif';
  ctx.fillText('Press N for a new star system', VW / 2, c.y + 292);
  ctx.textAlign = 'left';
}

function drawLose(ctx, state) {
  const c = card(ctx, 640, 300);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ff7a5c';
  ctx.font = '700 42px system-ui, sans-serif';
  ctx.fillText('MISSION FAILED', VW / 2, c.y + 62);
  ctx.fillStyle = '#e8eefc';
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillText(state.loseReason, VW / 2, c.y + 100);
  ctx.fillStyle = '#c7d2e8';
  ctx.fillText(`Survey ${Math.round((chartedCount(state) / state.sites.length) * 100)}%  ·  ${chartedCount(state)}/${state.sites.length} sites  ·  Score ${state.score}`, VW / 2, c.y + 132);
  ctx.fillStyle = '#ffd166';
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillText('— Press R / ENTER or click to survey again —', VW / 2, c.y + 196);
  ctx.fillStyle = '#8b98b0';
  ctx.font = '13px system-ui, sans-serif';
  ctx.fillText('Press N for a new star system', VW / 2, c.y + 224);
  ctx.textAlign = 'left';
}

// ---- main entry ------------------------------------------------------------------

export function render(state, ctx) {
  ctx.clearRect(0, 0, VW, VH);
  ctx.fillStyle = '#05070f';
  ctx.fillRect(0, 0, VW, VH);
  const cam = cameraFor(state);
  ctx.save();
  if (state.shake > 0) {
    ctx.translate((Math.sin(state.time * 91) * state.shake) | 0, (Math.cos(state.time * 83) * state.shake) | 0);
  }
  drawStarfield(ctx, state, cam);
  drawNebulae(ctx, state, cam);
  // Belt rings: two thin edge circles, so the belt reads as a lane and not a slab.
  ctx.strokeStyle = 'rgba(200, 200, 210, 0.09)';
  ctx.lineWidth = 1.5;
  for (const b of TUNE.beltRadii) {
    const p = worldToScreen(cam, CX, CY);
    for (const edge of [b - TUNE.beltWidth, b + TUNE.beltWidth]) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, edge, 0, TAU);
      ctx.stroke();
    }
  }
  drawStar(ctx, state, cam);
  for (const site of state.sites) {
    if (site.kind === 'planet') {
      if (!onScreen(cam, site.x, site.y, site.radius * 3)) continue;
      const p = worldToScreen(cam, site.x, site.y);
      const sprite = planetSprite(state, site);
      ctx.drawImage(sprite.cv, p.x - sprite.half, p.y - sprite.half);
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = site.charted ? '#5ec98a' : '#e8eefc';
      ctx.fillText(site.name, p.x, p.y - site.radius - 14);
      if (site.charted) {
        ctx.fillStyle = '#5ec98a';
        ctx.font = '600 11px system-ui, sans-serif';
        ctx.fillText('✓ CHARTED', p.x, p.y - site.radius - 30);
      }
    } else {
      drawAnomaly(ctx, state, cam, site);
    }
  }
  for (const st of state.stations) drawStation(ctx, state, cam, st);
  drawAsteroids(ctx, state, cam);
  drawWaypoint(ctx, state, cam);
  // Impact sparks.
  for (const s of state.sparks) {
    const p = worldToScreen(cam, s.x, s.y);
    ctx.fillStyle = `rgba(255, 190, 90, ${Math.max(0, s.life * 2)})`;
    ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
  }
  drawShip(ctx, state, cam);
  drawScan(ctx, state, cam);
  ctx.restore();

  drawEdgeIndicators(ctx, state, cam);
  if (state.screen === 'play' || state.screen === 'pause') {
    drawHud(ctx, state);
    drawLog(ctx, state);
    drawMinimap(ctx, state);
    drawScanButton(ctx, state);
    drawStationBay(ctx, state);
    drawHint(ctx, state);
    drawLowFuel(ctx, state);
  }
  if (state.screen === 'title') {
    drawHud(ctx, state);
    drawLog(ctx, state);
    drawMinimap(ctx, state);
    drawTitle(ctx, state);
  } else if (state.screen === 'pause') {
    drawPause(ctx);
  } else if (state.screen === 'win') {
    drawWin(ctx, state);
  } else if (state.screen === 'lose') {
    drawLose(ctx, state);
  }
}
