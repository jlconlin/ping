// Models for Ping. Solid props are signed distance functions; creatures are point samplers.
// Everything is only ever seen as a sonar dot cloud, so shapes are bold on purpose.

// ---------------------------------------------------------------- SDF primitives
const { sqrt, abs, max, min, sin, cos, round, PI } = Math;
const len2 = (x, y) => sqrt(x * x + y * y);
const len3 = (x, y, z) => sqrt(x * x + y * y + z * z);
const sat = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function box(x, y, z, hx, hy, hz) {
  const a = abs(x) - hx, b = abs(y) - hy, c = abs(z) - hz;
  const A = a > 0 ? a : 0, B = b > 0 ? b : 0, C = c > 0 ? c : 0;
  return sqrt(A * A + B * B + C * C) + min(max(a, b, c), 0);
}

// Capsule from a to b whose radius tapers from r0 to r1.
function cone(x, y, z, ax, ay, az, bx, by, bz, r0, r1) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, px = x - ax, py = y - ay, pz = z - az;
  const l2 = dx * dx + dy * dy + dz * dz;
  const t = sat((px * dx + py * dy + pz * dz) / l2);
  const d = len3(px - dx * t, py - dy * t, pz - dz * t) - (r0 + (r1 - r0) * t);
  return r0 === r1 ? d : d / sqrt(1 + (r1 - r0) * (r1 - r0) / l2);
}

// A safe (never too large) ellipsoid distance.
function ovoid(x, y, z, rx, ry, rz) {
  return (len3(x / rx, y / ry, z / rz) - 1) * min(rx, ry, rz);
}

// ---------------------------------------------------------------- wrecks
const HEEL = 0.17, HC = cos(HEEL), HS = sin(HEEL);

// Row of round portholes: negative of this is cut out of a hull side.
function ports(x, y, x0, last, cy) {
  let i = round((x - x0) / 2.6);
  i = i < 0 ? 0 : i > last ? last : i;
  return len2(x - x0 - i * 2.6, y - cy) - 0.62;
}

// Open-topped hull shell. w = half beam, b = keel height, at this station.
function shell(y, z, w, b) {
  const rb = 2, qz = abs(z) - w + rb, qy = b - y + rb;
  const d = len2(max(qz, 0), max(qy, 0)) + min(max(qz, qy), 0) - rb;
  return abs(d + 0.25) - 0.25;
}

// Deck railing following the hull side: a top rail and posts.
function railing(x, y, z, w, deck, x0, x1, k) {
  const side = (abs(z) - (w - 0.25)) * k;
  const cx = x < x0 ? x0 - x : x > x1 ? x - x1 : 0;
  const rail = len3(cx, y - deck - 1.3, side) - 0.19;
  let i = round((x - x0) / 2.4);
  const last = Math.floor((x1 - x0) / 2.4);
  i = i < 0 ? 0 : i > last ? last : i;
  const h = y - deck - 0.65;
  const post = len3(x - x0 - i * 2.4, max(abs(h) - 0.65, 0), side) - 0.18;
  return min(rail, post);
}

function wreckBow(x, Y, Z) {
  const y = HC * Y + HS * Z, z = -HS * Y + HC * Z;
  const t = max(x - 3, 0) / 14;
  const w = max(5.2 * (1 - t * t), 0.25);
  const keel = -4 + 2.2 * t * t;
  // Forecastle: the sides climb toward the bow.
  const gun = 2 + 3 * sat((x - 8) / 6);
  const jag = -14.6 + 1.1 * sin(1.3 * y + z * 0.5) + 0.7 * sin(1.9 * z - y * 0.6);
  const torn = (jag - x) * 0.35;
  let d = max(shell(y, z, w, keel) * 0.69, (y - gun) * 0.8, torn, x - 17, -ports(x, y, -10.4, 6, 0.1));
  // Frames and keel beams torn out past the break.
  const za = abs(z);
  d = min(d, cone(x, y, za, -13, -3.7, 1.4, -17.2, -4, 1.9, 0.3, 0.2), cone(x, y, z, -13, -3.8, 0, -16.8, -3.1, -0.6, 0.32, 0.22),
    cone(x, y, za, -13, 1.5, 4.7, -17, 2.3, 5.4, 0.3, 0.2), cone(x, y, z, -13, -1.3, -2, -16.4, -2.2, -2.8, 0.25, 0.19),
    cone(x, y, z, -13, 1.6, 1.2, -16.6, 0.4, 0.8, 0.28, 0.2));
  // Main deck with two open cargo hatches, and a lower deck.
  let deck = max(abs(y - 1.6) - 0.22, (abs(z) - w + 0.2) * 0.75, torn, x - 16);
  deck = max(deck, -box(x + 5.5, 0, z, 4, 100, 2.8), -box(x - 4, 0, z, 3, 100, 2.6));
  const low = max(abs(y + 1.3) - 0.2, (abs(z) - w + 0.2) * 0.75, torn * 1.0 + 0.4, x - 6);
  d = min(d, deck, low);
  // Raised forecastle deck.
  d = min(d, max(abs(y - 3.3) - 0.2, (abs(z) - w + 0.2) * 0.72, 10.5 - x, x - 16.5));
  // Hatch coamings.
  d = min(d, max(box(x + 5.5, y - 2.1, z, 4.3, 0.45, 3.1), -box(x + 5.5, y - 2.1, z, 3.9, 2, 2.7)),
    max(box(x - 4, y - 2.1, z, 3.3, 0.45, 2.9), -box(x - 4, y - 2.1, z, 2.9, 2, 2.5)));
  d = min(d, railing(x, y, z, w, 1.7, -13.5, 9, 0.7));
  // Foremast with yard, stays and a lookout.
  d = min(d,
    cone(x, y, z, 9.5, 1.5, 0, 9.5, 12, 0, 0.45, 0.28),
    cone(x, y, z, 9.5, 9.4, -3.2, 9.5, 9.4, 3.2, 0.22, 0.22),
    cone(x, y, abs(z), 9.5, 9.4, 3.2, 9.5, 2, 4.2, 0.18, 0.18),
    cone(x, y, z, 9.5, 11.6, 0, 16.5, 4.2, 0, 0.18, 0.18),
    max(len3(x - 9.5, y - 7.4, z) - 0.95, y - 7.7, 6.9 - y));
  // Cargo crane amidships.
  d = min(d, cone(x, y, z, -1, 1.5, 0, -1, 7, 0, 0.55, 0.45), cone(x, y, z, -1, 6.6, 0, -9, 9, -2.4, 0.3, 0.25),
    cone(x, y, z, -9, 9, -2.4, -9, 5.5, -2.4, 0.18, 0.18), box(x + 9, y - 5, z + 2.4, 0.5, 0.5, 0.5));
  // Anchors.
  return min(d, cone(x, y, abs(z), 13.6, 2.4, 2.7, 13.6, 0.2, 3, 0.3, 0.3),
    cone(x, y, abs(z), 12.6, 0.2, 3.3, 14.6, 0.4, 2.7, 0.28, 0.28));
}

