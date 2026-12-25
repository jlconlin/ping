// A robot pilot. It knows the map, drifts quietly and throws decoys when hunted.
// If it can finish a dive, a person can. Kept apart from the tests so that they
// can be split across files, which node runs in parallel.
import assert from 'node:assert/strict';
import { World } from '../js/world.js';
import { Sim } from '../js/sim.js';
import { DIVES, furnish } from '../js/levels.js';
import { dist } from '../js/math.js';

export function build(def) { const w = new World({ seed: def.seed, rooms: def.rooms, tunnels: def.tunnels }); for (const _ of w.bake()); return { world: w, level: furnish(w, def) }; }
export function play({ world, level }, { difficulty = 'normal', limit = 1500, seed = 0, answer = false, noisy = false } = {}) {
  const sim = new Sim(world, { ...level, seed: level.seed + seed }, { difficulty }), s = sim.sub; let path = null, goal = null, dt = 1 / 30, decoyWait = 0, hurt = 0, hull = s.hull, stuck = 0, old = s.p, tick = 0, strict = 0;
  while (!sim.over && sim.t < limit) {
    const left = sim.beacons.filter((b) => !b.got), next = left.length ? left.reduce((a, b) => (dist(a.p, s.p) < dist(b.p, s.p) ? a : b)).p : level.exit || world.rooms[level.finale].p;
    if (goal !== next || !path) { goal = next; path = world.path(s.p, next, 2.4, 4) || world.path(s.p, next, 1.9, 3); if (!path) return { kind: 'nopath', sim, goal }; }
    strict -= dt; while (path.length > 1 && dist(path[0], s.p) < (strict > 0 ? 0.9 : 2.2)) path.shift();
    const hunter = sim.creatures.filter((c) => c.spine && c.state !== 'dormant').sort((a, b) => dist(a.p, s.p) - dist(b.p, s.p))[0], hd = hunter ? dist(hunter.p, s.p) : 999;
    const to = path[0], d = dist(to, s.p) || 1, inp = { yaw: 0, pitch: 0, quiet: hd < 75 };
    const v = to.map((x, a) => (x - s.p[a]) / d), f = sim.forward(), r = [Math.cos(s.yaw), 0, Math.sin(s.yaw)];
    inp.yaw = Math.max(-.1, Math.min(.1, sim.bearing(to)));
    inp.x = v[0] * r[0] + v[2] * r[2]; inp.z = (v[0] * f[0] + v[2] * f[2]); inp.y = v[1];
    if (sim.fin && sim.fin.stage >= 1) { inp.x = inp.y = inp.z = 0; if (answer && sim.fin.stage === 2 && sim.fin.t > 3) inp.ping = tick % 20 < 2; }
    if ((decoyWait -= dt) < 0 && hd < 32 && hunter.state !== 'roam' && hunter.state !== 'flee') { decoyWait = 12; inp.decoy = true; inp.yaw = Math.PI; }
    // A newcomer: full speed until something is close, lots of pings, some of them loud.
    if (noisy && !sim.fin) { inp.quiet = hd < 35; const beat = sim.t % 14; inp.ping = (beat < 0.12) || (beat > 5 && beat < 5.12) || (hd > 45 && beat > 9 && beat < 10); }
    if (++tick % 90 === 0) { if (dist(old, s.p) < 1) { path = null; strict = 6; } old = s.p.slice(); }
    sim.step(inp, dt); if (s.hull < hull) { hurt += hull - s.hull; hull = s.hull; }
  }
  return { kind: sim.over?.kind || 'timeout', reason: sim.over?.reason, t: Math.round(sim.t), hurt, heard: sim.stats.heard, found: sim.found, goal, p: s.p, sim };
}

// Six careful runs of one dive.
export function careful(i) {
  const def = DIVES[i], b = build(def), out = [0, 1, 2, 3, 4, 5].map((seed) => play(b, { seed })), wins = out.filter((o) => ['won', 'silent'].includes(o.kind)).length;
  console.log(def.name, b.world.n.join('x'), out.map((o) => `${o.kind}:${o.t}s/-${o.hurt}/h${o.heard}/f${o.found}`).join('  '));
  assert.ok(wins >= 4, 'robot won ' + wins + ' of 6');
}
// Twelve noisy runs of one dive at each difficulty.
export function newcomer(i, n = 12) {
  const b = build(DIVES[i]), r = ['calm', 'normal', 'cruel'].map((difficulty) => { let w = 0; for (let k = 0; k < n; k++) if (play(b, { seed: k, difficulty, noisy: true }).kind === 'won') w++; return w / n; });
  console.log('noisy', DIVES[i].name, r.map((v) => v.toFixed(2)).join(' / '));
  assert.ok(r[0] >= 0.6, `calm ${r[0]}`); assert.ok(r[1] >= 0.25, `normal ${r[1]}`);
}

// A mimic within bite range of a recorder would make it impossible to take unharmed.
export function fair(def, name) {
  const { level } = build(def);
  for (const m of level.creatures.filter((c) => c.kind === 'mimic')) for (const p of [...level.beacons, level.start]) assert.ok(dist(m.p, p) > 13, `${name}: mimic ${dist(m.p, p).toFixed(1)} m from a recorder or the start`);
}
