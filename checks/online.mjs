import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";

const port = Number(process.env.WRANGLER_PORT || 8787);
const origin = new URL(`http://127.0.0.1:${port}`).origin;
const invite = origin + "/?r=" + randomUUID().slice(0, 8);
const browser = await chromium.launch();
const errors = [];

async function join() {
  // Each new browser context gets a distinct localStorage player ID.
  const page = await browser.newPage();
  const messages = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("websocket", (ws) => {
    ws.on("framereceived", ({ payload }) => messages.push(JSON.parse(payload)));
  });
  await page.route("**/*", (route) => {
    if (new URL(route.request().url()).origin !== origin) return route.abort();
    return route.continue();
  });
  await page.addInitScript(() => {
    window.requestAnimationFrame = () => {};
  });
  await page.goto(invite);
  await page.evaluate(async () => {
    window.game = await import("/game.js");
    game.draw();
  });
  const socket = page.waitForEvent("websocket", { timeout: 5000 });
  await page.keyboard.press("Enter");
  return { page, messages, ws: await socket };
}

async function waitForState(page, expected) {
  await page.waitForFunction((state) => game.state === state, expected, { polling: 50, timeout: 5000 });
}

try {
  const host = await join();
  const guest = await join();
  const players = [host, guest];
  await host.page.waitForFunction(() => document.title.includes("Your friend is here"), null, {
    polling: 50,
    timeout: 5000,
  });
  await host.page.keyboard.press("Enter");
  for (const { page } of players) await waitForState(page, "play");

  const switched = players.map(({ ws }) =>
    ws.waitForEvent("framereceived", {
      predicate: ({ payload }) => JSON.parse(payload).t === "go",
      timeout: 5000,
    }),
  );
  await host.page.evaluate(() => game.changeMap(NAMES.indexOf("Genesis")));
  await Promise.all(switched);
  for (const { page } of players) {
    await page.waitForFunction(() => game.circ.length === 3, null, { polling: 50, timeout: 5000 });
  }
  // Genesis has three circles and a shared spawn. Move two circles to the
  // spawn to trigger normal pickup messages without scripting a flight.
  await host.page.evaluate(() => {
    for (let i = 0; i < 180; i++) game.update();
    for (const circle of game.circ.slice(0, 2)) {
      circle.x = game.P2.x;
      circle.y = game.P2.y;
    }
    game.update();
  });
  for (const { page } of players) await waitForState(page, "over");
  await Promise.all(players.map(({ page }) => page.keyboard.press("r")));
  for (const { page, messages } of players) {
    await waitForState(page, "play");
    await page.evaluate(() => game.draw());
    const rounds = messages.filter((m) => m.t === "go");
    assert.deepEqual(
      rounds.map((m) => m.rid),
      [1, 2, 3],
    );
    assert.equal(rounds[2].map, rounds[1].map);
    assert.deepEqual(rounds[2].wins, [1, 0]);
    assert.equal(messages.filter((m) => m.t === "result").length, 1);
  }
  await guest.page.close();
  await waitForState(host.page, "lobby");
  assert.deepEqual(errors, []);
  console.log("Two-player race, scoring, rematch and disconnect passed.");
} finally {
  await browser.close();
}