function wreckStern(x, Y, Z) {
  const y = HC * Y - HS * Z, z = HS * Y + HC * Z;
  const t = max(-x - 6, 0) / 11;
  const w = 5.2 - 2.4 * t * t;
  const keel = -4 + 4.6 * t * t;
  const jag = 15.6 + 0.55 * sin(1.8 * y - z) + 0.45 * sin(1.7 * z + y * 0.7);
  const torn = (x - jag) * 0.45;
  let d = max(shell(y, z, w, keel) * 0.66, (y - 2) * 0.9, torn, -17 - x, -ports(x, y, -9, 8, 0.1));
  // Stern plate, decks.
  d = min(d, box(x + 16.8, y - 1.3, z, 0.25, 0.75, 2.7));
  d = min(d, max(abs(y - 1.6) - 0.22, (abs(z) - w + 0.2) * 0.75, torn, -17 - x, -box(x - 8, 0, z, 4, 100, 2.8)));
  d = min(d, max(abs(y + 1.3) - 0.2, (abs(z) - w + 0.2) * 0.75, torn + 0.4, -11 - x));
  d = min(d, railing(x, y, z, w, 1.7, -16.4, 13, 0.7));
  // Superstructure: three tiers, each with a ledge and a row of windows.
  const win = (x0, half, cy, hz) => {
    let i = round((x - x0) / 1.7);
    i = i < -half ? -half : i > half ? half : i;
    return box(x - x0 - i * 1.7, y - cy, abs(z) - hz, 0.55, 0.65, 0.7);
  };
  d = min(d, max(box(x + 8, y - 3.1, z, 5.2, 1.4, 3.9), -win(-8, 2, 3.2, 3.9)),
    box(x + 8, y - 4.6, z, 5.6, 0.2, 4.3),
    max(box(x + 8, y - 5.9, z, 3.8, 1.2, 3.1), -win(-8, 1, 6, 3.1)),
    box(x + 8, y - 7.2, z, 4.3, 0.2, 4.4),
    max(box(x + 6.2, y - 8.5, z, 1.9, 1.15, 2.6), -win(-6.2, 0, 8.6, 2.6), -box(x + 4.3, y - 8.6, z, 0.8, 0.6, 2)));
  // Funnel: a tall slanted hollow stack with two bands, then an aft mast.
  const fx = x + 10.6 + (y - 7) * 0.22, r = len2(fx, z);
  const funnel = max(min(abs(r - 1.45) - 0.22, max(abs(r - 1.7) - 0.25, abs(abs(y - 11.6) - 0.7) - 0.22)),
    7 - y, y - 13.6) * 0.95;
  d = min(d, funnel, cone(x, y, z, -3.5, 7.4, 0, -3.5, 14, 0, 0.3, 0.2),
    cone(x, y, z, -3.5, 12.4, -2.4, -3.5, 12.4, 2.4, 0.19, 0.19),
    cone(x, y, z, 6, 1.5, 0, 6, 9, 0, 0.45, 0.3), cone(x, y, z, 6, 8.8, 0, -3.5, 13.8, 0, 0.18, 0.18));
  // Shaft, rudder post and the big four-bladed propeller, clear of the counter.
  const py = y + 2.6;
  d = min(d, cone(x, y, z, -10, -2.8, 0, -19.6, -2.6, 0, 0.5, 0.5), len3(x + 19.6, py, z) - 1,
    box(x + 21.4, y + 1.4, z, 0.7, 2.8, 0.22), cone(x, y, z, -21.4, 1.2, 0, -16.8, 1.2, 0, 0.3, 0.3));
  const u = (py + z) * 0.70711, v = (z - py) * 0.70711, px = x + 19.6;
  const b1 = ovoid(px - v * 0.16, abs(u) - 2.1, v, 0.3, 2.1, 1.2);
  const b2 = ovoid(px + u * 0.16, abs(v) - 2.1, u, 0.3, 2.1, 1.2);
  return min(d, b1 * 0.95, b2 * 0.95);
}

// ---------------------------------------------------------------- industrial
function pipeRun(x, y, z, x0, x1) {
  const q = len2(y, z);
  const jag = 0.3 * sin(3 * y) + 0.3 * sin(3.4 * z);
  let d = max(abs(q - 1.05) - 0.22, (x0 - x + jag) * 0.55, (x - x1 + jag) * 0.55);
  const fx = min(abs(x - x0 - 1), abs(x - x1 + 1));
  return min(d, max(abs(q - 1.35) - 0.2, fx - 0.3));
}

const PC = cos(0.3), PS = sin(0.3);
function pipe(x, y, z) {
  const a = pipeRun(x, y - 0.6, z, -6, -0.7);
  // The second length has slumped.
  const rx = x - 1, ry = y - 0.6;
  const b = pipeRun(PC * rx - PS * ry, PS * rx + PC * ry, z, 0, 5.2);
  let d = min(a, b);
  const sx = abs(x + 3.5);
  d = min(d, cone(sx, y, abs(z), 0, -0.3, 0.8, 0, -3.2, 1.7, 0.28, 0.28),
    box(sx, y + 3.3, abs(z) - 1.7, 0.6, 0.25, 0.6), cone(sx, y, z, 0, -2, -1.3, 0, -2, 1.3, 0.2, 0.2));
  return min(d, cone(x, y, z, 4.4, -1.4, 0, 3.6, -3.2, 0, 0.3, 0.3), box(x - 3.6, y + 3.3, z, 0.9, 0.25, 1.4));
}

function stationRing(x, y, z) {
  const q = len2(x, z), ax = abs(x), az = abs(z);
  let d = len2(q - 10.4, y) - 1.35;
  // Pressure collars at every 30 degrees, found by folding the plane.
  let u = max(ax, az), v = min(ax, az);                       // 0..45 deg
  const k = v * 0.96593 - u * 0.25882;                        // mirror in the 15 deg line
  if (k > 0) { u += 2 * k * 0.25882; v -= 2 * k * 0.96593; }
  d = min(d, box(u - 10.4, y, v, 1.8, 1.8, 0.35) - 0.05);
  // Hub with dome, spokes, mooring mast.
  d = min(d, max(q - 2.7, abs(y) - 1.7), len3(x, y - 1.5, z) - 2.2,
    cone(x, y, z, 0, 3, 0, 0, 7, 0, 0.35, 0.22), len3(x, y - 7, z) - 0.6,
    cone(ax, y, az, 2, 0, 0, 9.5, 0, 0, 0.55, 0.55), cone(ax, y, az, 0, 0, 2, 0, 0, 9.5, 0.55, 0.55),
    cone(x, y, z, 0, -1, 0, 0, -3.6, 0, 1.1, 1.1));
  // Four splayed legs with foot pads.
  const g = max(ax, az), h = min(ax, az);
  const du = (ax + az) * 0.70711, dv = (ax - az) * 0.70711;   // along the diagonal
  d = min(d, cone(du, y, dv, 10.3, -0.8, 0, 12.4, -8.4, 0, 0.55, 0.42),
    cone(du, y, dv, 9.6, -0.8, 0, 11.6, -5.5, 0, 0.25, 0.25),
    max(len2(du - 12.5, dv) - 1.3, abs(y + 8.6) - 0.35));
  // Lit ports: small bosses round the outer wall.
  const e = g * 0.92388 + h * 0.38268;
  return min(d, len3(e - 11.9 * 0.99, y, h * 0.92388 - g * 0.38268) - 0.4);
}

