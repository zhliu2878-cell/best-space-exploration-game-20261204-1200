// controls.js — keyboard and mouse, kept separate from the simulation so the
// same game can be driven by keys, by clicks, or by the survey driver.
// Keys are stored lowercase: holding Shift or toggling CapsLock can never
// leave a phantom key down. Only the primary mouse button does anything.
export function makeControls(canvas, actions) {
  const keys = new Set();
  const mouse = { x: 0, y: 0, down: false, scanMouse: false };

  const GAME_KEYS = new Set([
    ' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright',
    'w', 'a', 's', 'd', 'e', 'm', 'p', 'r', 'n', '1', '2', '3', 'enter',
  ]);

  function posOf(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function onKeyDown(e) {
    const k = e.key.toLowerCase();
    if (GAME_KEYS.has(k)) e.preventDefault();
    if (e.repeat) {
      keys.add(k);
      return;
    }
    keys.add(k);
    actions.unlock();
    if (k === 'enter' || k === ' ') actions.confirm();
    else if (k === 'p') actions.pause();
    else if (k === 'm') actions.mute();
    else if (k === 'r') actions.restart();
    else if (k === 'n') actions.newSystem();
    else if (k === '1' || k === '2' || k === '3') actions.buy(Number(k) - 1);
  }

  function onKeyUp(e) {
    keys.delete(e.key.toLowerCase());
  }

  function onMouseDown(e) {
    if (e.button !== 0) return; // primary button only
    const p = posOf(e);
    mouse.x = p.x;
    mouse.y = p.y;
    mouse.down = true;
    actions.unlock();
    actions.click(p.x, p.y);
  }

  function onMouseMove(e) {
    const p = posOf(e);
    mouse.x = p.x;
    mouse.y = p.y;
  }

  function onMouseUp(e) {
    if (e.button !== 0) return;
    mouse.down = false;
    if (mouse.scanMouse) {
      mouse.scanMouse = false;
      actions.scanReleased();
    }
  }

  function onBlur() {
    keys.clear();
    mouse.down = false;
    if (mouse.scanMouse) {
      mouse.scanMouse = false;
      actions.scanReleased();
    }
  }

  canvas.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('blur', onBlur);
  canvas.tabIndex = 0;

  // The per-frame control vector. `manual` is true while the player is
  // steering, which is what cancels the autopilot waypoint.
  function poll() {
    const thrust = keys.has('w') || keys.has('arrowup');
    const left = keys.has('a') || keys.has('arrowleft');
    const right = keys.has('d') || keys.has('arrowright');
    const brake = keys.has('s') || keys.has('arrowdown');
    const scan = keys.has('e') || mouse.scanMouse;
    return {
      manual: thrust || left || right || brake,
      thrust, left, right, brake, scan,
    };
  }

  return { keys, mouse, poll };
}
