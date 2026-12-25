// Ping: all sound is synthesized here. Web Audio only, no samples.
// Everything is built against a BaseAudioContext, so it can be rendered offline:
//   const a = new AudioEngine(); a._build(offlineCtx); a.play('ping_big');

const MAX_VOICES = 32;
const MAX_ECHOES = 14;

const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const unit = (v, d = 0) => clamp(num(v, d), 0, 1);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

// ---------- buffers ----------

const noiseCache = new WeakMap();

function noiseBuffers(ctx) {
  let b = noiseCache.get(ctx);
  if (b) return b;
  const len = Math.floor(ctx.sampleRate * 3);
  const white = ctx.createBuffer(1, len, ctx.sampleRate);
  const brown = ctx.createBuffer(1, len, ctx.sampleRate);
  const w = white.getChannelData(0);
  const br = brown.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    w[i] = Math.random() * 2 - 1;
    last = (last + 0.02 * w[i]) / 1.02;
    br[i] = last * 3.5;
  }
  // remove the step at the loop point of the brown noise
  const drift = br[len - 1] - br[0];
  for (let i = 0; i < len; i++) br[i] -= (drift * i) / len;
  b = { white, brown };
  noiseCache.set(ctx, b);
  return b;
}

// A huge flooded cave: long stereo tail that darkens as it decays, a few hard early reflections.
function impulse(ctx, seconds = 5.5) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    const pre = Math.floor(sr * 0.035);
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / sr;
      const k = 0.06 + 0.6 * Math.exp(-t * 1.3); // one-pole coefficient: bright -> dull
      lp += k * (Math.random() * 2 - 1 - lp);
      d[i] = lp * Math.exp(-t * 1.25) * Math.min(1, t * 18);
    }
    for (let r = 0; r < 9; r++) {
      const at = Math.floor(sr * rand(0.04, 0.42));
      d[at] += rand(-0.6, 0.6) * (1 - at / (sr * 0.5));
    }
  }
  return buf;
}

// ---------- voice: a disposable subgraph ----------

class Voice {
  constructor(ctx, t, pitch = 1) {
    this.ctx = ctx;
    this.t = t;
    this.p = pitch;
    this.end = t + 0.05;
    this.nodes = [];
    this.sources = [];
    this.out = this.node(ctx.createGain());
    this.dead = false;
  }

  node(n) { this.nodes.push(n); return n; }

  hz(f) { return clamp(f * this.p, 1, this.ctx.sampleRate * 0.45); }

  gain(value, dest = this.out) {
    const g = this.node(this.ctx.createGain());
    g.gain.value = value;
    g.connect(dest);
    return g;
  }

  filter(type, f, q = 1, dest = this.out) {
    const n = this.node(this.ctx.createBiquadFilter());
    n.type = type;
    n.frequency.value = this.hz(f);
    n.Q.value = q;
    n.connect(dest);
    return n;
  }

  // envelope gain: silent -> peak over a, hold, exponential fall over d
  env(t0, a, hold, d, peak, dest = this.out) {
    const g = this.gain(0, dest);
    const s = this.t + t0;
    g.gain.setValueAtTime(0, s);
    g.gain.linearRampToValueAtTime(peak, s + a);
    g.gain.setValueAtTime(peak, s + a + hold);
    g.gain.exponentialRampToValueAtTime(Math.max(1e-5, peak * 0.001), s + a + hold + d);
    g.gain.linearRampToValueAtTime(0, s + a + hold + d + 0.02);
    return g;
  }

  source(src, t0, dur) {
    const s = this.t + t0;
    src.start(s, src.buffer ? rand(0, 2) : undefined);
    src.stop(s + dur + 0.05);
    this.sources.push(src);
    this.end = Math.max(this.end, s + dur + 0.05);
    return src;
  }

  // o: { t, a, hold, d, g, f, f2, glide, type, dest, vib:[rate, cents], fm:[ratio, index] }
  tone(o) {
    const { t = 0, a = 0.01, hold = 0, d = 0.5, g = 0.3, f = 440, f2, glide, type = 'sine', dest = this.out, vib, fm } = o;
    const dur = a + hold + d;
    const osc = this.node(this.ctx.createOscillator());
    osc.type = type;
    const s = this.t + t;
    osc.frequency.setValueAtTime(this.hz(f), s);
    if (f2) osc.frequency.exponentialRampToValueAtTime(this.hz(f2), s + (glide ?? dur));
    if (vib) {
      const lfo = this.node(this.ctx.createOscillator());
      const depth = this.node(this.ctx.createGain());
      lfo.frequency.value = vib[0];
      depth.gain.value = vib[1];
      lfo.connect(depth);
      depth.connect(osc.detune);
      this.source(lfo, t, dur);
    }
    if (fm) {
      const mod = this.node(this.ctx.createOscillator());
      const depth = this.node(this.ctx.createGain());
      mod.frequency.value = this.hz(f * fm[0]);
      depth.gain.setValueAtTime(this.hz(f * fm[0]) * fm[1], s);
      depth.gain.exponentialRampToValueAtTime(1, s + dur);
      mod.connect(depth);
      depth.connect(osc.frequency);
      this.source(mod, t, dur);
    }
    osc.connect(this.env(t, a, hold, d, g, dest));
    return this.source(osc, t, dur);
  }

  // o: { t, a, hold, d, g, type, f, f2, q, brown, dest }
  noise(o) {
    const { t = 0, a = 0.005, hold = 0, d = 0.3, g = 0.3, type = 'bandpass', f = 1000, f2, q = 1, brown = false, dest = this.out } = o;
    const dur = a + hold + d;
    const src = this.node(this.ctx.createBufferSource());
    src.buffer = noiseBuffers(this.ctx)[brown ? 'brown' : 'white'];
    src.loop = true;
    const flt = this.filter(type, f, q, this.env(t, a, hold, d, g, dest));
    if (f2) {
      flt.frequency.setValueAtTime(this.hz(f), this.t + t);
      flt.frequency.exponentialRampToValueAtTime(this.hz(f2), this.t + t + dur);
    }
    src.connect(flt);
    return this.source(src, t, dur);
  }

  // amplitude-modulated input: returns a node to connect through
  tremolo(rate, depth, t0, dur, dest = this.out, rate2) {
    const g = this.gain(1 - depth, dest);
    const lfo = this.node(this.ctx.createOscillator());
    const amt = this.node(this.ctx.createGain());
    lfo.type = 'triangle';
    lfo.frequency.setValueAtTime(rate, this.t + t0);
    if (rate2) lfo.frequency.linearRampToValueAtTime(rate2, this.t + t0 + dur);
    amt.gain.value = depth;
    lfo.connect(amt);
    amt.connect(g.gain);
    this.source(lfo, t0, dur);
    return g;
  }

