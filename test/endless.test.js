import test from 'node:test';
import assert from 'node:assert/strict';
import { endless } from '../js/levels.js';
import { build, play } from './bot.js';

test('endless dives are always connected and mostly winnable', () => {
  let wins = 0, n = 0;
  for (const seed of [20261223, 7, 4242]) for (const depth of [1, 3, 6]) { const o = play(build(endless(seed, depth))); console.log('endless', seed, depth, o.kind, o.t, o.hurt, o.reason || ''); assert.notEqual(o.kind, 'nopath'); assert.notEqual(o.kind, 'timeout'); n++; if (o.kind === 'won') wins++; }
  assert.ok(wins >= n * 0.6, `${wins}/${n}`);
});

