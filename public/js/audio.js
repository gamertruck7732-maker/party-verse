// Tiny synthesized sound effects (no audio files needed).
let ctx = null, master = null;
export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0.35;
    master.connect(ctx.destination);
  } catch { ctx = null; }
}
export function setMuted(m) { if (master) master.gain.value = m ? 0 : 0.35; }

function tone({ f = 440, f2 = null, d = 0.15, type = 'sine', v = 0.5, delay = 0 }) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
  g.gain.setValueAtTime(v, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + d);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + d + 0.02);
}
function noise(d = 0.2, v = 0.3, hp = 800) {
  if (!ctx) return;
  const len = Math.floor(ctx.sampleRate * d);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter();
  f.type = 'highpass'; f.frequency.value = hp;
  src.buffer = buf; g.gain.value = v;
  src.connect(f); f.connect(g); g.connect(master);
  src.start();
}
export const sfx = {
  jump: () => tone({ f: 300, f2: 620, d: 0.14, type: 'square', v: 0.15 }),
  land: () => tone({ f: 160, f2: 80, d: 0.08, type: 'sine', v: 0.3 }),
  dive: () => tone({ f: 500, f2: 200, d: 0.2, type: 'sawtooth', v: 0.12 }),
  bounce: () => tone({ f: 200, f2: 900, d: 0.3, type: 'sine', v: 0.4 }),
  hit: () => { noise(0.15, 0.35, 300); tone({ f: 120, f2: 60, d: 0.15, type: 'square', v: 0.2 }); },
  beep: () => tone({ f: 660, d: 0.15, type: 'square', v: 0.18 }),
  go: () => tone({ f: 990, d: 0.4, type: 'square', v: 0.2 }),
  crack: () => noise(0.12, 0.2, 1500),
  click: () => tone({ f: 800, d: 0.05, type: 'triangle', v: 0.2 }),
  qualify: () => [523, 659, 784, 1046].forEach((f, i) => tone({ f, d: 0.18, type: 'triangle', v: 0.3, delay: i * 0.1 })),
  out: () => [400, 300, 200].forEach((f, i) => tone({ f, d: 0.25, type: 'sawtooth', v: 0.15, delay: i * 0.15 })),
  win: () => [523, 659, 784, 659, 784, 1046].forEach((f, i) => tone({ f, d: 0.22, type: 'triangle', v: 0.3, delay: i * 0.12 })),
  respawn: () => tone({ f: 400, f2: 800, d: 0.25, type: 'triangle', v: 0.2 }),
  power: () => { tone({ f: 220, f2: 880, d: 0.22, type: 'sawtooth', v: 0.12 }); noise(0.18, 0.12, 2000); },
  shock: () => { tone({ f: 90, f2: 40, d: 0.35, type: 'sine', v: 0.5 }); noise(0.3, 0.25, 200); },
  boom: () => { noise(0.6, 0.5, 60); tone({ f: 70, f2: 30, d: 0.6, type: 'sine', v: 0.6 }); },
  coin: () => { tone({ f: 988, d: 0.07, type: 'square', v: 0.12 }); tone({ f: 1319, d: 0.16, type: 'square', v: 0.12, delay: 0.07 }); },
  gem: () => [1046, 1319, 1568, 2093].forEach((f, i) => tone({ f, d: 0.12, type: 'triangle', v: 0.18, delay: i * 0.05 })),
  freeze: () => { tone({ f: 1800, f2: 600, d: 0.4, type: 'triangle', v: 0.15 }); noise(0.3, 0.1, 4000); },
  tick: () => tone({ f: 1400, d: 0.04, type: 'square', v: 0.08 }),
  emote: () => tone({ f: 660, f2: 990, d: 0.12, type: 'triangle', v: 0.15 }),
};
