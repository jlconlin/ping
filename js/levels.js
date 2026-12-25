// Six authored dives and an endless generator.
import { rng, dist } from './math.js';
import { makeProp } from './models.js';

const R = (x, y, z, r, sy) => ({ p: [x, y, z], r, sy });
// Items resting on a room floor are written as [room, dx, dz, lift]; see place().
export const DIVES = [
  {
    name: 'First light', depth: 210, seed: 11, blurb: 'Three recorders, one flooded cave, and a very good set of ears.',
    rooms: [R(0, 0, 0, 20), R(52, -8, -34, 22), R(96, -22, 14, 24), R(40, -30, 62, 24), R(-34, -20, 40, 19)],
    tunnels: [[0, 1, 8], [1, 2, 8], [2, 3, 8], [3, 4, 7.5], [4, 0, 7.5]],
    beacons: [[1, 6, -6], [2, 8, 6], [3, -8, 8]], creatures: [],
    props: [['crates', 1, -8, 4], ['arch', 2, -9, -5, .7], ['pipe', 3, 6, -6], ['pillar', 4, 4, 3]],
    logs: [
      ['Recorder 1. Dr. Ines Hale', 'Day one at Anselm Station. There is a tone down here, below anything a whale makes. Forty seconds long. It repeats. The crew want to call it Betty.'],
      ['Recorder 2. Dr. Ines Hale', 'We slowed the tone down and it has structure. Pauses, then a rise. Tomas says it sounds like someone clearing their throat before they speak.'],
      ['Recorder 3. Dr. Ines Hale', 'I sent one ping back. Just one. It was only polite.'],
    ],
  },
  {
    name: 'The Meridian', depth: 480, seed: 23, blurb: 'The supply ship went down without a distress call. Something here is listening.',
    rooms: [R(0, 0, 0, 19), R(10, -18, -58, 30), R(74, -26, -78, 25), R(88, -34, -12, 25), R(38, -42, 34, 23), R(-46, -28, -18, 22)],
    tunnels: [[0, 1, 9], [1, 2, 9], [2, 3, 9], [3, 4, 8], [4, 0, 8], [1, 5, 8], [5, 0, 7.5]],
    beacons: [[1, 9, -12], [2, 6, -5], [4, 5, 6], [5, -6, 2]],
    creatures: [{ kind: 'hunter', at: [3, 0, 0, 16], rooms: [1, 2, 3, 4] }],
    props: [['wreck_bow', 1, -6, 2], ['wreck_stern', 3, -2, 3], ['crates', 2, -8, 6], ['pipe', 4, -7, -4]],
    logs: [
      ['Recorder 4. Bosun Adeyemi, the Meridian', 'Engine room says we are being tapped. That is the word he used. Tapped. Three knocks on the hull, then a wait, like whoever it is wants an answer.'],
      ['Recorder 5. Bosun Adeyemi', 'It has no eyes. I had my lamp full in its face and it never turned. Then Pell dropped a wrench.'],
      ['Recorder 6. Bosun Adeyemi', 'Engines off. Everyone in socks. If you find this, go slow, and throw something loud the other way.'],
      ['Recorder 7. Dr. Ines Hale', 'We lost the Meridian today. The tone came forty seconds later. I do not think it is angry. I think it heard the ship go quiet and wondered why.'],
    ],
  },
  {
    name: 'The garden', depth: 890, seed: 37, blurb: 'Soft lights, slow bells. Not everything that calls you is a recorder.',
    rooms: [R(0, 0, 0, 20), R(-50, -12, -38, 27), R(-104, -24, 6, 26), R(-62, -38, 60, 28), R(6, -34, 66, 24), R(48, -20, 14, 22)],
    tunnels: [[0, 1, 9], [1, 2, 9], [2, 3, 9], [3, 4, 9], [4, 5, 8], [5, 0, 8], [1, 3, 7.5]],
    beacons: [[1, -9, -7], [2, -8, 5], [3, 9, 9], [5, 6, -4]],
    creatures: [{ kind: 'hunter', at: [3, 0, 0, 18], rooms: [2, 3, 4] }, { kind: 'mimic', at: [4, 4, 5, 1.4] }, { kind: 'mimic', at: [1, 13, 6, 1.4] },
      ...[[1, 2, 4, 14], [1, -12, 7, 19], [2, 6, -7, 13], [2, -4, 10, 18], [3, -11, -4, 15], [3, 2, -12, 20], [3, 14, 2, 13], [4, -9, -6, 16], [5, -6, 5, 13]].map((at) => ({ kind: 'jelly', at }))],
    props: [['ribcage', 3, -3, 0], ['skull', 2, 6, 4, .8], ['eggs', 4, -8, 6], ['pillar', 1, 10, -9], ['vent', 5, -7, -5]],
    logs: [
      ['Recorder 8. Tomas Reyes, acoustics', 'The jellies ring when you ping them, and scream when you touch them. I have done both. I recommend neither, but the ringing is lovely.'],
      ['Recorder 9. Tomas Reyes', 'I followed a recorder call for an hour today. Ours rise: low, then high. This one fell. High, then low. I stopped. There was no recorder. There were a great many teeth.'],
      ['Recorder 10. Tomas Reyes', 'They are learning our sounds. First the taps, then the calls. I asked Ines what happens when it learns a whole sentence.'],
      ['Recorder 11. Dr. Ines Hale', 'I have been answering every night. I should have told the others.'],
    ],
  },
  {
    name: 'It answers', depth: 1640, seed: 41, blurb: 'You are not the only one with sonar. Keep a rock between you and the red light.',
    rooms: [R(0, 0, 0, 20), R(46, -16, -46, 29), R(110, -22, -50, 27), R(126, -40, 18, 29), R(62, -52, 52, 29), R(-6, -38, 58, 24), R(56, -34, 0, 22)],
    tunnels: [[0, 1, 9], [1, 2, 9], [2, 3, 9], [3, 4, 9], [4, 5, 9], [5, 0, 8], [6, 1, 8], [6, 4, 8], [6, 3, 8]],
    beacons: [[1, 9, -9], [2, 9, -4], [3, 10, 8], [4, -7, 10], [5, -7, 4]],
    creatures: [{ kind: 'pinger', at: [2, 0, 0, 18], rooms: [1, 2, 6] }, { kind: 'pinger', at: [4, 0, 0, 18], rooms: [3, 4, 5] }, { kind: 'mimic', at: [6, 6, 6, 1.4] }],
    props: [['station_ring', 3, -3, 0, .9], ['antenna', 1, -8, 6], ['pillar', 1, 5, 4, 1.2], ['pillar', 4, 4, -6, 1.2], ['pillar', 2, -6, 5, 1.2], ['pipe', 5, 6, -5], ['crates', 6, -6, -4], ['arch', 4, -12, -4, .8]],
    logs: [
      ['Recorder 12. Tomas Reyes', 'Last night something pinged the station. Our own sonar tone, note for note, from outside. Everyone laughed, and then nobody did.'],
      ['Recorder 13. Tomas Reyes', 'Theirs works like ours. It cannot see through rock. When the red comes, get behind something and hold still.'],
      ['Recorder 14. Dr. Ines Hale', 'The small ones are not hunting us. They are carrying sound down to it. Every ping we make, they swim down and repeat.'],
      ['Recorder 15. Dr. Ines Hale', 'I worked out the pauses. It leaves room for exactly one reply. It has been leaving room for a very long time.'],
      ['Recorder 16. Tomas Reyes', 'Ines took the diving bell and went down to talk to it. She left the light on.'],
    ],
  },
  {
    name: 'The throat', depth: 3900, seed: 59, blurb: 'It is very large, and it has been asleep. Please be quiet.',
    rooms: [R(0, 0, 0, 24), R(52, -30, -40, 38), R(134, -48, -30, 42), R(150, -66, 62, 42), R(60, -74, 84, 40), R(-10, -46, 48, 32)],
    tunnels: [[0, 1, 14], [1, 2, 15], [2, 3, 15], [3, 4, 15], [4, 5, 14], [5, 0, 13], [1, 4, 14]],
    beacons: [[1, 12, -10], [2, 13, -12], [3, 14, 10], [4, -10, 14]],
    creatures: [{ kind: 'leviathan', at: [3, 0, 0, 26], state: 'dormant', wakeAt: 1, rooms: [1, 2, 3, 4] }, { kind: 'hunter', at: [5, 0, 0, 16], rooms: [0, 4, 5] }],
    props: [['skull', 1, -12, 8, 1.3], ['statue', 2, -10, 10, 1.2], ['ribcage', 4, 8, -8, 1.2], ['statue', 5, 8, 6], ['eggs', 3, -14, -10, 1.4], ['pillar', 2, 14, 12, 1.6], ['pillar', 3, 6, 18, 1.6], ['arch', 1, 12, 12, 1.1]],
    logs: [
      ['Recorder 17. Dr. Ines Hale', 'The bell reached bottom at nine this morning. The walls here are smooth, and warm. I do not think they are walls.'],
      ['Recorder 18. Dr. Ines Hale', 'It moved. It took four minutes to finish moving. I turned everything off and it stopped to listen for me, and I felt terribly rude.'],
      ['Recorder 19. Dr. Ines Hale', 'It is not calling for food. Things that want food do not wait forty seconds.'],
      ['Recorder 20. Dr. Ines Hale', 'There is a place further down where it is quiet enough to be heard. I am going to say hello properly. Whoever finds these: you have been pinging all the way down. It knows your voice now.'],
    ],
  },
  {
    name: 'Forty seconds', depth: 6100, seed: 71, blurb: 'The bottom. It has been leaving room for a reply.',
    rooms: [R(0, 0, 0, 20), R(18, -44, -26, 20), R(-14, -92, -50, 24), R(20, -156, -96, 58, .8)],
    tunnels: [[0, 1, 9], [1, 2, 9], [2, 3, 12]],
    beacons: [], creatures: [], finale: 3,
    props: [['statue', 3, -26, 8, 1.5], ['statue', 3, 26, 8, 1.5], ['statue', 3, -20, -24, 1.5], ['statue', 3, 22, -22, 1.5], ['vent', 1, 6, 5]],
    logs: [],
  },
];

