// fx.fission: a ship splits when it collides, when it collects a circle, and now and then by itself. What splits off a player's
// ship is a grey one. Grey ships belong to nobody, fly about more or less at random, and split in turn. A circle that one of
// them collects counts for nobody, and turns up somewhere else.
//
// Online, one phone (the keeper) flies all the grey ships, and the other one only shows them.
import { WD } from "./physics.js";

const SIZE = 30, // ships collide when their centres are this close
  KICK = 0.8, // how fast the two parts fly off, to each side
  LEAST = 0.6, // ships that barely touch bounce off each other at this speed
  REST = 60, // in the first second, parts that have just split don't collide
  DECAY = 1 / 600, // the chance that a ship splits by itself, per frame: after 10 seconds on average
  MOST = 12; // there are never more grey ships than this
const COLOUR = "#a4a8b4";
const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Two ships bounce off each other like balls of the same weight. Returns their new velocities, and the direction of the blow.
export function bounce(a, b) {
  const n = Math.atan2(b.y - a.y, b.x - a.x),
    nx = Math.cos(n),
    ny = Math.sin(n),
    push = Math.max(LEAST, (a.vx - b.vx) * nx + (a.vy - b.vy) * ny);
  return { n, va: [a.vx - push * nx, a.vy - push * ny], vb: [b.vx + push * nx, b.vy + push * ny] };
}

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
  let count = 0,
    now = 0,
    touching = new Set(); // pairs of ships that haven't come apart yet since they collided, or split
  const rests = new Map(), // until when such a pair can't collide, in frames
    key = (a, b) => [a.id, b.id].sort().join();
  function part(a, b) {
    touching.add(key(a, b));
    rests.set(key(a, b), now + REST);
  }
  // A new grey ship. It may start in the middle of others, and mustn't collide with those at once.
  function add(ship, others) {
    greys.push(ship);
    for (const o of [...greys, ...others]) if (o !== ship && near(o, ship) < 2 * SIZE) part(o, ship);
    return ship;
  }
  // One part flies off at right angles to n. A grey ship goes the other way just as fast, and a player's ship flies on.
  function split(s, others, n = Math.random() * 2 * Math.PI) {
    if (greys.length >= MOST) return;
    const u = -Math.sin(n) * KICK,
      v = Math.cos(n) * KICK,
      k = s.grey ? 1 : 2; // as fast relative to the ship it comes from
    add({ x: s.x, y: s.y, vx: s.vx + u * k, vy: s.vy + v * k, a: s.a, n: 0, col: COLOUR, grey: 1, id: ++count, land: 0, dead: 0, fix: 0 }, others);
    if (s.grey) {
      s.vx -= u;
      s.vy -= v;
    }
    onSplit(s);
  }
  // It keeps to some speed and direction for a while, then picks another, and turns away from walls if it sees them in time.
  // Often it goes for a circle nearby, or it would hardly ever hit one.
  function pilot(s, circ) {
    if (!(--s.wait > 0)) {
      const a = Math.random() * 2 * Math.PI,
        v = 1 + Math.random() * 2;
      s.goal = circ.find((c) => !c.t && near(c, s) < 700 && Math.random() < 0.6);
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
      turn = Math.atan2(y, x) - s.a,
      e = Math.atan2(Math.sin(turn), Math.cos(turn));
    return [e < -0.1 ? 1 : 0, e > 0.1 ? 1 : 0, Math.abs(e) < 0.5 && Math.hypot(x, y) > 0.05 ? 1 : 0];
  }
  return {
    greys,
    split,
    fly(circ) {
      for (const s of [...greys]) {
        const [l, r, t] = pilot(s, circ);
        s.th = t;
        if (physics.step(s, l, r, t) !== "crash") continue;
        greys.splice(greys.indexOf(s), 1);
        onLost(s);
      }
    },
    // The new collisions between these ships, as pairs.
    collisions(ships) {
      const before = touching,
        found = [];
      touching = new Set();
      now++;
      ships.forEach((a, i) => {
        for (const b of ships.slice(i + 1)) {
          if (near(a, b) >= SIZE) continue;
          const k = key(a, b);
          touching.add(k);
          if (before.has(k) || rests.get(k) > now) continue;
          found.push([a, b]);
          rests.set(k, now + REST); // online, a ship can seem to jump back for a moment
        }
      });
      return found;
    },
    decays: () => Math.random() < DECAY,
    // For the keeper to send, and for the other phone to show.
    list: () => greys.map((s) => [s.id, s.x | 0, s.y | 0, +s.vx.toFixed(1), +s.vy.toFixed(1), +s.a.toFixed(1), s.th]),
    show(list, others) {
      for (const [id, x, y, vx, vy, a, th] of list) {
        const s = greys.find((s) => s.id === id) || add({ x, y, id, col: COLOUR, grey: 1, dead: 0 }, others);
        Object.assign(s, { tx: x, ty: y, vx, vy, a, th });
      }
      for (const s of [...greys])
        if (!list.some(([id]) => id === s.id)) {
          greys.splice(greys.indexOf(s), 1);
          onLost(s);
        }
    },
  };
}
