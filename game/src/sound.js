// sound.js — every sound is synthesized with WebAudio; no audio files.
// The module is safe to import where there is no audio device: every method
// silently does nothing until unlock() has built a context.
export function makeSound() {
  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let thrustSrc = null;
  let thrustGain = null;
  let muted = false;
  let thrustOn = false;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.5;
      master.connect(ctx.destination);
      // One cached noise buffer for the engine; never rebuilt per thrust.
      const len = Math.floor(ctx.sampleRate * 0.5);
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    } catch {
      ctx = null;
      return false;
    }
    return true;
  }

  // Called from a user gesture. Resumes a context the browser left suspended.
  function unlock() {
    if (!ensure()) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  function setMuted(m) {
    muted = m;
    if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 0.5, ctx.currentTime, 0.02);
    if (m) setThrust(false);
  }

  function isMuted() {
    return muted;
  }

  function tone(freq, dur, type, vol, slideTo) {
    if (!ensure() || muted) return;
    if (ctx.state === 'suspended') return;
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol || 0.2, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  function setThrust(on) {
    if (on === thrustOn) return;
    thrustOn = on;
    if (!ensure()) return;
    if (on) {
      if (ctx.state === 'suspended') return;
      thrustSrc = ctx.createBufferSource();
      thrustSrc.buffer = noiseBuf;
      thrustSrc.loop = true;
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 320;
      thrustGain = ctx.createGain();
      thrustGain.gain.setValueAtTime(0, ctx.currentTime);
      thrustGain.gain.setTargetAtTime(muted ? 0 : 0.16, ctx.currentTime, 0.05);
      thrustSrc.connect(filt);
      filt.connect(thrustGain);
      thrustGain.connect(master);
      thrustSrc.start();
    } else if (thrustSrc) {
      const src = thrustSrc;
      const g = thrustGain;
      thrustSrc = null;
      thrustGain = null;
      if (g) g.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
      setTimeout(() => {
        try { src.stop(); } catch { /* already stopped */ }
        if (g) g.disconnect();
      }, 180);
    }
  }

  // Pausing must leave the engine silent and forget it was running.
  function resetThrust() {
    thrustOn = false;
    if (thrustSrc) {
      try { thrustSrc.stop(); } catch { /* already stopped */ }
      thrustSrc = null;
    }
    if (thrustGain) {
      thrustGain.disconnect();
      thrustGain = null;
    }
  }

  return {
    unlock,
    setMuted,
    isMuted,
    setThrust,
    resetThrust,
    blip: () => tone(880, 0.09, 'sine', 0.15),
    scanTick: () => tone(1180, 0.06, 'sine', 0.12),
    scanPing: () => tone(1560, 0.12, 'sine', 0.16, 2100),
    charted: () => { tone(660, 0.12, 'triangle', 0.2); setTimeout(() => tone(990, 0.18, 'triangle', 0.2), 110); },
    docked: () => { tone(520, 0.1, 'sine', 0.18); setTimeout(() => tone(780, 0.16, 'sine', 0.18), 100); },
    hit: () => tone(140, 0.22, 'sawtooth', 0.25, 60),
    buy: () => { tone(740, 0.08, 'square', 0.1); setTimeout(() => tone(1108, 0.12, 'square', 0.1), 80); },
    denied: () => tone(220, 0.15, 'square', 0.12, 160),
    fanfare: () => {
      if (!ensure() || muted) return;
      [523, 659, 784, 1047].forEach((f, i) => {
        setTimeout(() => tone(f, 0.5, 'triangle', 0.22), i * 140);
      });
    },
  };
}