// Put an item in a room, on the floor plus `lift`. Slides towards the centre until there is space.
export function place(world, [room, dx, dz, lift = 1.6], clear = 1.5) {
  const c = world.rooms[room].p;
  for (let k = 1; k >= 0; k -= 0.1) {
    const x = c[0] + dx * k, z = c[2] + dz * k; let y = c[1];
    if (world.sample(x, y, z) < clear) continue;
    while (world.sample(x, y - 0.4, z) > 0.4 && y > world.lo[1]) y -= 0.4;
    y += lift; let tries = 0;
    while (world.sample(x, y, z) < clear && tries++ < 40) y += 0.4;
    if (world.sample(x, y, z) >= clear) return [x, y, z];
  }
  return c.slice();
}

export function furnish(world, def) {
  const rand = rng(def.seed + 99);
  world.props = [];
  const props = (def.props || []).map(([type, room, dx, dz, scale = 1]) => {
    const p = place(world, [room, dx, dz, 0], 0.3); return makeProp(type, p, rand() * 6.28, scale);
  });
  world.props = props;
  const start = world.rooms[0].p.slice(), next = world.rooms[world.tunnels[0][1]].p;
  const beacons = def.beacons.map((b) => place(world, b, 2.6));
  const creatures = def.creatures.map((c) => ({ ...c, p: place(world, c.at, c.kind === 'leviathan' ? 6 : c.kind === 'mimic' ? 1.2 : 2.4) }));
  // A mimic beside a real recorder would make that recorder impossible to take unharmed.
  for (const c of creatures) if (c.kind === 'mimic') {
    const near = (p) => Math.min(...beacons.map((b) => dist(b, p)), dist(start, p));
    for (let k = 0; k < 60 && near(c.p) < 14; k++) {
      const room = k < 24 ? c.at[0] : 1 + (k % (world.rooms.length - 1)), a = k * 2.4, r = 6 + (k % 4) * 4;
      const p = place(world, [room, Math.cos(a) * r, Math.sin(a) * r, 1.4], 1.2); if (near(p) > near(c.p)) c.p = p;
    }
  }
  return { ...def, start, exit: def.finale ? null : start, yaw: Math.atan2(next[0] - start[0], -(next[2] - start[2])), beacons, creatures };
}

