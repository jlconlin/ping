// Boots the game and runs the frame loop: input -> simulation -> sound, HUD, picture.
import { World } from './world.js';
import { Renderer } from './render.js';
import { Sim } from './sim.js';
import { DIVES, endless, furnish } from './levels.js';
import { AudioEngine } from './audio.js';
import { UI } from './ui.js';
import { Input } from './input.js';
import { BODY_FROM, chaseDir, chaseRoom, contactGlows, pressOnScreen, wrenGlows } from './wren.js';
import { clamp, lerp } from './math.js';

const PALETTES = {
  abyss: { near: [0.34, 1, 0.74], far: [0.12, 0.34, 0.95] },
  amber: { near: [1, 0.8, 0.42], far: [0.5, 0.2, 0.08] },
  contrast: { near: [1, 1, 1], far: [0.45, 0.7, 1] },
};
const ENDINGS = {
  silent: ['You kept your hands off the switch.', 'Forty seconds is a long time in the dark. At the end of it, something the size of a cathedral let out a breath, and settled, and closed its eyes that were not eyes.', 'It had asked a question for ten thousand years. Silence, it turns out, is also a reply: I hear you. Rest.', 'The Wren rose for six hours. Nothing followed. Somewhere above two hundred metres you noticed you had been humming.'],
  answer: ['You pinged.', 'One small, bright, human sound. It crossed the room and touched every wall, and every wall leaned in to listen.', 'Then they answered. Not one voice: all of them, from every cave on the way down, the ones that had chased you and the ones that had only watched. They had been practising.', 'The Wren was found adrift at dawn, undamaged, with its recorder still running. There are eleven hours of tape. It is the most beautiful thing anyone has ever heard, and it ends with your voice, saying hello.'],
};
const TIPS = ['A soft ping reaches forty metres. A loud one tells everything within a hundred and thirty where you are.', 'Hold Shift to drift. Almost nothing can hear you.', 'Throw a decoy down one passage, then leave by another.', 'Red light means something else is looking. Put rock between you and it.', 'The dots show where a thing was, not where it is.', 'True recorders rise. Low, then high.', 'It goes to the last sound it heard. Do not be there.'];

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('ping.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ping.' + k, JSON.stringify(v)); } catch { /* private window */ } },
};
const saved = store.get('progress', {}), progress = { done: saved && typeof saved.done === 'object' && saved.done && !Array.isArray(saved.done) ? saved.done : {}, endless: Number.isFinite(saved?.endless) ? saved.endless : null };
const canvas = document.getElementById('view'), audio = new AudioEngine();
let renderer, sim = null, mode = 'boot', current = null, time = 0, acc = 0, last = 0, warp = 0, captions = new Map(), loadToken = 0, hintStage = 0, attract = null, run = null, slow = 0, frames = 0, overAt = 0;

const ui = new UI({
  onStart: (i) => { run = null; startDive(i); }, onEndless: (kind) => { const d = new Date(); run = { seed: kind === 'daily' ? d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate() : (Math.random() * 1e6) | 0, kind, depth: 1 }; startDive('endless'); },
  onResume: resume, onRestart: () => startDive(current), onQuit: title,
  onNext: () => { if (run) { run.depth++; startDive('endless'); } else if (current + 1 < DIVES.length) startDive(current + 1); else title(); },
  onSettings: apply, onCloseLog: () => { resume(); if (afterLog) { ui.hint(...afterLog); afterLog = null; } },
  onUiSound: (k) => { if (mode === 'pause' || mode === 'fatal') return; /* the pause menu stays silent, or it would wake the whole soundscape */ audio.start(); audio.play(k === 'move' ? 'ui_move' : 'ui_select'); },
});
const input = new Input(canvas, ui, () => { if (mode === 'play' && !window.__ping?.hold) pause(); }, () => ui.toggleView());