  finish(onDone) {
    const k = this.ctx.createConstantSource();
    k.offset.value = 0;
    k.onended = () => {
      for (const n of this.nodes) n.disconnect();
      this.nodes.length = this.sources.length = 0;
      this.dead = true;
      onDone?.();
    };
    k.start();
    k.stop(this.end + 0.05);
    this.nodes.push(k);
    this.keeper = k;
  }

  kill(now) {
    this.out.gain.cancelScheduledValues(now);
    this.out.gain.setTargetAtTime(0, now, 0.015);
    for (const s of this.sources) s.stop(now + 0.1);
    this.keeper?.stop(now + 0.12);
  }
}

// ---------- one-shots ----------

// the submarine ping, shared by ping_big and endings
function sonar(v, t, f, g, d) {
  v.tone({ t, f: f * 1.006, f2: f, glide: 0.09, a: 0.006, hold: 0.12, d, g });
  v.tone({ t, f: f * 1.0035, a: 0.02, hold: 0.1, d: d * 0.85, g: g * 0.45 }); // slow beating shimmer
  v.tone({ t, f: f * 2.002, a: 0.004, d: d * 0.35, g: g * 0.16 });
  v.tone({ t, f: f * 3.01, a: 0.003, d: d * 0.14, g: g * 0.08 });
  v.tone({ t, f: f * 0.5, a: 0.03, d: d * 0.6, g: g * 0.22 });
  v.noise({ t, f: f * 2, q: 3, d: 0.05, g: g * 0.5 });
  // two distant wall returns
  v.tone({ t: t + 0.62, f: f * 0.998, a: 0.05, d: d * 0.4, g: g * 0.13 });
  v.tone({ t: t + 1.37, f: f * 0.995, a: 0.09, d: d * 0.35, g: g * 0.06 });
}

// beacon and mimic share a timbre; the mimic lies in the interval and the detune
function call(v, t, f, g, len, sour) {
  v.tone({ t, f, a: 0.015, hold: len * 0.4, d: len, g, type: 'triangle', vib: [5, sour ? 14 : 5] });
  v.tone({ t, f: f * (sour ? 2.04 : 2), a: 0.01, d: len * 0.7, g: g * 0.3 });
  v.tone({ t, f: f * 3, a: 0.008, d: len * 0.4, g: g * 0.18 });
  v.tone({ t, f: f * (sour ? 4.13 : 4), a: 0.004, d: 0.12, g: g * 0.12 });
  v.noise({ t, f: f * 4, q: 2, d: 0.025, g: g * 0.35 }); // attack transient helps HRTF localisation
}

// creature throat: a slow pulse train pushed through two formants
function throat(v, o) {
  const { t = 0, f, f2, a, hold = 0, d, g, form = [320, 900], q = 7 } = o;
  const bus = v.gain(g);
  for (let i = 0; i < 2; i++) {
    const flt = v.filter('bandpass', form[i], q, v.gain(i ? 2.2 : 3.5, bus));
    v.tone({ t, f: f * (1 + i * 0.013), f2, a, hold, d, g: 0.5, type: 'sawtooth', vib: [rand(6, 11), 90], dest: flt });
  }
}

function clicks(v, t, count, gap, f, g, accel = 1) {
  let at = t;
  for (let i = 0; i < count; i++) {
    v.noise({ t: at, f: f * rand(0.85, 1.2), q: 9, a: 0.001, d: 0.035, g: g * rand(0.6, 1) });
    at += gap * rand(0.75, 1.3);
    gap *= accel;
  }
}

function glass(v, t, f, g, d) {
  const partials = [1, 2.76, 5.4, 8.93];
  partials.forEach((r, i) => v.tone({ t: t + i * 0.004, f: f * r, a: 0.003, d: d / (1 + i * 0.7), g: g / (1 + i * 1.4) }));
  v.tone({ t, f: f * 1.004, a: 0.02, d: d * 0.8, g: g * 0.4 });
}

function choirNote(v, t, f, g, a, hold, d, dest = v.out) {
  const flt = v.filter('lowpass', clamp(f * 5, 600, 4000), 0.6, dest);
  for (const det of [0.995, 1.005]) {
    v.tone({ t, f: f * det, a, hold, d, g: g * 0.35, type: 'sawtooth', vib: [rand(3.5, 5.5), 8], dest: flt });
  }
  v.tone({ t, f, a, hold, d, g: g * 0.8, dest });
}

