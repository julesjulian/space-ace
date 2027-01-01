// fx.fission: a ship splits when it touches another one, when it collects a circle, and now and then by itself. What splits off a
// player's ship is a grey one. Grey ships belong to nobody, fly about more or less at random, and split in turn. Nobody is
// knocked off course: ships fly through each other. A circle that a grey ship collects counts for nobody, and turns up
// somewhere else.
//
// Online, one phone (the keeper) flies all the grey ships, and the other one only shows them. There can be a lot of them, so each
// message has just a few. The next one goes on with the others.
import { WD } from "./physics.js";

const SIZE = 30, // ships touch when their centres are this close
  YOUNG = 60, // in its first second, a new ship can touch others without splitting. It starts in the middle of one
  KICK = 0.8, // how fast the two parts fly off, to each side
  DECAY = 1 / 600, // the chance that a ship splits by itself, per frame: after 10 seconds on average
  MOST = 256, // there are never more grey ships than this
  HUNTERS = 8, // about how many of them go for a circle at a time. With more, players would hardly get one
  THINK = 4, // they only look around and steer once in this many frames
  BATCH = 30; // how many go into a message
const COLOUR = "#a4a8b4";
const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Is the ship at a control rod? They're [x, y, width, height] in mask pixels. Rods absorb ships.
export const atRod = (rods, { x, y }, reach = 30) =>
  rods.some(([rx, ry, w, h]) => Math.hypot(Math.max(rx * 2 - x, 0, x - (rx + w) * 2), Math.max(ry * 2 - y, 0, y - (ry + h) * 2)) < reach);

// A random place for a circle: with room around it, and away from the other circles and the players.
export function findSpot({ solid }, circ, players) {
  const ring = (x, y, r) => [...Array(12)].some((_, i) => solid(x + r * Math.cos(i * 0.5236), y + r * Math.sin(i * 0.5236)));
  for (let apart = 400; ; apart *= 0.98) {
    const p = { x: Math.round(Math.random() * WD), y: Math.round(Math.random() * WD) };
    if (solid(p.x, p.y) || ring(p.x, p.y, 35) || ring(p.x, p.y, 70)) continue;
    if (circ.every((c) => c.t || near(c, p) > apart) && players.every((s) => near(s, p) > apart)) return p;
  }
}