function apply(s) {
  document.getElementById('ui').classList.toggle('outside', s.view === 'outside');
  audio.setVolumes(s); if (renderer) renderer.quality = s.quality === 'low' ? 0.55 : s.quality === 'high' ? 1 : renderer.auto || 1;
  if (sim) sim.detail = detail();
  if (sim) sim.palette = PALETTES[s.palette] || PALETTES.abyss;
}
// Fewer dots for phones and for the low setting.
function detail() { return ui.settings.quality === 'low' ? 0.45 : ui.settings.quality !== 'high' && matchMedia('(pointer: coarse)').matches ? 0.6 : 1; }
// Letting go of a charge because a menu opened must not count as firing it.
function dropCharge() { if (sim) sim.sub.charge = 0; audio.setCharge(0); audio.setScrape(0); }
let pendingLog = null, afterLog = null;
function hintSoon(text, seconds) { if (pendingLog || mode === 'log') afterLog = [text, seconds]; else ui.hint(text, seconds); }
function openLog() {
  const { log, index } = pendingLog; pendingLog = null; mode = 'log'; input.live = false; input.release(); input.unlock(); dropCharge();
  audio.setEngine(0, true); audio.play('log_open'); ui.showLog({ title: log[0], text: log[1], index, total: sim.beacons.length });
}
function pause() {
  if (sim?.over) { if (document.hidden) audio.suspend(); return; } // the results screen is about to open
  dropCharge(); mode = 'pause'; input.live = false; input.release(); input.unlock(); audio.suspend(); ui.showPause(); }
function resume() {
  if (!sim || sim.over) return;
  audio.start(); audio.resume(); mode = 'play'; input.release(); input.live = true; input.lock(); ui.showHud(); last = performance.now();
}
function title() {
  loadToken++; sim = null; run = null; mode = 'title'; input.live = false; input.unlock(); audio.resume(); audio.stopAll(); audio.setAmbience(null);
  ui.showTitle({ dives: DIVES.map((d, i) => ({ name: d.name, blurb: d.blurb, unlocked: i === 0 || !!progress.done[i - 1], done: !!progress.done[i], best: progress.done[i] || null })), endlessBest: progress.endless });
  if (attract) useWorld(attract);
}

// One worker per cave. If workers are unavailable the same code runs right here.
async function buildWorld(def, token, onProgress) {
  const world = new World(def); let worker = null;
  try {
    worker = new Worker(new URL('./caster.js', import.meta.url), { type: 'module' });
    const w = worker, plain = { ...def, scripts: undefined };
    const grid = await new Promise((ok, no) => {
      const late = setTimeout(() => no(new Error('worker timed out')), 15000);
      w.onerror = (e) => { clearTimeout(late); no(e); };
      w.onmessage = ({ data: m }) => { if (m.type === 'progress') { if (token === loadToken) onProgress?.(m.p); } else if (m.type === 'baked') { clearTimeout(late); ok(m.grid); } };
      w.postMessage({ type: 'bake', id: 1, def: plain });
    });
    world.grid = grid;
  } catch (e) {
    console.warn('Sonar worker unavailable, using the main thread', e); worker?.terminate(); worker = null; let t = performance.now();
    for (const p of world.bake()) if (performance.now() - t > 14) { onProgress?.(p); await new Promise((r) => setTimeout(r)); if (token !== loadToken) return null; t = performance.now(); }
  }
  if (token !== loadToken) { worker?.terminate(); return null; }
  if (worker) worker.onmessage = ({ data: m }) => { if (m.type === 'dots' && activeWorker === worker) renderer.append(m.buf, m.n); };
  return { world, level: furnish(world, def), worker };
}
let activeWorker = null;
function useWorld(b) { if (activeWorker && activeWorker !== attract?.worker && activeWorker !== b.worker) activeWorker.terminate(); activeWorker = b.worker; renderer.setWorld(b.world); }

const fx = {
  visual: true,
  cast(job) { if (!activeWorker) return false; activeWorker.postMessage({ type: 'cast', id: 1, job }); return true; },
  point: (...a) => renderer.point(...a),
  sound: (name, o = {}) => audio.play(name, { pos: o.p, gain: o.gain, pitch: o.pitch }),
  caption(text, p) { const now = time; if (now - (captions.get(text) ?? -99) < 5) return; captions.set(text, now); ui.caption(text, p ? sim.bearing(p) : null); },
  event: onEvent,
};

