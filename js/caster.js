// Worker: bakes the cave, then casts sonar rays without ever stalling the picture.
import { World } from './world.js';
import { furnish } from './levels.js';
import { castRays } from './cast.js';
let world = null, id = 0;
const CHUNK = 6000;
onmessage = ({ data: m }) => {
  if (m.type === 'bake') {
    world = new World(m.def); id = m.id; let last = 0;
    for (const p of world.bake()) if (p - last > 0.04) { last = p; postMessage({ type: 'progress', id, p }); }
    const grid = world.grid.slice(); postMessage({ type: 'baked', id, grid }, [grid.buffer]); furnish(world, m.def);
  } else if (m.type === 'cast' && m.id === id) {
    for (let done = false; !done;) {
      const buf = new ArrayBuffer(CHUNK * 20), f = new Float32Array(buf), b = new Uint8Array(buf); let n = 0;
      done = castRays(world, m.job, CHUNK, Math.random, (x, y, z, t, r, g, bl, a) => {
        const i = n * 5, c = n++ * 20 + 16; f[i] = x; f[i + 1] = y; f[i + 2] = z; f[i + 3] = t; b[c] = r * 255; b[c + 1] = g * 255; b[c + 2] = bl * 255; b[c + 3] = Math.min(a, 1) * 255;
      });
      postMessage({ type: 'dots', id, buf, n }, [buf]);
    }
  }
};
