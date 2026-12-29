export const WW = 2016,
  HH = 2016,
  WD = WW * 2;
const G = 0.03,
  CAVITY = Math.cos((7 * Math.PI) / 180); // a cavity reaches 7 degrees to each side
// The ship as drawn (nose, wing tip, tail notch, wing tip), grown 7% so its line width counts too.
const HULL = [
    [22, 0],
    [-16, 13],
    [-8, 0],
    [-16, -13],
  ].map(([x, y]) => [-4.5 + (x + 4.5) * 1.07, y * 1.07]),
  OUT = [];
for (let i = 0; i < 4; i++) {
  const a = HULL[i],
    b = HULL[(i + 1) % 4],
    n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3);
  for (let k = 0; k < n; k++) OUT.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
}
export { HULL };

// Each race owns its terrain and gravity. Positions are in world pixels, twice the mask resolution.
export function createPhysics({ mask, pads, options, onThrust }) {
  const GD = options.inv ? -1 : 1,
    TORUS = !!options.torus,
    WRAP = !!options.wrap || TORUS;
  const [cx, cy, GM, horizon = 0] = options.radial || [0, 0, 0];
  const GCX = cx * 2,
    GCY = cy * 2,
    GR = horizon * 2;
  // fx.spin [x, y, w2]: the centrifugal pull inside a spinning wheel, away from (x,y) in mask pixels. It's w2 (the spin rate
  // squared) times the distance from there, so nothing at the hub and strongest at the rim.
  const SPIN = options.spin;
  // fx.rings: a particle accelerator. list holds [x, y, radius, half width, cavity angles] in mask pixels, first ring on top
  // where they overlap. Each ring pushes ships clockwise, and its cavities give an extra boost. That's more than a ship's own
  // thrust, so they're one-way. The boost fades out as the momentum nears full, the push at half of that; beyond, only thrust
  // helps. It's a vacuum: nothing slows a ship down but its own thrust. Speeds stay below c: forces change the momentum, so a
  // ship near c gets harder to steer.
  // Magnets keep the beam in. Bending ones hold a ship on the curve, but only up to a strength (bend): a ship that's too fast
  // for the curve drifts outwards. Focusing ones calm its sideways swing (damp) and push it back from the walls (focus is the
  // push at the wall; near the middle it's hardly felt).
  const RINGS = options.rings,
    C2 = RINGS ? RINGS.c * RINGS.c : 0,
    THRUST = options.thrust ?? 0.13,
    DRAG = RINGS ? 1 : 0.9995;
  // Which ring is (x,y) in, and where: angle clockwise from its leftmost point, distance outwards from its centre line.
  function ringAt(x, y, ring) {
    ring ??= RINGS.list.find(([rx, ry, r, w]) => Math.abs(Math.hypot(x / 2 - rx, y / 2 - ry) - r) < w) || RINGS.list[0];
    const dx = x - ring[0] * 2,
      dy = y - ring[1] * 2,
      r = Math.hypot(dx, dy) || 1;
    return { ring, ux: dx / r, uy: dy / r, off: r - ring[2] * 2, angle: Math.atan2(-dy, -dx) };
  }
  function ringPush(x, y, vx, vy) {
    const { ring, ux, uy, off, angle } = ringAt(x, y),
      { push, boost, full, bend, focus, damp } = RINGS,
      along = uy * -vx + ux * vy,
      gamma = Math.sqrt(1 + (vx * vx + vy * vy) / C2);
    const fade = (limit) => Math.max(0, Math.min(1, 2 - (2 * along) / limit)); // all of it up to half the limit
    let f = push * fade(full / 2);
    if (ring[4]?.some((deg) => Math.cos(angle - (deg * Math.PI) / 180) > CAVITY))
      f += boost * fade(full);
    const side = off / (ring[3] * 2),
      out = -Math.min(bend, (along * along) / gamma / (off + ring[2] * 2)) - focus * side * (0.25 + 0.75 * side * side) - damp * (vx * ux + vy * uy);
    return [f * -uy + out * ux, f * ux + out * uy];
  }
  // On a rings map, vx and vy are the momentum (the same as the velocity at low speed).
  function gravAt(x, y, vx = 0, vy = 0) {
    if (RINGS) return ringPush(x, y, vx, vy);
    if (SPIN) return [(x - SPIN[0] * 2) * SPIN[2], (y - SPIN[1] * 2) * SPIN[2]];
    if (!GM) return [0, GD * G];
    let dx = GCX - x,
      dy = GCY - y;
    if (TORUS) {
      dx -= Math.round(dx / WD) * WD;
      dy -= Math.round(dy / WD) * WD;
    }
    const r2 = dx * dx + dy * dy || 1,
      r = Math.sqrt(r2),
      a = GM / r2;
    return [(a * dx) / r, (a * dy) / r];
  }
  function ghostHorizon(ox, oy, nx, ny) {
    if (!GR) return false;
    let dx = nx - ox,
      dy = ny - oy,
      cx = GCX,
      cy = GCY;
    if (TORUS) {
      dx -= Math.round(dx / WD) * WD;
      dy -= Math.round(dy / WD) * WD;
      cx = ox + ((((GCX - ox + WD / 2) % WD) + WD) % WD) - WD / 2;
      cy = oy + ((((GCY - oy + WD / 2) % WD) + WD) % WD) - WD / 2;
    }
    const L2 = dx * dx + dy * dy || 1,
      t = Math.max(0, Math.min(1, ((cx - ox) * dx + (cy - oy) * dy) / L2)),
      px = ox + dx * t,
      py = oy + dy * t;
    return (px - cx) ** 2 + (py - cy) ** 2 < GR * GR;
  }
  // fx.forms.doors: the crossings between open tiles and wall tiles. A ship has a side, 0 for open tiles and 1 for wall tiles,
  // and the edges of a crossing towards the other one are shut. In a crossing, the side is where the ship's nose points, so
  // turning round there opens one way and shuts the other.
  const FORMS = options.forms,
    doors = (FORMS?.doors || []).map(({ p, edges }) => {
      const w = p.map((n) => n * 2),
        lines = edges.map((list) => list.map((l) => l.map((n) => n * 2)));
      return { p: w, lines };
    }),
    shut = [1, 0].map((other) => doors.flatMap((d) => d.lines[other]));
  const within = (p, x, y) => {
    let odd = false;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
      if (p[i + 1] > y !== p[j + 1] > y && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) odd = !odd;
    return odd;
  };
  const doorAt = (x, y) => doors.find((d) => within(d.p, x, y));
  // The side of the edge that a ship at (x,y) in this crossing points at.
  function sideAhead(d, x, y, a) {
    const c = Math.cos(a),
      s = Math.sin(a);
    return d.lines.findIndex((list) =>
      list.some(([x0, y0, x1, y1]) => {
        const across = (px, py) => c * (py - y) - s * (px - x),
          p = across(x0, y0),
          q = across(x1, y1);
        if (p > 0 === q > 0) return false;
        const t = p / (p - q);
        return c * (x0 + (x1 - x0) * t - x) + s * (y0 + (y1 - y0) * t - y) > 0;
      }),
    );
  }
  const sideAt = (x, y) => (FORMS?.tiles[1].some((p) => within(p, x / 2, y / 2)) ? 1 : 0);
  function changeSide(s) {
    const d = doorAt(s.x, s.y),
      ahead = d ? sideAhead(d, s.x, s.y, s.a) : sideAt(s.x, s.y),
      side = ahead < 0 ? s.side : ahead; // it can point at the end of the map
    if (side !== s.side) s.passing = true;
    s.side = side;
    // A door never shuts on a ship: it's solid only once the ship has cleared it. Until then, the ship can still go through.
    if (s.passing && !outline(s.x, s.y, s.a, (x, y) => atDoor(x, y, side))) s.passing = false;
  }
  // As thick as the other walls, or thicker for the bot (fx.doorWidth).
  const DOOR = (options.doorWidth ?? 4) ** 2;
  const atDoor = (x, y, side) =>
    shut[side].some(([x0, y0, x1, y1]) => {
      const dx = x1 - x0,
        dy = y1 - y0,
        t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy)));
      return (x0 + dx * t - x) ** 2 + (y0 + dy * t - y) ** 2 < DOOR;
    });
  // On a wraparound map (fx.wrap) the east and west edges meet, and past the top edge (the North Pole) you're on the far side, half the world away.
  // On a torus map (fx.torus), both axes wrap without any pole shift.
  // Without a side, all doors are open.
  function solid(x, y, side) {
    if (side >= 0 && atDoor(x, y, side)) return true;
    if (TORUS) {
      x = ((x % WD) + WD) % WD;
      y = ((y % WD) + WD) % WD;
    } else if (WRAP) {
      if (y < 0) {
        y = -y;
        x += WD / 2;
      }
      x = ((x % WD) + WD) % WD;
    }
    const px = x >> 1,
      py = y >> 1;
    return x < 0 || y < 0 || px >= WW || py >= HH || mask[py * WW + px];
  }
  // Does the ship at (x,y), pointing at angle a, touch rock anywhere along its outline?
  const hit = (x, y, a, side) => outline(x, y, a, (px, py) => solid(px, py, side));
  const outline = (x, y, a, touches) => {
    const c = Math.cos(a),
      s = Math.sin(a);
    return OUT.some((p) => touches(x + p[0] * c - p[1] * s, y + p[0] * s + p[1] * c));
  };
  // How far the ship reaches below its centre at angle a (where it touches a pad).
  const low = (a) => {
    const c = Math.cos(a),
      s = Math.sin(a);
    return Math.max(...HULL.map((p) => p[0] * s + p[1] * c));
  };
  const hi = (a) => {
    const c = Math.cos(a),
      s = Math.sin(a);
    return Math.max(...HULL.map((p) => -p[0] * s - p[1] * c));
  };
  const sides = (p) => (doors.length ? { side: sideAt(p.x, p.py - GD * 20), passing: false } : {});
  function spawn(p, col) {
    const u = GD > 0 ? -Math.PI / 2 : Math.PI / 2;
    if (p.air)
      return { x: p.x, y: p.py, home: p, pad: p, vx: 0, vy: 0, a: options.heading ?? u, dead: 0, n: 0, col, land: 0, fix: 0, ...sides(p) };
    return {
      x: p.x,
      y: GD > 0 ? p.py - low(u) - 1 : p.py + hi(u) + 1,
      home: p,
      pad: p,
      vx: 0,
      vy: 0,
      a: u,
      dead: 0,
      n: 0,
      col,
      land: 1,
      fix: 0,
      ...sides(p),
    };
  }
  // fx.climb: a way from the start to the finish, as points [x, y, x, y, ...] in mask pixels. After a crash, a ship starts again
  // from the last pad it has come past on the way, without having to land there.
  const WAY = [];
  for (let i = 0, from = 0; i + 3 < (options.climb?.length || 0); i += 2) {
    const [x, y, X, Y] = options.climb.slice(i, i + 4).map((v) => v * 2),
      long = Math.hypot(X - x, Y - y);
    WAY.push({ x, y, dx: X - x, dy: Y - y, long, from });
    from += long;
  }
  // How far along it (x,y) is.
  function along(x, y) {
    let near = Infinity,
      at = 0;
    for (const w of WAY) {
      const t = Math.max(0, Math.min(1, ((x - w.x) * w.dx + (y - w.y) * w.dy) / (w.long * w.long))),
        d = Math.hypot(w.x + w.dx * t - x, w.y + w.dy * t - y);
      if (d < near) {
        near = d;
        at = w.from + w.long * t;
      }
    }
    return at;
  }
  const rests = WAY.length ? pads.map((pad) => ({ pad, at: along(pad.x, pad.py - GD * 60) })).sort((a, b) => b.at - a.at) : [];
  function lastPad(x, y) {
    const at = along(x, y) + 100; // taking off from a pad still counts as being there
    return (rests.find((r) => r.at <= at) || rests[rests.length - 1]).pad;
  }
  // The camera follows the simulated trajectory until respawn.
  function crash(s) {
    s.dead = 100;
    s.fix = 0;
    s.care = (s.care || 0) + 1;
    s.gx = s.x;
    s.gy = s.y;
    s.gvx = s.vx;
    s.gvy = s.vy;
    return "crash";
  }
  function step(s, l, r, t, live = true) {
    if (s.dead) {
      if (!live) return "dead";
      const [gx, gy] = gravAt(s.gx, s.gy, s.gvx, s.gvy);
      s.gvx += gx;
      s.gvy += gy;
      s.gvx *= 0.9995;
      s.gvy *= 0.9995;
      const ox = s.gx,
        oy = s.gy;
      s.gx += s.gvx;
      s.gy += s.gvy;
      if (TORUS) {
        s.gx = ((s.gx % WD) + WD) % WD;
        s.gy = ((s.gy % WD) + WD) % WD;
      } else if (WRAP && (s.gx < 0 || s.gx >= WD)) {
        const k = s.gx < 0 ? WD : -WD;
        s.gx += k;
      }
      if (ghostHorizon(ox, oy, s.gx, s.gy)) {
        s.gx = GCX;
        s.gy = GCY;
        s.gvx = s.gvy = 0;
      }
      if (--s.dead > 0) return "dead";
      const { x, y, a, land, pad } = spawn(s.home, s.col);
      Object.assign(s, { x, y, a, land, pad, vx: 0, vy: 0, ...sides(s.home) });
      return "respawn";
    }
    if (s.land) l = r = 0;
    s.a += (r - l) * 0.06;
    if (s.fix > 0) {
      if (l || r || t) s.fix = 0;
      else {
        const e = Math.atan2(
          Math.sin((GD > 0 ? -Math.PI / 2 : Math.PI / 2) - s.a),
          Math.cos((GD > 0 ? -Math.PI / 2 : Math.PI / 2) - s.a),
        );
        s.a += --s.fix ? e * 0.3 : e;
      }
    }
    // A landed ship is supported by its pad. Keep the hull seated as it
    // straightens and start every takeoff from rest, regardless of idle time.
    if (s.land) {
      s.y = GD > 0 ? s.pad.py - low(s.a) - 1 : s.pad.py + hi(s.a) + 1;
      s.vx = s.vy = 0;
      if (!t) return "landed";
    }
    if (C2) {
      const gamma = 1 / Math.sqrt(1 - Math.min(0.9999, (s.vx * s.vx + s.vy * s.vy) / C2));
      s.vx *= gamma;
      s.vy *= gamma;
    }
    if (t) {
      s.vx += Math.cos(s.a) * THRUST;
      s.vy += Math.sin(s.a) * THRUST;
      if (!s.ghost) onThrust?.(s, l, r);
      s.land = 0;
    }
    const [gx, gy] = gravAt(s.x, s.y, s.vx, s.vy);
    s.vx += gx;
    s.vy += gy;
    s.vx *= DRAG;
    s.vy *= DRAG;
    if (C2) {
      const gamma = Math.sqrt(1 + (s.vx * s.vx + s.vy * s.vy) / C2);
      s.vx /= gamma;
      s.vy /= gamma;
    }
    s.x += s.vx;
    s.y += s.vy;
    if (TORUS) {
      s.x = ((s.x % WD) + WD) % WD;
      s.y = ((s.y % WD) + WD) % WD;
    } else if (WRAP) {
      if (s.y < 0) {
        s.y = -s.y;
        s.vy = -s.vy;
        s.x += WD / 2;
        s.a = -s.a;
      }
      s.x = ((s.x % WD) + WD) % WD;
    }
    if (doors.length) changeSide(s);
    const side = s.passing ? undefined : s.side;
    if (hit(s.x, s.y, s.a, side)) {
      const lo = GD > 0 ? low(s.a) : -hi(s.a),
        p = pads.find((p) => s.x > p.x0 && s.x < p.x1 && Math.abs(s.y + lo - p.py) < 16),
        d = Math.atan2(
          Math.sin((GD > 0 ? -Math.PI / 2 : Math.PI / 2) - s.a),
          Math.cos((GD > 0 ? -Math.PI / 2 : Math.PI / 2) - s.a),
        );
      if (
        p &&
        Math.abs(s.vy) < 1.5 &&
        Math.abs(s.vx) < 1.5 &&
        (s.vy * GD < 0 || Math.abs(d) < 0.35) &&
        !hit(s.x, p.py - lo - GD, s.a, side)
      ) {
        s.y = p.py - lo - GD;
        if (GD > 0 ? s.vy >= 0 : s.vy <= 0) {
          s.fix = 12;
          s.home = s.pad = p;
          s.vx = s.vy = 0;
          s.land = 1;
        }
      } else return crash(s);
    }
    if (rests.length && !s.land) s.home = lastPad(s.x, s.y);
    return "flying";
  }

  return { GD, WRAP, TORUS, spawn, step, solid, gravAt, ringAt, ghostHorizon, doorAt, sideAhead, sideAt };
}
