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
    "seed", "wrap", "pads", "circ", "mirror", "duo", "padw", "stops", "wide", "rag", "inv", "radial", "torus", "air", "fineGrid", "extendPads", "tile",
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
    for (const key of ["wrap", "torus", "air", "fineGrid", "extendPads", "tile", "mirror", "duo", "wide", "inv"]) {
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
