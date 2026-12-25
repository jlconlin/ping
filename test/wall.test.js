import test from 'node:test';
import assert from 'node:assert/strict';
import { DIVES } from '../js/levels.js';
import { Sim } from '../js/sim.js';
import { mul, add } from '../js/math.js';
import { chaseDir, chaseRoom, pressOnScreen } from '../js/wren.js';
import { build } from './bot.js';

const b = build({ ...DIVES[0], creatures: [] });
function push(input, seconds) {
  const log = [], sim = new Sim(b.world, b.level, { fx: { sound: (n, o) => log.push(['sound', n, o]), event: (n, v) => log.push(['event', n, v]), caption: (t) => log.push(['caption', t]) } });
  let heard = 0; const noise = sim.noise.bind(sim); sim.noise = (p, r) => { heard = Math.max(heard, r); return noise(p, r); };
  let rubbed = 0; for (let t = 0; t < seconds; t += 1 / 60) { sim.step(input, 1 / 60); if (sim.sub.rub > 0.5) rubbed++; }
  return { sim, log, heard, rubbed, has: (k, n) => log.some((l) => l[0] === k && l[1].startsWith(n)) };
}
test('a gentle touch is felt, seen and captioned, but not overheard', () => {
  const r = push({ y: -1, quiet: true }, 25);
  assert.ok(r.has('event', 'touch')); assert.ok(r.has('sound', 'collide')); assert.ok(r.has('caption', 'Hull touching'));
  assert.ok(!r.has('event', 'bump')); assert.equal(r.heard, 0);
  assert.ok(r.rubbed > 120, 'contact shows for as long as it lasts: ' + r.rubbed);
  assert.ok(r.sim.sub.wall[1] < -0.3, 'the wall is known to be below');
});
test('ramming a wall is still a loud knock', () => { const r = push({ z: 1 }, 25); assert.ok(r.has('event', 'bump')); assert.ok(r.heard > 25); });
test('open water has no contact', () => { const r = push({}, 2); assert.equal(r.rubbed, 0); assert.ok(!r.has('event', 'touch')); });
test('the outside camera never enters rock', () => {
  let n = 0;
  for (const d of [DIVES[0], DIVES[3]]) {
    const { world } = build(d);
    for (let i = 0; i < 6000; i++) {
      const h = (k) => { const x = Math.sin(i * k) * 43758.5; return x - Math.floor(x); }, room = world.rooms[i % world.rooms.length], R = room.r * 1.1;
      const p = add(room.p, [(h(1.3) * 2 - 1) * R, (h(2.7) * 2 - 1) * R, (h(3.9) * 2 - 1) * R]); if (world.sample(...p) < 1.7) continue;
      const a = h(5.1) * 6.3, q = h(6.3) * 2.6 - 1.3, f = [Math.sin(a) * Math.cos(q), Math.sin(q), -Math.cos(a) * Math.cos(q)];
      assert.ok(world.sample(...add(p, mul(chaseDir(f), chaseRoom(world, p, f)))) > 0.5); n++;
    }
  }
  assert.ok(n > 2000, 'tried ' + n);
});
test('the glow points at the wall', () => {
  const cam = { right: [1, 0, 0], up: [0, 1, 0], fwd: [0, 0, -1] };
  assert.deepEqual(pressOnScreen([1, 0, 0], cam), [1, 0]); assert.deepEqual(pressOnScreen([0, 0, -1], cam), [0, 0]); assert.equal(pressOnScreen([0, 0, 1], cam)[1], -1);
});
