import test from 'node:test';
import { newcomer } from './bot.js';

test('dive 5: a noisy newcomer survives on calm and has a chance on normal', () => newcomer(4));