async function startDive(i) {
  const token = ++loadToken; current = i; mode = 'loading'; input.live = false; input.unlock(); audio.resume(); audio.stopAll(); sim = null;
  const def = i === 'endless' ? endless(run.seed, run.depth) : DIVES[i], tip = TIPS[Math.floor(Math.random() * TIPS.length)];
  pendingLog = afterLog = null; ui.clearMessages(); ui.showLoading(def.name, tip, 0);
  const b = await buildWorld(def, token, (p) => ui.showLoading(def.name, tip, p));
  if (!b) return;
  useWorld(b); captions = new Map(); hintStage = 0; hintAt = 0; warp = 0; acc = 0; back = 0;
  sim = new Sim(b.world, b.level, { difficulty: ui.settings.difficulty, fx, palette: PALETTES[ui.settings.palette] });
  sim.detail = detail();
  if (run?.hull) sim.sub.hull = Math.min(sim.sub.hullMax, run.hull + 1);
  audio.setAmbience(i === 'endless' ? (run.depth % 4) + 1 : i); mode = 'ready'; ui.showReady(def.name, def.blurb);
}

function onEvent(name, v) {
  if (name === 'found') {
    ui.flash('pickup'); const log = sim.level.logs[sim.found - 1];
    if (log) pendingLog = { log, index: sim.found, at: time + 0.7 };
  } else if (name === 'exit') hintSoon('That is all of them. Return to the ascent line.', 6);
  else if (name === 'hurt') { ui.flash('hurt'); warp = 1; }
  else if (name === 'bump') warp = Math.max(warp, clamp(v / 14, 0, 0.5));
  else if (name === 'spotted') ui.hint(v ? 'It sees you.' : 'It caught a glimpse of you.', 2.5);
  else if (name === 'finale') {
    if (v === 1) audio.setAmbience(5);
    if (v === 2) ui.hint('It is leaving room for a reply.', 12);
    if (v > 2) ui.clearMessages(); if (v === 3) audio.play('ending_answer'); if (v === 4) audio.play('ending_silent');
  } else if (name === 'over') {
    overAt = time; input.live = false; audio.setCharge(0); audio.setScrape(0); audio.setTension(0); audio.setEngine(0, true);
    if (v.kind === 'dead') audio.play('death'); if (v.kind === 'won') audio.play('dive_complete');
  }
}

function finishScreen() {
  const o = sim.over, s = sim.stats; mode = 'over'; input.release(); input.unlock();
  const time = Math.round(s.time);
  if (o.kind === 'dead') { ui.showDeath({ reason: o.reason, tip: TIPS[Math.floor(Math.random() * TIPS.length)], time, pings: s.pings }); if (run) run = { ...run, depth: 1, hull: 0 }; return; }
  if (run) { run.hull = sim.sub.hull; if (run.depth > (progress.endless || 0)) progress.endless = run.depth; }
  else { const b = progress.done[current]; progress.done[current] = { time: Math.min(time, b?.time ?? 1e9), pings: Math.min(s.pings, b?.pings ?? 1e9) }; }
  store.set('progress', progress);
  if (o.kind === 'won') ui.showComplete({ name: sim.level.name, time, pings: s.pings, found: sim.found, total: sim.beacons.length, quietRating: s.heard === 0 ? 'Never heard' : s.heard < 4 ? 'Barely heard' : s.heard < 9 ? 'Overheard' : 'Dinner bell', isLast: !run && current === DIVES.length - 1, endless: !!run });
  else ui.showEnding(o.kind, { time, pings: s.pings, text: ENDINGS[o.kind] });
}

