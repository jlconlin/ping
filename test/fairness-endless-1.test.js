import test from 'node:test';
import { endless } from '../js/levels.js';
import { fair } from './bot.js';

test('no mimic guards a real recorder in endless caves, part 1', () => {
  for (let k = 0; k < 40; k += 4) fair(endless(20261223 + k, 2 + (k % 7)), `${20261223 + k}/${2 + (k % 7)}`);
});
