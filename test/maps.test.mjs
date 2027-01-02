import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mapsDir = path.join(root, "public/maps");
const html = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
const scriptMaps = [...html.matchAll(/<script src="maps\/([^"?]+)(?:\?[^"]*)?"><\/script>/g)].map((m) => m[1]);
const diskMaps = fs.readdirSync(mapsDir).filter((f) => f.endsWith(".js")).sort();

function loadMap(file) {
  const registered = [];
  const addMap = (name, map) => registered.push({ name, map, file });
  new Function("addMap", fs.readFileSync(path.join(mapsDir, file), "utf8"))(addMap);
  assert.equal(registered.length, 1, `${file} should register exactly one map`);
  return registered[0];
}

const maps = scriptMaps.map(loadMap);

function drawCalls(map) {
  const calls = [];
  const record = (op) => (...args) => calls.push({ op, args });
  map[3](
    record("P"), record("C"), record("K"), record("S"), record("Z"),
    record("R"), record("Q"), record("O"), record("D"),
  );
  return calls;
}

test("index.html loads every map file exactly once", () => {
  assert.equal(new Set(scriptMaps).size, scriptMaps.length, "duplicate map script tags");
  assert.deepEqual([...scriptMaps].sort(), diskMaps, "map scripts and public/maps files should match");
});

test("every map has a valid descriptor, unique name, and unique fixed seed", () => {
  const names = new Set();
  const seeds = new Set();
  const allowedOptions = new Set([
    "seed", "wrap", "pads", "circ", "mirror", "duo", "padw", "stops", "wide", "rag", "inv", "radial", "torus", "air", "fineGrid", "extendPads", "tile", "rings", "heading", "thrust", "vary", "spin", "dim", "forms", "padgap", "climb", "alone", "field", "thin", "grip", "sides",
  ]);

  for (const { name, map, file } of maps) {
    assert.equal(Array.isArray(map), true, `${file}: descriptor should be an array`);
    assert.equal(map.length, 5, `${file}: descriptor should have 5 entries`);
    const [hue, sat, start, draw, options] = map;

    assert.equal(typeof name, "string", `${file}: name`);
    assert.ok(name.trim().length > 0, `${file}: name should not be empty`);
    assert.ok(!names.has(name), `${file}: duplicate map name ${name}`);
    names.add(name);

    assert.equal(typeof hue, "number", `${file}: hue`);
    assert.ok(hue >= 0 && hue <= 360, `${file}: hue out of range`);
    assert.ok(sat === 0 || sat === 1, `${file}: saturation flag`);
    assert.ok(Array.isArray(start) && start.length === 2, `${file}: start should be [x, y]`);
    for (const v of start) {
      assert.equal(typeof v, "number", `${file}: start coordinates`);
      assert.ok(Number.isFinite(v) && v >= 0 && v <= 2016, `${file}: start out of bounds`);
    }
    assert.equal(typeof draw, "function", `${file}: draw callback`);

    assert.ok(options && typeof options === "object" && !Array.isArray(options), `${file}: options`);
    assert.ok(Number.isInteger(options.seed), `${file}: fixed integer seed`);
    assert.ok(!seeds.has(options.seed), `${file}: duplicate seed ${options.seed}`);
    seeds.add(options.seed);

    for (const key of Object.keys(options)) {
      assert.ok(allowedOptions.has(key), `${file}: unknown option "${key}"`);
    }
    for (const key of ["wrap", "torus", "air", "fineGrid", "extendPads", "tile", "mirror", "duo", "wide", "inv", "dim", "thin"]) {
      if (key in options) {
        assert.ok([true, false, 0, 1].includes(options[key]), `${file}: ${key} should be a flag`);
      }
    }
    if ("pads" in options) assert.ok(Number.isInteger(options.pads) && options.pads > 0, `${file}: pads`);
    if ("padw" in options) assert.ok(Number.isFinite(options.padw) && options.padw > 0, `${file}: padw`);
    if ("stops" in options) {
      assert.ok(Array.isArray(options.stops), `${file}: stops should be an array`);
      for (const p of options.stops) assert.ok(Array.isArray(p) && p.length === 2, `${file}: stop`);
    }
    if ("rag" in options && ![true, false, 0, 1].includes(options.rag)) {
      assert.ok(Array.isArray(options.rag) && options.rag.length === 4, `${file}: rag box`);
      assert.ok(options.rag.every(Number.isFinite), `${file}: rag box should be numeric`);
    }
    if ("radial" in options) {
      assert.ok(Array.isArray(options.radial) && (options.radial.length === 3 || options.radial.length === 4), `${file}: radial gravity`);
      assert.ok(options.radial.every(Number.isFinite), `${file}: radial gravity should be numeric`);
    }
    if ("spin" in options) {
      assert.ok(Array.isArray(options.spin) && options.spin.length === 3, `${file}: spin`);
      assert.ok(options.spin.every(Number.isFinite), `${file}: spin should be numeric`);
    }
    if ("field" in options) assert.equal(typeof options.field, "function", `${file}: field`);
    if ("sides" in options) for (const p of options.sides) assert.ok(p.length === 4 && p.every(Number.isFinite) && Math.abs(p[3]) === 1, `${file}: sides`);
    if ("grip" in options) assert.ok(options.grip > 0 && options.grip < Math.PI / 2, `${file}: grip`);
    if ("padgap" in options) assert.ok(Number.isFinite(options.padgap) && options.padgap > 0, `${file}: padgap`);
    if ("climb" in options) {
      assert.ok(options.climb.length >= 4 && options.climb.length % 2 === 0, `${file}: climb`);
      assert.ok(options.climb.every(Number.isFinite), `${file}: climb should be numeric`);
    }
    if ("alone" in options) {
      assert.ok(options.circ && options.alone.length >= 3, `${file}: alone needs circ too`);
      for (const c of options.alone) assert.ok(c.length === 2 && c.every((v) => Number.isFinite(v) && v >= 0 && v <= 2016), `${file}: alone`);
    }
    if ("circ" in options) {
      assert.ok(Array.isArray(options.circ) && options.circ.length >= 3, `${file}: circ list`);
      assert.equal(options.circ.length % 2, 1, `${file}: fixed circle count should be odd`);
      for (const c of options.circ) {
        assert.ok(Array.isArray(c) && c.length === 2, `${file}: circle should be [x, y]`);
        assert.ok(c.every((v) => Number.isFinite(v) && v >= 0 && v <= 2016), `${file}: circle out of bounds`);
      }
    }
  }
});

