// SKYBREAK - synthesized WebAudio sound effects (no external assets).
// Every method is a safe no-op when AudioContext is unavailable or muted.

const MASTER_VOLUME = 0.34;

export function createAudio() {
  let ctx = null;
  let master = null;
  let noiseBuffer = null;
  let muted = false;

  function ensure() {
    if (muted) return null;
    if (ctx) {
      if (ctx.state === 'suspended') {
        try {
          const p = ctx.resume();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch {
          /* ignore */
        }
      }
      return ctx;
    }
    try {
      const AC =
        typeof globalThis !== 'undefined'
          ? globalThis.AudioContext || globalThis.webkitAudioContext
          : null;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = MASTER_VOLUME;
      master.connect(ctx.destination);
      const length = Math.max(1, Math.floor(ctx.sampleRate * 0.6));
      noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      return ctx;
    } catch {
      ctx = null;
      master = null;
      noiseBuffer = null;
      return null;
    }
  }

  function tone(opts) {
    const c = ensure();
    if (!c) return;
    try {
      const {
        freq = 440,
        endFreq = null,
        type = 'sine',
        dur = 0.12,
        vol = 0.25,
        delay = 0,
        attack = 0.008,
      } = opts || {};
      const t0 = c.currentTime + delay;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(20, freq), t0);
      if (endFreq !== null && endFreq !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
      }
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0001, vol), t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    } catch {
      /* ignore */
    }
  }

  function noise(opts) {
    const c = ensure();
    if (!c || !noiseBuffer) return;
    try {
      const {
        dur = 0.18,
        vol = 0.2,
        filterType = 'lowpass',
        freq = 1200,
        endFreq = null,
        q = 0.8,
        delay = 0,
      } = opts || {};
      const t0 = c.currentTime + delay;
      const src = c.createBufferSource();
      src.buffer = noiseBuffer;
      const filter = c.createBiquadFilter();
      filter.type = filterType;
      filter.Q.value = q;
      filter.frequency.setValueAtTime(Math.max(30, freq), t0);
      if (endFreq !== null && endFreq !== undefined) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), t0 + dur);
      }
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0001, vol), t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(filter);
      filter.connect(g);
      g.connect(master);
      src.start(t0);
      src.stop(t0 + dur + 0.03);
    } catch {
      /* ignore */
    }
  }

  function jump() {
    tone({ freq: 260, endFreq: 560, type: 'triangle', dur: 0.13, vol: 0.26 });
    tone({ freq: 520, endFreq: 780, type: 'sine', dur: 0.08, vol: 0.08, delay: 0.02 });
  }

  function doubleJump() {
    tone({ freq: 520, endFreq: 1040, type: 'triangle', dur: 0.14, vol: 0.24 });
    tone({ freq: 1100, endFreq: 1560, type: 'sine', dur: 0.1, vol: 0.12, delay: 0.05 });
  }

  function dash() {
    noise({ dur: 0.18, vol: 0.22, filterType: 'bandpass', freq: 1400, endFreq: 320, q: 1.4 });
    tone({ freq: 420, endFreq: 110, type: 'sawtooth', dur: 0.16, vol: 0.12 });
  }

  function orb() {
    tone({ freq: 660, endFreq: 660, type: 'sine', dur: 0.09, vol: 0.18 });
    tone({ freq: 880, endFreq: 880, type: 'sine', dur: 0.09, vol: 0.16, delay: 0.04 });
    tone({ freq: 1320, endFreq: 1320, type: 'sine', dur: 0.12, vol: 0.14, delay: 0.08 });
  }

  function stomp() {
    tone({ freq: 170, endFreq: 55, type: 'sine', dur: 0.16, vol: 0.4 });
    noise({ dur: 0.09, vol: 0.2, filterType: 'lowpass', freq: 900, endFreq: 220 });
    tone({ freq: 90, endFreq: 60, type: 'square', dur: 0.08, vol: 0.1, delay: 0.01 });
  }

  function hit() {
    tone({ freq: 240, endFreq: 60, type: 'sawtooth', dur: 0.26, vol: 0.26 });
    noise({ dur: 0.22, vol: 0.24, filterType: 'lowpass', freq: 1600, endFreq: 200 });
  }

  function explosion() {
    noise({ dur: 0.42, vol: 0.32, filterType: 'lowpass', freq: 2400, endFreq: 110 });
    tone({ freq: 150, endFreq: 34, type: 'sine', dur: 0.38, vol: 0.35 });
  }

  function gameOver() {
    tone({ freq: 440, endFreq: 415, type: 'triangle', dur: 0.22, vol: 0.24 });
    tone({ freq: 349, endFreq: 330, type: 'triangle', dur: 0.22, vol: 0.22, delay: 0.17 });
    tone({ freq: 277, endFreq: 262, type: 'triangle', dur: 0.24, vol: 0.22, delay: 0.34 });
    tone({ freq: 196, endFreq: 98, type: 'sawtooth', dur: 0.55, vol: 0.16, delay: 0.52 });
    noise({ dur: 0.6, vol: 0.08, filterType: 'lowpass', freq: 500, endFreq: 100, delay: 0.3 });
  }

  function levelUp() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    for (let i = 0; i < notes.length; i++) {
      tone({
        freq: notes[i],
        endFreq: notes[i],
        type: 'triangle',
        dur: 0.16,
        vol: 0.18,
        delay: i * 0.075,
      });
    }
    tone({ freq: 1568, endFreq: 1568, type: 'sine', dur: 0.22, vol: 0.1, delay: 0.3 });
  }

  function setMuted(value) {
    muted = !!value;
    try {
      if (master) master.gain.value = muted ? 0 : MASTER_VOLUME;
    } catch {
      /* ignore */
    }
  }

  function toggleMute() {
    setMuted(!muted);
    return muted;
  }

  function isMuted() {
    return muted;
  }

  function unlock() {
    try {
      const c = ensure();
      if (c && c.state === 'suspended') {
        const p = c.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } catch {
      /* ignore */
    }
  }

  return {
    jump,
    doubleJump,
    dash,
    orb,
    stomp,
    hit,
    explosion,
    gameOver,
    levelUp,
    setMuted,
    toggleMute,
    isMuted,
    unlock,
  };
}

export function playSfx(audio, name) {
  if (!audio) return;
  try {
    const fn = audio[name];
    if (typeof fn === 'function') fn();
  } catch {
    /* ignore */
  }
}