// onLost(ship) is called when a grey ship hits a wall, onSplit(ship) when any ship splits.
export function createFission({ physics, onLost, onSplit }) {
  const greys = [];
  let count = 2, // the players' ships are 1 and 2
    touching = new Set(), // pairs of ships, so that each pair splits only when it meets
    frame = 0,
    turn = 0, // where the next message goes on
    lost = []; // the ids of those that crashed since the last message
  // One part flies off at right angles to n. A grey ship goes the other way just as fast, and a player's ship flies on.
  function split(s, n = Math.random() * 2 * Math.PI) {
    if (greys.length >= MOST) return;
    const u = -Math.sin(n) * KICK,
      v = Math.cos(n) * KICK,
      k = s.grey ? 1 : 2; // as fast relative to the ship it comes from
    greys.push({ x: s.x, y: s.y, vx: s.vx + u * k, vy: s.vy + v * k, a: s.a, n: 0, col: COLOUR, grey: 1, id: ++count, born: frame, land: 0, dead: 0, fix: 0 });
    if (s.grey) {
      s.vx -= u;
      s.vy -= v;
    }
    onSplit(s);
  }
  function remove(s) {
    greys.splice(greys.indexOf(s), 1);
    onLost(s);
  }
  // It keeps to some speed and direction for a while, then picks another, and turns away from walls if it sees them in time.
  // Some go for a circle nearby, or they would hardly ever hit one.
  function pilot(s, circ) {
    if (!(s.wait > 0)) {
      const a = Math.random() * 2 * Math.PI,
        v = 1 + Math.random() * 2;
      s.goal = circ.find((c) => !c.t && near(c, s) < 700 && Math.random() * greys.length < HUNTERS * 0.6);
      s.wait = 60 + Math.random() * 120;
      s.to = [Math.cos(a) * v, Math.sin(a) * v];
    }
    if (s.goal && !s.goal.t) {
      const d = near(s.goal, s) || 1;
      s.to = [s.goal.x - s.x, s.goal.y - s.y].map((c) => (c / d) * Math.min(2.2, 0.6 + d * 0.01));
    }
    for (let i = 0; i < 8; i++) {
      const u = Math.cos(i * 0.7854),
        v = Math.sin(i * 0.7854);
      if (physics.solid(s.x + s.vx * 30 + u * 45, s.y + s.vy * 30 + v * 45)) s.to = [s.to[0] - u * 0.15, s.to[1] - v * 0.15];
    }
    const fast = Math.hypot(...s.to) / 3;
    if (fast > 1) s.to = s.to.map((c) => c / fast);
    const [gx, gy] = physics.gravAt(s.x, s.y),
      x = (s.to[0] - s.vx) * 0.05 - gx,
      y = (s.to[1] - s.vy) * 0.05 - gy,
      off = Math.atan2(y, x) - s.a,
      e = Math.atan2(Math.sin(off), Math.cos(off));
    return [e < -0.2 ? 1 : 0, e > 0.2 ? 1 : 0, Math.abs(e) < 0.5 && Math.hypot(x, y) > 0.05 ? 1 : 0];
  }
  return {
    greys,
    split,
    fly(circ) {
      frame++;
      for (const s of [...greys]) {
        // They take turns, so that it's about the same work in every frame.
        if (!s.keys || (frame + s.id) % THINK == 0) s.keys = pilot(s, circ);
        s.wait--;
        const [l, r, t] = s.keys;
        s.th = t;
        if (physics.step(s, l, r, t) !== "crash") continue;
        lost.push(s.id);
        remove(s);
      }
    },
    decays: () => Math.random() < DECAY,
    // Every two ships that have just met.
    meetings(ships) {
      const before = touching,
        found = [],
        old = (s) => !(frame - s.born < YOUNG), // the players' ships weren't born
        row = [...ships].sort((a, b) => a.x - b.x); // from left to right, so each one only has to look at its neighbours
      touching = new Set();
      row.forEach((a, i) => {
        for (let k = i + 1; k < row.length && row[k].x - a.x < SIZE; k++) {
          const b = row[k];
          if (near(a, b) >= SIZE) continue;
          const pair = Math.min(a.id, b.id) * 2 ** 24 + Math.max(a.id, b.id);
          touching.add(pair);
          if (!before.has(pair) && old(a) && old(b)) found.push([a, b]);
        }
      });
      return found;
    },
    // For the keeper to send: some of the ships, as [id, x, y, vx, vy, a, thrust] with tenths for the last numbers, and the ids
    // of those that are gone.
    report() {
      const some = [];
      for (let i = 0; i < Math.min(BATCH, greys.length); i++) some.push(greys[(turn = (turn + 1) % greys.length)]);
      const gone = lost.splice(0, BATCH);
      return [some.map((s) => [s.id, s.x, s.y, s.vx * 10, s.vy * 10, Math.atan2(Math.sin(s.a), Math.cos(s.a)) * 10, s.th].map(Math.round)), gone];
    },
    // And for the other phone to show.
    show([some, gone]) {
      for (const [id, x, y, vx, vy, a, th] of some) {
        let s = greys.find((s) => s.id === id);
        if (!s) greys.push((s = { x, y, id, col: COLOUR, grey: 1, dead: 0 }));
        Object.assign(s, { tx: x, ty: y, vx: vx / 10, vy: vy / 10, a: a / 10, th });
      }
      for (const id of gone) {
        const s = greys.find((s) => s.id === id);
        if (s) remove(s);
      }
    },
  };
}