const MH = 4.4, DC = cos(0.25), DS = sin(0.25);
function antenna(x, y, z) {
  const hw = 3 - (sat((y + 11) / 22)) * 2;               // tower half width
  const ax = abs(x), az = abs(z), u = max(ax, az), v = min(ax, az);
  const yc = y < -11 ? -11 - y : y > 11 ? y - 11 : 0;
  // Corner legs.
  let d = len3((ax - hw) * 0.99, yc, (az - hw) * 0.99) - 0.22;
  // Braces on each face: a ring at every bay and an X between.
  const g = (y + 11) / MH, f = g - Math.floor(g);
  const face = u - hw, vc = max(v - hw, 0);
  const ring = len3(face, (min(f, 1 - f)) * MH, vc) - 0.19;
  const diag = len3(face, (v - hw * abs(2 * f - 1)) * 0.6, yc) - 0.18;
  d = min(d, max(ring, abs(y) - 11.2), diag * 0.9);
  // Listening dish facing +x.
  const dx = x - 2.6, dy = y - 4.5;
  const p = DC * dx + DS * dy, q = -DS * dx + DC * dy;
  const rad = len2(q, z);
  const bowl = max(abs(len3(p - 4.4, q, z) - 4.6) - 0.22, p - 1.9);
  d = min(d, bowl, len2(p - 1.91, rad - 3.8) - 0.3,
    cone(p, q, z, 0, 0, 0, 3, 0, 0, 0.22, 0.22), len3(p - 3, q, z) - 0.55,
    cone(p, abs(q), z, 1.9, 3.8, 0, 3, 0, 0, 0.18, 0.18), cone(x, y, z, 0.8, 4.5, 0, 2.6, 4.5, 0, 0.45, 0.45));
  // Crown: whip, cross elements, footing.
  d = min(d, cone(x, y, z, 0, 10.5, 0, 0, 14, 0, 0.3, 0.18), len3(x, y - 14, z) - 0.45,
    cone(x, y, z, -2.2, 12, 0, 2.2, 12, 0, 0.19, 0.19), cone(x, y, z, 0, 13, -1.5, 0, 13, 1.5, 0.19, 0.19));
  return min(d * 0.92, box(x, y + 11.3, z, 3, 0.45, 3));
}

// ---------------------------------------------------------------- remains
const RS = 2.7, RY = -0.6;
const ribR = (x) => 5.6 - x * x * 0.0085;

// h is height above the rib centre; th the angle from the top.
function rib(xs, rad, th, h, i) {
  const xi = -12 + i * RS;
  const R = ribR(xi);
  const end = i === 2 ? 1.5 : i === 7 ? 2.0 : 2.55;           // a couple are snapped
  // Toward the tips the ribs curl inward a little (measured by height, which stays smooth).
  const curl = max(-h / max(rad, 3) - 0.3, 0);
  const rr = R - curl * curl * 1.05;
  const r = 0.36 + 0.13 * sat(h / 5);
  let s;
  if (th <= end) s = (rad - rr) * 0.92;
  else {
    const ex = rad * cos(th - end) - rr, ey = rad * sin(th - end);
    s = len2(ex, ey) * 0.92;
  }
  return (len2((xs - xi) * 0.9, s) - r) * 0.84;
}

function ribcage(x, y, z) {
  const rad = len2(y - RY, z);
  const th = abs(Math.atan2(z, y - RY));
  // Ribs rake backwards as they descend: shear x by height.
  const xs = x + 0.24 * (5 - (y - RY));
  let i = round((xs + 12) / RS);
  i = i < 0 ? 0 : i > 9 ? 9 : i;
  // Three nearest ribs, capped by how close any other could possibly be.
  let d = 2.75;
  for (let j = i - 1; j <= i + 1; j++) if (j >= 0 && j <= 9) d = min(d, rib(xs, rad, th, y - RY, j));
  // Backbone: a chain of vertebrae with tall spines.
  const k = max(-13, min(13, round(x / 1.25) * 1.25));
  const top = RY + ribR(x);
  const vert = cone(x, y, z, k - 0.15, top, 0, k + 0.15, top, 0, 0.62, 0.62) * 0.88;
  // Spines lean back, so compare the two either side.
  const f0 = max(-10, min(9, Math.floor((x + 0.4) / 1.25)));
  let fin = 1e9;
  for (let j = f0; j <= f0 + 1; j++) {
    const v = j * 1.25;
    fin = min(fin, cone(x, y, z, v, top, 0, v - 0.8, top + 2 - v * v * 0.006, 0, 0.3, 0.19),
      cone(x, y, abs(z), v, top, 0, v - 0.2, top - 0.1, 1.5, 0.28, 0.19));
  }
  const cord = cone(x, y, z, -13, RY + ribR(-13), 0, 0, RY + 5.6, 0, 0.34, 0.34);
  const cord2 = cone(x, y, z, 0, RY + 5.6, 0, 13, RY + ribR(13), 0, 0.34, 0.34);
  return min(d, vert, fin * 0.88, cord, cord2);
}

function skull(x, y, z) {
  const az = abs(z);
  // Braincase and snout.
  const cr = ovoid(x + 1.9, y - 0.8, z, 3.4, 2.7, 2.9);
  const sn = cone(x, y, z, 0, 0.4, 0, 5.9, -0.7, 0, 1.75, 0.65);
  const h = max(0.8 - abs(cr - sn), 0) / 0.8;
  let d = min(cr, sn) - h * h * 0.2;
  // Cheek arches.
  d = min(d, cone(x, y, az, 2.8, -0.5, 1.2, -0.2, -0.9, 3.5, 0.38, 0.38),
    cone(x, y, az, -0.2, -0.9, 3.5, -3, -0.2, 2.6, 0.38, 0.45));
  // The great orbits go clean through the head; two small pits and nostrils besides.
  d = max(d, -(len2(x - 0.7, y - 0.9) - 1.25), -cone(x, y, az, 0.7, 0.9, 1, 4.5, 1.8, 3.4, 1.15, 1.3),
    -(len3(x + 2.1, y - 1, az - 2.8) - 0.85), -cone(x, y, az, 5.6, 0, 0.4, 4, 0.8, 0.8, 0.4, 0.3),
    (-1.3 - y - (x - 1) * -0.1) * 0.95);
  // Raised bony rim round each orbit.
  d = min(d, len2(len2(x - 0.7, y - 0.9) - 1.55, az - 2 + (x - 0.7) * 0.2) * 0.95 - 0.42);
  // Crest and swept horns.
  d = min(d, cone(x, y, z, 0, 2.6, 0, -5.4, 3.6, 0, 0.25, 0.55),
    cone(x, y, az, -2.8, 2.4, 1.8, -5.6, 3.8, 3.4, 0.85, 0.55),
    cone(x, y, az, -5.6, 3.8, 3.4, -6.4, 6, 3.2, 0.55, 0.18));
  // Upper fangs along the snout.
  let teeth = 1e9;
  for (let i = 0; i < 5; i++) {
    const tx = 0.8 + i * 1.2, lz = 1.5 - i * 0.2, fl = i === 4 ? 2.7 : i % 2 ? 1.2 : 1.9;
    teeth = min(teeth, cone(x, y, az, tx, -1, lz, tx - 0.3, -1 - fl, lz + 0.2, 0.3, 0.17));
  }
  // Lower jaw, dropped wide open.
  d = min(d, cone(x, y, az, -2.4, -1.2, 2.8, -0.4, -4.4, 2.2, 0.5, 0.55),
    cone(x, y, az, -0.4, -4.4, 2.2, 5.6, -5.6, 0.45, 0.55, 0.36));
  for (let j = 0; j < 5; j++) {
    const jx = 0.8 + j * 1.15, jz = 1.98 - j * 0.34, jy = -4.6 - j * 0.23;
    teeth = min(teeth, cone(x, y, az, jx, jy, jz, jx + 0.2, jy + (j % 2 ? 0.9 : 1.5), jz, 0.27, 0.17));
  }
  return min(d, teeth * 0.95);
}

