// The bot for accelerator maps (fx.rings). The usual bot follows shortest paths and would fight the one-way cavities forever.
// This one flies with the push: a few times a second it tries out short manoeuvres on a copy of the ship and picks the best.
const WAYS = [0, 0.8, 1.57, 2.35, 3.14, -2.35, -1.57, -0.8, null]; // thrust directions relative to the ring; null = coast
const PERIOD = 12, // frames between decisions; the work is spread over them so no single frame gets slow
  FIRST = 30,
  THEN = 55; // frames simulated in each half of a manoeuvre
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)),
  TURN = 2 * Math.PI;

// cruise is the speed it aims for and wobble how far off it steers (radians). Together they set how hard it is to beat.
export function createRingPilot(physics, { c, list, cruise = 3, wobble = 1.6 }, circ) {
  const spots = circ.map((dot) => {
    // the ring whose centre line is nearest
    const at = list.map((ring) => physics.ringAt(dot.x, dot.y, ring)).sort((a, b) => Math.abs(a.off) - Math.abs(b.off))[0];
    return { dot, ring: at.ring, off: at.off, angle: at.angle };
  });
  const steer = (s, way) => {
    if (way == null) return [0, 0, 0];
    const e = wrap(way - s.a);
    return [e < -0.05 ? 1 : 0, e > 0.05 ? 1 : 0, Math.abs(e) < 0.35 ? 1 : 0];
  };
  // Fly a copy for some frames. Returns the frame it crashed in, or -1.
  function tryOut(s, way, frames, got) {
    for (let k = 0; k < frames; k++) {
      if (physics.step(s, ...steer(s, way)) === "crash") return k;
      for (const { dot } of spots)
        if (!dot.t && Math.abs(dot.x - s.x) < 24 && Math.hypot(dot.x - s.x, dot.y - s.y) < 24) got.add(dot);
    }
    return -1;
  }
  // Everything one decision needs: the ship as it will be when the decision takes effect, and what to aim for.
  function plan(b) {
    const s = { ...b, ghost: 1 }; // a ghost leaves no exhaust
    for (let k = 0; k < PERIOD && !s.dead; k++) physics.step(s, ...steer(s, b.way));
    const left = spots.filter((p) => !p.dot.t);
    if (s.dead || !left.length) return null;
    // Empty the last ring in the list first: that's where ships start.
    const ring = list.findLast((r) => left.some((p) => p.ring === r)),
      at = physics.ringAt(s.x, s.y, ring),
      ahead = (p) => (p.angle - at.angle + 0.005 + 2 * TURN) % TURN,
      mine = left.filter((p) => p.ring === ring),
      nearest = Math.min(...mine.map(ahead)),
      row = mine.filter((p) => ahead(p) < nearest + 0.02);
    return { s, ring, at, row, base: Math.atan2(at.ux, -at.uy), cost: Infinity, way: null };
  }
  function score(p, w, got) {
    const at = physics.ringAt(w.x, w.y, p.ring),
      radius = 2 * p.ring[2],
      room = 2 * p.ring[3] - 35,
      vr = w.vx * at.ux + w.vy * at.uy,
      v2 = w.vx * w.vx + w.vy * w.vy,
      gamma = 1 / Math.sqrt(1 - Math.min(0.9999, v2 / (c * c))),
      frames = FIRST + THEN,
      progress = wrap(at.angle - p.at.angle) * radius,
      swing = at.off + (Math.sign(vr) * vr * vr * gamma) / 0.16; // where its sideways drift can be stopped
    return (
      -Math.min(progress, cruise * frames) +
      Math.max(0, Math.sqrt(v2) - cruise) * 150 -
      600 * got.size +
      1.2 * Math.min(...p.row.map((r) => Math.abs(r.off - at.off - vr * 20))) +
      20 * Math.max(0, Math.abs(swing) - room) +
      (Math.abs(at.off) > 2 * p.ring[3] ? 3000 : 0)
    );
  }
  function consider(p, first) {
    const s = { ...p.s },
      got = new Set(),
      heading = (way, turned) => (way == null ? null : p.base + turned + way),
      offer = (cost) => {
        if (cost < p.cost) {
          p.cost = cost;
          p.way = heading(first, 0);
        }
      };
    const hit = tryOut(s, heading(first, 0), FIRST, got);
    if (hit >= 0) return offer(1e5 - hit * 100);
    const turned = (Math.hypot(s.vx, s.vy) * FIRST) / (2 * p.ring[2]);
    for (const second of WAYS) {
      const w = { ...s },
        got2 = new Set(got),
        hit2 = tryOut(w, heading(second, turned), THEN, got2);
      offer(hit2 >= 0 ? 5e4 - (FIRST + hit2) * 100 : score(p, w, got2));
    }
  }
  return function bot(b) {
    if (b.dead) {
      b.tick = 0;
      b.way = b.plan = null;
      return [0, 0, 0];
    }
    const k = (b.tick = b.tick || 0) % PERIOD;
    if (k === 0) {
      // Not a perfect shot: it aims a little off each time.
      if (b.plan) b.way = b.plan.way == null ? null : b.plan.way + (Math.random() - 0.5) * wobble;
      b.plan = plan(b);
    }
    if (b.plan && k < WAYS.length) consider(b.plan, WAYS[k]);
    b.tick++;
    return steer(b, b.way);
  };
}