// each: fn(voice), rev = reverb send, ref = panner reference distance, vol = trim
const SOUNDS = {
  ping_small: { rev: 0.45, fn(v) {
    v.tone({ f: 1760, f2: 1640, a: 0.004, d: 0.32, g: 0.22 });
    v.tone({ f: 2640, a: 0.003, d: 0.1, g: 0.05 });
    v.tone({ t: 0.3, f: 1636, a: 0.03, d: 0.25, g: 0.03 });
  } },
  ping_big: { rev: 0.85, ref: 14, fn(v) { sonar(v, 0, 1175, 0.34, 2.8); } },
  echo: { rev: 0.35, fn(v) {
    const lp = v.filter('lowpass', 2200, 0.7);
    v.tone({ f: 1170, f2: 1120, a: 0.008, d: 0.13, g: 0.16, dest: lp });
    v.noise({ f: 1500, q: 6, d: 0.05, g: 0.12, dest: lp });
  } },
  beacon: { rev: 0.4, ref: 14, fn(v) {
    call(v, 0, midi(76), 0.26, 0.38, false); // E5 up to B5: a clean rising fifth
    call(v, 0.34, midi(83), 0.26, 0.75, false);
  } },
  mimic: { rev: 0.4, ref: 14, fn(v) {
    call(v, 0, midi(82.7), 0.26, 0.38, true);
    call(v, 0.37, midi(76.6), 0.26, 0.8, true); // falls, a little short of the fifth
    v.tone({ t: 0.37, f: midi(76.6) * 0.5, f2: midi(75) * 0.5, a: 0.2, d: 0.6, g: 0.05 });
  } },
  pickup: { rev: 0.45, fn(v) {
    [67, 71, 74, 79].forEach((n, i) => {
      v.tone({ t: i * 0.075, f: midi(n), a: 0.02, d: 1.3, g: 0.13, type: 'triangle' });
      v.tone({ t: i * 0.075, f: midi(n + 12), a: 0.01, d: 0.5, g: 0.035 });
    });
    v.tone({ f: midi(55), a: 0.15, d: 1.4, g: 0.12 });
  } },
  decoy: { rev: 0.35, fn(v) {
    v.tone({ f: 150, f2: 42, glide: 0.2, a: 0.003, d: 0.35, g: 0.55 });
    v.noise({ type: 'lowpass', f: 2500, f2: 200, d: 0.28, g: 0.35 });
    for (let i = 0; i < 22; i++) {
      const t = 0.08 + i * 0.055 + rand(0, 0.04);
      const f = rand(280, 900);
      v.tone({ t, f, f2: f * rand(1.5, 2.3), a: 0.008, d: rand(0.04, 0.09), g: 0.14 * (1 - i / 26) });
    }
  } },
  decoy_chirp: { rev: 0.4, ref: 10, fn(v) {
    const am = v.tremolo(31, 0.48, 0, 0.5);
    v.tone({ f: 820, f2: 1900, a: 0.004, hold: 0.18, d: 0.15, g: 0.16, type: 'square', dest: am });
    v.tone({ f: 1310, f2: 600, a: 0.004, hold: 0.2, d: 0.14, g: 0.13, type: 'sawtooth', dest: am });
    v.noise({ f: 2800, q: 1.5, hold: 0.2, d: 0.15, g: 0.22, dest: am });
    clicks(v, 0.02, 8, 0.042, 1800, 0.45);
  } },
  hunter_idle: { rev: 0.55, ref: 12, fn(v) {
    clicks(v, 0, Math.floor(rand(5, 9)), 0.11, 950, 0.7, rand(0.93, 1.08));
    throat(v, { t: 0.55, f: rand(34, 48), f2: 26, a: 0.4, d: 1.4, g: 0.3, form: [230, 640] });
    v.tone({ t: 0.6, f: rand(68, 80), f2: 52, a: 0.5, d: 1.3, g: 0.1 });
  } },
  hunter_alert: { rev: 0.5, ref: 12, fn(v) {
    throat(v, { f: 19, f2: 92, a: 0.5, hold: 0.45, d: 0.35, g: 0.55, form: [420, 1250] });
    v.tone({ f: 95, f2: 260, a: 0.8, hold: 0.2, d: 0.3, g: 0.09, type: 'triangle', vib: [13, 60] });
    clicks(v, 0.05, 12, 0.13, 1500, 0.5, 0.86);
  } },
  hunter_attack: { rev: 0.45, ref: 12, fn(v) {
    const lp = v.filter('lowpass', 5200, 0.7);
    const am = v.tremolo(47, 0.4, 0, 1.2, lp, 23);
    for (const f of [640, 683, 911]) {
      v.tone({ f: f * 0.6, f2: f * 1.25, glide: 0.14, a: 0.025, hold: 0.45, d: 0.5, g: 0.085, type: 'sawtooth', vib: [17, 140], dest: am });
    }
    v.noise({ f: 2300, f2: 1100, q: 1.6, a: 0.02, hold: 0.4, d: 0.5, g: 0.22, dest: am });
    throat(v, { f: 75, f2: 40, a: 0.03, hold: 0.4, d: 0.6, g: 0.3, form: [500, 1500], q: 5 });
  } },
  hunter_lost: { rev: 0.6, ref: 12, fn(v) {
    throat(v, { f: 62, f2: 21, a: 0.25, d: 1.8, g: 0.35, form: [300, 700] });
    v.tone({ f: 233, f2: 104, a: 0.3, d: 1.6, g: 0.1, type: 'triangle', vib: [4, 25] });
    v.noise({ f: 900, f2: 220, q: 1.2, a: 0.35, d: 1.3, g: 0.09 });
  } },
  enemy_ping: { rev: 0.8, ref: 14, fn(v) {
    const wet = v.filter('bandpass', 950, 1.1, v.gain(1.5));
    v.tone({ f: 1010, f2: 1140, glide: 0.25, a: 0.11, hold: 0.1, d: 1.7, g: 0.2, vib: [8.5, 55], fm: [0.503, 0.7], dest: wet });
    v.tone({ f: 1019, f2: 870, a: 0.16, d: 1.3, g: 0.11, type: 'triangle', vib: [6, 40], dest: wet });
    throat(v, { f: 210, f2: 150, a: 0.09, d: 0.7, g: 0.12, form: [850, 1150], q: 9 });
    clicks(v, 0.02, 3, 0.05, 1300, 0.25);
    v.tone({ t: 0.7, f: 1080, f2: 900, a: 0.1, d: 0.8, g: 0.035, vib: [9, 80] });
  } },
  jelly_chime: { rev: 0.6, fn(v) {
    const root = pick([84, 86, 89, 91]);
    glass(v, 0, midi(root), 0.14, 1.6);
    glass(v, 0.09, midi(root + 7), 0.08, 1.3);
  } },
  jelly_shriek: { rev: 0.65, ref: 10, fn(v) {
    [81, 82, 87, 88, 93].forEach((n, i) => {
      v.tone({ t: i * 0.035, f: midi(n), f2: midi(n + 1.5), a: 0.09, hold: 0.5, d: 0.9, g: 0.07, vib: [9 + i * 1.7, 45] });
      v.tone({ t: i * 0.035, f: midi(n) * 2.76, a: 0.05, d: 0.6, g: 0.014 });
    });
    v.noise({ f: 6000, q: 3, a: 0.1, hold: 0.3, d: 0.7, g: 0.07 });
  } },
  collide: { rev: 0.3, fn(v) {
    v.tone({ f: 105, f2: 38, a: 0.003, d: 0.5, g: 0.6 });
    v.tone({ f: 211, f2: 190, a: 0.002, d: 0.35, g: 0.14, type: 'triangle' });
    v.noise({ type: 'lowpass', f: 700, d: 0.14, g: 0.5 });
    const am = v.tremolo(rand(24, 38), 0.5, 0.05, 0.7);
    v.noise({ t: 0.06, f: rand(1100, 1700), f2: 500, q: 5, a: 0.05, hold: 0.2, d: 0.35, g: 0.32, dest: am });
  } },
  hull_creak: { rev: 0.5, fn(v) {
    const f = rand(52, 80);
    const am = v.tremolo(rand(5, 9), 0.4, 0, 2);
    const bp = v.filter('bandpass', rand(430, 620), 9, v.gain(3, am));
    v.tone({ f, f2: f * rand(0.6, 1.5), a: 0.25, hold: 0.3, d: 0.9, g: 0.28, type: 'sawtooth', vib: [3, 120], dest: bp });
    v.tone({ t: 0.2, f: rand(170, 240), f2: 130, a: 0.2, d: 1, g: 0.06, type: 'triangle' });
  } },
  breach: { rev: 0.4, fn(v) {
    v.tone({ f: 90, f2: 30, a: 0.002, d: 0.9, g: 0.55 });
    const am = v.tremolo(63, 0.5, 0, 0.9);
    for (const f of [437, 619, 1013]) {
      v.tone({ f, f2: f * rand(0.45, 0.7), a: 0.008, d: 0.7, g: 0.08, type: 'sawtooth', fm: [1.41, 1.8], dest: am });
    }
    v.noise({ f: 2400, f2: 600, q: 2, d: 0.55, g: 0.4, dest: am });
    v.noise({ t: 0.25, type: 'highpass', f: 3200, q: 0.5, a: 0.15, hold: 0.7, d: 1.3, g: 0.16 }); // hiss
  } },
  leviathan_call: { rev: 0.95, ref: 40, fn(v) {
    const lp = v.filter('lowpass', 900, 0.8);
    v.tone({ f: 55, f2: 82, glide: 2.4, a: 1.2, hold: 1.4, d: 2.6, g: 0.3, vib: [1.6, 35], dest: lp });
    v.tone({ f: 27.5, f2: 41, a: 1.6, hold: 1.2, d: 2.6, g: 0.2, dest: lp });
    v.tone({ t: 0.3, f: 165, f2: 110, a: 1.4, hold: 1, d: 2.4, g: 0.1, type: 'triangle', vib: [2.3, 40], fm: [0.5, 1.2], dest: lp });
    throat(v, { t: 0.5, f: 41, f2: 58, a: 1.5, hold: 0.8, d: 2.2, g: 0.2, form: [190, 430], q: 6 });
    v.tone({ t: 2.9, f: 247, f2: 131, a: 0.8, d: 2.2, g: 0.07, vib: [3, 30] });
  } },
  leviathan_move: { rev: 0.6, ref: 35, fn(v) {
    const am = v.tremolo(rand(2.5, 4), 0.35, 0, 4);
    v.noise({ brown: true, type: 'lowpass', f: 190, f2: 90, a: 1, hold: 1.2, d: 1.8, g: 0.6, dest: am });
    v.noise({ brown: true, f: 420, q: 3, a: 1.2, hold: 0.8, d: 1.5, g: 0.45, dest: v.tremolo(13, 0.5, 0, 4) });
    v.tone({ f: 34, f2: 29, a: 1.2, hold: 1, d: 1.8, g: 0.22 });
    for (let i = 0; i < 6; i++) v.noise({ t: rand(0.3, 3), f: rand(250, 700), q: 4, d: rand(0.08, 0.2), g: rand(0.15, 0.35) });
  } },
  ui_move: { rev: 0.08, fn(v) { v.tone({ f: 680, f2: 760, a: 0.004, d: 0.07, g: 0.11 }); } },
  ui_select: { rev: 0.2, fn(v) {
    v.tone({ f: 660, a: 0.004, d: 0.12, g: 0.13 });
    v.tone({ t: 0.07, f: 990, a: 0.004, d: 0.28, g: 0.13 });
  } },
  log_open: { rev: 0.12, fn(v) {
    v.noise({ f: 2600, q: 2, a: 0.001, d: 0.025, g: 0.55 });
    v.tone({ f: 190, f2: 90, a: 0.002, d: 0.06, g: 0.22, type: 'square', dest: v.filter('lowpass', 900) });
    v.noise({ t: 0.11, f: 1800, q: 2, a: 0.001, d: 0.03, g: 0.3 });
    v.noise({ t: 0.14, type: 'highpass', f: 2000, q: 0.5, a: 0.04, hold: 0.25, d: 0.45, g: 0.07, dest: v.tremolo(19, 0.45, 0.14, 0.75) });
    for (let i = 0; i < 9; i++) v.noise({ t: rand(0.15, 0.7), f: rand(900, 4000), q: 5, d: 0.012, g: rand(0.08, 0.2) });
  } },
  dive_complete: { rev: 0.6, fn(v) {
    [50, 57, 62, 66, 69].forEach((n, i) => choirNote(v, i * 0.22, midi(n), 0.11, 0.5, 0.7, 2));
    [74, 78, 81].forEach((n, i) => v.tone({ t: 0.9 + i * 0.2, f: midi(n), a: 0.01, d: 1.6, g: 0.07 }));
  } },
  death: { rev: 0.35, fn(v) {
    v.noise({ type: 'lowpass', f: 300, f2: 5000, a: 0.32, d: 0.03, g: 0.3 }); // the water rushing in
    v.tone({ t: 0.34, f: 120, f2: 21, glide: 0.8, a: 0.003, hold: 0.1, d: 1.3, g: 0.75 });
    v.noise({ t: 0.34, type: 'lowpass', f: 3500, f2: 90, a: 0.002, d: 0.9, g: 0.65 });
    for (const f of [311, 466, 740]) v.tone({ t: 0.33, f, f2: f * 0.2, a: 0.003, d: 0.45, g: 0.09, type: 'sawtooth' });
    clicks(v, 0.36, 9, 0.04, 1100, 0.5, 1.2);
  } },
  ending_silent: { rev: 0.7, fn(v) {
    const chords = [[0, [50, 57, 64, 65]], [3.2, [46, 53, 62, 69]], [6.2, [50, 57, 62, 66, 76]]];
    chords.forEach(([t, notes], c) => notes.forEach((n) => choirNote(v, t, midi(n), 0.055, 1.6, c === 2 ? 2 : 1, 2.6)));
    [[2.4, 81], [5.3, 77], [8, 78]].forEach(([t, n]) => v.tone({ t, f: midi(n), a: 0.02, d: 2.2, g: 0.07 }));
    sonar(v, 9.2, midi(74), 0.09, 2.2);
  } },
  ending_answer: { rev: 0.8, fn(v) {
    sonar(v, 0, 1175, 0.18, 2.4);
    const swell = v.gain(0.8);
    swell.gain.setValueAtTime(0.55, v.t);
    swell.gain.linearRampToValueAtTime(1.15, v.t + 8.5);
    const notes = [74, 69, 78, 62, 81, 57, 66, 86, 50, 73, 38, 88, 76, 90];
    notes.forEach((n, i) => {
      const t = 1.3 + i * 0.5 - i * i * 0.009; // voices arrive faster and faster
      choirNote(v, t, midi(n), n < 60 ? 0.06 : 0.036, 1.1, 9.2 - t, 2.8, swell);
      if (i % 3 === 0) v.tone({ t, f: midi(n + 12), a: 0.01, d: 1.5, g: 0.04, dest: swell });
    });
    v.tone({ t: 5, f: midi(26), a: 3, hold: 2, d: 3, g: 0.14 });
  } },
};