// First-dive tutorial: each hint waits until you have done the previous thing.
function tutorial() {
  if (pendingLog || mode !== 'play') return;
  if (current === 1 && !run && hintStage === 0 && sim.t > 3) { hintStage = 1; ui.hint(ui.touch.active ? 'Something here is listening. Decoy throws a noisemaker for it to chase.' : 'Something here is listening. Right mouse or Q throws a noisemaker for it to chase.', 9); }
  if (current !== 0 || run) return;
  const touch = ui.touch.active, s = sim.sub, H = [
    [() => sim.t > 1, touch ? 'Tap Ping to see.' : 'Click to ping.'], [() => sim.stats.pings > 0 && sim.t > 4, touch ? 'Hold Ping longer for a louder one.' : 'Hold the button longer for a louder one.'],
    [() => sim.stats.loud > 0 || sim.t > 12, touch ? 'Left stick to move. Drag to look.' : 'W A S D to move. Space to rise, C to sink.'], [() => Math.hypot(...s.v) > 3, 'Listen. A recorder calls in two rising notes. The ring below shows where.'],
    [() => sim.found > 0 && mode === 'play', touch ? 'Tap Quiet to drift silently. Tap again to stop.' : 'Hold Shift to run silent. Nothing here can hear you yet.'],
    [() => sim.t - hintAt > 10, touch ? 'Tap View to see the Wren from outside.' : 'Press V to see the Wren from outside.']];
  if (hintStage < H.length && H[hintStage][0]()) { ui.hint(H[hintStage][1], 7); hintStage++; hintAt = sim.t; }
}

function glows() {
  const out = [], s = sim.sub, O = [1, 0.52, 0.14];
  for (const b of sim.beacons) if (!b.got) out.push({ p: b.p, s: 0.5 + b.lit * 1.5, col: O, a: 0.35 + b.lit * 1.4 });
  for (const c of sim.creatures) {
    if (c.kind === 'mimic' && c.cool < 6) { const lit = clamp((c.nextCall - 3.5) / 1.1, 0, 1); out.push({ p: [c.p[0], c.p[1] + 0.4, c.p[2]], s: 0.5 + lit * 1.5, col: O, a: 0.35 + lit * 1.4 }); }
    if (c.kind === 'jelly') { out.push({ p: c.p, s: 3 + c.lit * 1.6, col: [0.28, 0.4, 1], a: 0.13 + c.lit * 0.7 }); for (let k = 1; k < 5; k++) out.push({ p: [c.p[0] + Math.sin(sim.t + k) * 0.4, c.p[1] - k * 0.9, c.p[2] + Math.cos(sim.t * 0.8 + k) * 0.4], s: 0.6, col: [0.5, 0.45, 1], a: 0.12 + c.lit * 0.5 }); }
  }
  for (const d of sim.decoys) out.push({ p: d.p, s: 1.6, col: [0.8, 1, 0.9], a: 0.3 + 0.9 * Math.max(0, d.next - 0.5) });
  if (sim.level.exit && (sim.exitOpen || Math.hypot(s.p[0] - sim.level.exit[0], s.p[2] - sim.level.exit[2]) < 30)) for (let k = -9; k < 14; k++) out.push({ p: [sim.level.exit[0], sim.level.exit[1] + k * 1.3, sim.level.exit[2]], s: 0.45, col: [0.5, 1, 0.75], a: (sim.exitOpen ? 0.75 : 0.14) * (0.6 + 0.4 * Math.sin(sim.t * 3 - k * 0.6)) });
  return out;
}

function camera(p, yaw, pitch, roll = 0, fov = 1.25) {
  const cp = Math.cos(pitch), sp = Math.sin(pitch), sy = Math.sin(yaw), cy = Math.cos(yaw), cr = Math.cos(roll), sr = Math.sin(roll);
  const fwd = [sy * cp, sp, -cy * cp], r = [cy, 0, sy], u = [-sy * sp, cp, cy * sp];
  return { eye: p, fwd, right: r.map((v, i) => v * cr + u[i] * sr), up: u.map((v, i) => v * cr - r[i] * sr), fov };
}