test("map drawing is deterministic, finite, and actually draws geometry", () => {
  for (const { name, map, file } of maps) {
    let first;
    let second;
    assert.doesNotThrow(() => { first = drawCalls(map); }, `${file}: draw threw`);
    assert.doesNotThrow(() => { second = drawCalls(map); }, `${file}: second draw threw`);
    assert.ok(first.length > 0, `${name}: draw should issue at least one operation`);
    assert.ok(first.some((c) => c.op !== "D"), `${name}: draw should draw geometry, not only seeds`);
    assert.deepEqual(first, second, `${name}: map drawing should be deterministic`);

    for (const { op, args } of first) {
      for (const value of args.flat(Infinity)) {
        if (typeof value === "number") {
          assert.ok(Number.isFinite(value), `${name}: non-finite number passed to ${op}`);
        } else if (typeof value !== "boolean") {
          assert.fail(`${name}: unexpected ${typeof value} argument to ${op}`);
        }
      }
    }
  }
});

test("on Alpe d'Huez, a ship starts again from the last pad it came past, without landing there", async () => {
  const { createPhysics } = await import("../public/physics.js");
  const { map } = maps.find((m) => m.name === "Alpe d'Huez");
  const { climb, stops, circ } = map[4];
  assert.equal(circ.length, 31);
  const mask = new Uint8Array(2016 * 2016);
  const pads = [map[2], ...stops].map(([x, y]) => ({ x: x * 2, py: (y + 31) * 2, x0: x * 2 - 70, x1: x * 2 + 70 }));
  const physics = createPhysics({ mask, pads, options: map[4] });
  const ship = physics.spawn(pads[0], "green");
  // Along the straight from bend a to the next one, this far.
  const fly = (a, t) => {
    const i = 2 * (22 - a),
      at = (k) => (climb[i + k] + (climb[i + k + 2] - climb[i + k]) * t) * 2;
    Object.assign(ship, { x: at(0), y: at(1), vx: 0, vy: 0, dead: 0, land: 0 });
    physics.step(ship, 0, 0, 0);
    return pads.indexOf(ship.home);
  };
  assert.equal(fly(22, 0.5), 0, "still the start");
  assert.equal(fly(21, 0.5), 1, "past bend 21");
  assert.equal(fly(19, 0.5), 2, "there's no pad at bend 19");
  assert.equal(fly(16, 0.5), 3, "past bend 17");
  assert.equal(fly(1, 0.5), stops.length - 1, "past bend 1");
  assert.equal(fly(16, 0.5), 3, "falling back down counts too");
  mask.fill(1);
  assert.equal(physics.step(ship, 0, 0, 0), "crash");
  mask.fill(0);
  for (let i = 0; i < 100; i++) physics.step(ship, 0, 0, 0);
  assert.deepEqual([ship.x, ship.land, pads.indexOf(ship.pad)], [pads[3].x, 1, 3]);
});

