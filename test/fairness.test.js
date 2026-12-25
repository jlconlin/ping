import test from 'node:test';
import { DIVES, endless } from '../js/levels.js';
import { fair } from './bot.js';

test('no mimic guards a real recorder in the story', () => DIVES.forEach((d) => fair(d, d.name)));
test('caves that once broke this rule stay fixed', () => { for (const seed of [20261257, 20261417]) fair(endless(seed, 2), `${seed}/2`); });
