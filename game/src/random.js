// Seeded randomness (mulberry32): one seed always builds the same Reach,
// which is what makes the screenshot scenes and the autopilot tests
// repeatable run after run.
export function createRandom(seed) {
  let state = seed | 0;
  return function next() {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

// One element of `list`, chosen by `random`.
export function pick(random, list) {
  return list[Math.floor(random() * list.length)];
}

// A float in [min, max) from `random`.
export function range(random, min, max) {
  return min + random() * (max - min);
}