test("42 takes 42 circles, out of 83 against an opponent and all of them in a time trial", () => {
  const { map } = maps.find((m) => m.name === "42");
  const { circ, alone } = map[4];
  assert.equal(circ.length, 83);
  assert.equal(alone.length, 42);
  assert.equal(Math.floor(circ.length / 2) + 1, 42);
  // A ship is about 20 long, so no two circles are caught at once.
  for (const list of [circ, alone])
    list.forEach(([x, y], i) => {
      for (const [X, Y] of list.slice(i + 1)) assert.ok(Math.hypot(X - x, Y - y) > 30, `${x},${y} and ${X},${Y} are too close`);
    });
});

test("Seven Seas uses the wraparound map options", () => {
  const seas = maps.find((m) => m.name === "Seven Seas");
  assert.ok(seas, "Seven Seas map should exist");
  assert.ok(seas.map[4].wrap);
  assert.equal(seas.map[4].circ.length, 9);
});

test("NGC 3982 pulls toward its central black hole with radial gravity", () => {
  const galaxy = maps.find((m) => m.name === "NGC 3982");
  assert.ok(galaxy, "NGC 3982 map should exist");
  const [cx, cy, strength, horizon] = galaxy.map[4].radial;
  assert.deepEqual([cx, cy], [1000, 1000]);
  assert.ok(strength > 0);
  assert.ok(horizon > 0);
  assert.ok(galaxy.map[4].torus);
  assert.ok(galaxy.map[4].air);
});

test("Hadrons pushes ships around the ring, never past its speed of light", async () => {
  const { createPhysics } = await import("../public/physics.js");
  const { map } = maps.find((m) => m.name === "Hadrons");
  const fx = map[4],
    [x, y, r] = fx.rings.list[0],
    { c } = fx.rings;
  const physics = createPhysics({ mask: new Uint8Array(2016 * 2016), pads: [], options: fx });
  const spot = (deg) => {
    const a = ((180 + deg) * Math.PI) / 180;
    return { x: 2 * (x + r * Math.cos(a)), py: 2 * (y + r * Math.sin(a)), air: 1 };
  };
  // Holding thrust for half a minute gets close to c but not there.
  const ship = physics.spawn(spot(0));
  let speed = 0;
  for (let i = 0; i < 1800 && !ship.dead; i++) {
    ship.a = physics.ringAt(ship.x, ship.y).angle + Math.PI * 1.5; // always along the ring, clockwise
    physics.step(ship, 0, 0, 1);
    speed = Math.max(speed, Math.hypot(ship.vx, ship.vy));
  }
  assert.ok(speed > 0.8 * c && speed < c, `top speed ${speed}`);
  // The magnets keep a ship in the ring with nobody at the controls.
  const idle = physics.spawn(spot(0));
  for (let i = 0; i < 60 * 120; i++) {
    physics.step(idle, 0, 0, 0);
    const { ring, off } = physics.ringAt(idle.x, idle.y);
    assert.ok(ring === fx.rings.list[0] && Math.abs(off) < 60, `drifted ${off} off the centre line`);
  }
  // Full thrust against a cavity can't stop a ship at rest from being carried through.
  const angle = fx.rings.list[0][4][0],
    slow = physics.spawn(spot(angle)),
    before = physics.ringAt(slow.x, slow.y).angle;
  for (let i = 0; i < 60; i++) {
    slow.a = physics.ringAt(slow.x, slow.y).angle + Math.PI / 2;
    physics.step(slow, 0, 0, 1);
  }
  assert.ok(physics.ringAt(slow.x, slow.y).angle > before);
});