// ---------------------------------------------------------------- rock
function pillar(x, y, z) {
  const rr = len2(x, z);
  const c = y / 10, flare = c * c * c * c;
  const lx = x - 0.5 * sin(y * 0.33), lz = z - 0.5 * cos(y * 0.27);
  const q = len2(lx, lz);
  const lobes = 0.3 * sin(2.3 * lx + y * 0.5) * sin(2.1 * lz - y * 0.4);
  const r = 2 + 2.1 * min(flare, 1.2) + 0.45 * sin(y * 1.25) + 0.25 * sin(y * 2.9 + 1) + lobes;
  return max((q - r) * 0.34, abs(y) - 10.5, rr - 6.5);
}

function arch(x, y, z) {
  const py = y + 3;
  const lumps = 0.3 * sin(1.6 * x + 0.7 * py) * sin(1.5 * z + 1) + 0.22 * sin(2.3 * py - x) + 0.15 * sin(3.1 * x + 2 * z);
  // Upper half is a bent tube; below the springline the legs run straight down.
  const q = py > 0 ? len2(x, py) - 6.6 : abs(x) - 6.6;
  const thick = 1.75 + 0.25 * x * 0.1 + 0.8 * sat(-py / 5);
  const d = max(len2(q, z * 1.0) - thick, -py - 5);
  // Two valid lower bounds: the second keeps the opening honest.
  return max((d + lumps) * 0.44, (d - 0.67) * 0.95);
}

function statue(x, y, z) {
  const az = abs(z);
  // Plinth and folded legs.
  let d = min(box(x, y + 6.55, z, 4.2, 0.45, 3.4) - 0.05,
    cone(x, y, az, -1.3, -4.3, 1, 2.9, -5, 1.9, 1.35, 1.1),
    cone(x, y, az, 2.9, -5.4, 1.9, -2.6, -5.6, 1.5, 0.85, 0.6));
  // Robe, waist, broad chest and shoulders.
  d = min(d, cone(x, y, z, -0.9, -5, 0, -0.6, -2.4, 0, 2.3, 1.3),
    cone(x, y, z, -0.6, -2.4, 0, -0.1, 0.9, 0, 1.2, 1.7),
    cone(x, y, z, -0.15, 1, -2, -0.15, 1, 2, 0.9, 0.9),
    cone(x, y, z, 0, 1.6, 0, 0.3, 2.7, 0, 0.62, 0.55));
  // Head, bowed slightly: brow, nose, blind hollows, open mouth.
  let head = ovoid(x - 0.45, y - 3.9, z, 1.4, 1.75, 1.3);
  head = min(head, cone(x, y, z, 1.75, 4.2, 0, 2.05, 3.55, 0, 0.19, 0.3),
    cone(x, y, az, 1.6, 4.55, 0, 1.3, 4.45, 0.9, 0.28, 0.22));
  head = max(head, -(len3(x - 1.85, y - 4.05, az - 0.55) - 0.42), -(len3(x - 1.8, y - 2.9, z) - 0.42));
  // Arms: elbows flung wide, forearms rising to the ears.
  d = min(d, head,
    cone(x, y, az, -0.15, 1.3, 2.3, 0.8, 0.3, 5.3, 0.75, 0.5),
    cone(x, y, az, 0.8, 0.3, 5.3, 0.55, 3.3, 2.5, 0.5, 0.36),
    ovoid(x - 0.45, y - 3.9, az - 2.15, 0.85, 1.15, 0.38));
  // Long fingers reaching over the skull.
  d = min(d, cone(x, y, az, 0.9, 4.6, 2.1, 1.05, 5.9, 1, 0.22, 0.18),
    cone(x, y, az, 0.2, 4.7, 2.15, 0.1, 6.15, 1.05, 0.22, 0.18),
    cone(x, y, az, -0.4, 4.4, 2.1, -0.85, 5.6, 1.1, 0.22, 0.18),
    // Knees on the plinth.
    len3(x - 3, y + 5, az - 2) - 1.25);
  return (d + 0.025 * sin(5 * x + 3 * y) * sin(4 * z - 2 * y) - 0.025) * 0.88;
}

// ---------------------------------------------------------------- clutter
// x, y, z, yaw, tilt (about the long axis), hollow
const CRATES = [
  [-2.6, -2.7, -2.2, 0.1, 0, 0], [-1.9, -2.7, 1.1, -0.15, 0, 1], [3.6, -2.55, 0, 1.25, 0.12, 0],
  [-2.3, -0.1, -0.7, 0.42, 0, 0], [1.4, -0.4, 2.6, 0.9, 0.55, 1], [0.6, 1.9, -1.2, -0.7, 0.38, 0],
].map(([x, y, z, a, t, h]) => ({ x, y, z, c: cos(a), s: sin(a), tc: cos(t), ts: sin(t), h }));

function crates(x, y, z) {
  let d = 1e9;
  for (let i = 0; i < CRATES.length; i++) {
    const k = CRATES[i], px = x - k.x, py = y - k.y, pz = z - k.z;
    if (len3(px, py, pz) - 4 > d) continue;
    const a = k.c * px - k.s * pz, c = k.s * px + k.c * pz;
    const u = k.tc * py + k.ts * c, v = -k.ts * py + k.tc * c;
    // Corrugated walls inside a proud frame.
    const rip = 0.09 * sin(a * 6.5);
    let b = max(box(a, u, v, 2.95, 1.2, 1.2), (abs(v) - 1.1 - rip) * 0.85);
    if (k.h) b = max(b, -box(a - 1, u, v, 3, 0.85, 0.85));
    const ex = abs(a) - 2.95, eu = abs(u) - 1.2, ev = abs(v) - 1.2;
    const frame = min(len2(eu, ev), len2(ex, ev), len2(ex, eu));
    d = min(d, b, max(frame - 0.2, box(a, u, v, 3.15, 1.4, 1.4)));
  }
  return d;
}

// x, z, height, base radius, lean x, lean z
const VENTS = [[0, 0, 9.5, 1.7, 0.3, 0.2], [2.8, 1.2, 6, 1.25, 0.9, 0.3], [-2.4, 1.8, 4.6, 1.15, -0.8, 0.5],
  [-1.6, -2.5, 7, 1.2, -0.6, -0.7], [2.2, -2.2, 3.2, 1, 0.5, -0.5]];

function vent(x, y, z) {
  const lump = 0.17 * sin(2.6 * x + y) * sin(2.4 * y - z) * sin(2.7 * z + x) + 0.08 * sin(4.5 * y);
  let d = ovoid(x, y + 5, z, 5, 2, 4.6);
  for (let i = 0; i < VENTS.length; i++) {
    const v = VENTS[i], h = v[2], top = -4.5 + h;
    let c = cone(x, y, z, v[0], -4.8, v[1], v[0] + v[4], top, v[1] + v[5], v[3], v[3] * 0.45);
    // Flared lip and hollow throat.
    const tx = x - v[0] - v[4], tz = z - v[1] - v[5], q = len2(tx, tz);
    c = min(c, len2(q - v[3] * 0.55, y - top - 0.25) - 0.28);
    c = max(c, -max(q - v[3] * 0.34, top - 2 - y));
    d = min(d, c);
  }
  return max((d + lump) * 0.54, -6.2 - y);
}

