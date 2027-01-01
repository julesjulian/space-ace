// fx.fission: ships split in two when they collide, when they collect a circle, and now and then by themselves. This works out what becomes of them. game.js keeps the ships.
//
// A ship's id says where it comes from: a player starts with ship 1, which splits into 2 and 3, and ship n into 2n and 2n + 1.
// So both phones in an online race give the pieces the same names. Each piece has half the mass of the ship it was.
const SIZE = 30, // ships collide when their centres are this close
  KICK = 0.7, // how fast the pieces fly apart, to each side
  REST = 30,
  LEAST = 0.6; // ships that barely touch bounce off each other at this speed
export const MOST = 8; // with this many ships, a player's ships only bounce
const DECAY = 1 / 360; // the chance that a ship splits by itself, per frame: after 6 seconds on average
export const decays = () => Math.random() < DECAY;
// A ship's id can't double forever. No race lasts long enough to get here.
export const splits = (id, ships) => ships < MOST && id < 2 ** 28;
export const mass = (id) => 2 ** -(31 - Math.clz32(id));

// Two ships bounce off each other like balls. Returns their new velocities, and the way from the first to the second as an angle.
export function bounce(a, b) {
  const n = Math.atan2(b.y - a.y, b.x - a.x),
    nx = Math.cos(n),
    ny = Math.sin(n),
    ma = mass(a.id),
    mb = mass(b.id),
    closing = Math.max(LEAST, (a.vx - b.vx) * nx + (a.vy - b.vy) * ny),
    push = (2 * closing * ma * mb) / (ma + mb);
  return { n, va: [a.vx - (push / ma) * nx, a.vy - (push / ma) * ny], vb: [b.vx + (push / mb) * nx, b.vy + (push / mb) * ny] };
}

// The two pieces of a ship that had velocity v. They fly apart at right angles to n (the direction of the blow), equally fast, so the momentum stays the same. They point the same way as before: with the same controls, a ship that points
// elsewhere could never hover together with the others.
export function pieces(ship, [vx, vy], n) {
  return [-1, 1].map((side, i) => ({
    ...ship,
    id: 2 * ship.id + i,
    vx: vx - side * KICK * Math.sin(n),
    vy: vy + side * KICK * Math.cos(n),
    land: 0,
  }));
}

// Finds new collisions. Pieces start in the same spot, so a pair has to come apart before it can collide again. It also gets half
// a second for that: online, where the opponent's ships seem to be can jump a little when they split.
export function createContacts() {
  let touching = new Set(),
    now = 0;
  const joined = new Map(); // when pairs of pieces were made, in frames
  const key = (a, b) => [a.team + "." + a.id, b.team + "." + b.id].sort().join();
  const pairs = (ships) => ships.flatMap((a, i) => ships.slice(i + 1).map((b) => [a, b]));
  return {
    find(ships) {
      const near = pairs(ships).filter(([a, b]) => Math.hypot(a.x - b.x, a.y - b.y) < SIZE),
        before = touching;
      now++;
      touching = new Set(near.map(([a, b]) => key(a, b)));
      return near.filter(([a, b]) => !before.has(key(a, b)) && !(now - joined.get(key(a, b)) < REST));
    },
    // These pieces were just made. They don't collide with each other yet, or with any other ship that's already this close.
    join(made, ships) {
      for (const [a, b] of pairs([...new Set([...made, ...ships])])) {
        const isNew = [a, b].filter((s) => made.includes(s)).length;
        if (!isNew || (isNew < 2 && Math.hypot(a.x - b.x, a.y - b.y) > SIZE)) continue;
        touching.add(key(a, b));
        joined.set(key(a, b), now);
      }
    },
  };
}

// Is the ship at (x,y) at a control rod? They're [x, y, width, height] in mask pixels.
export const atRod = (rods, { x, y }, reach = 30) =>
  rods.some(([rx, ry, w, h]) => Math.hypot(Math.max(rx * 2 - x, 0, x - (rx + w) * 2), Math.max(ry * 2 - y, 0, y - (ry + h) * 2)) < reach);
