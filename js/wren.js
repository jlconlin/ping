// The Wren seen from outside: her shape as dots, and the camera that follows her.
// No graphics in here, so tests can check that the camera never enters rock.
import { clamp } from './math.js';

const REACH = 9, LIFT = 0.27; // metres behind, and how far up per metre back
export const BODY_FROM = 2.8; // closer than this the camera is inside the hull, so it is not drawn

// How far back the camera can sit before something solid is in the way.
export function chaseRoom(world, p, fwd) {
  const d = chaseDir(fwd); let t = 0;
  while (t < REACH && world.sample(p[0] + d[0] * (t + 0.25), p[1] + d[1] * (t + 0.25), p[2] + d[2] * (t + 0.25)) > 0.6) t += 0.25;
  return Math.min(t, REACH);
}
export function chaseDir(fwd) { const v = [-fwd[0], -fwd[1] + LIFT, -fwd[2]], l = Math.hypot(...v); return v.map((x) => x / l); }

// Dots in the submarine's own frame: right, up, forward, then the outward normal and brightness.
const DOTS = (() => {
  const out = [], egg = (c, r, rings, per, a) => {
    for (let i = 1; i < rings; i++) {
      const u = i / rings * Math.PI, n = Math.max(4, Math.round(per * Math.sin(u)));
      for (let k = 0; k < n; k++) { const q = (k + (i % 2) / 2) / n * Math.PI * 2, d = [Math.cos(q) * Math.sin(u), Math.sin(q) * Math.sin(u), Math.cos(u)]; out.push([c[0] + d[0] * r[0], c[1] + d[1] * r[1], c[2] + d[2] * r[2], d[0] / r[0], d[1] / r[1], d[2] / r[2], a]); }
    }
  };
  egg([0, 0, 0], [0.74, 0.7, 1.85], 17, 26, 1); egg([0, 0.72, 0.25], [0.2, 0.42, 0.6], 7, 12, 1.1);
  for (const s of [-1, 1]) egg([s * 0.95, -0.3, -0.45], [0.2, 0.2, 0.95], 11, 9, 1.1);
  for (let k = 0; k < 22; k++) { const q = k / 22 * Math.PI * 2; out.push([Math.cos(q) * 0.5, Math.sin(q) * 0.5, -1.95, Math.cos(q), Math.sin(q), -1, 1.5]); }
  return out.map((d) => { const l = Math.hypot(d[3], d[4], d[5]); d[3] /= l; d[4] /= l; d[5] /= l; return d; });
})();

// b: the hull's { right, up, fwd }. Dots facing away from the eye are left out so she looks solid.
export function wrenGlows(p, b, eye, hurt = 0) {
  const at = (x, y, z) => [0, 1, 2].map((i) => b.right[i] * x + b.up[i] * y + b.fwd[i] * z), out = [];
  for (const d of DOTS) {
    const o = at(d[0], d[1], d[2]), n = at(d[3], d[4], d[5]), w = [p[0] + o[0], p[1] + o[1], p[2] + o[2]];
    const e = [eye[0] - w[0], eye[1] - w[1], eye[2] - w[2]], f = (n[0] * e[0] + n[1] * e[1] + n[2] * e[2]) / (Math.hypot(...e) || 1);
    if (f > 0.03) out.push({ p: w, s: 0.09, col: [0.75 + hurt * 0.25, 0.92 - hurt * 0.6, 0.86 - hurt * 0.6], a: d[6] * (1.5 - f * 0.9) });
  }
  for (const s of [-1, 1]) { const o = at(s * 0.4, -0.25, 1.72); out.push({ p: [p[0] + o[0], p[1] + o[1], p[2] + o[2]], s: 0.7, col: [0.85, 1, 0.92], a: 0.5 }); }
  return out;
}

// Grit thrown off where the hull touches. `rub` is contact, `slide` is how fast she drags.
export function contactGlows(s, t, calm) {
  if (!(s.rub > 0.02) || !s.wall) return [];
  const r = s.gap + 1.7, c = s.p.map((v, i) => v + s.wall[i] * (r - 0.12)), out = [{ p: c, s: 2.4, col: [0.8, 0.95, 0.88], a: 0.35 * s.rub }];
  const n = Math.round(8 + 16 * clamp(s.slide || 0, 0, 1));
  for (let k = 0; k < n; k++) {
    const age = calm ? k / n : (t * 2.2 + k * 0.618) % 1, h = (q) => { const x = Math.sin(k * q + (calm ? 0 : Math.floor(t * 2.2 + k * 0.618)) * 7.3) * 43758.5; return (x - Math.floor(x)) * 2 - 1; };
    out.push({ p: [c[0] + h(12.9) * (0.3 + age * 1.5) - s.wall[0] * age * 0.5, c[1] + h(78.2) * (0.3 + age * 1.5) - s.wall[1] * age * 0.5, c[2] + h(37.7) * (0.3 + age * 1.5) - s.wall[2] * age * 0.5], s: 0.13, col: [1, 0.93, 0.78], a: 1.1 * (1 - age) * s.rub });
  }
  return out;
}

// Which way the wall is on screen: [x, y] with length 0 when dead ahead, down when behind.
export function pressOnScreen(wall, cam) {
  const d = (a) => wall[0] * a[0] + wall[1] * a[1] + wall[2] * a[2], x = d(cam.right), y = d(cam.up) + Math.min(0, d(cam.fwd)), l = Math.hypot(x, y);
  return l > 1 ? [x / l, y / l] : [x, y];
}