export function endless(seed, depth) {
  const rand = rng(seed * 31 + depth * 1009), pick = (a) => a[Math.floor(rand() * a.length)], n = Math.min(5 + Math.floor(depth / 2), 9);
  const rooms = [R(0, 0, 0, 20)], tunnels = [];
  for (let guard = 0; rooms.length < n && guard < 600; guard++) {
    const from = rand() < 0.65 ? rooms.length - 1 : Math.floor(rand() * rooms.length), a = rooms[from], ang = rand() * 6.28, r = 21 + rand() * 9, l = a.r + r + 9 + rand() * 16;
    const q = R(a.p[0] + Math.cos(ang) * l, a.p[1] - 14 + rand() * 18, a.p[2] + Math.sin(ang) * l, r);
    if (Math.abs(q.p[0]) > 130 || Math.abs(q.p[2]) > 130 || q.p[1] < -90 || rooms.some((o) => dist(o.p, q.p) < o.r + r + 3)) continue;
    rooms.push(q); tunnels.push([from, rooms.length - 1, 7.5 + rand() * 2]);
  }
  const far = rooms.map((_, i) => i).filter((i) => i > 0);
  const loops = far.flatMap((i) => far.concat(0).filter((j) => j < i && !tunnels.some(([a, b]) => (a === i && b === j) || (a === j && b === i))).map((j) => [i, j])).sort((a, b) => dist(rooms[a[0]].p, rooms[a[1]].p) - dist(rooms[b[0]].p, rooms[b[1]].p));
  for (const [i, j] of loops.slice(0, 2)) tunnels.push([i, j, 7.5]);
  const bag = far.slice().sort(() => rand() - 0.5), off = () => (rand() - 0.5) * 18, beacons = bag.slice(0, Math.min(3 + (depth >> 1), 6)).map((i) => [i, off(), off()]);
  const deep = far.slice().sort((a, b) => dist(rooms[b].p, rooms[0].p) - dist(rooms[a].p, rooms[0].p)), creatures = [];
  const hunters = Math.min(1 + Math.floor(depth / 4), 3);
  for (let i = 0; i < hunters; i++) creatures.push({ kind: depth > 1 && rand() < 0.5 ? 'pinger' : 'hunter', at: [deep[i % deep.length], 0, 0, 15], rooms: far });
  for (let i = 0; i < Math.min(depth - 1, 3); i++) creatures.push({ kind: 'mimic', at: [pick(far), off(), off(), 1.4] });
  for (let i = 0; i < Math.min(depth * 2, 8); i++) creatures.push({ kind: 'jelly', at: [pick(far), off(), off(), 12 + rand() * 7] });
  const kinds = ['pillar', 'arch', 'crates', 'pipe', 'vent', 'eggs', 'antenna', 'statue', 'skull', 'ribcage'];
  return { name: `Abyss ${depth}`, depth: 300 + depth * 430, seed: seed + depth, rooms, tunnels, beacons, creatures, props: far.map((i) => [pick(kinds), i, off() * 0.6, off() * 0.6, 0.7 + rand() * 0.4]), logs: [], endless: true };
}
