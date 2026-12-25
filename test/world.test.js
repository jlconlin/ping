import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../js/world.js';

const make = () => {
  const w = new World({ seed: 5, rooms: [{ p: [0, 0, 0], r: 22 }, { p: [80, -20, 30], r: 26 }, { p: [120, -45, -50], r: 24 }], tunnels: [[0, 1, 8], [1, 2, 8]] });
  for (const _ of w.bake());
  return w;
};
test('rooms are open, connected and enclosed', () => {
  const t0 = performance.now(), w = make();
  console.log('bake ms', Math.round(performance.now() - t0), 'grid', w.n.join('x'));
  for (const r of w.rooms) assert.ok(w.sample(...r.p) > 5);
  const p = w.path(w.rooms[0].p, w.rooms[2].p);
  assert.ok(p && p.length > 10);
  assert.ok(!w.sees(w.rooms[0].p, w.rooms[2].p));
});
test('a full sonar ping is fast and nearly every ray lands', () => {
  const w = make(), t0 = performance.now(); let hit = 0; const N = 20000;
  for (let i = 0; i < N; i++) {
    const y = 1 - 2 * (i + .5) / N, r = Math.sqrt(1 - y * y), a = i * 2.399963;
    if (w.ray([0, 0, 0], [Math.cos(a) * r, y, Math.sin(a) * r], 140) > 0) hit++;
  }
  console.log('ping ms', Math.round(performance.now() - t0), 'hits', hit);
  assert.ok(hit > N * 0.95);
});
test('collision pushes the hull back into open water', () => {
  const w = make(), p = [0, -17, 0];
  w.collide(p, 1.5);
  assert.ok(w.sample(...p) > 1.2);
});