// ---------- ambience ----------

// drone: [midi, level]; pads are chords of midi notes; every: seconds between events [min, max]
const AMBIENCE = {
  title: { drone: [[38, 0.05], [45, 0.035]], water: [320, 0.05], pads: [[50, 57, 64, 65], [46, 53, 62, 69], [43, 50, 58, 69], [45, 52, 61, 64]], padEvery: [9, 11], padLevel: 0.05, every: [3, 7], events: ['note', 'note', 'drip', 'farping'], scale: [69, 72, 74, 76, 77, 81] },
  0: { drone: [[38, 0.05], [50, 0.012]], water: [520, 0.07], pads: [[50, 57, 64, 65], [53, 60, 67, 69], [48, 55, 62, 64]], padEvery: [16, 26], padLevel: 0.032, every: [3, 9], events: ['drip', 'drip', 'note'], scale: [74, 76, 77, 81, 84] },
  1: { drone: [[36, 0.05], [43.1, 0.02]], water: [380, 0.06], pads: [[48, 55, 61], [46, 53, 59]], padEvery: [18, 30], padLevel: 0.022, every: [4, 11], events: ['creak', 'clank', 'drip', 'clank'], scale: [55, 58, 61, 67] },
  2: { drone: [[41, 0.035], [48, 0.02]], water: [900, 0.035], pads: [[53, 60, 64, 71], [55, 62, 66, 69], [51, 58, 62, 69]], padEvery: [13, 22], padLevel: 0.028, every: [2.5, 8], events: ['glass', 'glass', 'drip'], scale: [77, 81, 83, 84, 88, 90] },
  3: { drone: [[34, 0.04], [35, 0.018]], water: [260, 0.035], pads: [[46, 52, 53]], padEvery: [28, 45], padLevel: 0.016, every: [7, 18], events: ['drip', 'click', 'creak'], scale: [65, 66, 71] },
  4: { drone: [[26, 0.09], [33, 0.04], [38.05, 0.012]], water: [150, 0.1], pads: [[38, 45, 52], [34, 41, 50]], padEvery: [20, 32], padLevel: 0.035, every: [9, 20], events: ['moan', 'creak', 'drip'], scale: [38, 41, 45] },
  5: { drone: [[38, 0.05], [45, 0.035], [57, 0.012]], water: [600, 0.025], pads: [[50, 57, 66, 69], [55, 62, 66, 71], [52, 57, 61, 68], [50, 57, 62, 64]], padEvery: [10, 15], padLevel: 0.04, every: [4, 10], events: ['glass', 'note', 'note'], scale: [74, 78, 81, 85, 86] },
};

