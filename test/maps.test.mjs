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
    "seed", "wrap", "pads", "circ", "mirror", "duo", "padw", "stops", "wide", "rag", "inv", "radial", "torus", "air", "fineGrid", "extendPads", "tile", "rings", "heading", "thrust", "vary", "spin", "dim",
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
    for (const key of ["wrap", "torus", "air", "fineGrid", "extendPads", "tile", "mirror", "duo", "wide", "inv", "dim"]) {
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