test("Knossos is a different maze every round, always open, and always about as much flying", () => {
  const { map } = maps.find((m) => m.name === "Knossos");
  const N = 9, PITCH = 2016 / N, cell = ([x, y]) => Math.floor(y / PITCH) * N + Math.floor(x / PITCH);
  const seen = new Set(), tours = [];
  for (let layout = 0; layout < 80; layout++) {
    const maze = map[4].vary(layout * 53687091), { circ, stops } = maze[4], open = Array.from({ length: N * N }, () => []);
    const calls = drawCalls(maze);
    assert.deepEqual(drawCalls(map[4].vary(layout * 53687091)), calls, "the same layout gives the same maze");
    assert.equal(maze[4].seed, map[4].seed);
    assert.equal(circ.length, map[4].circ.length);
    seen.add(JSON.stringify(calls));
    for (const { op, args: [, x, y, X, Y] } of calls) {
      assert.equal(op, "P");
      const a = cell([x, y]), b = cell([X, Y]);
      assert.ok(Math.abs(x - X) + Math.abs(y - Y) === PITCH, "passages join neighbouring cells");
      open[a].push(b);
      open[b].push(a);
    }
    const walk = (from) => {
      const steps = new Map([[from, 0]]);
      for (const [c, n] of steps) for (const o of open[c]) if (!steps.has(o)) steps.set(o, n + 1);
      return steps;
    };
    const start = cell(maze[2]), circles = circ.map(cell), pads = [start, ...stops.map(cell)];
    assert.equal(walk(start).size, N * N, "every cell can be reached");
    assert.equal(new Set([...circles, ...pads]).size, circles.length + pads.length, "circles and pads keep apart");
    for (const p of pads) assert.ok(!open[p].includes(p + N), "every pad has a floor");
    // The shortest way through all circles, trying every order.
    const far = new Map([start, ...circles].map((c) => [c, walk(c)]));
    let best = Infinity;
    const visit = (at, left, n) => {
      if (n >= best) return;
      if (!left.length) best = n;
      for (const c of left) visit(c, left.filter((o) => o !== c), n + far.get(at).get(c));
    };
    visit(start, circles, 0);
    tours.push(best);
  }
  assert.equal(seen.size, 80);
  assert.ok(Math.max(...tours) / Math.min(...tours) < 1.25, `${Math.min(...tours)} to ${Math.max(...tours)} cells`);
});

test("Broken Spoke flings ships outwards, in proportion to their distance from the hub", async () => {
  const { createPhysics } = await import("../public/physics.js");
  const { map } = maps.find((m) => m.name === "Broken Spoke");
  const fx = map[4],
    [hx, hy] = fx.spin.map((v) => v * 2);
  const physics = createPhysics({ mask: new Uint8Array(2016 * 2016), pads: [], options: fx });
  assert.deepEqual(physics.gravAt(hx, hy), [0, 0]);
  const near = physics.gravAt(hx + 600, hy)[0],
    far = physics.gravAt(hx - 1800, hy)[0];
  assert.ok(near > 0 && Math.abs(far + 3 * near) < 1e-12);
  // Weightless in the hub, where ships start.
  const ship = physics.spawn({ x: map[2][0] * 2, py: map[2][1] * 2, air: 1 });
  for (let i = 0; i < 600; i++) physics.step(ship, 0, 0, 0);
  assert.deepEqual([ship.x, ship.y], [hx, hy]);
  // Thrust still beats the pull at the rim, with room to spare.
  assert.ok(Math.abs(physics.gravAt(hx, hy + 1880)[1]) < 0.13 * 0.6);
});

