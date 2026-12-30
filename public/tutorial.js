// The tutorial: a small cave of its own with three circles, a landing and a race against a slow bot, and one line on how to
// do each.
// The cave is in the same format as the files in maps/, but it isn't in their list: nobody races here, so it has no
// high scores, and online rooms never pick it.
export const CAVE = [190, 1, [800, 1100], (P, C, K, S, Z, R, Q) => {
  // A roomy hall with a level floor by both pads, and a low mound between them that's easy to clear.
  Q(1, 660, 1200, 640, 1060, 670, 900, 760, 800, 880, 830, 980, 780, 1100, 820, 1230, 790, 1310, 880, 1340, 1040, 1310, 1200,
    1060, 1200, 1010, 1170, 960, 1175, 910, 1200);
}, { seed: 1, pads: 1, padw: 50, stops: [[1180, 1100]], circ: [[800, 1108], [915, 1040], [1050, 1070]] }];

// The game draws a key in square brackets as a keycap.
const THRUST = {
    keys: "Hold [↑] or [Space] to thrust. Let go to fall.",
    multi: "Hold the left half of the screen. Let go to fall.",
    slider: "Hold THRUST. Let go to fall.",
    stick: "Touch above the ring to thrust. Let go to fall.",
  },
  TURN = {
    keys: "Turn with [←] and [→], then thrust.",
    multi: "Turn with the right half, then thrust.",
    slider: "Turn with the arrows, then thrust.",
    stick: "Touch outside the ring, up and to the right.",
  };
// What to do now: a title and how to do it, with the controls you have (keys, multi, slider or stick).
export const STEPS = [
  (c) => ["Catch the circle above", THRUST[c]],
  (c) => ["Fly to the next one", TURN[c]],
  () => ["Catch one more", "You keep drifting. To brake, thrust the other way."],
  () => ["Land on the pad to the right", "Come down slowly, with your nose up."],
  () => ["Nice landing!", "After a crash, you start from the pad you last landed on."],
  () => ["Now race a slow bot", "First to 3 circles wins. The bot is purple."],
];
export const LAND = 3,
  LANDED = 4,
  RACE = 5;
// The circles of the race at the end, on the map's grid.
export const RACE_CIRCLES = [[985, 1080], [880, 930], [1100, 910], [1240, 960], [720, 1000]];

// The three ways to steer on a touch screen, each in two short lines.
export const STEERING = {
  multi: ["Left half of the screen: thrust.", "Right half: turn left and right."],
  stick: ["Drag from the ring to point the ship.", "Go past the ring to thrust as well."],
  slider: ["Buttons below the game. Slide onto a", "striped band to turn and thrust at once."],
};

const FAST = ["Too fast. Brake with short bursts of thrust.", "Too fast again. Touch down like a feather.", "The pad is fine. Your ship was too fast."],
  TILTED = ["Tilted. Point your nose straight up to land.", "Nearly. Straighten up before you touch down."],
  ROCK = [
    "Rock is hard. Only the yellow pads are safe.",
    "The knack of flying: aim for the ground, and miss.", // after Douglas Adams
    "Short bursts of thrust are easier to control.",
    "The rock won that one.",
    "Start braking well before the wall.",
    "Everybody crashes. You have endless ships.",
    "Losing control? Nose up first, then thrust.",
    "The cave didn't move. Just saying.",
  ];
// What to say after a crash. If you were trying to land, it says what went wrong. count holds how often each kind has
// happened, so that the same line doesn't come up twice in a row.
export function crashNote({ onPad, speed }, count) {
  const kind = !onPad ? "rock" : speed >= 1.5 ? "fast" : "tilted",
    lines = { rock: ROCK, fast: FAST, tilted: TILTED }[kind],
    n = count[kind] || 0;
  count[kind] = n + 1;
  return lines[n % lines.length];
}

// The bot in that race is slow, and easily distracted: before each circle it wanders about the cave for a while.
// Its pilot is the usual one, and circ the circles in play.
export function slowBot(bot, circ) {
  let rest = 420,
    n = 0,
    to = null;
  // Somewhere in the open middle of the cave, in world coordinates, without catching a circle by accident on the way.
  const wander = (b) => {
    for (let i = 0; i < 40; i++) {
      const x = 1460 + Math.random() * 1040,
        y = 1780 + Math.random() * 420,
        dx = x - b.x,
        dy = y - b.y,
        L = Math.hypot(dx, dy),
        clear = circ.every((c) => {
          const k = Math.max(0, Math.min(1, ((c.x - b.x) * dx + (c.y - b.y) * dy) / (L * L)));
          return c.t || Math.hypot(b.x + dx * k - c.x, b.y + dy * k - c.y) > 80;
        });
      if (L > 250 && clear) return { x, y };
    }
    return to;
  };
  return (b) => {
    if (b.n !== n) {
      n = b.n;
      rest = 600;
      to = null;
    }
    if (rest <= 0) {
      b.care = 3; // as careful as after three crashes, which is as slow as it gets
      return bot(b);
    }
    rest--;
    if (b.dead) return [0, 0, 0];
    if (b.land) to = { x: b.x, y: b.y - 220 }; // straight up first
    else if (!to || Math.hypot(to.x - b.x, to.y - b.y) < 60) to = wander(b) || { x: b.x, y: b.y };
    const dx = to.x - b.x,
      dy = to.y - b.y,
      L = Math.hypot(dx, dy) || 1,
      ax = ((dx / L) * 1.1 - b.vx) * 0.09,
      ay = ((dy / L) * 1.1 - b.vy) * 0.09 - 0.03, // and holding its own weight
      e = Math.atan2(ay, ax) - b.a,
      d = Math.atan2(Math.sin(e), Math.cos(e));
    return [d < -0.08 ? 1 : 0, d > 0.08 ? 1 : 0, Math.hypot(ax, ay) > 0.06 && Math.abs(d) < 0.6 ? 1 : 0];
  };
}
