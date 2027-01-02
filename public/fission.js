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
  REACH = 26, // a ship that has crashed this close to a control rod has hit it. Its nose is 24 from its centre
  BOUNCE = 2, // how fast the grey ships from a crash fly off
  DECAY = 1 / 600, // the chance that a ship splits by itself, per frame: after 10 seconds on average
  MOST = 1024, // there are never more grey ships than this. Then only players still make new ones, each in place of another
  HUNTERS = 8, // about how many of them go for a circle at a time. With more, players would hardly get one
  THINK = 4, // they only look around and steer once in this many frames
  BATCH = 90, // how many go into a message
  BLINK = 1 / 120; // the chance that it shows up on the minimap for a moment, per frame: every 2 seconds on average
export const GLOW = 9; // how many frames it stays there
const COLOUR = "#a4a8b4";
// Numbers for a message, as few characters as possible: each one stands for 6 bits.
const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_",
  VALUES = new Map([...DIGITS].map((c, i) => [c, i])),
  pack = (v, size) => {
    let s = "";
    for (v = Math.round(v); size--; v >>= 6) s = DIGITS[v & 63] + s;
    return s;
  },
  unpack = (s) => [...s].reduce((v, c) => v * 64 + VALUES.get(c), 0),
  cut = (s, size) => s.match(new RegExp(`.{${size}}`, "g")) || [],
  speed = (v) => Math.max(0, Math.min(63, v * 5 + 32)); // up to 6 either way, in steps of 0.2
const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Is there a wall at this distance from (x,y)?
const ring = ({ solid }, x, y, r) => [...Array(12)].some((_, i) => solid(x + r * Math.cos(i * 0.5236), y + r * Math.sin(i * 0.5236)));

// A random place for a circle: with room around it, and away from the other circles and the players.
export function findSpot(physics, circ, players) {
  for (let apart = 400; ; ) {
    const p = { x: Math.round(Math.random() * WD), y: Math.round(Math.random() * WD) };
    if (physics.solid(p.x, p.y) || ring(physics, p.x, p.y, 35) || ring(physics, p.x, p.y, 70)) continue;
    if (circ.every((c) => c.t || near(c, p) > apart) && players.every((s) => near(s, p) > apart)) return p;
    apart *= 0.98; // only for spots in the open, or a map with a lot of wall would put circles too close
  }
}

// onLost(ship) is called when a grey ship hits a wall, onSplit(ship) when any ship splits. seen(ship) says whether
// it's on somebody's screen.
export function createFission({ physics, onLost, onSplit, seen = () => false, rods = [] }) {
  const greys = [];
  let count = 2, // the players' ships are 1 and 2
    touching = new Set(), // pairs of ships, so that each pair splits only when it meets
    frame = 0,
    turn = 0, // where the next message goes on
    lost = []; // the ids of those that crashed since the last message
  function add(x, y, vx, vy, a) {
    if (greys.length >= MOST) {
      // Another one has to go: any that nobody sees, or else the one that's farthest away.
      const unseen = greys.filter((s) => !seen(s)),
        gone = unseen.length ? unseen[Math.floor(Math.random() * unseen.length)] : greys.reduce((a, b) => (Math.hypot(a.x - x, a.y - y) > Math.hypot(b.x - x, b.y - y) ? a : b));
      lost.push(gone.id);
      greys.splice(greys.indexOf(gone), 1);
    }
    greys.push({ x, y, vx, vy, a, n: 0, col: COLOUR, grey: 1, id: ++count, born: frame, th: 0, land: 0, dead: 0, fix: 0 });
  }
  // A player has crashed at (x,y), and two grey ships bounce off the wall there. They start where there's just enough room.
  // Control rods, as [x, y, width, height] in mask pixels, slow the reaction down: nothing comes out of a crash there.
  function burst({ x, y }) {
    if (rods.some(([rx, ry, w, h]) => Math.hypot(Math.max(rx * 2 - x, 0, x - (rx + w) * 2), Math.max(ry * 2 - y, 0, y - (ry + h) * 2)) < REACH)) return;
    for (let d = 4; d < 200; d += 4)
      for (let i = 0; i < 16; i++) {
        const a = i * 0.3927,
          X = x + d * Math.cos(a),
          Y = y + d * Math.sin(a);
        if (physics.solid(X, Y) || ring(physics, X, Y, 16) || ring(physics, X, Y, 32)) continue;
        for (const side of [-0.6, 0.6]) add(X, Y, Math.cos(a + side) * BOUNCE, Math.sin(a + side) * BOUNCE, a + side);
        return;
      }
  }
  // One part flies off at right angles to n. A grey ship goes the other way just as fast, and a player's ship flies on.
  function split(s, n = Math.random() * 2 * Math.PI) {
    if (greys.length >= MOST && s.grey) return;
    const u = -Math.sin(n) * KICK,
      v = Math.cos(n) * KICK,
      k = s.grey ? 1 : 2; // as fast relative to the ship it comes from
    add(s.x, s.y, s.vx + u * k, s.vy + v * k, s.a);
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
    burst,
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
          if (Math.abs(a.y - b.y) >= SIZE || near(a, b) >= SIZE) continue;
          const pair = Math.min(a.id, b.id) * 2 ** 24 + Math.max(a.id, b.id);
          touching.add(pair);
          if (!before.has(pair) && old(a) && old(b)) found.push([a, b]);
        }
      });
      return found;
    },
    // Each ship shows up on the minimap now and then, so that you see what's going on and still find the circles.
    blink() {
      for (const s of greys) {
        if (s.glow > 0) s.glow--;
        else if (Math.random() < BLINK) s.glow = GLOW;
      }
    },
    // For the keeper to send: some of the ships, 11 characters each, and the ids of those that are gone, 3 characters each.
    report() {
      let some = "";
      for (let i = 0; i < Math.min(BATCH, greys.length); i++) {
        const s = greys[(turn = (turn + 1) % greys.length)];
        some += pack(s.id, 3) + pack(s.x, 2) + pack(s.y, 2) + pack(speed(s.vx), 1) + pack(speed(s.vy), 1) + pack((s.a / (2 * Math.PI)) * 64, 1) + pack(s.th, 1);
      }
      return [some, lost.splice(0, 2 * BATCH).map((id) => pack(id, 3)).join("")];
    },
    // And for the other phone to show.
    show([some, gone]) {
      const known = new Map(greys.map((s) => [s.id, s]));
      for (const c of cut(some, 11)) {
        const id = unpack(c.slice(0, 3)),
          x = unpack(c.slice(3, 5)),
          y = unpack(c.slice(5, 7)),
          [vx, vy, a, th] = [...c.slice(7)].map(unpack);
        let s = known.get(id);
        if (!s) greys.push((s = { x, y, id, col: COLOUR, grey: 1, dead: 0 }));
        Object.assign(s, { tx: x, ty: y, vx: (vx - 32) / 5, vy: (vy - 32) / 5, a: (a / 64) * 2 * Math.PI, th });
      }
      for (const c of cut(gone, 3)) {
        const s = known.get(unpack(c));
        if (s) remove(s);
      }
    },
  };
}
