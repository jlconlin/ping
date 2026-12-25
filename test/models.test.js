import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { PROP_TYPES, makeProp, sampleBody, BODY } from '../js/models.js';
import { World } from '../js/world.js';
import { rng } from '../js/math.js';

const unit = (r) => {
  const y = r() * 2 - 1, a = r() * Math.PI * 2, q = Math.sqrt(1 - y * y);
  return [q * Math.cos(a), y, q * Math.sin(a)];
};
const inBall = (r, R) => { const u = unit(r), k = R * Math.cbrt(r()); return u.map((v) => v * k); };
// Random points, half of them pulled close to the surface where mistakes hide.
function* probes(prop, r, n) {
  for (let i = 0; i < n; i++) {
    let p = inBall(r, prop.bound * 1.25);
    if (i & 1) {
      for (let s = 0; s < 6; s++) {
        const d = prop.sdf(...p), u = unit(r);
        if (Math.abs(d) < 0.4) break;
        p = p.map((v, a) => v + u[a] * Math.abs(d) * 0.8);
      }
    }
    yield p;
  }
}

test('every listed prop builds with a colour and bound', () => {
  assert.equal(PROP_TYPES.length, 13);
  for (const type of PROP_TYPES) {
    const p = makeProp(type, [1, 2, 3], 0.4, 1.2);
    assert.equal(p.type, type);
    assert.deepEqual(p.p, [1, 2, 3]);
    assert.ok(p.bound > 0);
    assert.ok(p.color.length === 3 && p.color.every((v) => v >= 0 && v <= 1));
  }
});

for (const type of PROP_TYPES) {
  test(`${type}: bound contains the surface and the surface exists`, () => {
    for (const [yaw, scale] of [[0, 1], [2.1, 1.4]]) {
      const p = makeProp(type, [0, 0, 0], yaw, scale), r = rng(11);
      for (let i = 0; i < 6000; i++) {
        const u = unit(r), k = p.bound * (1.001 + r() * r() * 0.6);
        assert.ok(p.sdf(u[0] * k, u[1] * k, u[2] * k) > 0, `surface outside bound along ${u} (${k})`);
      }
      let hits = 0;
      for (let i = 0; i < 4000; i++) if (p.sdf(...inBall(r, p.bound)) <= 0) hits++;
      assert.ok(hits > 3, 'no solid found');
    }
  });

  test(`${type}: never overestimates distance`, () => {
    const p = makeProp(type, [0, 0, 0], 0.7, 1.1), r = rng(23), e = 1e-4;
    let worst = 0;
    for (const q of probes(p, r, 12000)) {
      const d = p.sdf(...q);
      assert.ok(Number.isFinite(d), 'NaN at ' + q);
      const g = Math.hypot(...[0, 1, 2].map((a) => {
        const hi = q.slice(), lo = q.slice(); hi[a] += e; lo[a] -= e;
        return (p.sdf(...hi) - p.sdf(...lo)) / (2 * e);
      }));
      worst = Math.max(worst, g);
      // Sphere-trace consistency: nothing solid inside the reported free ball.
      if (d > 0) {
        const s = inBall(r, d * 0.98);
        const v = p.sdf(q[0] + s[0], q[1] + s[1], q[2] + s[2]);
        assert.ok(v > -0.02, `${type} overshoots at ${q}: d=${d} but found ${v}`);
        assert.ok(v >= d - Math.hypot(...s) * 1.05 - 0.02, `${type} jump at ${q}: ${d} -> ${v}`);
      }
    }
    assert.ok(worst <= 1.05, `gradient ${worst}`);
  });
}