// x, y, z, radius, height, lean
const EGGS = [[0, -0.4, 0, 1.7, 2.6, 0], [2.6, -1.4, 0.9, 1.15, 1.7, -0.3], [-2.5, -1.2, 0.5, 1.3, 1.95, 0.25],
  [0.8, -1.5, 2.7, 1.05, 1.6, 0.1], [-0.9, -1.6, -2.6, 1.1, 1.55, -0.1], [1.9, -1.8, -2, 0.85, 1.25, -0.35],
  [-2.3, -1.9, -1.6, 0.75, 1.1, 0.3], [-1.8, -1.8, 2.6, 0.85, 1.25, 0.2], [4.1, -2, -0.6, 0.65, 0.95, -0.4],
  [-4.2, -2.05, 1.4, 0.6, 0.9, 0.4]];

function eggs(x, y, z) {
  let d = ovoid(x, y + 3.25, z, 5.2, 0.65, 4.4);
  for (let i = 0; i < EGGS.length; i++) {
    const e = EGGS[i], px = x - e[0], py = y - e[1], pz = z - e[2];
    const lx = px + py * e[5];
    // Narrower at the top, with a fleshy collar at the foot.
    const w = e[3] * (1 - 0.16 * sat(py / e[4] + 0.3));
    let g = ovoid(lx, py, pz, w, e[4], w) * 0.82;
    g = min(g, len2(len2(px, pz) - e[3] * 0.85, py + e[4] * 0.7) - 0.25);
    d = min(d, g);
  }
  // Ropy veins across the bed.
  return min(d, cone(x, y, z, -4.6, -2.6, -2, 4.4, -2.4, 2.2, 0.24, 0.24),
    cone(x, y, z, -3.6, -2.5, 3, 3.8, -2.5, -2.8, 0.24, 0.24), cone(x, y, z, -5, -2.7, 0.4, 5, -2.7, -0.3, 0.2, 0.2));
}

const METAL = [0.55, 0.78, 0.92], BONE = [0.94, 0.9, 0.76], ROCK = [0.45, 0.5, 0.5];
const DEFS = {
  wreck_bow: { f: wreckBow, r: 22, color: METAL },
  wreck_stern: { f: wreckStern, r: 25, color: METAL },
  pipe: { f: pipe, r: 8, color: [0.5, 0.7, 0.78] },
  station_ring: { f: stationRing, r: 16.5, color: [0.65, 0.85, 0.95] },
  antenna: { f: antenna, r: 16, color: [0.6, 0.82, 0.9] },
  ribcage: { f: ribcage, r: 16.5, color: BONE },
  skull: { f: skull, r: 9, color: BONE },
  pillar: { f: pillar, r: 12.5, color: ROCK },
  arch: { f: arch, r: 13.5, color: [0.5, 0.52, 0.48] },
  statue: { f: statue, r: 9, color: [0.55, 0.66, 0.58] },
  crates: { f: crates, r: 8, color: [0.66, 0.6, 0.5] },
  vent: { f: vent, r: 8.5, color: [0.58, 0.46, 0.4] },
  eggs: { f: eggs, r: 6.5, color: [0.7, 0.72, 0.55] },
};

export const PROP_TYPES = Object.keys(DEFS);

export function makeProp(type, p, yaw = 0, scale = 1) {
  const def = DEFS[type];
  if (!def) throw new Error('unknown prop type: ' + type);
  const f = def.f, c = cos(yaw), s = sin(yaw), inv = 1 / scale, bound = def.r * scale;
  return {
    type, p, bound, color: def.color.slice(),
    sdf(x, y, z) {
      // The bounding sphere is a second lower bound, useful far away.
      const out = len3(x, y, z) - bound;
      const v = f((c * x - s * z) * inv, y * inv, (s * x + c * z) * inv) * scale;
      // Blend up to the bound distance so the hand-off is seamless.
      return out > 0 && v < out ? out : v;
    },
  };
}

// ---------------------------------------------------------------- creatures
export const BODY = {
  hunter: { segments: 14, spacing: 1.15, radius: 1.3 },
  pinger: { segments: 11, spacing: 1.05, radius: 1.25 },
  leviathan: { segments: 40, spacing: 2.45, radius: 6 },
};

// Point writer state (module level so sampling never allocates per point).
let O = null, K = 0, LIMIT = 0, R = null;
function put(x, y, z, b) {
  if (K >= LIMIT) return;
  const i = K * 4;
  O[i] = x; O[i + 1] = y; O[i + 2] = z; O[i + 3] = b < 0 ? 0 : b > 1 ? 1 : b;
  K++;
}

// Head frame: origin, forward, up, side.
const H = new Float64Array(12);
function headFrame(p, dir) {
  let fx = dir[0], fy = dir[1], fz = dir[2];
  const l = len3(fx, fy, fz) || 1; fx /= l; fy /= l; fz /= l;
  let sx = -fz, sz = fx; const sl = len2(sx, sz);
  if (sl < 1e-4) { sx = 0; sz = 1; } else { sx /= sl; sz /= sl; }
  H[0] = p[0]; H[1] = p[1]; H[2] = p[2];
  H[3] = fx; H[4] = fy; H[5] = fz;
  H[6] = -sz * fy; H[7] = sz * fx - sx * fz; H[8] = sx * fy;   // up = side x forward
  H[9] = sx; H[10] = 0; H[11] = sz;
}
// Put a point given in head space (forward, up, side).
function hp(f, u, s, b) {
  put(H[0] + H[3] * f + H[6] * u + H[9] * s, H[1] + H[4] * f + H[7] * u + H[10] * s,
    H[2] + H[5] * f + H[8] * u + H[11] * s, b);
}

// Spine frames: per point position(3), up(3), side(3).
const MAXS = 160, SP = new Float64Array(MAXS * 9), STRAIGHT = [[0, 0, 0], [0, 0, 0]];
let NS = 0;
function spineFrames(c, fallback) {
  let sp = c.spine;
  if (!sp || sp.length < 2) {
    sp = STRAIGHT;
    for (let a = 0; a < 3; a++) { sp[0][a] = c.p[a]; sp[1][a] = c.p[a] - c.dir[a] * fallback; }
  }
  NS = min(sp.length, MAXS);
  for (let i = 0; i < NS; i++) {
    const a = sp[max(i - 1, 0)], b = sp[min(i + 1, NS - 1)], j = i * 9;
    let fx = a[0] - b[0], fy = a[1] - b[1], fz = a[2] - b[2];
    const l = len3(fx, fy, fz) || 1; fx /= l; fy /= l; fz /= l;
    let sx = -fz, sz = fx; const sl = len2(sx, sz);
    if (sl < 1e-4) { sx = 0; sz = 1; } else { sx /= sl; sz /= sl; }
    SP[j] = sp[i][0]; SP[j + 1] = sp[i][1]; SP[j + 2] = sp[i][2];
    SP[j + 3] = -sz * fy; SP[j + 4] = sz * fx - sx * fz; SP[j + 5] = sx * fy;
    SP[j + 6] = sx; SP[j + 7] = 0; SP[j + 8] = sz;
  }
}
// Put a point at fraction v (0 head .. 1 tail) along the body, offset (up, side).
function sp(v, u, s, b) {
  const g = sat(v) * (NS - 1);
  let i = g | 0; if (i > NS - 2) i = NS - 2;
  const t = g - i, a = i * 9, c = a + 9;
  put(SP[a] + (SP[c] - SP[a]) * t + (SP[a + 3] + (SP[c + 3] - SP[a + 3]) * t) * u + (SP[a + 6] + (SP[c + 6] - SP[a + 6]) * t) * s,
    SP[a + 1] + (SP[c + 1] - SP[a + 1]) * t + (SP[a + 4] + (SP[c + 4] - SP[a + 4]) * t) * u,
    SP[a + 2] + (SP[c + 2] - SP[a + 2]) * t + (SP[a + 5] + (SP[c + 5] - SP[a + 5]) * t) * u + (SP[a + 8] + (SP[c + 8] - SP[a + 8]) * t) * s, b);
}
const TAU = PI * 2;

