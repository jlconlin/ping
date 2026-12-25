// The game itself. No DOM, graphics or audio in here: everything it wants shown
// or heard goes through `fx`, so tests can play whole dives without a browser.
import { add, sub, mul, dot, len, dist, norm, cross, clamp, lerp, rng } from './math.js';
import { BODY, sampleBody } from './models.js';
import { WAVE, castRays } from './cast.js';

const RED = [1, 0.16, 0.1];
export const DIFFICULTY = {
  calm: { hull: 5, speed: 0.8, hearing: 0.7, decoys: 5 },
  normal: { hull: 3, speed: 1, hearing: 1, decoys: 3 },
  cruel: { hull: 2, speed: 1.14, hearing: 1.25, decoys: 2 },
};
const KIND = {
  hunter: { roam: 4.2, seek: 8.2, hunt: 11.5, reach: 4, bite: 1, clear: 2.2, ears: 1 },
  pinger: { roam: 3.6, seek: 7.2, hunt: 10.5, reach: 4, bite: 1, clear: 2.4, ears: 0.8, pingEvery: 11 },
  leviathan: { roam: 4.5, seek: 7.5, hunt: 9.2, reach: 8, bite: 2, clear: 5.5, ears: 1.2, pingEvery: 17 },
};
const NOFX = { point() {}, sound() {}, caption() {}, event() {}, visual: false };

export class Sim {
  constructor(world, level, { difficulty = 'normal', fx = {}, palette } = {}) {
    this.world = world; this.level = level; this.fx = { ...NOFX, ...fx }; this.diff = DIFFICULTY[difficulty] || DIFFICULTY.normal;
    this.palette = palette || { near: [0.55, 1, 0.86], far: [0.1, 0.42, 0.62] };
    this.rand = rng(level.seed * 7 + 3); this.detail = 1; this.t = 0; this.over = null; this.stats = { pings: 0, loud: 0, time: 0, heard: 0 };
    const hull = this.diff.hull;
    this.sub = { p: level.start.slice(), v: [0, 0, 0], yaw: level.yaw || 0, pitch: 0, hull, hullMax: hull, noise: 0, charge: 0, cool: 0, decoys: this.diff.decoys, quiet: false, throttle: 0, hurt: 0, safe: 0 };
    this.waves = []; this.jobs = []; this.decoys = []; this.scratch = new Float32Array(2600 * 4);
    this.beacons = level.beacons.map((b, i) => ({ p: b.slice(), i, got: false, next: 1.5 + i * 1.7, lit: 0 }));
    this.creatures = (level.creatures || []).map((c, i) => this.spawn(c, i));
    this.found = 0; this.contacts = []; this.threat = 0; this.exitOpen = this.beacons.length === 0; this.scripts = (level.scripts || []).map((s) => ({ ...s }));
  }

  spawn(c, i) {
    const b = BODY[c.kind], o = { ...c, i, p: c.p.slice(), home: c.p.slice(), dir: [0, 0, -1], state: 'roam', open: 0, alert: 0, wait: 0, stuck: 0, path: null, nextCall: 2 + i * 1.3, nextPing: 6 + i * 2, t: i * 9, scale: c.scale || 1, cool: 0 };
    if (b) o.spine = Array.from({ length: b.segments }, (_, k) => [o.p[0], o.p[1], o.p[2] + k * 0.05]);
    return o;
  }

  forward() { const { yaw, pitch } = this.sub, c = Math.cos(pitch); return [Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c]; }
  bearing(p) { const s = this.sub, a = Math.atan2(p[0] - s.p[0], -(p[2] - s.p[2])) - s.yaw; return Math.atan2(Math.sin(a), Math.cos(a)); }

