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
// EV motor. Electric cars don't vroom: there's no engine firing, so instead of a low, buzzy rumble you hear
//  - the motor and inverter whine: near-pure tones that climb from a few hundred Hz to ~2 kHz with speed,
//    a little louder when you're accelerating hard,
//  - the low-speed pedestrian warning hum (what EVs play below ~20 km/h so people hear them coming),
//  - and, at speed, mostly tyre roar and wind.
let hum = null, lastSpeed = 0;
export function setHum(speed, boosting) {
  if (!ctx) return;
  if (speed == null) { if (hum) { const t = ctx.currentTime; hum.wg.gain.setTargetAtTime(0, t, 0.1); hum.ag.gain.setTargetAtTime(0, t, 0.1); hum.rg.gain.setTargetAtTime(0, t, 0.1); } return; }
  if (!hum) {
    const osc = (type, dest) => { const o = ctx.createOscillator(); o.type = type; o.connect(dest); o.start(); return o; };
    // whine: a sine plus a quieter tone at a gear-mesh ratio, through a gentle bandpass
    const wg = ctx.createGain(), wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.Q.value = 0.7; wf.frequency.value = 900; wg.gain.value = 0;
    const w2 = ctx.createGain(); w2.gain.value = 0.35;
    const o1 = osc('sine', wf), o2 = osc('sine', w2); w2.connect(wf); wf.connect(wg); wg.connect(master);
    // pedestrian warning hum: soft and low, only at walking pace
    const ag = ctx.createGain(), af = ctx.createBiquadFilter(); af.type = 'lowpass'; af.frequency.value = 600; ag.gain.value = 0;
    const a1 = osc('triangle', af), a2 = osc('sine', af); af.connect(ag); ag.connect(master);
    // tyres and wind: filtered noise that grows with speed
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let b0 = 0; for (let i = 0; i < len; i++) { b0 = 0.985 * b0 + 0.15 * (Math.random() * 2 - 1); d[i] = b0; }   // soft brown-ish noise
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const rf = ctx.createBiquadFilter(), rg = ctx.createGain(); rf.type = 'lowpass'; rf.frequency.value = 300; rg.gain.value = 0;
    src.connect(rf); rf.connect(rg); rg.connect(master); src.start();
    hum = { wg, wf, o1, o2, ag, a1, a2, rf, rg };
  }
  const t = ctx.currentTime, v = Math.max(0, speed), acc = Math.max(0, v - lastSpeed); lastSpeed = v;
  const f = 280 + v * 46 + (boosting ? 180 : 0);
  hum.o1.frequency.setTargetAtTime(f, t, 0.06); hum.o2.frequency.setTargetAtTime(f * 1.52, t, 0.06);
  hum.wf.frequency.setTargetAtTime(f * 1.1, t, 0.08);
  const load = Math.min(1, acc * 12);                  // pulling hard: the whine comes up
  hum.wg.gain.setTargetAtTime(Math.min(0.05, (v > 0.3 ? 0.008 : 0) + v * 0.0007 + load * 0.02) * (boosting ? 1.4 : 1), t, 0.08);
  const slow = v < 6 ? 1 - v / 6 : 0;                  // fades out by ~20 km/h, like the real thing
  hum.a1.frequency.setTargetAtTime(190 + v * 14, t, 0.1); hum.a2.frequency.setTargetAtTime(287 + v * 21, t, 0.1);
  hum.ag.gain.setTargetAtTime(v > 0.2 ? 0.022 * slow : 0, t, 0.12);
  hum.rf.frequency.setTargetAtTime(220 + v * 28, t, 0.15);
  hum.rg.gain.setTargetAtTime(Math.min(0.16, v * v * 0.00013), t, 0.15);
}
export const sfx = {
  horn: () => { tone({ f: 392, d: 0.45, type: 'square', v: 0.12 }); tone({ f: 494, d: 0.45, type: 'square', v: 0.1 }); },
  bump: () => { noise(0.12, 0.25, 200); tone({ f: 110, f2: 60, d: 0.12, type: 'sine', v: 0.35 }); },
  launch: () => tone({ f: 300, f2: 900, d: 0.35, type: 'sawtooth', v: 0.1 }),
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

// a British two-tone police siren ("nee-naw"): a tone switched between ~770 and ~960 Hz by a slow square wave.
// vol 0 switches it off.
let siren = null;
export function setSiren(vol) {
  if (!ctx) return;
  if (!siren && vol > 0) {
    const o = ctx.createOscillator(), lfo = ctx.createOscillator(), depth = ctx.createGain(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = 'triangle'; o.frequency.value = 865; lfo.type = 'square'; lfo.frequency.value = 1.1; depth.gain.value = 95;
    lfo.connect(depth); depth.connect(o.frequency); f.type = 'lowpass'; f.frequency.value = 2400;
    o.connect(f); f.connect(g); g.connect(master); g.gain.value = 0; o.start(); lfo.start();
    siren = { o, lfo, g };
  }
  if (siren) siren.g.gain.setTargetAtTime(Math.max(0, Math.min(0.12, vol * 0.12)), ctx.currentTime, 0.15);
}