test("Monopoles pushes ships from the left pole to the right one, without turning them", async () => {
  const { createPhysics } = await import("../public/physics.js");
  const { map } = maps.find((m) => m.name === "Monopoles");
  const fx = map[4];
  const physics = createPhysics({ mask: new Uint8Array(2016 * 2016), pads: [], options: fx });
  const pull = (x, y) => physics.gravAt(x * 2, y * 2);
  const size = (x, y) => Math.hypot(...pull(x, y));
  // Out of the left face, across the gap, into the right one. The field is the same on both sides, mirrored.
  assert.ok(pull(683, 1250)[1] > 0.05 && pull(1008, 1190)[0] > 0.05 && pull(1333, 1250)[1] < -0.05);
  for (const [x, y] of [[100, 300], [500, 1500], [900, 900]]) {
    const [u, v] = pull(x, y), [U, V] = pull(2016 - x, y);
    assert.ok(Math.abs(u - U) < 1e-12 && Math.abs(v + V) < 1e-12);
  }
  // Nearly weightless at the start. The engine beats the pull everywhere, but only just where it's strongest.
  assert.ok(size(...map[2]) < 0.013);
  let most = 0;
  for (let x = 20; x < 2000; x += 10) for (let y = 20; y < 2000; y += 10) most = Math.max(most, size(x, y));
  assert.ok(most > 0.13 * 0.8 && most < 0.13 * 0.92);
  const ship = physics.spawn({ x: map[2][0] * 2, py: map[2][1] * 2, air: 1 });
  const { a } = ship;
  for (let i = 0; i < 200; i++) physics.step(ship, 0, 0, 0);
  assert.equal(ship.a, a);
  assert.ok(ship.x > map[2][0] * 2);
});

test("ships can rest on all three sides of the right pole of Monopoles and get away again", async () => {
  const { createPhysics } = await import("../public/physics.js");
  const { map } = maps.find((m) => m.name === "Monopoles");
  // The tip of the right pole, as in the game, with a pad on its underside and one on each side.
  const mask = new Uint8Array(2016 * 2016);
  for (let y = 990; y < 1190; y++) mask.fill(1, y * 2016 + 1228, y * 2016 + 1438);
  const pads = [{ mx: 1333, my: 1190, hw: 105, x: 2666, py: 2380, x0: 2456, x1: 2876 }];
  for (const [x, y, hw, side] of map[4].sides) pads.push({ mx: x, my: y, hw, side, x: x * 2, py: y * 2, y0: (y - hw) * 2, y1: (y + hw) * 2 });
  const physics = createPhysics({ mask, pads, options: map[4] });
  const start = { x: map[2][0] * 2, py: map[2][1] * 2, air: 1 };
  assert.deepEqual(pads.map((p) => p.side), [undefined, -1, 1]);
  for (const pad of pads) {
    const [nx, ny] = pad.side ? [pad.side, 0] : [0, 1], nose = Math.atan2(ny, nx);
    // The pull is towards each side, too.
    const [u, v] = physics.gravAt(pad.x + nx * 40, pad.py + ny * 40);
    assert.ok(u * nx + v * ny < 0);
    const arrive = (speed, a) => {
      const ship = Object.assign(physics.spawn(start), { x: pad.x + nx * 40, y: pad.py + ny * 40, vx: -speed * nx, vy: -speed * ny, a });
      for (let i = 0; i < 60 && !ship.dead && !ship.land; i++) physics.step(ship, 0, 0, 0);
      return ship;
    };
    for (const speed of [1, 6, 15]) {
      // Only the angle counts, not the speed.
      for (const lean of [-0.5, 0, 0.5]) assert.ok(arrive(speed, nose + lean).land, `speed ${speed}, leaning ${lean}`);
      for (const lean of [-0.8, 0.8, Math.PI]) assert.ok(arrive(speed, nose + lean).dead, `speed ${speed}, leaning ${lean}`);
    }
    const ship = arrive(1, nose + 0.2);
    assert.ok(ship.land && !ship.dead && ship.pad === pad);
    for (let i = 0; i < 600; i++) physics.step(ship, 0, 0, 0);
    assert.ok(ship.land && Math.abs(Math.sin(ship.a - nose)) < 1e-9); // it has straightened up
    let frames = 0;
    const height = () => (ship.x - pad.x) * nx + (ship.y - pad.py) * ny;
    while (height() < 200 && !ship.dead && frames < 600) { physics.step(ship, 0, 0, 1); frames++; }
    assert.ok(!ship.dead && frames > 60 && frames < 400, `${frames} frames to get away`);
    // After a crash, it starts again from the side it landed on.
    Object.assign(ship, { x: 2666, y: 2100 });
    physics.step(ship, 0, 0, 0);
    assert.ok(ship.dead);
    while (ship.dead) physics.step(ship, 0, 0, 0);
    assert.ok(ship.land && ship.pad === pad && ship.vx === 0 && ship.vy === 0);
    assert.ok(Math.abs((ship.x - pad.x) * nx + (ship.y - pad.py) * ny) < 30);
  }
});

