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
    localStorage.setItem("sa_country", "DE");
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
  // The race counts once for each player, as a win for one and a loss for the other.
  for (const [{ page }, humans] of [[host, [1, 0]], [guest, [0, 1]]]) {
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("sa_record"))), { bot: [0, 0], humans });
  }
  // Rematch and Next Map can be chosen once the result has been up for three seconds.
  await host.page.waitForTimeout(3100);
  await host.page.evaluate(() => game.draw());
  assert.equal(await host.page.locator("#post-rematch").innerText(), "REMATCH");
  for (const { page } of players) {
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Enter");
  }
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
  // Alhambra starts the two players on separate ledges. The first network
  // updates must leave both remote ships exactly where they were drawn.
  await host.page.evaluate(() => game.changeMap(NAMES.indexOf("Alhambra")));
  for (const { page } of players) {
    await page.waitForFunction(() => game.pads.length === 6, null, { polling: 50, timeout: 5000 });
  }
  const positions = players.map(({ ws }) =>
    ws.waitForEvent("framereceived", {
      predicate: ({ payload }) => JSON.parse(payload).t === "s",
      timeout: 5000,
    }),
  );
  for (const { page } of players) {
    await page.evaluate(() => {
      const { x, y, a } = game.P2;
      window.spawnPose = [x, y, a];
      for (let i = 0; i < 183; i++) game.update();
    });
  }
  await Promise.all(positions);
  for (const { page } of players) {
    const { spawn, current } = await page.evaluate(() => {
      for (let i = 0; i < 60; i++) game.update();
      const { x, y, a, dead } = game.P2;
      return { spawn: window.spawnPose, current: [x, y, a, dead] };
    });
    assert.deepEqual(current, [...spawn, 0]);
  }
  const shot = async (page, name) => {
    if (!process.env.SHOTS) return;
    await page.evaluate(() => game.draw());
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };
  const press = async ({ page }, ...keys) => {
    for (const key of keys) await page.keyboard.press(key);
  };
  // Giving up is the third line of the menu. Before the first circle, it's a withdrawal.
  const giveUp = ["ArrowDown", "ArrowDown", "Enter"];
  await press(guest, "KeyM");
  await shot(guest.page, "withdraw-menu");
  await press(guest, ...giveUp);
  for (const { page, messages } of players) {
    await waitForState(page, "over");
    assert.equal(messages.at(-1).t, "withdrawn");
  }
  if (process.env.SHOTS) await host.page.waitForTimeout(1600);
  await shot(host.page, "opponent-withdrew");
  // Changing the map or leaving is neutral before the first circle, and resigning after it.
  const records = async (expected) => {
    for (const [i, { page }] of players.entries()) {
      await page.waitForFunction((want) => JSON.stringify(JSON.parse(localStorage.getItem("sa_record")).humans) === want, JSON.stringify(expected[i]), { polling: 50, timeout: 5000 });
    }
  };
  const goes = ({ messages }) => messages.filter((m) => m.t === "go").length;
  const changeMap = async (player, name) => {
    const before = players.map(goes);
    await player.page.evaluate((name) => game.changeMap(NAMES.indexOf(name)), name);
    for (const [i, player] of players.entries()) {
      while (goes(player) === before[i]) await player.page.waitForTimeout(50);
      await waitForState(player.page, "play");
    }
  };
  // Both players fly the same maze, and the next round has another one.
  const mazes = [];
  for (let k = 0; k < 2; k++) {
    await changeMap(host, "Knossos");
    const [a, b] = await Promise.all(players.map(({ page }) => page.evaluate(() => {
      let walls = "";
      for (let y = 8; y < 4032; y += 32) for (let x = 8; x < 4032; x += 32) walls += game.physics.solid(x, y) ? 1 : 0;
      return JSON.stringify([walls, game.circ.map((c) => [c.x, c.y]), game.pads.map((p) => [p.x, p.py])]);
    })));
    assert.equal(a, b);
    mazes.push(a);
  }
  assert.notEqual(mazes[0], mazes[1]);
  // The host collects one of Genesis's three circles, and both players see it.
  const collectOne = async () => {
    await host.page.evaluate(() => {
      for (let i = 0; i < 180; i++) game.update();
      Object.assign(game.circ[0], { x: game.P1.x, y: game.P1.y });
      game.update();
    });
    for (const { page } of players) await page.waitForFunction(() => game.P1.n + game.P2.n === 1, null, { polling: 50, timeout: 5000 });
  };
  await changeMap(host, "Genesis");
  await changeMap(guest, "Genesis");
  await records([[1, 0], [0, 1]]);
  // The first circle goes while the guest has the menu open: a tap meant for Withdraw does nothing, a later one resigns.
  await press(guest, "KeyM");
  await collectOne();
  await press(guest, ...giveUp);
  await guest.page.waitForTimeout(800);
  assert.equal(await guest.page.evaluate(() => game.state), "play");
  await shot(guest.page, "resign-menu");
  await press(guest, "Enter");
  for (const { page } of players) await waitForState(page, "over");
  await records([[2, 0], [0, 2]]);
  await changeMap(host, "Genesis");
  await collectOne();
  await changeMap(host, "Genesis");
  await records([[2, 1], [1, 2]]);
  await collectOne();
  for (const key of ["KeyM", "ArrowUp", "Enter"]) await guest.page.keyboard.press(key);
  await waitForState(guest.page, "menu");
  await waitForState(host.page, "lobby");
  await records([[3, 1], [1, 3]]);
  // Each race counted on the map it was flown on, also when it ended by changing the map. The one
  // called off on Alhambra isn't there.
  for (const [{ page }, genesis] of [[host, [3, 1]], [guest, [1, 3]]]) {
    const maps = await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem("sa_record_maps"));
      return Object.fromEntries(Object.entries(saved).map(([seed, r]) => [NAMES[MAPS.findIndex((m) => m[4].seed == seed)], r.humans]));
    });
    assert.deepEqual(maps, { Genesis: genesis });
  }
  await shot(host.page, "opponent-left");
  await guest.page.close();
  await waitForState(host.page, "lobby");
  assert.deepEqual(errors, []);
  console.log("Two-player race, scoring, rematch, withdrawing, resigning and disconnect passed.");
} finally {
  await browser.close();
}
