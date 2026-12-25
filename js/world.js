// The cave: a signed distance field baked to a grid. Positive values are open
// water (metres to the nearest wall), negative values are rock.
import { clamp, lerp, makeNoise, norm, dist } from './math.js';

export const MAT = { ROCK: 0, METAL: 1, LIFE: 2, SIGNAL: 3, THREAT: 4 };
const CELL = 2;

// rooms: [{ p:[x,y,z], r, sy }]   tunnels: [[roomA, roomB, radius]]
export class World {
  constructor({ seed = 1, rooms, tunnels, rough = 1, props = [] }) {
    this.rooms = rooms; this.tunnels = tunnels; this.props = props; this.seed = seed; this.rough = rough;
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const r of rooms) for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a], r.p[a] - r.r - 14); hi[a] = Math.max(hi[a], r.p[a] + r.r + 14);
    }
    this.lo = lo;
    this.n = lo.map((v, a) => Math.ceil((hi[a] - v) / CELL) + 1);
    this.grid = new Float32Array(this.n[0] * this.n[1] * this.n[2]);
  }

  // Bakes in slices and yields progress from 0 to 1, so a loading bar can move.
  *bake() {
    const { n, lo, grid, rooms, tunnels, rough } = this, noise = makeNoise(this.seed);
    const segs = tunnels.map(([a, b, r]) => {
      const A = rooms[a].p, B = rooms[b].p, d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
      return { A, d, r, l2: d[0] ** 2 + d[1] ** 2 + d[2] ** 2 };
    });
    let i = 0;
    for (let z = 0; z < n[2]; z++) {
      for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++, i++) {
        const px = lo[0] + x * CELL, py = lo[1] + y * CELL, pz = lo[2] + z * CELL;
        let open = -40;
        const join = (v) => { const k = 5, h = Math.max(k - Math.abs(open - v), 0) / k; open = Math.max(open, v) + h * h * k * 0.25; };
        for (const r of rooms) {
          const dy = (py - r.p[1]) / (r.sy || 0.7);
          join(r.r - Math.hypot(px - r.p[0], dy, pz - r.p[2]));
        }
        // Warp tunnel space so that passages wander rather than run straight.
        const wx = px + noise(pz * 0.035, py * 0.035, 7) * 7, wz = pz + noise(px * 0.035, py * 0.035, 19) * 7;
        for (const s of segs) {
          const ex = wx - s.A[0], ey = py - s.A[1], ez = wz - s.A[2];
          const t = clamp((ex * s.d[0] + ey * s.d[1] + ez * s.d[2]) / s.l2, 0, 1);
          join(s.r - Math.hypot(ex - s.d[0] * t, ey - s.d[1] * t, ez - s.d[2] * t));
        }
        if (open > -14 && open < 16) {
          const big = noise(px * 0.07, py * 0.09, pz * 0.07) * 3.2;
          const fine = noise(px * 0.21, py * 0.26, pz * 0.21) * 1.2;
          const ledge = Math.sin(py * 0.55 + noise(px * 0.03, 3, pz * 0.03) * 5) * 0.7;
          open += (big + fine + ledge) * rough;
        }
        if (x === 0 || y === 0 || z === 0 || x === n[0] - 1 || y === n[1] - 1 || z === n[2] - 1) open = Math.min(open, -4);
        grid[i] = open;
      }
      if (z % 4 === 0) yield z / n[2];
    }
    yield 1;
  }

  terrain(x, y, z) {
    const { n, lo, grid } = this;
    const gx = (x - lo[0]) / CELL, gy = (y - lo[1]) / CELL, gz = (z - lo[2]) / CELL;
    if (!(gx >= 0 && gy >= 0 && gz >= 0 && gx < n[0] - 1 && gy < n[1] - 1 && gz < n[2] - 1)) return -4;
    const i = gx | 0, j = gy | 0, k = gz | 0, u = gx - i, v = gy - j, w = gz - k;
    const a = i + n[0] * (j + n[1] * k), Y = n[0], Z = n[0] * n[1];
    return lerp(
      lerp(lerp(grid[a], grid[a + 1], u), lerp(grid[a + Y], grid[a + Y + 1], u), v),
      lerp(lerp(grid[a + Z], grid[a + Z + 1], u), lerp(grid[a + Z + Y], grid[a + Z + Y + 1], u), v), w);
  }

  // Terrain and solid props together. Returns distance; `this.hit` is the prop, if nearer.
  sample(x, y, z) {
    let d = this.terrain(x, y, z); this.hit = null;
    for (const p of this.props) {
      const b = Math.hypot(x - p.p[0], y - p.p[1], z - p.p[2]) - p.bound;
      if (b > d) continue;
      const v = b > 3 ? b : p.sdf(x - p.p[0], y - p.p[1], z - p.p[2]);
      if (v < d) { d = v; this.hit = p; }
    }
    return d;
  }

  normal(x, y, z, e = 0.6) {
    return norm([
      this.sample(x + e, y, z) - this.sample(x - e, y, z),
      this.sample(x, y + e, z) - this.sample(x, y - e, z),
      this.sample(x, y, z + e) - this.sample(x, y, z - e)]);
  }

  // Returns the distance to the first surface along a unit direction, or -1.
  ray(o, d, max = 120) {
    let t = 0.2;
    for (let i = 0; i < 90 && t < max; i++) {
      const v = this.sample(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t);
      if (v < 0.06) return t;
      t += Math.max(v * 0.72, 0.06);
    }
    return t >= max ? -1 : t;
  }

  sees(a, b) {
    const l = dist(a, b);
    if (l < 1) return true;
    const t = this.ray(a, [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l], l);
    return t < 0 || t > l - 1.5;
  }

  // Push a sphere out of the walls. Returns penetration depth (0 when clear).
  collide(p, r) {
    let worst = 0;
    for (let i = 0; i < 4; i++) {
      const d = this.sample(p[0], p[1], p[2]);
      if (d >= r) break;
      const n = this.normal(p[0], p[1], p[2]), k = r - d;
      worst = Math.max(worst, k);
      p[0] += n[0] * k; p[1] += n[1] * k; p[2] += n[2] * k;
      this.lastNormal = n;
    }
    return worst;
  }

  // Coarse A* through open water. Creatures and the test bot both navigate with it.
  path(from, to, clearance = 2.5, step = 4) {
    const key = (a) => a[0] + ',' + a[1] + ',' + a[2];
    const toCell = (p) => p.map((v, a) => Math.round((v - this.lo[a]) / step));
    const toPos = (c) => c.map((v, a) => v * step + this.lo[a]);
    const free = (c) => { const p = toPos(c); return this.sample(p[0], p[1], p[2]) > clearance; };
    const snap = (p) => {
      const c = toCell(p); let best = null, bd = 1e9;
      for (let x = -3; x <= 3; x++) for (let y = -3; y <= 3; y++) for (let z = -3; z <= 3; z++) {
        const q = [c[0] + x, c[1] + y, c[2] + z], d = dist(toPos(q), p);
        // Prefer nodes with a clear line, so a path never starts on the far side of a wall.
        const e = d < bd + 60 && free(q) ? d + (this.sees(p, toPos(q)) ? 0 : 60) : 1e9;
        if (e < bd) { bd = e; best = q; }
      }
      return best;
    };
    const s = snap(from), g = snap(to);
    if (!s || !g) return null;
    const heap = [], push = (f, c) => {
      let i = heap.push([f, c]) - 1;
      while (i > 0) { const q = (i - 1) >> 1; if (heap[q][0] <= heap[i][0]) break; [heap[q], heap[i]] = [heap[i], heap[q]]; i = q; }
    }, pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last; let i = 0;
        for (;;) {
          let m = i; const l = 2 * i + 1;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (l + 1 < heap.length && heap[l + 1][0] < heap[m][0]) m = l + 1;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]]; i = m;
        }
      }
      return top;
    };
    const cost = new Map([[key(s), 0]]), prev = new Map(), goal = key(g), done = new Set();
    push(dist(s, g), s);
    for (let it = 0; heap.length && it < 40000; it++) {
      const c = pop()[1], k = key(c);
      if (k === goal) {
        const out = [to.slice()]; let q = k;
        while (prev.has(q)) { const pc = prev.get(q); out.push(toPos(pc)); q = key(pc); }
        return out.reverse().slice(1);
      }
      if (done.has(k)) continue;
      done.add(k);
      for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
        if (!x && !y && !z) continue;
        const q = [c[0] + x, c[1] + y, c[2] + z], qk = key(q);
        if (done.has(qk) || !free(q)) continue;
        const A = toPos(c), B = toPos(q); // thin props can hide between two clear nodes
        if (this.props.length && this.sample((A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2) < clearance * 0.85) continue;
        const v = cost.get(k) + Math.hypot(x, y, z);
        if (v < (cost.get(qk) ?? 1e9)) { cost.set(qk, v); prev.set(qk, c); push(v + dist(q, g) * 1.05, q); }
      }
    }
    return null;
  }
}