let hintAt = 0, back = 0; // metres between the camera and the submarine
let roll = 0, dark = 0, tuned = null, capped = false;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = window.__ping?.freeze ? 0 : clamp((now - last) / 1000, 0, 0.1); last = now; time += dt;
  const set = ui.settings, calm = !!set.reduceFlash; warp = Math.max(0, warp - dt * 1.2);
  if (sim && (mode === 'play' || mode === 'ready' || mode === 'over')) {
    if (mode === 'play') {
      acc = Math.min(acc + dt, 0.1); const step = 1 / 60;
      while (acc >= step && mode === 'play') { acc -= step; sim.step(input.read(step, set), step); }
      const s = sim.sub; if (!sim.over && pendingLog && time >= pendingLog.at) openLog();
      if (mode !== 'play') { /* a recording just opened */ } else if (!sim.over) {
        tutorial(); audio.setCharge(s.charge); audio.setScrape(s.rub > 0.5 ? s.slide : 0); audio.setEngine(clamp(Math.hypot(...s.v) / 9, 0, 1), s.quiet); audio.setTension(sim.threat);
        ui.updateHud({ hull: s.hull, hullMax: s.hullMax, depth: sim.level.depth - (s.p[1] - sim.level.start[1]), heading: s.yaw, speed: Math.hypot(...s.v), noise: s.noise, quiet: s.quiet, charge: s.charge, cooldown: s.cool ? s.cool / s.cool0 : 0, decoys: s.decoys, found: sim.found, total: sim.beacons.length, threat: sim.threat, objective: sim.level.finale ? 'Go down' : sim.exitOpen ? 'Return to the ascent line' : 'Find the recorders', contacts: sim.contacts });
      } else if (time - overAt > (sim.over.kind === 'dead' ? 2.2 : 1.4)) finishScreen();
    } else if (mode === 'over') sim.step({}, dt);
  }
  dark = lerp(dark, mode === 'loading' ? 0 : mode === 'pause' || mode === 'log' ? 0.45 : mode === 'over' ? 0.35 : 1, 1 - Math.exp(-dt * 4));
  if (sim) {
    const s = sim.sub, side = s.v[0] * Math.cos(s.yaw) + s.v[2] * Math.sin(s.yaw), shake = calm ? 0 : warp * 0.05;
    roll = lerp(roll, -side * 0.012, 1 - Math.exp(-dt * 4));
    const cam = camera([s.p[0], s.p[1] + Math.sin(sim.t * 0.9) * 0.06, s.p[2]], s.yaw + Math.sin(time * 61) * shake, s.pitch + Math.sin(sim.t * 0.6) * 0.004 + Math.sin(time * 47) * shake, roll + Math.sin(sim.t * 0.5) * 0.006);
    audio.setListener(cam.eye, cam.fwd, cam.up); // the hydrophones stay on the hull in either view
    const hull = { p: cam.eye, right: cam.right, up: cam.up, fwd: cam.fwd }, room = set.view === 'outside' ? chaseRoom(sim.world, hull.p, cam.fwd) : 0;
    back = Math.min(lerp(back, room, 1 - Math.exp(-dt * 6)), set.view === 'outside' ? room : back); if (back < 0.02) back = 0;
    if (back) { const d = chaseDir(cam.fwd); cam.eye = hull.p.map((v, i) => v + d[i] * back); }
    const body = back > BODY_FROM, lit = [...glows(), ...contactGlows(s, sim.t, calm), ...(body ? wrenGlows(hull.p, hull, cam.eye, s.hurt) : [])];
    const press = s.wall && s.rub > 0 ? [...pressOnScreen(s.wall, cam), s.rub] : [0, 0, 0];
    const dead = sim.over?.kind === 'dead' ? clamp(1 - (time - overAt) / 2, 0.04, 1) : 1;
    renderer.draw(cam, sim.t, { waves: sim.waves, glows: lit, sub: hull, body, touching: s.rub || 0, press, lamp: s.quiet ? 0.6 : 1, hurt: Math.max(s.hurt, sim.threat > 0.75 ? (sim.threat - 0.75) * 0.6 : 0) * (calm ? 0.5 : 1), warp: calm ? 0 : warp, dark: dark * dead, calm });
  } else if (attract) {
    const a = attract; a.t += dt; a.yaw += dt * 0.035;
    if ((a.next -= dt) <= 0) { a.next = 7.5; a.sim.sub.yaw = a.yaw + 0.1; a.sim.sub.p = a.eye; a.sim.ping(a.eye, { rays: 90000, range: 130, gain: 1.1 }); }
    a.sim.t = a.t; a.sim.updateWaves(dt); a.sim.runJobs();
    renderer.draw(camera(a.eye, a.yaw, -0.06), a.t, { waves: a.sim.waves, lamp: 0.3, dark: dark * 0.8, calm });
  }
  // In auto quality, trade resolution for a steady frame rate.
  if (set.quality === 'auto' && mode === 'play' && dt > 0) {
    slow += dt;
    if (++frames === 90) {
      const ms = slow / 90 * 1000; slow = frames = 0;
      // If the last cut bought nothing, the display is capping us, not the graphics: undo it and stop.
      if (tuned && ms > tuned.ms * 0.9) { renderer.auto = renderer.quality = tuned.from; tuned = null; capped = true; }
      else if (ms > 21 && !capped && renderer.quality > 0.45) { tuned = { ms, from: renderer.quality }; renderer.auto = renderer.quality = Math.max(0.45, renderer.quality * 0.8); }
      else tuned = null;
    }
  }
}