const EVENTS = {
  drip(v, cfg) {
    const f = rand(900, 2100);
    v.tone({ f, f2: f * rand(1.3, 1.8), glide: 0.05, a: 0.003, d: 0.11, g: rand(0.03, 0.08) });
  },
  note(v, cfg) {
    const f = midi(pick(cfg.scale));
    v.tone({ f, a: 0.03, d: 3, g: 0.045 });
    v.tone({ f: f * 2.003, a: 0.01, d: 1.2, g: 0.01 });
  },
  glass(v, cfg) {
    const n = pick(cfg.scale);
    glass(v, 0, midi(n), 0.028, 3);
    if (Math.random() < 0.4) glass(v, rand(0.15, 0.6), midi(n + pick([-5, 2, 7])), 0.016, 2.4);
  },
  creak(v) { SOUNDS.hull_creak.fn(v); v.out.gain.value *= 0.3; },
  clank(v, cfg) {
    const f = midi(pick(cfg.scale)) * rand(0.97, 1.03);
    [1, 2.32, 3.87, 5.19].forEach((r, i) => v.tone({ f: f * r, a: 0.003, d: 2.2 / (i + 1), g: 0.04 / (i + 1) }));
    v.noise({ f: f * 4, q: 3, d: 0.04, g: 0.07 });
  },
  click(v) { clicks(v, 0, Math.floor(rand(1, 4)), 0.16, 700, 0.1); },
  moan(v, cfg) {
    const f = midi(pick(cfg.scale));
    v.tone({ f, f2: f * rand(0.8, 1.25), a: 2, d: 3.5, g: 0.09, type: 'triangle', vib: [1.3, 30], dest: v.filter('lowpass', 400) });
  },
  farping(v) { v.tone({ f: 1175, a: 0.03, hold: 0.05, d: 2.6, g: 0.035 }); },
};

