import { WD } from "./physics.js";
import { exits, tileAt } from "./forms.js";
import { createRingPilot } from "./ring-pilot.js";

// Use the same reachability grid for circle placement and the bot's paths.
export function createNavigation(physics, fx, p0, r, turning) {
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
  function clearLine(x0, y0, x1, y1, r, not) {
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
      if (not !== undefined && [0, r, -r].some((e) => kindAt(x + nx * e, y + ny * e) === not)) return false;
    }
    return true;
  }
  // On a map with fx.forms, one side is wall (see setWorld in game.js), and flying out of a crossing to it turns that around. So
  // there's a path to each circle through its own side only, and to each crossing through either side.
  const goals = [...circ];
  const SIDES = fx.forms ? [0, 1] : [];
  const kinds = new Int8Array(fx.forms ? (WD / 8) ** 2 : 0).fill(-1); // the side at every eighth pixel, or 2 in a crossing
  const kindAt = (x, y) => kinds[Math.floor(y / 8) * (WD / 8) + Math.floor(x / 8)];
  for (const kind of [...SIDES, 2].slice(0, fx.forms ? 3 : 0))
    for (const p of fx.forms.tiles[kind]) {
      const range = (list) => [Math.floor(Math.min(...list) / 4), Math.ceil(Math.max(...list) / 4)];
      const [x0, x1] = range(p.filter((_, i) => i % 2 === 0)),
        [y0, y1] = range(p.filter((_, i) => i % 2));
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++)
          if (tileAt({ tiles: [[], [], [p]] }, { x: x * 8 + 4, y: y * 8 + 4 })) kinds[y * (WD / 8) + x] = kind;
    }
  const open = blocked;
  const shut = SIDES.map((side) =>
    open.map((wall, i) => {
      const x = ((i % GW) + 0.5) * T,
        y = (Math.floor(i / GW) + 0.5) * T;
      return wall || GS.some(([dx, dy]) => kindAt(x + dx, y + dy) === 1 - side) ? 1 : 0;
    }),
  );
  const within = (side, cell) => {
    blocked = shut[side];
    const field = bfs(cell);
    blocked = open;
    return field;
  };
  const cellOf = (c) => Math.floor(c.y / T) * GW + Math.floor(c.x / T);
  if (fx.forms)
    circ.forEach((c, i) => {
      c.by = kindAt(c.x, c.y);
      fields[i] = within(c.by, cellOf(c));
    });
  const gates = (fx.forms?.tiles[2] || []).map((p) => {
    const c = { x: p[0] + p[4], y: p[1] + p[5] };
    for (const side of SIDES) {
      goals.push({ ...c, by: side, gate: 1 });
      fields.push(within(side, cellOf(c)));
    }
    return cellOf(c);
  });
  // How far it is from each crossing to each circle, if need be through others.
  const between = (i, k) => fields[circ.length + i * 2 + k];
  const onward = gates.map((cell) => circ.map((_, i) => (fields[i][cell] < 0 ? Infinity : fields[i][cell])));
  for (let round = 0; round < gates.length; round++)
    gates.forEach((cell, a) =>
      gates.forEach((_, b) => {
        for (const side of SIDES) {
          const d = between(b, side)[cell];
          if (d >= 0) circ.forEach((_, i) => (onward[a][i] = Math.min(onward[a][i], d + onward[b][i])));
        }
      }),
    );
  // In a crossing, leave through the middle of an edge, since walls start at the corners. These are points just beyond.
  const doors = (fx.forms ? exits(fx.forms) : []).map((list, k) =>
    list.map(([[x, y, X, Y], side]) => {
      const c = goals[circ.length + k * 2],
        dx = x + X - c.x,
        dy = y + Y - c.y,
        far = Math.hypot(dx, dy);
      return { side, x: c.x + dx * (1 + 45 / far), y: c.y + dy * (1 + 45 / far) };
    }),
  );
  function door(b, goal, field) {
    const at = fx.forms && !goal.gate && tileAt(fx.forms, b);
    if (!at || at.kind !== 2) return null;
    const ways = doors[at.i].filter((d) => d.side === goal.by && field[cellOf(d)] >= 0);
    const way = ways.sort((p, q) => field[cellOf(p)] - field[cellOf(q)])[0];
    // Past the corners it goes through the middle.
    return way && [26, 13].every((r) => clearLine(b.x, b.y, way.x, way.y, r)) ? way : goals[circ.length + at.i * 2];
  }
  const PACE = 9; // about how many frames the bot takes for one cell
  // For each goal, how much further it is from there to a circle, or -1 if there's no point in flying there. So the bot can weigh
  // a circle that's on against the detour that turns on a closer one.
  function choice(b) {
    if (!fx.forms) return (c) => (c.t ? -1 : 0);
    const { world, wait, left } = turning(),
      tile = tileAt(fx.forms, b),
      kind = tile?.kind ?? kindAt(b.x, b.y),
      // Right at a wall, a cell counts as blocked, so look around it.
      cells = kind === 2 && tile ? [gates[tile.i]] : [0, -1, 1, -GW, GW, -GW - 1, -GW + 1, GW - 1, GW + 1].map((o) => cellOf(b) + o),
      away = (i) => Math.max(...cells.map((n) => fields[i][n]));
    // On the side that is turning to wall, a circle has to be worth it: it should get there well before the wall, and out again
    // before the last tile turns.
    const out = (i) => Math.min(...gates.map((cell) => fields[i][cell]).filter((d) => d >= 0));
    const inTime = (c, i) => !c.t && away(i) >= 0 && away(i) * PACE + 150 < left(c) && (away(i) + out(i)) * PACE + 150 < wait;
    // Otherwise out, to the closest crossing.
    if (kind === 1 - world) {
      const last = circ.some((c, i) => c.by === kind && inTime(c, i));
      return (c, i) => (c.by === kind && (last ? !c.gate && inTime(c, i) : c.gate) ? 0 : -1);
    }
    const inGate = kind === 2;
    const near = (c, i) => !c.t && away(i) >= 0 && (c.by === world || (inGate && (!wait || inTime(c, i))));
    const ahead = circ.some(near);
    if (!inGate) b.pick = -1;
    // In a crossing, circles on both sides can be equally close. Changing its mind there would lead it into the corner between.
    if (inGate && b.pick >= 0 && circ[b.pick] && near(circ[b.pick], b.pick)) return (c, i) => (i === b.pick ? 0 : -1);
    return (c, i) => {
      if (!c.gate) return near(c, i) ? 0 : -1;
      if (c.by !== world && !(inGate && !wait)) return -1;
      if (inGate && ahead) return -1;
      const far = away(i);
      if (inGate && far === 0 && !wait) return -1;
      const on = onward[(i - circ.length) >> 1],
        most = Math.min(...circ.map((o, k) => (o.t || near(o, k) ? Infinity : on[k])));
      return most === Infinity ? -1 : Math.round(most + Math.max(0, wait / PACE - far));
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
    b.pick = target;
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
    // While a crossing is shut, the other side is a wall there too.
    const other = fx.forms && turning().wait ? 1 - goals[target].by : undefined;
    let p = cell,
      w = null;
    for (let k = 0; k < 8; k++) {
      const pt = nearestCopy(
        f[p] == 0 && !approaching ? goals[target] : { x: ((p % GW) + 0.5) * T, y: (Math.floor(p / GW) + 0.5) * T },
      );
      if (clearLine(b.x, b.y, pt.x, pt.y, inTightPassage ? 12 : 30, other)) w = pt;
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
    const exit = door(b, goals[target], f);
    w = exit || w;
    // Each crash since its last circle makes the bot slower and more careful, so it can't repeat the same crash forever.
    const dx = w.x - b.x,
      dy = w.y - b.y,
      L = Math.hypot(dx, dy) || 1,
      sp = Math.min(2.4 * Math.max(0.4, 1 - 0.2 * (b.care || 0)) * (inTightPassage ? 0.45 : exit ? 0.7 : 1), exit ? 9 : L * 0.03);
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
      if (physics.solid(b.x + u * rp, b.y + v * rp) || (other !== undefined && kindAt(b.x + u * rp, b.y + v * rp) === other)) {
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
