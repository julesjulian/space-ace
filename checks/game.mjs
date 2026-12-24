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
    return MAPS.map((map, i) => {
      game.changeMap(i);
      game.draw();
      for (let frame = 0; frame < 6 * 60 * 60 && game.state === "play"; frame++) game.update();
      return {
        name: NAMES[i],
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
  console.log(`Bot finished all ${races.length} races against an idle player.`);
} finally {
  await browser.close();
}
