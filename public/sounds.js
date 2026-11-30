// All sound effects are synthesised with the Web Audio API — no audio files needed.
const Sounds = (() => {
  let ctx = null;
  let muted = false;
  try { muted = localStorage.getItem('kaladont-muted') === '1'; } catch {}

  function audio() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  // Browsers only allow audio after a user gesture; unlock on the first one.
  ['pointerdown', 'keydown'].forEach((e) => window.addEventListener(e, () => audio(), { once: true }));

  // One note: frequency (Hz, or [from, to] for a slide), start offset, length.
  function tone(freq, at, len, { type = 'sine', vol = 0.2 } = {}) {
    if (muted) return;
    const c = audio();
    const t = c.currentTime + at;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    const [f0, f1] = Array.isArray(freq) ? freq : [freq, freq];
    osc.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + len);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + len);
    osc.connect(gain).connect(c.destination);
    osc.start(t);
    osc.stop(t + len + 0.05);
  }

  const play = {
    correct() {
      tone(659, 0, 0.12, { type: 'triangle', vol: 0.25 });
      tone(988, 0.08, 0.22, { type: 'triangle', vol: 0.25 });
    },
    wrong() {
      tone([220, 140], 0, 0.28, { type: 'sawtooth', vol: 0.12 });
      tone([233, 150], 0, 0.28, { type: 'square', vol: 0.06 });
    },
    tenLeft() {
      [0, 0.16, 0.32].forEach((at) => tone(1046, at, 0.09, { type: 'square', vol: 0.09 }));
    },
    join() {
      tone(523, 0, 0.12, { vol: 0.2 });
      tone(659, 0.07, 0.12, { vol: 0.2 });
      tone(784, 0.14, 0.2, { vol: 0.2 });
    },
    leave() {
      tone(587, 0, 0.14, { vol: 0.18 });
      tone(392, 0.1, 0.25, { vol: 0.18 });
    },
    eliminated() {
      tone([392, 196], 0, 0.5, { type: 'triangle', vol: 0.22 });
    },
    kaladont() {
      tone(784, 0, 0.1, { type: 'square', vol: 0.1 });
      tone(784, 0.1, 0.1, { type: 'square', vol: 0.1 });
      tone([523, 110], 0.22, 0.6, { type: 'sawtooth', vol: 0.12 });
    },
    win() {
      [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.11, 0.3, { type: 'triangle', vol: 0.22 }));
      tone(1046, 0.5, 0.6, { type: 'triangle', vol: 0.18 });
    },
    yourTurn() {
      tone(880, 0, 0.1, { vol: 0.12 });
    },
  };

  return {
    play: (name) => { try { play[name]?.(); } catch {} },
    get muted() { return muted; },
    toggle() {
      muted = !muted;
      try { localStorage.setItem('kaladont-muted', muted ? '1' : '0'); } catch {}
      return muted;
    },
  };
})();
