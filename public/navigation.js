import { WD } from "./physics.js";
import { inCrossing, sideOf } from "./forms.js";
import { createRingPilot } from "./ring-pilot.js";

// Use the same reachability grid for circle placement and the bot's paths.
export function createNavigation(physics, fx, p0, r) {
  if (fx.rings) {
    const circ = fx.circ.map(([x, y]) => ({ x: x * 2, y: y * 2, t: 0 }));
    return { circ, bot: createRingPilot(physics, fx.rings, circ) };
  }
  const { GD, WRAP, TORUS } = physics;
  const AIR = fx.air;
  // A finer grid resolves narrow bends. Keep the original grid for generated circle positions.

  const T = fx.fineGrid && fx.circ ? 32 : 64;
  const GW = WD / T,
    GH = GW;
  const cardinal = [-1, 1, -GW, GW];
  const diagonalAndCardinal = [...cardinal, -GW - 1, -GW + 1, GW - 1, GW + 1];
  const neighbor = (p, o) => {
    if (TORUS) {
      const x = p % GW,
        y = Math.floor(p / GW),
        dx = o - Math.round(o / GW) * GW,
        dy = (o - dx) / GW;
      return ((y + dy + GH) % GH) * GW + ((x + dx + GW) % GW);
    }
    if (WRAP) {
      const c = (p % GW) + o - Math.round(o / GW) * GW;
      return p + o + (c < 0 ? GW : c >= GW ? -GW : 0);
    }
    const x = p % GW,
      dx = (((o % GW) + GW + 1) % GW) - 1; // no row wrap across the left/right edges
    if ((x === 0 && dx < 0) || (x === GW - 1 && dx > 0)) return p;
    return p + o;
  };
  function bfs(src, nb = cardinal) {
    const d = new Int16Array(GW * GH).fill(-1);
    d[src] = 0;
    const q = [src];
    for (let h = 0; h < q.length; h++) {
      const p = q[h];
      for (const o of nb) {
        const n = neighbor(p, o);
        if (d[n] < 0 && !blocked[n]) {
          d[n] = d[p] + 1;
          q.push(n);
        }
      }
    }
    return d;
  }
  let blocked = new Uint8Array(GW * GH);
  const GS = [];
  for (let oy = -26; oy <= 26; oy += 13) for (let ox = -26; ox <= 26; ox += 13) GS.push([ox, oy]);
  for (let i = 0; i < blocked.length; i++) {
    const x = ((i % GW) + 0.5) * T,
      y = (Math.floor(i / GW) + 0.5) * T;
    blocked[i] = GS.some((d) => physics.solid(x + d[0], y + d[1])) ? 1 : 0;
  }
  const scx = Math.max(0, Math.min(GW - 1, Math.floor(p0.x / T)));
  let r0 = AIR
    ? Math.max(0, Math.min(GH - 1, Math.floor(p0.py / T)))
    : GD > 0
      ? ((p0.py - 30) / T) | 0
      : ((p0.py + 30) / T) | 0;
  if (AIR) while (r0 > 0 && blocked[r0 * GW + scx]) r0--;
  else while ((GD > 0 ? r0 > 0 : r0 < GH - 1) && blocked[r0 * GW + scx]) r0 += GD > 0 ? -1 : 1; // first open cell above the start pad
  const fromStart = bfs(r0 * GW + scx);
  let candidates = [];
  for (let i = GW + 1; i < blocked.length - GW - 1; i++)
    if (fromStart[i] >= 6 && [-GW - 1, -GW, -GW + 1, -1, 1, GW - 1, GW, GW + 1].every((k) => !blocked[i + k]))
      candidates.push(i);
  if (candidates.length < 40) {
    candidates = [];
    for (let i = 0; i < blocked.length; i++) if (fromStart[i] >= 6) candidates.push(i);
  }
  const circ = [],
    fields = [];
  if (fx.circ)
    for (const [cx, cy] of fx.circ) {
      const x = cx * 2,
        y = cy * 2;
      circ.push({ x, y, t: 0 });
      fields.push(bfs(Math.floor(y / T) * GW + Math.floor(x / T)));
    }
  for (let t = 0; !fx.circ && circ.length < 13 && t < 3000 && candidates.length; t++) {
    const i = candidates[Math.floor(r() * candidates.length)],
      x = ((i % GW) + 0.5) * T,
      y = (Math.floor(i / GW) + 0.5) * T;
    // Mirrored map: dots come in mirrored pairs, or one on the middle line.
    const pts = !fx.mirror
        ? [[x, y]]
        : Math.abs(x - 2000) < T
          ? [[2000, y]]
          : [
              [Math.min(x, 4000 - x), y],
              [Math.max(x, 4000 - x), y],
            ],
      ci = pts.map(([a, b]) => Math.floor(b / T) * GW + Math.floor(a / T));
    if (
      circ.length + pts.length > 13 ||
      ci.some((c) => blocked[c] || !(fromStart[c] >= 6)) ||
      pts.some(([a, b]) => circ.some((c) => Math.hypot(c.x - a, c.y - b) < 4 * T)) ||
      (pts.length == 2 && pts[1][0] - pts[0][0] < 4 * T)
    )
      continue;
    pts.forEach(([a, b], k) => {
      circ.push({ x: a, y: b, t: 0 });
      fields.push(bfs(ci[k]));
    });
  }
  if (circ.length % 2 == 0 && !fx.circ) {
    circ.pop();
    fields.pop();
  } // an odd count, so there's never a tie
  // A dot the bot can't reach with its usual safety margin (a really tight tunnel): give it a path with a thinner margin,
  // so it at least tries, slowly and carefully.
  const sk = r0 * GW + ((p0.x / T) | 0);
  if (fields.some((f) => f[sk] < 0)) {
    const keep = blocked,
      M2 = new Uint8Array(GW * GH);
    const nearOK = (i) => {
      for (let oy = -2; oy <= 2; oy++)
        for (let ox = -2; ox <= 2; ox++) if (fromStart[i + oy * GW + ox] >= 0) return 1;
      return 0;
    };
    // thinner margin only out where the normal paths don't go, so it still takes off and crosses the open parts safely
    for (let i = 0; i < M2.length; i++) {
      const x = ((i % GW) + 0.5) * T,
        y = (Math.floor(i / GW) + 0.5) * T;
      M2[i] = !blocked[i]
        ? 0
        : nearOK(i)
          ? 1
          : [
                [0, 0],
                [10, 0],
                [-10, 0],
                [0, 10],
                [0, -10],
              ].some((d) => physics.solid(x + d[0], y + d[1]))
            ? 1
            : 0;
    }
    blocked = M2;
    fields.forEach((f, i) => {
      if (f[sk] < 0) {
        fields[i] = bfs(Math.floor(circ[i].y / T) * GW + Math.floor(circ[i].x / T), diagonalAndCardinal);
        circ[i].tight = 1;
      }
    });
    blocked = keep;
    // and a normal, safe path to where the tight part begins, for getting there across the open parts
    circ.forEach((c, i) => {
      if (!c.tight) return;
      let e = -1;
      for (let j = 0; j < fromStart.length; j++)
        if (fromStart[j] >= 0 && fields[i][j] >= 0 && (e < 0 || fields[i][j] < fields[i][e])) e = j;
      if (e >= 0) c.entry = bfs(e);
    });
  }
  // Can a ship fly from (x0,y0) to (x1,y1) in a straight line with r px to spare on both sides?
  function clearLine(x0, y0, x1, y1, r) {
    const dx = x1 - x0,
      dy = y1 - y0,
      L = Math.hypot(dx, dy) || 1,
      nx = -dy / L,
      ny = dx / L,
      N = Math.ceil(L / 12);
    for (let i = 0; i <= N; i++) {
      const x = x0 + (dx * i) / N,
        y = y0 + (dy * i) / N;
      if (physics.solid(x, y) || physics.solid(x + nx * r, y + ny * r) || physics.solid(x - nx * r, y - ny * r))
        return false;
    }
    return true;
  }
  // On a map with fx.forms, the circles on one side can be off (see setWorld in game.js). Flying out of a crossing to that side
  // turns them on. If the bot is there already, it has to go to a crossing and back.
  const goals = [...circ];
  for (const p of fx.forms?.tiles[2] || []) {
    const c = { x: p[0] + p[4], y: p[1] + p[5], crossing: 1 };
    c.cell = Math.floor(c.y / T) * GW + Math.floor(c.x / T);
    goals.push(c);
    fields.push(bfs(c.cell));
  }
  const PACE = 9; // about how many frames the bot takes for one cell
  // For each goal, how much further it is from there to a circle, or -1 if there's no point in flying there. So the bot can weigh
  // a circle that's on against the detour that turns on a closer one.
  function choice(b) {
    if (!fx.forms) return (c) => (c.t ? -1 : 0);
    const behind = !inCrossing(fx.forms, b) && circ.some((c) => c.off && c.side === sideOf(fx.forms, b));
    // In the purple, only go for a circle if there's time to get from there to a crossing. Otherwise leave, and stick to that.
    // If it can't get out in time anyway, it takes what it can before it crashes.
    const exits = goals.filter((c) => c.crossing),
      c0 = Math.floor(b.y / T) * GW + Math.floor(b.x / T),
      side = b.away ? sideOf(fx.forms, b) : -1,
      nearest = (steps) => Math.min(...steps.filter((d) => d >= 0)),
      time = (i) => fields[i][c0] + nearest(exits.map((c) => fields[i][c.cell])),
      left = b.limit - b.away,
      lost = nearest(exits.map((c) => fields[goals.indexOf(c)][c0])) * PACE > left;
    const inTime = (c) => c.side !== side || lost || time(circ.indexOf(c)) * PACE < left;
    if (!b.away) b.leaving = 0;
    else {
      const near = circ.filter((c) => !c.t && !c.off && c.side === side);
      if (near.length && !near.some(inTime)) b.leaving = 1;
    }
    return (c) => {
      if (b.leaving) return c.crossing ? 0 : -1;
      if (!c.crossing) return c.t || (c.off && behind) || !inTime(c) ? -1 : 0;
      if (!behind) return -1;
      const ways = circ.map((o, i) => (o.off && !o.t ? fields[i][c.cell] : -1)).filter((d) => d >= 0);
      return ways.length ? Math.min(...ways) : -1;
    };
  }
  function bot(b) {
    if (b.dead) {
      b.up = 0;
      return [0, 0, 0];
    }
    if (b.n !== b.seenN) {
      b.seenN = b.n;
      b.care = 0;
    } // caught a circle: back to full speed
    const c0 = Math.floor(b.y / T) * GW + Math.floor(b.x / T);
    const rest = goals.map(choice(b));
    let cell = c0,
      target = -1,
      bd = 1e9;
    for (let rr = 1; rr <= 3 && target < 0; rr++)
      for (let oy = -rr; oy <= rr; oy++)
        for (let ox = -rr; ox <= rr; ox++)
          goals.forEach((c, i) => {
            const o = neighbor(c0, oy * GW + ox),
              d = rest[i] < 0 || fields[i][o] < 0 ? -1 : rest[i] + fields[i][o] + (c.tight && fields[i][o] >= 0 ? 40 : 0);
            if (d >= 0 && d + Math.abs(ox) + Math.abs(oy) < bd) {
              bd = d + Math.abs(ox) + Math.abs(oy);
              target = i;
              cell = o;
            }
          });
    // In a tight spot (say, a pad tucked between rocks) with no path found yet: just rise straight up.
    if (target < 0) {
      if (b.land && !b.lifted) {
        b.up = 20;
        b.lifted = 1;
      }
      if (b.up > 0 || b.vy * GD > 1) {
        b.up = Math.max(0, b.up - 1);
        let e = physics.upright(b.pad) - b.a;
        e = Math.atan2(Math.sin(e), Math.cos(e));
        return [e < -0.08 ? 1 : 0, e > 0.08 ? 1 : 0, Math.abs(e) < 0.2 ? 1 : 0];
      }
      return [0, 0, 0];
    }
    // Follow the distance field towards the nearest circle (tight ones count as farther, so it catches the easy ones first), aiming at the farthest point on it that we can
    // reach in a straight line without clipping a wall (so it doesn't cut corners).
    b.lifted = 0;
    const inTightPassage = goals[target].tight && !(fromStart[c0] >= 0); // only in the tight part itself: thin margins
    const approaching = goals[target].entry && !inTightPassage && goals[target].entry[c0] > 0,
      f = approaching ? goals[target].entry : fields[target],
      nb = goals[target].tight && !approaching ? diagonalAndCardinal : cardinal,
      canStep = (p, o) =>
        inTightPassage ||
        !(o % GW && Math.abs(o) > 1) ||
        (!blocked[p + (o > 0 ? GW : -GW)] && !blocked[neighbor(p, o - (o > 0 ? GW : -GW))]); // out in the open, no diagonal corner-cutting
    const nx = (p) => {
      let q = p;
      for (const o of nb) {
        const n = neighbor(p, o);
        if (f[n] >= 0 && f[n] < f[q] && canStep(p, o)) q = n;
      }
      if (q == p)
        for (const o of nb) {
          const n = neighbor(p, o);
          if (f[n] >= 0 && f[n] < f[q]) q = n;
        }
      return q;
    }; // (if that's the only way down, cut it anyway)
    // on a wraparound map, take the short way round: a point across the seam gets coordinates next to the bot
    const nearestCopy = (pt) => {
      if (TORUS)
        return {
          x: pt.x - Math.round((pt.x - b.x) / WD) * WD,
          y: pt.y - Math.round((pt.y - b.y) / WD) * WD,
          dot: pt === goals[target],
        };
      const d = pt.x - b.x;
      return !WRAP || Math.abs(d) <= WD / 2
        ? pt
        : { x: pt.x - Math.sign(d) * WD, y: pt.y, dot: pt === goals[target] };
    };
    let p = cell,
      w = null;
    for (let k = 0; k < 8; k++) {
      const pt = nearestCopy(
        f[p] == 0 && !approaching ? goals[target] : { x: ((p % GW) + 0.5) * T, y: (Math.floor(p / GW) + 0.5) * T },
      );
      if (clearLine(b.x, b.y, pt.x, pt.y, inTightPassage ? 12 : 30)) w = pt;
      else if (w) break;
      if (f[p] == 0) break;
      p = nx(p);
    }
    if (!w || (w !== goals[target] && !w.dot && Math.hypot(w.x - b.x, w.y - b.y) < 50)) {
      // never stall on a waypoint it's already at: aim a few steps further along the path
      let q = cell;
      for (let k = 0; k < 3 && f[q] > 0; k++) {
        q = nx(q);
      }
      w = nearestCopy(
        f[q] == 0 && !approaching ? goals[target] : { x: ((q % GW) + 0.5) * T, y: (Math.floor(q / GW) + 0.5) * T },
      );
    } // never stall on a waypoint it's already at: keep moving along the path
    // Each crash since its last circle makes the bot slower and more careful, so it can't repeat the same crash forever.
    const dx = w.x - b.x,
      dy = w.y - b.y,
      L = Math.hypot(dx, dy) || 1,
      sp = Math.min(2.4 * Math.max(0.4, 1 - 0.2 * (b.care || 0)) * (inTightPassage ? 0.45 : 1), L * 0.03);
    let ax = ((dx / L) * sp - b.vx) * 0.09,
      ay = ((dy / L) * sp - b.vy) * 0.09;
    // Hovering in place for a second (its wall-shyness cancelling its pull towards the target)? Ignore the walls a moment.
    b.st = Math.hypot(b.vx, b.vy) < 0.35 ? (b.st || 0) + 1 : Math.max(0, (b.st || 0) - 2);
    if (b.st > 60) b.free = 50;
    if (b.free > 0) b.free--;
    const rp = inTightPassage ? 30 : 60,
      rs = b.free > 0 ? 0 : inTightPassage ? 0.02 : 0.04; // in a tight tunnel, only shy away from walls that are really close
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4,
        u = Math.cos(a),
        v = Math.sin(a);
      if (physics.solid(b.x + u * rp, b.y + v * rp)) {
        ax -= u * rs;
        ay -= v * rs;
      }
    }
    if (b.land) {
      // Leave room to rotate and brake before hitting a low ceiling.
      const headroom = clearLine(b.x, b.y, b.x, b.y - GD * 260, 20);
      const boost = headroom ? 35 : 20;
      b.up = goals[target].tight ? Math.max(12, boost - 4 * (b.care || 0)) : 12;
      if (fx.field) b.up = 200; // a field can hold it so fast that it has to climb away for seconds, until the pull lets go
    }
    const [gx, gy] = physics.gravAt(b.x, b.y);
    if (fx.field && !b.land && Math.hypot(gx, gy) < 0.06) b.up = 0;
    const lift = b.up > 0;
    if (lift) b.up--;
    let tx = ax - gx,
      ty = ay - gy;
    if (lift) {
      const la = physics.upright(b.pad);
      tx = Math.cos(la) * 0.2;
      ty = Math.sin(la) * 0.2;
    }
    const m = lift ? 0.2 : Math.hypot(tx, ty);
    let e = Math.atan2(ty, tx) - b.a;
    e = Math.atan2(Math.sin(e), Math.cos(e));
    return [e < -0.08 ? 1 : 0, e > 0.08 ? 1 : 0, m > 0.06 && Math.abs(e) < (b.land || lift ? 0.2 : 0.6) ? 1 : 0];
  }

  return { circ, bot };
}
