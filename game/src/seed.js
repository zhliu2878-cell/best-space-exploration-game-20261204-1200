// seed.js — one small deterministic generator for the whole game.
// Every random choice in world building comes from here, so a seed rebuilds
// the exact same system on any machine. Nothing in this file touches the DOM.
export function makeRng(seed) {
  let a = seed >>> 0;
  if (a === 0) a = 0x9e3779b9;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Uniform value in [min, max).
export function range(rng, min, max) {
  return min + rng() * (max - min);
}

// Whole number in [min, max] inclusive.
export function whole(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

// Pick one entry from an array.
export function pick(rng, list) {
  return list[Math.floor(rng() * list.length)];
}