test('swim-through props have a passage with at least 2.6 m clearance', () => {
  const run = (type, a, b) => {
    const p = makeProp(type, [0, 0, 0]);
    let least = 1e9;
    for (let i = 0; i <= 200; i++) least = Math.min(least, p.sdf(...a.map((v, k) => v + (b[k] - v) * i / 200)));
    assert.ok(least >= 2.6, `${type} clearance ${least.toFixed(2)}`);
  };
  run('ribcage', [-19, -1.2, 0], [19, -1.2, 0]);
  run('arch', [0, -4, -12], [0, -4, 12]);
  // Down through two opposite quadrants of the ring.
  run('station_ring', [4, 12, 4], [4, -12, 4]);
  run('station_ring', [-4, 12, -4], [-4, -12, -4]);
});

test('yaw and scale are applied, and World.sample sees the prop', () => {
  const a = makeProp('pipe', [0, 0, 0]), b = makeProp('pipe', [0, 0, 0], Math.PI / 2, 2);
  assert.ok(Math.abs(b.sdf(0, 2, 8) - 2 * a.sdf(-4, 1, 0)) < 1e-9);
  const w = new World({ rooms: [{ p: [0, 0, 0], r: 30 }], tunnels: [], props: [makeProp('pillar', [0, 0, 0])] });
  w.grid.fill(20);
  assert.ok(w.sample(0, 0, 0) < 0);
  assert.equal(w.hit.type, 'pillar');
});

const spine = (kind) => {
  const b = BODY[kind];
  if (!b) return null;
  return Array.from({ length: b.segments }, (_, i) => [10 - i * b.spacing, 5 + Math.sin(i * 0.3), -3 + Math.sin(i * 0.2) * 2]);
};
const creature = (kind, open = 0.5) => ({ p: spine(kind)?.[0] ?? [10, 5, -3], dir: [1, 0, 0], spine: spine(kind), t: 3.3, open, scale: 1 });
const KINDS = ['hunter', 'pinger', 'jelly', 'mimic', 'leviathan', 'buoy'];
const REACH = { hunter: 6, pinger: 5, jelly: 7.5, mimic: 4, leviathan: 17, buoy: 2 };

test('creature points are finite, near the body, and fill the request', () => {
  for (const kind of KINDS) for (const open of [0, 1]) {
    const c = creature(kind, open), out = new Float32Array(2500 * 4);
    const count = sampleBody(kind, c, 2500, rng(1), out);
    assert.ok(count > 2000 && count <= 2500, `${kind} wrote ${count}`);
    const path = c.spine ?? [c.p];
    for (let i = 0; i < count; i++) {
      const [x, y, z, b] = out.subarray(i * 4, i * 4 + 4);
      assert.ok([x, y, z, b].every(Number.isFinite), kind + ' NaN');
      assert.ok(b >= 0 && b <= 1);
      const d = Math.min(...path.map((s) => Math.hypot(x - s[0], y - s[1], z - s[2])));
      assert.ok(d < REACH[kind], `${kind} point ${d.toFixed(1)} m from body`);
    }
  }
});

test('sampling respects n, buffer size, scale and odd input', () => {
  for (const kind of KINDS) {
    const out = new Float32Array(100 * 4);
    assert.ok(sampleBody(kind, creature(kind), 5000, rng(2), out) <= 100);
    assert.equal(sampleBody(kind, creature(kind), 0, rng(2), out), 0);
    const bare = { p: [0, 0, 0], dir: [0, 1, 0], spine: [], t: 0, open: 0, scale: 0.5 };
    const count = sampleBody(kind, bare, 100, rng(2), out);
    assert.ok(out.subarray(0, count * 4).every(Number.isFinite), kind);
  }
});

test('sampling 1500 points takes under 2 ms', () => {
  const out = new Float32Array(1500 * 4), r = rng(4);
  for (const kind of KINDS) {
    const c = creature(kind);
    for (let i = 0; i < 200; i++) sampleBody(kind, c, 1500, r, out);
    const t0 = performance.now();
    for (let i = 0; i < 100; i++) sampleBody(kind, c, 1500, r, out);
    const each = (performance.now() - t0) / 100;
    assert.ok(each < 2, `${kind} ${each.toFixed(2)} ms`);
  }
});