// Eel body: skin with gill/rib bands, a saw-toothed dorsal fin and a tail fan.
function eelBody(n, k, t, girth) {
  const skin = (n * 0.6) | 0;
  for (let i = 0; i < skin; i++) {
    let v = 0.07 + R() * 0.93;
    const band = R() < 0.45;
    if (band) v = round(v * 26) / 26;
    const a = R() * TAU, r = girth(v) * k;
    sp(v, cos(a) * r * 1.08, sin(a) * r * 0.9, band ? 0.5 : 0.2 + 0.12 * R());
  }
  const fin = (n * 0.22) | 0;
  for (let i = 0; i < fin; i++) {
    const spine = i % 2 === 0;
    const v = spine ? 0.18 + (((R() * 18) | 0) / 18) * 0.7 : 0.16 + R() * 0.76;
    const h = spine ? R() : R() * 0.55;
    const tall = (0.55 + 0.7 * sin(PI * sat((v - 0.14) / 0.8))) * k;
    const sway = sin(t * 3 - v * 11) * 0.18 * h * k;
    sp(v + (spine ? h * 0.035 : 0), girth(v) * k + h * tall, sway, spine ? 0.6 + 0.35 * h : 0.25);
  }
  const tail = (n * 0.06) | 0;
  for (let i = 0; i < tail; i++) {
    const e = R(), ray = ((i % 7) - 3) / 3;
    sp(0.9 + e * 0.1, ray * e * 1.5 * k, sin(t * 3 - 11) * 0.2 * e, 0.35 + 0.4 * e);
  }
  const line = (n * 0.05) | 0;
  for (let i = 0; i < line; i++) {
    const v = 0.1 + (i / line) * 0.82;
    sp(v, -0.1 * girth(v) * k, (i & 1 ? 1 : -1) * girth(v) * k * 0.93, 0.85);
  }
}

const hunterGirth = (v) => (v < 0.16 ? 0.85 + v * 2.2 : 1.2 * Math.pow(1 - (v - 0.16) / 0.86, 0.85) + 0.04);

function hunter(c, n, k) {
  const t = c.t || 0, open = sat(c.open || 0);
  headFrame(c.p, c.dir);
  spineFrames(c, 15 * k);
  // Blind, smooth-browed skull: a blunt dome above the gape.
  const dome = (n * 0.13) | 0;
  for (let i = 0; i < dome; i++) {
    const y = R(), a = R() * TAU, q = sqrt(max(1 - y * y, 0));
    const ridge = i % 4 === 0;
    const az = ridge ? (round(R() * 4 - 2) / 2) * 1.0 : 0;
    const f = y * 2.1 - 0.5;
    if (ridge) hp(f * k, q * 1.05 * cos(az) * k, q * 1.05 * sin(az) * k, 0.62);
    else hp(f * k, q * abs(cos(a)) * 1.05 * k + 0.02, q * sin(a) * 1.05 * k, 0.24 + 0.14 * R());
  }
  // Jaws. The lower one is enormous and juts past the snout.
  const gape = 0.34 + open * 0.62, gc = cos(gape), gs = sin(gape);
  const hf = -1.0, hu = -0.25;                                 // hinge
  const lower = (f, w, drop, b) => hp((hf + f * gc + drop * gs) * k, (hu - f * gs + drop * gc) * k, w * k, b);
  const upper = (f, u, w, b) => hp((hf + f) * k, (hu + u + f * 0.1 * open) * k, w * k, b);
  const lips = (n * 0.09) | 0;
  for (let i = 0; i < lips; i++) {
    const a = (R() - 0.5) * PI, f = cos(a) * 3.7, w = sin(a) * 1.15;
    if (i % 3 === 0) upper(cos(a) * 2.6, 0, sin(a) * 1.0, 0.75);
    else lower(f, w, 0, 0.75);
  }
  const pouch = (n * 0.09) | 0;
  for (let i = 0; i < pouch; i++) {
    const a = (R() - 0.5) * PI, q = sqrt(R());
    lower(cos(a) * 3.6 * q, sin(a) * 1.12 * q, -0.85 * sqrt(max(1 - q * q, 0)) - 0.02, 0.2 + 0.15 * R());
  }
  // Needle teeth: long, uneven, curved inward.
  const fangs = (n * 0.17) | 0, per = max((fangs / 34) | 0, 3);
  for (let j = 0; j < 34; j++) {
    const top = j >= 20, m = top ? j - 20 : j, count = top ? 14 : 20;
    const a = ((m + 0.5) / count - 0.5) * PI * 0.94;
    const h = sin(j * 12.9898) * 43758.5453, rnd = h - Math.floor(h);
    const L = (top ? 0.45 : 0.6) + rnd * (top ? 0.5 : 0.95);
    for (let i = 0; i < per; i++) {
      const e = (i + 0.5) / per, hook = 1 - 0.28 * e * e;
      const b = 1 - e * 0.15;
      if (top) upper(cos(a) * 2.6 * hook, -e * L, sin(a) * 1.0 * hook, b);
      else lower(cos(a) * 3.7 * hook, sin(a) * 1.15 * hook, e * L, b);
    }
  }
  // External ear fans: it hunts by listening.
  const fans = (n * 0.14) | 0;
  for (let i = 0; i < fans; i++) {
    const side = i & 1 ? 1 : -1;
    const web = R() < 0.3;
    const ray = web ? R() * 8 : (R() * 9) | 0;
    const a = -0.95 + (ray / 8) * 2.5;                          // spread in the up/out plane
    const flare = 1 + 0.07 * sin(t * 5 + ray) + open * 0.2;
    const L = (2.3 - abs(ray - 4) * 0.13) * flare;
    const e = R() < 0.12 ? (web ? 0.9 - 0.12 * sin(PI * (ray % 1)) : 1) : R();
    const d = e * L;
    hp((-1.15 - d * 0.42) * k, (0.15 + sin(a) * d) * k, side * (0.9 + cos(a) * d * 0.85) * k,
      web ? 0.3 : 0.55 + 0.4 * e);
  }
  eelBody((n - K) | 0, k, t, hunterGirth);
}

const pingerGirth = (v) => (v < 0.2 ? 1.2 - v * 0.6 : 1.08 * Math.pow(1 - (v - 0.2) / 0.82, 1.1) + 0.04);

