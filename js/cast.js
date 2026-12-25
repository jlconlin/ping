// Turns a sonar job into dots. Runs in the worker (caster.js), or on the main
// thread where workers are unavailable.
import { clamp, lerp } from './math.js';
export const WAVE = 58; // metres per second: far slower than real sound, so you can watch it travel

// job: { o, range, rays, i, t0, off, aim, ax, ay, color, near, far }   emit(x, y, z, birth, r, g, b, a)
export function castRays(w, j, budget, rand, emit) {
  const d = [0, 0, 0], { o, range, near: n, far: f, color: c } = j;
  for (; j.i < j.rays && budget > 0; j.i++, budget--) {
    const k = (j.i * 7919) % j.rays, a = k * 2.399963 + j.off + (rand() - 0.5) * 0.05;
    if (j.aim && j.i % 5 < 3) {
      // Three rays in five go into a wide cone around the view; the rest go everywhere.
      const e = 1 - rand() * 0.5, r = Math.sqrt(1 - e * e), u = Math.cos(a) * r, v = Math.sin(a) * r, A = j.aim, X = j.ax, Y = j.ay;
      d[0] = A[0] * e + X[0] * u + Y[0] * v; d[1] = A[1] * e + X[1] * u + Y[1] * v; d[2] = A[2] * e + X[2] * u + Y[2] * v;
    } else {
      const y = clamp(1 - 2 * (k + rand() * 40 - 20) / j.rays, -1, 1), r = Math.sqrt(1 - y * y);
      d[0] = Math.cos(a) * r; d[1] = y; d[2] = Math.sin(a) * r;
    }
    const t = w.ray(o, d, range);
    if (t < 0) continue;
    const x = o[0] + d[0] * t, y = o[1] + d[1] * t, z = o[2] + d[2] * t, m = w.hit && w.hit.color;
    // Seen from where you pinged, evenly spread rays carry no shape at all, so
    // the shape has to come from light: slope, facing, and contour lines.
    const nm = w.normal(x - d[0] * 0.3, y - d[1] * 0.3, z - d[2] * 0.3, m ? 0.25 : 0.8);
    const face = clamp(-(nm[0] * d[0] + nm[1] * d[1] + nm[2] * d[2]), 0, 1), k2 = clamp(t / range, 0, 1);
    const h = y / 3.2 - Math.floor(y / 3.2), line = m ? 0.35 : Math.exp(-((h - 0.5) ** 2) * 110) * (1 - Math.abs(nm[1]) * 0.6);
    const relief = 0.5 + 0.5 * (nm[0] * 0.48 + nm[1] * 0.64 + nm[2] * 0.6), up = nm[1] * 0.5 + 0.5;
    let R, G, B;
    if (c) { R = c[0]; G = c[1]; B = c[2]; }
    else if (m) { R = m[0]; G = m[1]; B = m[2]; }
    else { const v = clamp(Math.sqrt(k2) * 0.75 + (1 - up) * 0.4 - 0.1, 0, 1); R = lerp(n[0], f[0], v); G = lerp(n[1], f[1], v); B = lerp(n[2], f[2], v); }
    const lum = (0.05 + 0.4 * relief * relief + 1.0 * line) * (0.3 + 0.7 * Math.sqrt(face)) * (1 - k2 * 0.45) * (m ? 1.35 : 1) * (0.6 + rand() * 0.55);
    emit(x, y, z, j.t0 + t / WAVE, R, G, B, lum * (c ? 0.85 : 1));
  }
  return j.i >= j.rays;
}
