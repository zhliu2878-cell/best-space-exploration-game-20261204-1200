// Keyboard and mouse. Arrows/WASD steer and thrust, E scans, P pauses,
// M mutes. Clicking open space sets an autopilot waypoint; holding the
// pointer on the SCAN button scans (holding it anywhere else never does —
// the button is the only mouse surface that scans). Keys are tracked by
// event.code, so Shift or CapsLock can never leave a phantom key held down.
import { SCAN_BUTTON, VIEW } from './config.js';

// Is a view-space point on the SCAN button?
function hitsScanButton(point) {
  return point.x >= SCAN_BUTTON.x && point.x <= SCAN_BUTTON.x + SCAN_BUTTON.w &&
    point.y >= SCAN_BUTTON.y && point.y <= SCAN_BUTTON.y + SCAN_BUTTON.h;
}

export function createInput(canvas, hooks) {
  const held = new Set();
  const state = {
    turn: 0,
    thrust: false,
    brake: false,
    scan: false,
    mouse: { x: 0, y: 0, down: false, scanButton: false },
  };

  // Recompute the derived controls from the held keys and the mouse. The
  // mouse only counts as scanning while the SCAN button is actually live
  // (a scannable target in range and not docked); otherwise the button's
  // rectangle is ordinary space, not an invisible dead zone.
  function refresh() {
    const left = held.has('ArrowLeft') || held.has('KeyA');
    const right = held.has('ArrowRight') || held.has('KeyD');
    state.turn = (right ? 1 : 0) - (left ? 1 : 0);
    state.thrust = held.has('ArrowUp') || held.has('KeyW');
    state.brake = held.has('ArrowDown') || held.has('KeyS');
    const scanLive = !hooks.canScan || hooks.canScan();
    state.scan = held.has('KeyE') || (state.mouse.scanButton && scanLive);
  }

  window.addEventListener('keydown', (event) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) event.preventDefault();
    if (event.repeat) return;
    held.add(event.code);
    if (event.code === 'Enter' || event.code === 'Space') hooks.onConfirm();
    if (event.code === 'KeyP' || event.code === 'Escape') hooks.onPause();
    if (event.code === 'KeyR') hooks.onRestart();
    if (event.code === 'KeyM') hooks.onMute();
    if (event.code === 'KeyN') hooks.onNewSystem();
    if (event.code === 'Digit1') hooks.onBuy(0);
    if (event.code === 'Digit2') hooks.onBuy(1);
    if (event.code === 'Digit3') hooks.onBuy(2);
    refresh();
  });
  window.addEventListener('keyup', (event) => {
    held.delete(event.code);
    refresh();
  });
  // Losing the window clears everything: no stuck thrust after alt-tab.
  window.addEventListener('blur', () => {
    held.clear();
    state.mouse.down = false;
    state.mouse.scanButton = false;
    refresh();
  });

  // A pointer event's client position, mapped into 1280x720 view space.
  function toView(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * VIEW.width,
      y: ((event.clientY - rect.top) / rect.height) * VIEW.height,
    };
  }

  canvas.addEventListener('mousedown', (event) => {
    // Left button only: a right or middle click never sets a waypoint,
    // starts a scan, or launches the game.
    if (event.button !== 0) return;
    const point = toView(event);
    state.mouse.x = point.x;
    state.mouse.y = point.y;
    state.mouse.down = true;
    state.mouse.scanButton = hitsScanButton(point);
    hooks.onClick(point.x, point.y);
    refresh();
  });
  window.addEventListener('mouseup', () => {
    state.mouse.down = false;
    state.mouse.scanButton = false;
    refresh();
  });
  canvas.addEventListener('mousemove', (event) => {
    const point = toView(event);
    state.mouse.x = point.x;
    state.mouse.y = point.y;
    // Dragging off the SCAN button stops the scan, the way releasing does.
    if (state.mouse.down) {
      state.mouse.scanButton = hitsScanButton(point);
      refresh();
    }
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  return state;
}