function pinger(c, n, k) {
  const t = c.t || 0, open = sat(c.open || 0);
  headFrame(c.p, c.dir);
  spineFrames(c, 11 * k);
  const pulse = 1 + 0.05 * sin(t * 8) * (0.3 + open);
  // The melon: a great resonating bulb with concentric ridges round its face.
  const melon = (n * 0.45) | 0;
  for (let i = 0; i < melon; i++) {
    const ridge = i % 5 < 3;
    const th = ridge ? (1 + ((R() * 5) | 0)) * 0.34 : R() * 2.1;
    const a = R() * TAU;
    const r = (ridge ? 1.85 : 1.68) * pulse * k, q = sin(th) * r;
    const f = 0.35 * k + cos(th) * r, u = 0.3 * k + cos(a) * q;
    hp(f, u, sin(a) * q, ridge ? 0.85 : 0.2 + 0.1 * R());
  }
  // A boss at the centre of the rings.
  for (let i = (n * 0.04) | 0; i > 0; i--) hp((2.3 + R() * 0.25) * pulse * k, (0.3 + (R() - 0.5) * 0.45) * k, (R() - 0.5) * 0.45 * k, 1);
  // A small mean mouth slung underneath.
  const gape = 0.15 + open * 0.55;
  const jaw = (n * 0.13) | 0;
  for (let i = 0; i < jaw; i++) {
    const a = (R() - 0.5) * PI, f = cos(a) * 2, w = sin(a) * 0.95;
    const tooth = i % 2 === 0, m = round(a * 5) / 5, e = R();
    if (tooth) hp((-0.3 + cos(m) * 2 * cos(gape)) * k, (-1.35 - cos(m) * 2 * sin(gape) + e * 0.55) * k, sin(m) * 0.95 * k, 0.95);
    else hp((-0.3 + f * cos(gape)) * k, (-1.35 - f * sin(gape)) * k, w * k, 0.65);
  }
  // Paddle flippers.
  const flip = (n * 0.08) | 0;
  for (let i = 0; i < flip; i++) {
    const side = i & 1 ? 1 : -1, e = R(), w = (R() - 0.5) * sin(PI * min(e * 0.9 + 0.05, 1));
    sp(0.27 + e * 0.1 + w * 0.12, (-0.5 - e * 1.1 + sin(t * 2.5) * 0.4 * e) * k, side * (0.8 + e * 1.8) * k, 0.45 + 0.35 * e);
  }
  eelBody((n - K) | 0, k, t, pingerGirth);
}

function jelly(c, n, k) {
  const t = c.t || 0, px = c.p[0], py = c.p[1], pz = c.p[2];
  const beat = sin(t * 2.4);
  const rad = 1.5 * (1 - 0.16 * beat + 0.12 * (c.open || 0)) * k, tall = 1.15 * (1 + 0.16 * beat) * k;
  const bell = (n * 0.4) | 0;
  for (let i = 0; i < bell; i++) {
    const rim = i % 6 === 0, canal = i % 6 === 1;
    const th = rim ? PI / 2 + R() * 0.06 : R() * PI / 2;
    const a = canal ? ((R() * 12) | 0) * TAU / 12 : R() * TAU;
    const sc = rim ? 1 + 0.08 * sin(a * 16) : 1;
    put(px + cos(a) * sin(th) * rad * sc, py + cos(th) * tall, pz + sin(a) * sin(th) * rad * sc, rim ? 0.95 : canal ? 0.7 : 0.25);
  }
  // Four glowing organs.
  for (let i = (n * 0.08) | 0; i > 0; i--) {
    const q = (i & 3) * PI / 2, a = R() * TAU;
    put(px + (cos(q) * 0.55 + cos(a) * 0.3) * k, py + tall * 0.55, pz + (sin(q) * 0.55 + sin(a) * 0.3) * k, 0.85);
  }
  const arms = (n * 0.14) | 0;
  for (let i = 0; i < arms; i++) {
    const q = (i & 3) * PI / 2 + 0.6, e = R(), fr = (R() - 0.5) * 0.35 * (1 - e * 0.5);
    put(px + (cos(q) * (0.3 + 0.2 * sin(e * 7 - t * 2)) + fr) * k, py - e * 3.2 * k,
      pz + (sin(q) * (0.3 + 0.2 * cos(e * 6 - t * 2)) + fr * sin(e * 25)) * k, 0.55);
  }
  const rest = n - K;
  for (let i = 0; i < rest; i++) {
    const s = i % 14, a = s * TAU / 14, e = R();
    const r = rad * (0.95 - 0.35 * sin(e * 2.5)) + sin(e * 9 - t * 3 + s) * 0.22 * e * k;
    const L = (4.5 + (s % 3) * 0.9) * k;
    put(px + cos(a) * r, py - e * L, pz + sin(a) * r + cos(e * 7 - t * 2.2 + s * 2) * 0.25 * e * k, 0.55 - 0.3 * e);
  }
}

// The recorder capsule, standing upright about (px, py, pz).
function capsule(px, py, pz, n, k, bend) {
  const body = (n * 0.55) | 0, rad = 0.3 * k;
  for (let i = 0; i < body; i++) {
    const a = R() * TAU, band = i % 4 === 0;
    let h = (R() * 1.2 - 0.6), r = 0.3;
    if (band) h = (i & 8 ? 0.22 : -0.22);
    const cap = abs(h) - 0.3;
    if (cap > 0) r = sqrt(max(0.09 - cap * cap, 0.001));
    put(px + cos(a) * r * k, py + h * k, pz + sin(a) * r * k, band ? 0.95 : 0.4);
  }
  const fins = (n * 0.3) | 0;
  for (let i = 0; i < fins; i++) {
    const a = (i & 3) * PI / 2, e = R(), v = R();
    const r = rad + e * 0.32 * k, edge = i % 3 === 0;
    put(px + cos(a) * (edge ? rad + 0.32 * k : r), py + (-0.62 + v * 0.42 * (edge ? 1 : 1 - e * 0.5)) * k,
      pz + sin(a) * (edge ? rad + 0.32 * k : r), edge ? 0.8 : 0.5);
  }
  const whip = (n * 0.1) | 0;
  for (let i = 0; i < whip; i++) {
    const e = R();
    put(px + bend * e * e * k, py + (0.6 + e * 0.6) * k, pz, 0.7);
  }
  const tip = n - body - fins - whip;
  for (let i = 0; i < tip; i++) {
    put(px + (bend + (R() - 0.5) * 0.12) * k, py + (1.22 + (R() - 0.5) * 0.12) * k, pz + (R() - 0.5) * 0.12 * k, 1);
  }
}

function buoy(c, n, k) { capsule(c.p[0], c.p[1], c.p[2], n, k, 0); }