test("Penrose has a black and a purple network, which meet only at the crossings", () => {
  const { map } = maps.find((m) => m.name === "Penrose");
  const { circ, stops, forms } = map[4];
  const { tiles, walls, rim, around } = forms;
  const inside = (p, x, y) => {
    let odd = false;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
      if (p[i + 1] > y !== p[j + 1] > y && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) odd = !odd;
    return odd;
  };
  // Rhombs of two shapes, whose areas have the golden ratio. Both shapes come in both colours.
  const size = (p) => Math.abs((p[2] - p[0]) * (p[7] - p[1]) - (p[3] - p[1]) * (p[6] - p[0]));
  const thin = Math.min(...tiles.flat().map(size)), PHI = (1 + Math.sqrt(5)) / 2;
  for (const list of tiles.slice(0, 2))
    for (const shape of [1, PHI]) assert.ok(list.some((p) => Math.abs(size(p) / thin - shape) < 1e-6));
  assert.ok(tiles.flat().every((p) => [1, PHI].some((shape) => Math.abs(size(p) / thin - shape) < 1e-6)));
  const purple = (x, y) => tiles[1].some((p) => inside(p, x, y));
  // Walk a grid whose steps can't cross any of the given lines.
  const STEP = 12, N = 168;
  const areas = (lines) => {
    const stop = new Set(), at = (k) => k * STEP + 5;
    for (const [x, y, X, Y] of lines)
      for (let c = 0; c < N; c++) {
        const cross = (p, q, P, Q, dir) => {
          const t = (at(c) - p) / (P - p);
          if (t >= 0 && t <= 1) stop.add(`${dir},${c},${Math.floor((q + t * (Q - q) - 5) / STEP)}`);
        };
        cross(y, x, Y, X, "row"); // between two neighbours in row c
        cross(x, y, X, Y, "column");
      }
    const area = new Int32Array(N * N).fill(-1);
    for (let s = 0; s < N * N; s++) {
      if (area[s] >= 0) continue;
      const queue = [s];
      area[s] = s;
      for (const i of queue) {
        const c = i % N, r = Math.floor(i / N);
        for (const [n, there, shut] of [
          [i + 1, c < N - 1, `row,${r},${c}`], [i - 1, c > 0, `row,${r},${c - 1}`],
          [i + N, r < N - 1, `column,${c},${r}`], [i - N, r > 0, `column,${c},${r - 1}`],
        ])
          if (there && area[n] < 0 && !stop.has(shut)) {
            area[n] = s;
            queue.push(n);
          }
      }
    }
    return ([x, y]) => area[Math.round((y - 5) / STEP) * N + Math.round((x - 5) / STEP)];
  };
  const middle = (p) => [(p[0] + p[4]) / 2, (p[1] + p[5]) / 2];
  const [black, violet, crossings] = tiles.map((list) => list.map(middle));
  const solid = [...walls, ...rim], start = map[2];
  const open = areas(solid);
  for (const p of [...circ, ...stops, ...black, ...violet, ...crossings]) assert.equal(open(p), open(start), `${p} can be reached`);
  for (const p of around.flat().map(middle).filter((p) => p.every((n) => n > 5 && n < 2010)))
    assert.notEqual(open(p), open(start), "nobody gets out of the map");
  // With the crossings shut, no area has both colours, and the star in the middle is on its own.
  const edges = (p) => p.map((_, i) => i).filter((i) => i % 2 === 0).map((i) => [p[i], p[i + 1], p[(i + 2) % 8], p[(i + 3) % 8]]);
  const shut = areas([...solid, ...tiles[2].flatMap(edges)]);
  const blacks = new Set(black.map(shut)), violets = new Set(violet.map(shut));
  assert.ok([...blacks].every((a) => !violets.has(a)));
  assert.equal(violet.filter((p) => shut(p) === shut(stops[0])).length, 7);
  // Every crossing touches both colours.
  for (const p of tiles[2]) {
    const beside = edges(p).map(([a, b, c, d]) => [(a + c) / 2, (b + d) / 2]).map(([x, y]) => {
      const [mx, my] = middle(p), l = Math.hypot(x - mx, y - my);
      return purple(x + ((x - mx) / l) * 20, y + ((y - my) / l) * 20);
    });
    assert.ok(beside.includes(true) && beside.includes(false));
  }
  assert.equal(crossings.length, 3);
  assert.equal(circ.length, 15);
  assert.equal(circ.filter((p) => purple(...p)).length, 8);
});