// ---------- engine ----------

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this._vol = { master: 0.8, music: 0.7, sfx: 1 };
    this._voices = new Set();
    this._beats = new Set();
    this._ambIndex = undefined;
    this._bed = null;
    this._listener = null;
    this._drive = { level: 0, quiet: false };
    this._charge = 0;
    this._scrape = 0;
    this._tension = 0;
    this._suspended = false;
    this._timer = null;
    this._nextBeat = 0;
  }

  async start() {
    try {
      if (!this.ctx || this.ctx.state === 'closed') {
        const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!AC) return;
        this._build(new AC({ latencyHint: 'interactive' }));
      }
      this._suspended = false;
      if (!this._timer) this._timer = setInterval(() => this._tick(), 200);
      if (this.ctx.state !== 'running') await this.ctx.resume();
      this._tick();
    } catch (e) {
      console.warn('audio unavailable', e);
    }
  }

  suspend() {
    if (!this.ctx) return;
    this._suspended = true;
    this.ctx.suspend?.()?.catch?.(() => {});
  }

  resume() {
    if (!this.ctx) return;
    this._suspended = false;
    this.ctx.resume?.()?.catch?.(() => {});
  }

  _build(ctx) {
    this.ctx = ctx;
    this._voices = new Set();
    this._beats = new Set();
    this._bed = null;
    this._nextBeat = 0;
    const gain = (v, dest) => {
      const g = ctx.createGain();
      g.gain.value = v;
      if (dest) g.connect(dest);
      return g;
    };

    // master -> limiter -> safety soft clip -> speakers
    const clip = ctx.createWaveShaper();
    const curve = new Float32Array(2049);
    for (let i = 0; i < curve.length; i++) {
      const x = i / 1024 - 1;
      const a = Math.abs(x);
      curve[i] = Math.sign(x) * (a < 0.75 ? a : 0.75 + 0.2 * Math.tanh((a - 0.75) / 0.2));
    }
    clip.curve = curve;
    clip.connect(ctx.destination);
    const trim = gain(0.68, clip); // cancels the compressor's built-in makeup gain
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -6;
    lim.knee.value = 2;
    lim.ratio.value = 20;
    lim.attack.value = 0.002;
    lim.release.value = 0.25;
    lim.connect(trim);
    this._master = gain(this._vol.master, lim);

    const conv = ctx.createConvolver();
    conv.buffer = impulse(ctx);
    const ret = gain(0.9, this._master);
    conv.connect(ret);

    this._sfx = gain(this._vol.sfx, this._master);
    this._sfxSend = gain(this._vol.sfx, conv);
    this._music = gain(this._vol.music, this._master);
    this._musicSend = gain(this._vol.music, conv);

    this._buildMotor(ctx, gain);
    this._buildCharge(ctx, gain);
    this._buildScrape(ctx, gain);
    this._buildTension(ctx, gain);

    if (this._listener) this._applyListener(this._listener, true);
    this._applyEngine();
    this._applyCharge();
    this._applyScrape();
    this._applyTension();
    if (this._ambIndex !== undefined) this._startBed(this._ambIndex);
  }

  _osc(type, f, dest) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.connect(dest);
    o.start();
    return o;
  }

  _loop(kind, dest) {
    const s = this.ctx.createBufferSource();
    s.buffer = noiseBuffers(this.ctx)[kind];
    s.loop = true;
    s.connect(dest);
    s.start(0, rand(0, 2));
    return s;
  }

  _biquad(type, f, q, dest) {
    const n = this.ctx.createBiquadFilter();
    n.type = type;
    n.frequency.value = f;
    n.Q.value = q;
    n.connect(dest);
    return n;
  }

  _buildMotor(ctx, gain) {
    const m = (this._motor = {});
    m.gain = gain(0, this._sfx);
    m.lp = this._biquad('lowpass', 200, 1.5, m.gain);
    m.a = this._osc('sawtooth', 48, m.lp);
    m.b = this._osc('square', 24.2, m.lp);
    m.washGain = gain(0, this._sfx);
    const am = gain(0.6, m.washGain);
    const depth = gain(0.4, am.gain);
    m.blade = this._osc('sine', 6, depth);
    m.washLp = this._biquad('bandpass', 350, 0.8, am);
    this._loop('brown', m.washLp);
    m.quiet = gain(0, this._sfx);
    this._osc('sine', 172, m.quiet);
    this._osc('sine', 173.3, m.quiet);
  }

  // Rock dragging along the hull: gritty noise with a slow judder, over a low groan.
  _buildScrape(ctx, gain) {
    const s = (this._scrapeNodes = {});
    s.gain = gain(0, this._sfx);
    const am = gain(0.6, s.gain);
    s.judder = this._osc('triangle', 11, gain(0.4, am.gain));
    s.bp = this._biquad('bandpass', 700, 1.6, am);
    this._loop('brown', gain(5, s.bp));
    s.low = this._osc('sawtooth', 47, this._biquad('lowpass', 210, 3, gain(0.22, am)));
  }

  _buildCharge(ctx, gain) {
    const c = (this._chargeNodes = {});
    c.gain = gain(0, this._sfx);
    c.lp = this._biquad('lowpass', 5000, 0.7, c.gain);
    c.a = this._osc('sine', 300, c.lp);
    c.bGain = gain(0.3, c.lp);
    c.b = this._osc('sawtooth', 150, c.bGain);
  }

  _buildTension(ctx, gain) {
    const s = (this._tens = {});
    s.strings = gain(0, this._sfx);
    const send = gain(0.5, this._sfxSend);
    s.strings.connect(send);
    const trem = gain(0.7, s.strings);
    s.trem = this._osc('sine', 4, gain(0.3, trem.gain));
    s.lp = this._biquad('lowpass', 600, 2, trem);
    for (const [f, det] of [[220, -4], [233.1, 5], [311.1, -7], [329.6, 6]]) {
      this._osc('sawtooth', f, s.lp).detune.value = det;
    }
    s.sub = gain(0, this._sfx);
    this._osc('sine', 36.7, s.sub);
    this._osc('sine', 38.2, s.sub);
  }

  _set(param, value, tau = 0.05) {
    const now = this.ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(value, now, tau);
  }

  setVolumes({ master, music, sfx } = {}) {
    const v = this._vol;
    if (master !== undefined) v.master = unit(master, v.master);
    if (music !== undefined) v.music = unit(music, v.music);
    if (sfx !== undefined) v.sfx = unit(sfx, v.sfx);
    if (!this.ctx) return;
    this._set(this._master.gain, v.master);
    this._set(this._music.gain, v.music);
    this._set(this._musicSend.gain, v.music);
    this._set(this._sfx.gain, v.sfx);
    this._set(this._sfxSend.gain, v.sfx);
  }

  setListener(pos, fwd, up) {
    if (!pos || !fwd || !up) return;
    const next = [...pos.slice(0, 3), ...fwd.slice(0, 3), ...up.slice(0, 3)];
    if (next.length !== 9 || !next.every(Number.isFinite)) return;
    if (!Math.hypot(next[3], next[4], next[5]) || !Math.hypot(next[6], next[7], next[8])) return;
    const prev = this._listener;
    if (prev && next.every((x, i) => Math.abs(x - prev[i]) < 0.001)) return;
    this._listener = next;
    // jump (no glide) on the first call and after teleports
    const jump = !prev || Math.hypot(next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]) > 25;
    if (this.ctx) this._applyListener(next, jump);
  }

  _applyListener(s, jump) {
    const L = this.ctx.listener;
    if (L.positionX) {
      const params = [L.positionX, L.positionY, L.positionZ, L.forwardX, L.forwardY, L.forwardZ, L.upX, L.upY, L.upZ];
      const now = this.ctx.currentTime;
      params.forEach((p, i) => {
        p.cancelScheduledValues(now);
        if (jump) p.setValueAtTime(s[i], now);
        else p.setTargetAtTime(s[i], now, 0.025);
      });
    } else {
      L.setPosition(s[0], s[1], s[2]);
      L.setOrientation(s[3], s[4], s[5], s[6], s[7], s[8]);
    }
  }

  play(name, { pos, gain = 1, pitch = 1, delay = 0 } = {}) {
    const def = Object.hasOwn(SOUNDS, name) ? SOUNDS[name] : null;
    const ctx = this.ctx;
    if (!def || !ctx || this._suspended) return;
    // a context that is not running would hoard sounds and fire them all at once later
    if (!ctx.startRendering && ctx.state !== 'running') return;

    this._makeRoom(name);
    const t = ctx.currentTime + 0.01 + Math.max(0, num(delay));
    const v = new Voice(ctx, t, clamp(num(pitch, 1), 0.1, 4));
    v.name = name;
    v.out.gain.value = clamp(num(gain, 1), 0, 2);
    const rev = def.rev ?? 0.3;

    if (pos && pos.length >= 3 && [pos[0], pos[1], pos[2]].every(Number.isFinite)) {
      const l = this._listener;
      const dist = l ? Math.hypot(pos[0] - l[0], pos[1] - l[1], pos[2] - l[2]) : Math.hypot(pos[0], pos[1], pos[2]);
      const ref = def.ref ?? 8;
      const pan = v.node(ctx.createPanner());
      pan.panningModel = 'HRTF';
      pan.distanceModel = 'inverse';
      pan.refDistance = ref;
      pan.rolloffFactor = 1;
      pan.maxDistance = 10000;
      if (pan.positionX) {
        pan.positionX.value = pos[0];
        pan.positionY.value = pos[1];
        pan.positionZ.value = pos[2];
      } else {
        pan.setPosition(pos[0], pos[1], pos[2]);
      }
      pan.connect(this._sfx);
      const lp = v.node(ctx.createBiquadFilter());
      lp.type = 'lowpass';
      lp.Q.value = 0.5;
      lp.frequency.value = clamp(17000 * Math.exp(-dist / 48), 900, 17000);
      v.out.connect(lp);
      lp.connect(pan);
      // the reverberant field falls off more gently than the direct sound
      const send = v.node(ctx.createGain());
      send.gain.value = rev * Math.pow(ref / Math.max(ref, dist), 0.6);
      lp.connect(send);
      send.connect(this._sfxSend);
    } else {
      v.out.connect(this._sfx);
      const send = v.node(ctx.createGain());
      send.gain.value = rev;
      v.out.connect(send);
      send.connect(this._sfxSend);
    }

    def.fn(v);
    this._voices.add(v);
    v.finish(() => this._voices.delete(v));

    if (name === 'death' && this._bed) this._duck(t, 3.5);
  }

  _makeRoom(name) {
    const now = this.ctx.currentTime;
    const drop = (v) => {
      this._voices.delete(v);
      v.kill(now);
    };
    if (name === 'echo') {
      const echoes = [...this._voices].filter((v) => v.name === 'echo');
      if (echoes.length >= MAX_ECHOES) drop(echoes[0]);
    }
    if (this._voices.size >= MAX_VOICES) {
      const all = [...this._voices];
      drop(all.find((v) => v.name === 'echo') || all.find((v) => !v.name.startsWith('ending')) || all[0]);
    }
  }

  _duck(t, seconds) {
    const g = this._bed.duck.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(0, t + 0.3, 0.08);
    g.setTargetAtTime(1, t + seconds, 1);
  }

  setCharge(v) {
    const next = unit(v);
    if (next === this._charge || (next && Math.abs(next - this._charge) < 0.004)) return;
    this._charge = next;
    if (this.ctx) this._applyCharge();
  }

  _applyCharge() {
    const c = this._chargeNodes;
    const v = this._charge;
    const f = 260 * Math.pow(9, v);
    this._set(c.a.frequency, f, 0.04);
    this._set(c.b.frequency, f * 0.502, 0.04);
    this._set(c.gain.gain, v > 0 ? 0.015 + 0.075 * v : 0, v > 0 ? 0.04 : 0.03);
  }

  // 0 = clear water, 1 = dragging along rock at speed
  setScrape(v) {
    const next = unit(v);
    if (next === this._scrape || (next && Math.abs(next - this._scrape) < 0.01)) return;
    this._scrape = next;
    if (this.ctx) this._applyScrape();
  }

  _applyScrape() {
    const s = this._scrapeNodes, v = this._scrape;
    this._set(s.gain.gain, v > 0 ? 0.05 + 0.2 * v : 0, v > 0 ? 0.05 : 0.09);
    this._set(s.bp.frequency, 420 + 750 * v, 0.1);
    this._set(s.judder.frequency, 6 + 14 * v, 0.1);
  }

  setEngine(level, quiet) {
    const l = unit(level);
    const q = !!quiet;
    const d = this._drive;
    if (q === d.quiet && (l === d.level || (l && Math.abs(l - d.level) < 0.004))) return;
    this._drive = { level: l, quiet: q };
    if (this.ctx) this._applyEngine();
  }

  _applyEngine() {
    const m = this._motor;
    const { level: l, quiet: q } = this._drive;
    const loud = q ? 0 : l;
    this._set(m.gain.gain, loud > 0 ? 0.025 + 0.075 * loud : 0, 0.15);
    this._set(m.washGain.gain, q ? 0.05 * l : 0.3 * l, 0.2);
    this._set(m.quiet.gain, q ? 0.008 * l : 0, 0.2);
    this._set(m.a.frequency, 38 + 46 * l, 0.25);
    this._set(m.b.frequency, 19.2 + 23 * l, 0.25);
    this._set(m.lp.frequency, 130 + 330 * l, 0.2);
    this._set(m.washLp.frequency, q ? 220 : 260 + 400 * l, 0.3);
    this._set(m.blade.frequency, 3 + 9 * l, 0.3);
  }

  setTension(v) {
    const next = unit(v);
    if (next === this._tension || (next && Math.abs(next - this._tension) < 0.005)) return;
    this._tension = next;
    if (this.ctx) this._applyTension();
  }

  _applyTension() {
    const s = this._tens;
    const v = this._tension;
    this._set(s.strings.gain, 0.05 * Math.pow(Math.max(0, v - 0.15) / 0.85, 1.5), 0.6);
    this._set(s.lp.frequency, 350 + 1900 * v * v, 0.6);
    this._set(s.trem.frequency, 3 + 7 * v, 0.5);
    this._set(s.sub.gain, 0.11 * v * v, 0.5);
  }

  _heartbeat(t, v) {
    const voice = new Voice(this.ctx, t);
    voice.out.connect(this._sfx);
    const g = 0.12 + 0.34 * v;
    for (const [at, f, k] of [[0, 68, 1], [0.17, 58, 0.7]]) {
      voice.tone({ t: at, f, f2: 36, a: 0.008, d: 0.17, g: g * k });
      voice.tone({ t: at, f: f * 2, f2: 80, a: 0.004, d: 0.06, g: g * k * 0.25, type: 'triangle' });
    }
    this._beats.add(voice);
    voice.finish(() => this._beats.delete(voice));
  }

  // schedules heartbeats and ambient material slightly ahead of the clock
  _tick(until) {
    const ctx = this.ctx;
    if (!ctx || (!ctx.startRendering && ctx.state !== 'running')) return;
    const now = ctx.currentTime;
    const horizon = until ?? now + 0.45;

    if (this._tension > 0.06) {
      if (this._nextBeat < now) this._nextBeat = now + 0.02;
      while (this._nextBeat < horizon) {
        this._heartbeat(this._nextBeat, this._tension);
        this._nextBeat += 60 / (48 + 92 * this._tension);
      }
    }

    const bed = this._bed;
    if (!bed) return;
    const ahead = until ?? now + 1.6; // survives background-tab timer throttling
    const cfg = bed.cfg;
    if (bed.nextPad < now - 1) bed.nextPad = now + 0.1;
    if (bed.nextEvent < now - 1) bed.nextEvent = now + rand(...cfg.every);
    while (bed.nextPad < ahead) {
      this._pad(bed, bed.nextPad);
      bed.nextPad += rand(...cfg.padEvery);
    }
    while (bed.nextEvent < ahead) {
      this._event(bed, bed.nextEvent);
      bed.nextEvent += rand(...cfg.every);
    }
  }

  _bedVoice(bed, t, send) {
    const v = new Voice(this.ctx, t);
    const pan = v.node(this.ctx.createStereoPanner());
    pan.pan.value = rand(-0.7, 0.7);
    v.out.connect(pan);
    pan.connect(bed.duck);
    const s = v.node(this.ctx.createGain());
    s.gain.value = send;
    pan.connect(s);
    s.connect(bed.send);
    bed.voices.add(v);
    return v;
  }

  _pad(bed, t) {
    const cfg = bed.cfg;
    let i = Math.floor(Math.random() * cfg.pads.length);
    if (i === bed.lastPad) i = (i + 1) % cfg.pads.length;
    bed.lastPad = i;
    const v = this._bedVoice(bed, t, 0.55);
    const len = cfg.padEvery[0];
    const lp = v.filter('lowpass', rand(500, 1100), 0.5);
    cfg.pads[i].forEach((n, k) => {
      // voices enter at different times and sometimes rest, so no two swells match
      if (k > 1 && Math.random() < 0.25) return;
      const at = k * rand(0.3, 1.4);
      for (const det of [-6, 6]) {
        const o = v.tone({ t: at, f: midi(n), a: len * rand(0.3, 0.5), hold: len * 0.2, d: len * 0.7, g: cfg.padLevel * 0.5, type: 'triangle', dest: lp });
        o.detune.value = det + rand(-3, 3);
      }
    });
    v.finish(() => bed.voices.delete(v));
  }

  _event(bed, t) {
    const v = this._bedVoice(bed, t, 0.8);
    EVENTS[pick(bed.cfg.events)](v, bed.cfg);
    v.finish(() => bed.voices.delete(v));
  }

  setAmbience(index) {
    const next = index === null || index === undefined ? null : clamp(Math.round(num(index)), 0, 5);
    if (next === this._ambIndex) return;
    this._ambIndex = next;
    if (this.ctx) this._startBed(next);
  }

  _startBed(index) {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    this._stopBed(4);
    const cfg = AMBIENCE[index === null ? 'title' : index];
    const gain = (v, dest) => {
      const g = ctx.createGain();
      g.gain.value = v;
      g.connect(dest);
      return g;
    };
    const out = gain(0, this._music);
    const send = gain(0, this._musicSend);
    for (const g of [out, send]) {
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(1, now + 4);
    }
    const duck = gain(1, out);
    const bed = { cfg, out, send, duck, voices: new Set(), sources: [], nodes: [out, send, duck], nextPad: now + 0.3, nextEvent: now + rand(1.5, 4), lastPad: -1 };

    const lfo = (rate, depth, param) => {
      const g = ctx.createGain();
      g.gain.value = depth;
      g.connect(param);
      bed.sources.push(this._osc('sine', rate, g));
      bed.nodes.push(g);
    };
    for (const [n, level] of cfg.drone) {
      const g = gain(level * 0.7, duck);
      bed.nodes.push(g);
      bed.sources.push(this._osc('sine', midi(n), g), this._osc('sine', midi(n) * 1.0035, g));
      lfo(rand(0.02, 0.07), level * 0.3, g.gain);
    }
    const [f, level] = cfg.water;
    const wg = gain(level * 0.7, duck);
    const wf = this._biquad('lowpass', f, 0.8, wg);
    bed.nodes.push(wg, wf);
    bed.sources.push(this._loop('brown', wf));
    lfo(rand(0.04, 0.09), f * 0.4, wf.frequency);
    lfo(rand(0.05, 0.11), level * 0.3, wg.gain);
    bed.nodes.push(...bed.sources);
    this._bed = bed;
  }

  _stopBed(fade) {
    const bed = this._bed;
    if (!bed) return;
    this._bed = null;
    const now = this.ctx.currentTime;
    for (const g of [bed.out, bed.send]) {
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(g.gain.value, now);
      g.gain.linearRampToValueAtTime(0, now + fade);
    }
    const end = now + fade + 0.1;
    for (const s of bed.sources) s.stop(end);
    bed.sources[0].onended = () => {
      for (const v of bed.voices) v.kill(this.ctx.currentTime);
      for (const n of bed.nodes) n.disconnect();
    };
  }

  stopAll() {
    this._charge = 0;
    this._scrape = 0;
    this._tension = 0;
    this._drive = { level: 0, quiet: false };
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const set of [this._voices, this._beats]) {
      for (const v of set) v.kill(now);
      set.clear();
    }
    this._applyCharge();
    this._applyScrape();
    this._applyEngine();
    this._applyTension();
    if (this._bed) this._set(this._bed.duck.gain, 1, 0.2);
  }
}

export const SOUND_NAMES = Object.keys(SOUNDS);
