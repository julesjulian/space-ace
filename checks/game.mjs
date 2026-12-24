import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "http://localhost") return route.abort();
    const path = fileURLToPath(new URL("../public" + url.pathname, import.meta.url));
    return route.fulfill({ path });
  });
  // Run the game clock manually so a six-minute race takes only a few seconds.
  await page.addInitScript(() => {
    window.requestAnimationFrame = () => {};
  });
  await page.goto("http://localhost/index.html");
  assert.deepEqual(errors, []);
  const races = await page.evaluate(async () => {
    const game = await import("/game.js");
    const probe = document.createElement("canvas").getContext("2d");
    return MAPS.map((map, i) => {
      game.changeMap(i);
      game.draw();
      const { physics, pads, openPath } = game;
      for (const pad of pads) {
        const label = NAMES[i] + " pad " + pad.mx + "," + pad.my;
        // Sample both sides of the visible edge and the rebuilt collision mask,
        // including the first and last columns and the upside-down pads.
        for (let x = pad.mx - pad.hw + 0.5; x < pad.mx + pad.hw; x++) {
          for (const side of [-1, 1]) {
            const y = pad.my + side * physics.GD * 0.05;
            const open = probe.isPointInPath(openPath, x, y, "evenodd");
            if (open !== (side < 0) || Boolean(physics.solid(x * 2, y * 2)) !== (side > 0)) {
              throw new Error(label + " is uneven at x=" + x);
            }
          }
        }
        if (NAMES[i] === "All Hallows") {
          // The pumpkin should meet both ends of the strip without a vertical step.
          for (const side of [-1, 1]) {
            const x = pad.mx + side * (pad.hw + 0.5);
            if (!probe.isPointInPath(openPath, x, pad.my - 0.25, "evenodd") ||
                probe.isPointInPath(openPath, x, pad.my + 0.25, "evenodd")) {
              throw new Error(label + " has a step at x=" + x);
            }
          }
        }
        if (map[4].wide && pad === pads[0]) {
          if (pad.hw <= 35) throw new Error(label + " is no wider than a standard pad");
          // A straight wall meets each end. A step or crag would cross one of
          // these rays between the corner and the surrounding slope.
          for (const side of [-1, 1]) {
            const edge = pad.mx + side * pad.hw;
            for (let deg = 5; deg < 360; deg += 10) {
              const a = deg * Math.PI / 180;
              const open = (r) => probe.isPointInPath(openPath, edge + r * Math.cos(a), pad.my + r * Math.sin(a), "evenodd");
              if (open(1) !== open(10)) throw new Error(label + " has a step near x=" + edge);
            }
          }
        }
        const ship = physics.spawn(pad, "green");
        const { x, y, a } = ship;
        for (let frame = 0; frame < 60 * 60; frame++) {
          physics.step(ship, 0, 0, 0);
          if (ship.dead || !ship.land || ship.x !== x || ship.y !== y || ship.a !== a || ship.vx || ship.vy) {
            throw new Error(label + " moved or crashed while parked at frame " + frame);
          }
        }
        for (let frame = 0; frame < 15; frame++) {
          physics.step(ship, 0, 0, 1);
          if (ship.dead || ship.land || ship.vy * physics.GD >= 0) {
            throw new Error(label + " failed to lift off at frame " + frame);
          }
        }
      }
      for (let frame = 0; frame < 6 * 60 * 60 && game.state === "play"; frame++) game.update();
      return {
        name: NAMES[i],
        pads: pads.length,
        score: game.P2.n,
        need: game.need,
        circles: game.circ.length,
        expected: map[4].circ?.length ?? 13,
      };
    });
  });
  assert.ok(races.length > 0);
  for (const race of races) {
    assert.equal(race.circles, race.expected, race.name);
    assert.ok(race.score >= race.need, `${race.name}: bot stalled at ${race.score}/${race.need}`);
  }
  assert.deepEqual(errors, []);
  console.log(`Checked alignment, idle stability and takeoff on ${races.reduce((total, race) => total + race.pads, 0)} pads.`);
  console.log(`Bot finished all ${races.length} races against an idle player.`);
} finally {
  await browser.close();
}