test("On Penrose, the stripes cover half of each crossing and nothing else", async () => {
  const { arrows } = await import("../public/forms.js");
  const { tiles } = maps.find(({ name }) => name === "Penrose").map[4].forms;
  const area = (p) => Math.abs(p.reduce((sum, v, i) => sum + (i % 2 ? 0 : v * p[(i + 3) % p.length] - p[(i + 2) % p.length] * p[i + 1]), 0)) / 2;
  const total = tiles[2].reduce((sum, p) => sum + area(p), 0);
  const within = (p, x, y) => {
    const sides = [0, 2, 4, 6].map((i) => (p[(i + 2) % 8] - p[i]) * (y - p[i + 1]) - (p[(i + 3) % 8] - p[i + 1]) * (x - p[i]));
    return sides.every((s) => s > -1e-3) || sides.every((s) => s < 1e-3);
  };
  for (const kind of [0, 1]) {
    const shapes = arrows({ tiles }, kind, 11);
    for (const s of shapes) for (let i = 0; i < s.length; i += 2) assert.ok(tiles[2].some((p) => within(p, s[i], s[i + 1])));
    const share = shapes.reduce((sum, s) => sum + area(s), 0) / total;
    assert.ok(share > 0.4 && share < 0.6, `${share}`);
  }
});

test("On Penrose, a ship's own area is its side, and in a crossing the one it points at", async () => {
  const { sideOf } = await import("../public/forms.js");
  const { forms } = maps.find(({ name }) => name === "Penrose").map[4];
  const middle = (p) => [(p[0] + p[4]) / 2, (p[1] + p[5]) / 2];
  const side = ([x, y], a = 0) => sideOf(forms, { x: x * 2, y: y * 2, a });
  for (const kind of [0, 1]) for (const p of forms.tiles[kind]) for (const a of [0, 2, 4]) assert.equal(side(middle(p), a), kind);
  for (const p of forms.tiles[2]) {
    const [x, y] = middle(p), seen = new Set();
    for (let i = 0; i < 8; i += 2) {
      const X = (p[i] + p[(i + 2) % 8]) / 2, Y = (p[i + 1] + p[(i + 3) % 8]) / 2;
      const beyond = side([X + (X - x) * 0.2, Y + (Y - y) * 0.2]);
      assert.equal(side([x, y], Math.atan2(Y - y, X - x)), beyond);
      seen.add(beyond);
    }
    assert.equal(seen.size, 2);
  }
});