async function boot() {
  try { renderer = new Renderer(canvas); } catch (e) { console.error(e); ui.fatal(e.message); return; }
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); loadToken++; mode = 'fatal'; input.live = false; input.release(); input.unlock(); audio.suspend(); ui.fatal('The graphics device was reset. Reload the page to keep diving. Finished dives are saved.', 'Ping lost the picture'); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (mode === 'play') { if (!window.__ping?.hold) pause(); } else audio.suspend(); } else if (mode !== 'pause' && mode !== 'fatal') audio.resume(); });
  apply(ui.settings);
  const b = await buildWorld({ ...DIVES[1], creatures: [], beacons: [] }, loadToken);
  if (b) {
    const s = new Sim(b.world, b.level, { fx: { visual: true, point: fx.point, cast: fx.cast }, palette: PALETTES[ui.settings.palette] }), r = b.world.rooms[1].p;
    attract = { world: b.world, worker: b.worker, sim: s, eye: [r[0] + 4, r[1] + 3, r[2] + 17], yaw: -0.5, t: 0, next: 1 };
  }
  title(); last = performance.now(); requestAnimationFrame(frame);
  if (new URLSearchParams(location.search).has('debug')) window.__ping = { get sim() { return sim; }, get attract() { return attract; }, get mode() { return mode; }, freeze: false, hold: true, async view(room, off, yaw, pitch = -0.15, n = 90) { const p = sim.world.rooms[room].p, s = sim.sub; s.p = p.map((v, i) => v + off[i]); s.v = [0, 0, 0]; s.yaw = yaw; s.pitch = pitch; for (const c of sim.creatures) if (c.spine) { c.state = 'dormant'; c.wakeAt = 99; } this.freeze = true; sim.ping(s.p, { rays: 95000, range: 140 }); await this.step(n); return sim.world.sample(...s.p); }, async pose(kind, off, look = 0, n = 40, rays = 95000) { const s = sim.sub, c = sim.creatures.find((q) => q.kind === kind); this.freeze = false; c.state = 'dormant'; c.wakeAt = 99; const T = c.spine ? c.spine[0] : c.p; s.p = [T[0] + off[0], T[1] + off[1], T[2] + off[2]]; s.v = [0, 0, 0]; const d = [T[0] - s.p[0], T[1] - s.p[1], T[2] - s.p[2]]; s.yaw = Math.atan2(d[0], -d[2]) + look; s.pitch = Math.atan2(d[1], Math.hypot(d[0], d[2])); this.freeze = true; sim.ping(s.p, { rays, range: 140 }); await this.step(n); return sim.world.sample(...s.p); }, async step(n) { await new Promise((r) => setTimeout(r, 500)); for (let i = 0; i < n; i++) sim.step({}, 1 / 60); time += n / 60; }, renderer, ui, input, startDive, resume, progress, set run(v) { run = v; } };
}
boot();