function mimic(c, n, k) {
  const t = c.t || 0, o = sat(c.open || 0), e0 = o * o * (3 - 2 * o);
  const px = c.p[0], py = c.p[1], pz = c.p[2];
  // The lure. Its only tell is a slightly crooked, twitching antenna.
  capsule(px, py, pz, (n * (0.3 - 0.1 * e0)) | 0, k, 0.09 + 0.04 * sin(t * 1.7));
  // Six jaws: folded they make a lumpy rock, splayed they make a flower of teeth.
  const jaws = 6, rest = n - K, per = (rest / jaws) | 0;
  for (let j = 0; j < jaws; j++) {
    const a = j * TAU / jaws + 0.3, ca = cos(a), sa = sin(a);
    for (let i = 0; i < per; i++) {
      const kind = i % 5;                                      // 0,1 teeth, 2 edge, 3,4 skin
      let v = R(), w = R() * 2 - 1, tooth = 0;
      if (kind < 2) { v = (((R() * 7) | 0) + 1) / 8; w = i & 1 ? 1 : -1; tooth = R(); }
      else if (kind === 2) w = i & 1 ? 1 : -1;
      // Closed: a squat dome under the buoy.
      const cr = sin(v * PI * 0.62) * 1.25 + 0.06 * sin(j * 3 + v * 13);
      const cy = -0.62 - (1 - cos(v * PI * 0.62)) * 0.55;
      // Open: from a deep throat out to raised, hooked tips.
      const lash = sin(t * 2 + j * 1.9) * 0.1 * v;
      const or = 0.55 + v * 2.05 - (v > 0.75 ? (v - 0.75) * (v - 0.75) * 9 : 0);   // hooked
      const oy = -1.45 + v * v * (2.3 + lash);
      const q = cr + (or - cr) * e0, h = cy + (oy - cy) * e0;
      const half = (0.52 * (1 - e0) * min(q, 1.2) + e0 * (0.03 + 0.55 * (1 - v) * min(v * 3, 1))) * w;
      // Teeth lie flat while closed and stand up and inward when open.
      const tr = q - tooth * 0.3 * e0, th = h + tooth * 0.65 * e0;
      put(px + (ca * tr - sa * half) * k, py + th * k, pz + (sa * tr + ca * half) * k,
        kind < 2 ? 0.3 + 0.7 * e0 : kind === 2 ? 0.45 + 0.2 * e0 : 0.25 + 0.12 * R());
    }
  }
}

const levGirth = (v) => (v < 0.04 ? 4.6 + v * 35 : v < 0.3 ? 6 : 6 * Math.pow(1 - (v - 0.3) / 0.72, 0.8) + 0.2);

function leviathan(c, n, k) {
  const t = c.t || 0, o = sat(c.open || 0);
  headFrame(c.p, c.dir);
  spineFrames(c, 95 * k);
  // The flower jaw: five outer petals and five inner ones between them.
  const petals = (n * 0.36) | 0;
  const ang = -0.34 + o * 1.45;                                // tips converge when shut
  for (let i = 0; i < petals; i++) {
    const inner = i % 4 === 3, j = (R() * 5) | 0;
    const a = j * TAU / 5 + (inner ? PI / 5 : 0);
    const L = (inner ? 6 : 12) * k, root = (inner ? 2.4 : 4.5) * k;
    const kind = (R() * 10) | 0;
    let v = R(), w = R() * 2 - 1, tooth = 0, b;
    if (kind < 4) { v = (((R() * (inner ? 6 : 10)) | 0) + 0.5) / (inner ? 6 : 10); w = R() < 0.5 ? -0.9 : 0.9; tooth = R(); b = 1 - 0.15 * tooth; }
    else if (kind < 7) { w = R() < 0.5 ? -1 : 1; b = 0.8; }
    else if (kind === 7) { w = 0; b = 0.65; }
    else b = 0.18 + 0.12 * R();
    const lean = (inner ? ang * 0.6 : ang) + sin(t * 1.3 + j) * 0.04;
    // The petal curves: its tip hooks back toward the centre line.
    const bend = lean - (0.15 + 0.35 * o) * v * v;
    const d = v * L, width = (inner ? 1.1 : 2.9) * k * w * (1 - v * 0.93) * (0.45 + min(v * 3, 0.55));
    let q = root + sin(bend) * d, f = cos(bend) * d;
    if (tooth) {
      const tl = tooth * (inner ? 1.1 : 2) * k * (0.7 + 0.3 * sin(v * 40));
      q -= cos(bend) * tl; f += sin(bend) * tl;
    }
    hp(1.0 * k + f, cos(a) * q - sin(a) * width, sin(a) * q + cos(a) * width, b);
  }
  // Gullet: rings of rasping teeth receding into the dark.
  for (let i = (n * 0.06) | 0; i > 0; i--) {
    const ring = (R() * 3) | 0, a = ((R() * 26) | 0) * TAU / 26 + ring * 0.12;
    const r = (3.4 - ring * 0.9 - R() * 0.7) * k;
    hp((0.9 - ring * 0.8) * k, cos(a) * r, sin(a) * r, 0.95 - ring * 0.18);
  }
  // Head collar and a crown of blind pits.
  for (let i = (n * 0.06) | 0; i > 0; i--) {
    const a = R() * TAU, pit = i % 3 === 0;
    if (pit) {
      const m = ((R() * 12) | 0) * TAU / 12, ra = R() * TAU;
      sp(0.035 + cos(ra) * 0.004, cos(m) * 5.9 * k + sin(ra) * 0.35 * k, sin(m) * 5.9 * k + cos(ra) * 0.35 * k, 1);
    } else sp(0.012, cos(a) * 5.1 * k, sin(a) * 5.1 * k, 0.75);
  }
  // Armour: bright overlapping plate edges, dim hide between.
  const plates = 24, armour = (n * 0.3) | 0;
  for (let i = 0; i < armour; i++) {
    const edge = i % 3 !== 0;
    let v = 0.05 + R() * 0.93;
    const a = R() * TAU;
    let b = 0.18 + 0.12 * R(), lift = 1;
    if (edge) {
      // Each plate's trailing edge is a serrated, flared lip.
      const tri = abs(((a * 9) / TAU) % 1 - 0.5);
      v = (((v * plates) | 0) + 0.5 + tri * 0.7) / plates;
      b = 0.68; lift = 1.08;
    }
    const r = levGirth(v) * k * lift;
    sp(v, cos(a) * r, sin(a) * r, b);
  }
  // Dorsal crest of hooked spines.
  for (let i = (n * 0.08) | 0; i > 0; i--) {
    const m = (R() * 20) | 0, e = R();
    const v = 0.08 + m * 0.042;
    const L = (4.2 - m * 0.13) * k;
    sp(v + e * e * 0.025, levGirth(v) * k + e * L, (R() - 0.5) * (1 - e) * 0.8 * k, 0.45 + 0.5 * e);
  }
  // Two rows of rowing fins down each flank, beating in a travelling wave.
  const rest = n - K;
  for (let i = 0; i < rest; i++) {
    const side = i & 1 ? 1 : -1, row = (i >> 1) & 1, m = (R() * 9) | 0;
    const v = 0.14 + m * 0.085 + row * 0.03;
    const ray = R() < 0.65 ? ((R() * 4) | 0) / 3 : R();
    const e = R();
    const beat = sin(t * 1.8 - m * 0.8 + row) * 0.3;
    const down = (row ? 0.95 : 0.2) + beat;
    const L = (6.5 - m * 0.45) * (row ? 0.75 : 1) * k, g = levGirth(v) * k;
    const out = g * 0.95 + e * L;
    sp(v + e * (ray * 0.06), -sin(down) * out, side * cos(down) * out, 0.25 + 0.5 * e);
  }
}

const KINDS = { hunter, pinger, jelly, mimic, leviathan, buoy };

export function sampleBody(kind, c, n, rand, out) {
  const fn = KINDS[kind];
  if (!fn) throw new Error('unknown creature kind: ' + kind);
  O = out; K = 0; R = rand; LIMIT = min(n | 0, out.length >> 2);
  if (LIMIT > 0) fn(c, LIMIT, c.scale || 1);
  return K;
}