  // ---- Sonar -------------------------------------------------------------
  ping(o, { rays, range, loud, color = null, owner = 'sub', gain = 1 }) {
    const wave = { p: o.slice(), r: 0.01, range, col: color || this.palette.near, a: gain, owner, seen: new Set(), color };
    this.waves.push(wave);
    if (this.fx.visual) {
      const off = this.rand() * 6.28;
      const aim = owner === 'sub' ? this.forward() : dist(o, this.sub.p) > 6 ? norm(sub(this.sub.p, o)) : null;
      const ax = aim && norm(cross(aim, Math.abs(aim[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
      const job = { o: wave.p, range, rays: Math.round(rays * this.detail), i: 0, t0: this.t, off, aim, ax, ay: aim && cross(ax, aim), color, near: this.palette.near, far: this.palette.far };
      if (!this.fx.cast || !this.fx.cast(job)) this.jobs.push(job);
    }
    if (loud) this.noise(o, loud, owner);
    return wave;
  }

  runJobs(budget = 2500) { if (this.jobs.length && castRays(this.world, this.jobs[0], budget, this.rand, this.fx.point)) this.jobs.shift(); }

  paint(kind, c, wave, n, col) {
    if (!this.fx.visual) return;
    if (n > 2400 && !wave.again) { this.paint(kind, c, { ...wave, again: 1 }, n, col); this.paint(kind, c, { ...wave, again: 1 }, n, col); }
    const m = sampleBody(kind, c, n, this.rand, this.scratch), s = this.scratch, o = wave.p;
    for (let i = 0; i < m; i++) {
      const x = s[i * 4], y = s[i * 4 + 1], z = s[i * 4 + 2], d = Math.hypot(x - o[0], y - o[1], z - o[2]);
      this.fx.point(x, y, z, this.t + clamp((d - wave.r) / WAVE, 0, 1.6), col[0], col[1], col[2], s[i * 4 + 3]);
    }
  }

  updateWaves(dt) {
    for (const w of this.waves) {
      w.r += WAVE * dt; w.a *= Math.exp(-dt * (w.owner === 'sub' ? 0.9 : 0.75));
      const reach = (p, extra = 0) => w.r >= dist(p, w.p) - extra && dist(p, w.p) < w.range + extra;
      for (const b of this.beacons) if (!b.got && !w.seen.has(b) && reach(b.p)) {
        w.seen.add(b);
        if (this.world.sees(w.p, b.p)) { this.paint('buoy', { p: b.p, dir: [0, 1, 0], t: this.t, open: 0, scale: 1.2 }, w, 420, [1, 0.62, 0.2]); if (w.owner === 'sub') this.fx.sound('echo', { p: b.p }); }
      }
      for (const c of this.creatures) if (c !== w.owner && !w.seen.has(c) && reach(c.p, c.kind === 'leviathan' ? 20 : 2)) {
        w.seen.add(c);
        const seen = this.world.sees(w.p, c.p) || (c.spine && this.world.sees(w.p, c.spine[c.spine.length >> 1]));
        if (!seen) continue;
        const col = c.kind === 'jelly' ? [0.5, 0.62, 1] : c.kind === 'mimic' ? (c.open > 0.3 ? RED : [1, 0.62, 0.2]) : RED;
        this.paint(c.kind, c, w, c.kind === 'leviathan' ? 2500 : c.kind === 'jelly' ? 500 : c.kind === 'mimic' && c.open < 0.3 ? 420 : 1700, col);
        if (c.kind === 'jelly') { c.lit = 1; this.fx.sound('jelly_chime', { p: c.p, pitch: 0.8 + (c.i % 5) * 0.12 }); }
        else if (w.owner === 'sub') { this.fx.sound('echo', { p: c.p, pitch: 0.6 }); this.fx.event('sighted', c); }
      }
      // A creature's own sonar finds you only if it has a clear line to you: hide behind rock.
      if (typeof w.owner === 'object' && !w.seen.has(this.sub) && reach(this.sub.p)) {
        w.seen.add(this.sub);
        if (this.world.sees(w.p, this.sub.p)) {
          // Close up it knows exactly where you are; far off it only gets a direction to try.
          const far = dist(w.p, this.sub.p), close = far < 38; this.alarm(w.owner, this.sub.p, close ? 1 : clamp(1 - far / 110, 0.3, 0.7), close); this.fx.event('spotted', close);
        }
        else this.fx.event('hidden', w.owner);
      }
    }
    this.waves = this.waves.filter((w) => w.r < w.range && w.a > 0.01);
  }

  // ---- Hearing -----------------------------------------------------------
  noise(p, loud, owner = null) {
    if (loud < 1) return;
    for (const c of this.creatures) {
      const k = KIND[c.kind];
      if (!k || c === owner || c.state === 'dormant') continue;
      const range = loud * k.ears * this.diff.hearing, d = dist(p, c.p);
      if (d < range) this.alarm(c, p, 1 - d / range * 0.7, false);
    }
  }

  alarm(c, p, strength, exact) {
    if (c.state === 'flee' || c.state === 'dormant') return;
    const wasCalm = c.state === 'roam', err = exact ? 0 : (1 - strength) * 14;
    const g = [p[0] + (this.rand() - 0.5) * err, p[1] + (this.rand() - 0.5) * err * 0.5, p[2] + (this.rand() - 0.5) * err];
    c.target = this.world.sample(g[0], g[1], g[2]) > 1 ? g : p.slice();
    c.alert = Math.min(1, Math.max(c.alert, strength * 0.7) + (exact ? 0.5 : 0.18)); c.wait = 0;
    c.state = c.alert > 0.72 ? 'hunt' : 'seek'; c.repath = Math.min(c.repath ?? 0, 0.25);
    if (wasCalm) { this.stats.heard++; this.fx.sound(c.kind === 'leviathan' ? 'leviathan_call' : 'hunter_alert', { p: c.p }); this.fx.caption('It heard something', c.p); this.fx.event('alerted', c); }
  }

  steer(c, k, dt) {
    const speed = (c.state === 'hunt' ? k.hunt : c.state === 'seek' ? k.seek : c.state === 'flee' ? k.seek : k.roam) * this.diff.speed;
    c.repath = (c.repath ?? 0) - dt;
    if (c.target && (c.repath <= 0 || !c.path)) {
      c.repath = c.state === 'hunt' ? 1.1 : 3.5;
      if (this.world.sees(c.p, c.target)) c.path = [c.target.slice()];
      else c.path = this.world.path(c.p, c.target, k.clear, k.clear > 4 ? 6 : 4) || this.world.path(c.p, c.target, k.clear * 0.6, 4);
      if (!c.path) { c.target = null; c.arrived = true; return; }
    }
    if (!c.path || !c.path.length) { c.arrived = true; return; }
    while (c.path.length > 1 && dist(c.p, c.path[0]) < k.clear + 1.5) c.path.shift();
    const to = sub(c.path[0], c.p), l = len(to);
    if (l < (c.path.length > 1 ? 3 : 1.8)) { c.path.shift(); if (!c.path.length) c.arrived = true; return; }
    const sway = Math.sin(this.t * 1.7 + c.i * 3) * 0.16, want = norm(add(mul(to, 1 / l), [sway * c.dir[2], Math.sin(this.t * 0.9 + c.i) * 0.08, -sway * c.dir[0]]));
    c.dir = norm(add(c.dir, mul(sub(want, c.dir), clamp(dt * (c.kind === 'leviathan' ? 1.3 : 3.2), 0, 1))));
    const go = speed * clamp(0.35 + dot(c.dir, want) * 0.65, 0.2, 1), was = c.p.slice();
    c.p = add(c.p, mul(c.dir, go * dt)); this.world.collide(c.p, k.clear * 0.55);
    c.stuck = dist(was, c.p) < go * dt * 0.25 ? c.stuck + dt : 0;
    if (c.stuck > 1.2) { c.path = null; c.repath = 0; c.stuck = 0; if (c.state === 'roam') c.target = null; }
  }

  updateSpine(c) {
    const s = c.spine, gap = BODY[c.kind].spacing * c.scale; s[0] = c.p.slice();
    for (let i = 1; i < s.length; i++) {
      const d = sub(s[i], s[i - 1]), l = len(d);
      if (l > gap) s[i] = add(s[i - 1], mul(d, gap / l));
    }
  }

  updateCreature(c, dt) {
    c.t += dt; const s = this.sub, d = dist(c.p, s.p); c.cool = Math.max(0, c.cool - dt);
    if (c.kind === 'jelly') {
      c.lit = Math.max(0, (c.lit || 0) - dt * 0.35);
      c.p[1] = c.home[1] + Math.sin(c.t * 0.3) * 1.5; c.p[0] = c.home[0] + Math.sin(c.t * 0.13) * 2; this.world.collide(c.p, 1.5);
      if (d < 4.2 && c.cool <= 0 && !this.over) {
        c.cool = 7; c.lit = 1.6; this.fx.sound('jelly_shriek', { p: c.p }); this.fx.caption('A jelly shrieks', c.p); this.fx.event('shriek', c);
        s.v = add(s.v, mul(norm(sub(s.p, c.p)), 4)); this.noise(c.p, 105);
      }
      return;
    }
    if (c.kind === 'mimic') {
      c.open = clamp(c.open + (c.cool > 6 || (d < 9 && c.cool <= 0) ? 2.6 : -0.8) * dt, 0, 1);
      if (c.cool <= 0 && (c.nextCall -= dt) <= 0) { c.nextCall = 4.6; this.fx.sound('mimic', { p: c.p }); if (d < 85) this.fx.caption('A falling call', c.p); }
      if (d < 7.5 && c.cool <= 0 && c.open > 0.85 && this.world.sees(c.p, s.p)) { c.cool = 14; this.bite(c, 1, 'The recorder was not a recorder'); this.noise(c.p, 70); }
      return;
    }
    const k = KIND[c.kind];
    if (c.state === 'dormant') { if (this.found >= (c.wakeAt ?? 1)) { c.state = 'roam'; this.fx.sound('leviathan_call', { p: c.p }); this.fx.caption('Something wakes', c.p); this.fx.event('woke', c); } this.updateSpine(c); return; }
    if (c.arrived) {
      c.arrived = false; c.target = null; c.path = null;
      if (c.state === 'roam' || c.state === 'flee') { c.wait = c.state === 'flee' ? 9 : 1 + this.rand() * 3; c.state = 'roam'; }
      else c.wait = c.state === 'hunt' ? 1.6 : 2.6;
    }
    if (!c.target) {
      c.wait -= dt;
      if (c.wait <= 0) {
        if (c.state !== 'roam') {
          // Search near where the sound was before giving up.
          c.alert -= 0.34;
          if (c.alert <= 0) { c.alert = 0; c.state = 'roam'; this.fx.sound('hunter_lost', { p: c.p }); this.fx.caption('It loses interest', c.p); this.fx.event('lost', c); }
          else { c.state = 'seek'; for (let i = 0; i < 8 && !c.target; i++) { const q = add(c.p, [(this.rand() - 0.5) * 34, (this.rand() - 0.5) * 14, (this.rand() - 0.5) * 34]); if (this.world.sample(...q) > k.clear) c.target = q; } }
        }
        if (c.state === 'roam') {
          const rooms = this.world.rooms.filter((r) => !c.rooms || c.rooms.includes(this.world.rooms.indexOf(r)));
          c.target = rooms[Math.floor(this.rand() * rooms.length)].p.slice();
        }
      }
    }
    if (c.target) this.steer(c, k, dt);
    this.updateSpine(c);
    c.open += ((d < 16 && c.state === 'hunt' ? 1 : 0.08) - c.open) * Math.min(1, dt * 4);
    if ((c.nextCall -= dt) <= 0) {
      c.nextCall = (c.state === 'hunt' ? 2.2 : 5.5) + this.rand() * 4;
      const n = c.kind === 'leviathan' ? 'leviathan_move' : 'hunter_idle';
      this.fx.sound(n, { p: c.p, pitch: c.state === 'hunt' ? 1.25 : 1 }); if (d < 60) this.fx.caption(c.kind === 'leviathan' ? 'Rock grinding' : 'Clicking', c.p);
    }
    if (k.pingEvery && (c.nextPing -= dt) <= 0) {
      c.nextPing = k.pingEvery * (c.state === 'hunt' ? 0.6 : 1);
      if (d < 150) { this.fx.sound('enemy_ping', { p: c.p, pitch: c.kind === 'leviathan' ? 0.55 : 1 }); this.fx.caption('A ping that is not yours', c.p); this.ping(c.p, { rays: c.kind === 'leviathan' ? 42000 : 26000, range: c.kind === 'leviathan' ? 120 : 80, color: RED, owner: c }); }
    }
    // At arm's length it does not need to hear you well.
    if (d < 13 && c.state !== 'flee' && s.noise > 0.2 && this.world.sees(c.p, s.p)) this.alarm(c, s.p, 1, true);
    if (d < k.reach && c.cool <= 0 && c.state !== 'flee' && s.safe <= 0) { c.cool = 5; this.bite(c, k.bite, c.kind === 'leviathan' ? 'You were swallowed whole' : 'It followed the sound'); if (!this.over) { c.state = 'flee'; c.alert = 0; c.target = this.farRoom(s.p); c.path = null; c.repath = 0; } }
  }

  farRoom(p) { return this.world.rooms.map((r) => r.p).sort((a, b) => dist(b, p) - dist(a, p))[Math.min(1, this.world.rooms.length - 1)].slice(); }

  bite(c, n, reason) {
    this.fx.sound('hunter_attack', { p: c.p }); this.damage(n, reason);
    this.paint(c.kind, { ...c, open: 1 }, { p: this.sub.p, r: 0 }, 2200, RED);
    this.sub.v = add(this.sub.v, mul(norm(sub(this.sub.p, c.p)), 13)); this.sub.safe = 3;
  }
  damage(n, reason) {
    const s = this.sub; s.hull -= n; s.hurt = 1; this.fx.sound('breach', {}); this.fx.event('hurt');
    if (s.hull <= 0) this.finish('dead', reason);
  }
  finish(kind, reason) { if (this.over) return; this.over = { kind, reason }; this.stats.time = this.t; this.fx.event('over', this.over); }

  // ---- Submarine ---------------------------------------------------------
  // input: { x, y, z (strafe, lift, forward: -1..1), yaw, pitch (radians to turn), ping, quiet, decoy }
  updateSub(inp, dt) {
    const s = this.sub, lim = 1.35;
    s.yaw += inp.yaw || 0; s.pitch = clamp(s.pitch + (inp.pitch || 0), -lim, lim); s.quiet = !!inp.quiet; s.safe = Math.max(0, s.safe - dt);
    const f = this.forward(), r = [Math.cos(s.yaw), 0, Math.sin(s.yaw)];
    let w = add(add(mul(f, inp.z || 0), mul(r, (inp.x || 0) * 0.8)), [0, (inp.y || 0) * 0.8, 0]); const l = len(w); if (l > 1) w = mul(w, 1 / l);
    s.throttle = Math.min(1, l); const top = s.quiet ? 3.6 : 9;
    s.v = s.v.map((v, a) => v + (w[a] * top - v) * (1 - Math.exp(-dt * (l > 0.05 ? 1.7 : 1.1))));
    const before = s.v.slice(); s.p = add(s.p, mul(s.v, dt));
    const touching = this.world.collide(s.p, 1.7) > 0;
    if (touching) {
      const n = this.world.lastNormal, into = -dot(before, n);
      if (into > 0) { s.v = add(s.v, mul(n, into * 1.25)); if (into > 3.2) { this.fx.sound('collide', { gain: clamp(into / 9, 0.3, 1) }); this.fx.event('bump', into); this.noise(s.p, into * 9); s.bang = 1; } }
    }
    this.feelWall(before, touching, dt);
    s.bang = Math.max(0, (s.bang || 0) - dt * 1.4);
    const motor = clamp(len(s.v) / 9, 0, 1) * (s.quiet ? 0.18 : 1);
    s.noise += (Math.max(motor * 0.62, s.bang * 0.8, s.pinged || 0) - s.noise) * Math.min(1, dt * 9); s.pinged = Math.max(0, (s.pinged || 0) - dt * 0.9);
    if ((s.hum = (s.hum || 0) - dt) <= 0) { s.hum = 0.5; if (!s.quiet && motor > 0.15) this.noise(s.p, 34 * motor); }
    s.cool = Math.max(0, s.cool - dt); s.hurt = Math.max(0, s.hurt - dt * 0.7);
    if (inp.ping && s.cool <= 0) s.charge = Math.min(1, s.charge + dt / 0.9 + (s.charge ? 0 : 0.001));
    else if (s.charge > 0) {
      const c = s.charge < 0.22 ? 0 : s.charge; s.charge = 0; s.cool = 0.55 + c * 1.5; s.cool0 = s.cool; s.pinged = 0.4 + c * 0.6;
      this.stats.pings++; if (c > 0.3) this.stats.loud++;
      this.fx.sound(c > 0.3 ? 'ping_big' : 'ping_small', { gain: 0.6 + c * 0.4 }); this.fx.event('ping', c);
      this.ping(s.p, { rays: Math.round(lerp(34000, 95000, c)), range: lerp(42, 140, c), loud: lerp(38, 135, c), gain: 0.65 + c * 0.6 });
    }
    if (inp.decoy && s.decoys > 0) { s.decoys--; this.decoys.push({ p: add(s.p, mul(f, 2.5)), v: add(mul(f, 17), s.v), life: 11, next: 1.3 }); this.fx.sound('decoy', {}); this.fx.event('decoy'); }
  }

  // Every contact is felt, however soft. Only a real knock (above) is loud enough to be heard.
  feelWall(before, touching, dt) {
    const s = this.sub, w = this.world, fresh = !(s.rub > 0);
    s.gap = Math.max(0, w.sample(...s.p) - 1.7);
    if (s.gap < 3) s.wall = mul(touching ? w.lastNormal : w.normal(...s.p), -1);
    const on = touching || (s.gap < 0.06 && !fresh), into = s.wall ? dot(before, s.wall) : 0;
    s.rub = on ? 1 : Math.max(0, (s.rub || 0) - dt * 2.5);
    const along = on ? clamp(len(sub(before, mul(s.wall, into))) / 6, 0, 1) : 0;
    s.slide = (s.slide || 0) + (along - (s.slide || 0)) * Math.min(1, dt * 8);
    if (on && fresh) {
      if (into <= 3.2) this.fx.sound('collide', { gain: clamp(0.1 + into * 0.06, 0.12, 0.3), pitch: 0.8 });
      const up = s.wall[1];
      this.fx.caption(up > 0.75 ? 'Hull touching, above' : up < -0.75 ? 'Hull touching, below' : 'Hull touching', Math.abs(up) > 0.75 ? null : add(s.p, s.wall)); this.fx.event('touch', into);
    }
  }

  updateDecoys(dt) {
    for (const d of this.decoys) {
      d.life -= dt; d.v = mul(d.v, Math.exp(-dt * 0.9)); d.v[1] -= dt * 0.8; d.p = add(d.p, mul(d.v, dt));
      if (this.world.collide(d.p, 0.5) > 0) d.v = mul(d.v, 0.3);
      if ((d.next -= dt) <= 0 && d.life > 0) { d.next = 0.9; this.fx.sound('decoy_chirp', { p: d.p }); this.noise(d.p, 125); this.ping(d.p, { rays: 3000, range: 26, gain: 0.45, owner: 'decoy' }); }
    }
    this.decoys = this.decoys.filter((d) => d.life > 0);
  }

  updateGoals(dt) {
    const s = this.sub; this.contacts.length = 0;
    const contact = (p, kind, reach, on) => { const d = dist(p, s.p); if (d < reach) this.contacts.push({ angle: this.bearing(p), strength: clamp(1 - d / reach, 0.08, 1) * on, kind }); };
    for (const b of this.beacons) {
      if (b.got) continue;
      b.lit = Math.max(0, b.lit - dt * 0.9);
      if ((b.next -= dt) <= 0) { b.next = 4.6; b.lit = 1; this.fx.sound('beacon', { p: b.p }); if (dist(b.p, s.p) < 85) this.fx.caption('A rising call', b.p); }
      contact(b.p, 'beacon', 170, 0.35 + b.lit * 0.65);
      if (dist(b.p, s.p) < 5) {
        b.got = true; this.found++; this.fx.sound('pickup', {}); this.noise(b.p, 30); this.fx.event('found', b);
        if (this.found === this.beacons.length) { this.exitOpen = true; this.fx.event('exit'); }
      }
    }
    this.threat = 0;
    for (const c of this.creatures) {
      const d = dist(c.p, s.p);
      if (c.kind === 'mimic') { if (c.cool <= 0) contact(c.p, 'beacon', 170, 0.35 + clamp(c.nextCall - 3.5, 0, 1) * 0.65); }
      else if (KIND[c.kind] && c.state !== 'dormant') { contact(c.p, 'unknown', 75, 0.8); this.threat = Math.max(this.threat, clamp(1 - d / 70, 0, 1) * (c.state === 'hunt' ? 1 : c.state === 'seek' ? 0.75 : 0.35)); }
    }
    if (this.exitOpen && this.level.exit) { contact(this.level.exit, 'exit', 400, 1); if (dist(this.level.exit, s.p) < 7) this.finish('won'); }
    if (this.level.finale) this.updateFinale(dt);
    for (const q of this.scripts) if (!q.done && q.when(this)) { q.done = true; q.run(this); }
  }

  // The last room. It pings once, then leaves forty seconds for a reply.
  updateFinale(dt) {
    const c = this.world.rooms[this.level.finale].p, s = this.sub, f = this.fin || (this.fin = { stage: 0, t: 0 });
    f.t += dt;
    if (f.stage === 0) {
      this.contacts.push({ angle: this.bearing(c), strength: 0.7, kind: 'exit' });
      if (dist(s.p, c) < 34) {
        f.stage = 1; f.t = 0;
        const n = BODY.leviathan.segments, gap = BODY.leviathan.spacing * 1.35, r = 36, spine = Array.from({ length: n }, (_, i) => { const a = i * gap / r - 0.5; return [c[0] + Math.sin(a) * r, c[1] - 7 + Math.sin(i * 0.22) * 7, c[2] - Math.cos(a) * r]; });
        this.creatures.push({ kind: 'leviathan', p: spine[0].slice(), home: spine[0], spine, dir: norm(sub(c, spine[0])), state: 'dormant', wakeAt: 99, open: 0.15, t: 0, scale: 1.35, i: 0, cool: 0 });
        this.fx.event('finale', 1);
      }
    } else if (f.stage === 1 && f.t > 3.5) {
      const it = this.creatures[this.creatures.length - 1]; f.stage = 2; f.t = 0; f.pings = this.stats.pings;
      this.fx.sound('leviathan_call', { p: it.p }); this.fx.sound('enemy_ping', { p: it.p, pitch: 0.4 });
      this.ping(add(it.p, mul(it.dir, 9)), { rays: 90000, range: 150, color: [1, 0.55, 0.3], owner: 'it', gain: 1.3 }); this.paint('leviathan', it, { p: it.p, r: 0 }, 2500, [1, 0.45, 0.25]);
      this.fx.event('finale', 2);
    } else if (f.stage === 2) {
      if (this.stats.pings > f.pings) { f.stage = 3; f.t = 0; f.kind = 'answer'; this.fx.event('finale', 3); }
      else if (f.t > 40) { f.stage = 3; f.t = 0; f.kind = 'silent'; this.fx.event('finale', 4); }
    } else if (f.stage === 3) {
      const it = this.creatures[this.creatures.length - 1];
      it.open = clamp(it.open + dt * (f.kind === 'answer' ? 0.25 : -0.1), 0, 1);
      if (f.kind === 'answer' && (f.next = (f.next || 0) - dt) <= 0) {
        f.next = 1.1; const a = this.rand() * 6.28, col = [[1, 0.6, 0.3], [0.5, 1, 0.8], [0.5, 0.65, 1]][Math.floor(this.rand() * 3)];
        this.ping(add(c, [Math.cos(a) * 26, (this.rand() - 0.5) * 20, Math.sin(a) * 26]), { rays: 16000, range: 110, color: col, owner: 'it' });
        this.paint('leviathan', it, { p: it.p, r: 0 }, 2500, col); this.fx.sound('enemy_ping', { p: it.p, pitch: 0.4 + this.rand() * 0.5 });
      }
      if (f.t > 9) this.finish(f.kind);
    }
  }

  step(inp, dt) {
    if (this.over) { this.t += dt; this.updateWaves(dt); this.runJobs(); return; }
    this.t += dt;
    this.updateSub(inp, dt); this.updateDecoys(dt);
    for (const c of this.creatures) { this.updateCreature(c, dt); if (this.over) break; }
    if (!this.over) this.updateGoals(dt);
    this.updateWaves(dt); this.runJobs();
  }
}
