// Every sound is synthesized with WebAudio — no audio files, no network.
// The engine is looped filtered noise; scans are pings; discoveries chime.
export function createAudio() {
  let ctx = null;
  let sharedNoise = null;
  let engine = null;
  let isMuted = false;

  // Lazily build the AudioContext (browsers keep it suspended until a
  // gesture) and the one reusable noise buffer the engine loops.
  function audioCtx() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    }
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
    if (ctx.state === 'suspended') ctx.resume();
    const frames = Math.floor(ctx.sampleRate * 0.5);
    sharedNoise = ctx.createBuffer(1, frames, ctx.sampleRate);
    const samples = sharedNoise.getChannelData(0);
    for (let i = 0; i < frames; i += 1) samples[i] = Math.random() * 2 - 1;
    return ctx;
  }

  // One short synth note: an oscillator through a gain envelope, optionally
  // sliding to another pitch. `delay` staggers notes into little melodies.
  function note(freq, length, wave, level, delay = 0, glideTo = null) {
    if (isMuted) return;
    const ac = audioCtx();
    if (!ac) return;
    const at = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const amp = ac.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, at);
    if (glideTo !== null) osc.frequency.exponentialRampToValueAtTime(glideTo, at + length);
    amp.gain.setValueAtTime(0.0001, at);
    amp.gain.exponentialRampToValueAtTime(level, at + 0.015);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(amp).connect(ac.destination);
    osc.start(at);
    osc.stop(at + length + 0.05);
  }

  const api = {
    unlock() { audioCtx(); },

    toggleMute() {
      isMuted = !isMuted;
      // Muting cuts the engine drone at once — it must not keep humming
      // under a held W key while everything else goes quiet.
      if (engine) engine.gain.gain.value = isMuted ? 0 : 0.05;
      if (!isMuted) api.blip();
      return isMuted;
    },
    get muted() { return isMuted; },

    blip() { note(660, 0.09, 'sine', 0.12); },
    scanPing() { note(1180, 0.35, 'sine', 0.14, 0, 1760); },
    scanTick() { note(880, 0.05, 'square', 0.04); },

    discovery() {
      note(523, 0.22, 'sine', 0.16);
      note(659, 0.22, 'sine', 0.16, 0.09);
      note(784, 0.4, 'sine', 0.18, 0.18);
      note(1047, 0.5, 'sine', 0.1, 0.27);
    },
    docked() {
      note(392, 0.18, 'sine', 0.14);
      note(587, 0.3, 'sine', 0.14, 0.12);
    },
    alarm() { note(220, 0.25, 'sawtooth', 0.12, 0, 180); },
    thud() { note(90, 0.18, 'triangle', 0.22, 0, 55); },

    fanfare() {
      [523, 659, 784, 1047, 1319].forEach((freq, i) => {
        note(freq, 0.5, 'triangle', 0.14, i * 0.13);
      });
    },

    // The engine hum: start the looped noise on first thrust, fade it out
    // and stop it when thrust ends. Fades, never hard cuts, so there is no
    // pop when the player taps W.
    setThrust(on) {
      const ac = audioCtx();
      if (!ac) return;
      if (on && !engine) {
        const src = ac.createBufferSource();
        src.buffer = sharedNoise;
        src.loop = true;
        const filter = ac.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 420;
        const amp = ac.createGain();
        amp.gain.setValueAtTime(0.0001, ac.currentTime);
        amp.gain.setTargetAtTime(isMuted ? 0 : 0.05, ac.currentTime, 0.03);
        src.connect(filter).connect(amp).connect(ac.destination);
        src.start();
        engine = { source: src, gain: amp };
      } else if (!on && engine) {
        const old = engine;
        engine = null;
        old.gain.gain.setTargetAtTime(0.0001, ac.currentTime, 0.03);
        window.setTimeout(() => {
          try { old.source.stop(); } catch (err) { /* already stopped */ }
          old.source.disconnect();
        }, 150);
      }
    },
  };
  return api;
}
