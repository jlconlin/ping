import test from 'node:test';
import assert from 'node:assert/strict';
import { DIVES } from '../js/levels.js';
import { build, careful, play } from './bot.js';

DIVES.forEach((def, i) => test(`dive ${i + 1}: ${def.name}`, () => careful(i)));
test('the finale can also be answered', () => assert.equal(play(build(DIVES[5]), { answer: true }).kind, 'answer'));
