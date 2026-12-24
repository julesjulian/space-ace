import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== "http://localhost") return route.abort();
    const path = fileURLToPath(new URL("../public" + url.pathname, import.meta.url));
    return route.fulfill({ path });
  });
  // Run the game clock manually so a six-minute race takes only a few seconds.
  await page.addInitScript(() => { window.requestAnimationFrame = () => {}; });
  await page.goto("http://localhost/index.html");
  assert.deepEqual(errors, []);
  const races = await page.evaluate(() => MAPS.map((_, i) => {
    mode = "bot";
    newRound(i);
    state = "play";
    cd = 0;
    draw();
    for (let frame = 0; frame < 6 * 60 * 60 && state === "play"; frame++) update();
    return { name: NAMES[i], score: P2.n, need, circles: circ.length };
  }));
  assert.ok(races.length > 0);
  for (const race of races) {
    assert.ok(race.score >= race.need, `${race.name}: bot stalled at ${race.score}/${race.need}`);
  }
  assert.deepEqual(errors, []);
  console.log(`Bot finished all ${races.length} races against an idle player.`);
} finally {
  await browser.close();
}
