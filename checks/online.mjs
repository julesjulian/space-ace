import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";

const port = Number(process.env.WRANGLER_PORT || 8787);
const origin = new URL(`http://127.0.0.1:${port}`).origin;
const invite = origin + "/?r=" + randomUUID().slice(0, 8);
const browser = await chromium.launch();
const errors = [];

async function join(url = invite, keys = ["Enter"]) {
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
  await page.goto(url);
  await page.evaluate(async () => {
    window.game = await import("/game.js");
    game.draw();
  });
  const socket = page.waitForEvent("websocket", { timeout: 5000 });
  for (const key of keys) await page.keyboard.press(key);
  return { page, messages, ws: await socket };
}

async function waitForState(page, expected) {
  await page.waitForFunction((state) => game.state === state, expected, { polling: 50, timeout: 5000 });
}

// During a race, one player asks for a map and the other answers.
const mapAsk = (player) => player.page.locator("#map-ask");
const says = (player, text) => mapAsk(player).filter({ hasText: text }).waitFor({ timeout: 5000 });
async function askMap(player, other, name) {
  await player.page.evaluate((name) => game.changeMap(NAMES.indexOf(name)), name);
  await says(player, "has been asked to");
  await says(other, /wants to (switch to|restart)/);
}
const answer = (player, label) => mapAsk(player).getByRole("button", { name: label }).click();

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
  await askMap(host, guest, "Genesis");
  await answer(guest, "Accept");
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
  await askMap(host, guest, "Alhambra");
  await answer(guest, "Accept");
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
  // Leaving is neutral before the first circle, and resigning after it. An agreed change of map is always neutral.
  const records = async (expected) => {
    for (const [i, { page }] of players.entries()) {
      await page.waitForFunction((want) => JSON.stringify(JSON.parse(localStorage.getItem("sa_record")).humans) === want, JSON.stringify(expected[i]), { polling: 50, timeout: 5000 });
    }
  };
  const goes = ({ messages }) => messages.filter((m) => m.t === "go").length;
  const changeMap = async (player, name) => {
    const before = players.map(goes);
    // Once a race is over, either player can pick the next map without asking.
    if (await player.page.evaluate(() => game.state === "play")) {
      const other = player === host ? guest : host;
      await askMap(player, other, name);
      await answer(other, "Accept");
    } else await player.page.evaluate((name) => game.changeMap(NAMES.indexOf(name)), name);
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
  // On Penrose, flying out of a crossing turns the world for both players, and only one side's circles are left.
  await changeMap(host, "Penrose");
  const worlds = async (expected) => {
    for (const { page } of players) await page.waitForFunction((side) => game.circ.every((c) => c.off === (c.side !== side)), expected, { polling: 50, timeout: 5000 });
  };
  await worlds(0);
  const fly = ({ page }, side) => page.evaluate((side) => {
    for (let i = 0; i < 180; i++) game.update();
    const { tiles } = MAPS[NAMES.indexOf("Penrose")][4].forms;
    for (const [p] of [tiles[2], tiles[side]]) {
      Object.assign(game.P1, { x: p[0] + p[4], y: p[1] + p[5], vx: 0, vy: 0, land: 0 });
      game.update();
    }
  }, side);
  await fly(host, 1);
  await worlds(1);
  await shot(guest.page, "world-turned");
  await fly(guest, 0);
  await worlds(0);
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
  // Declined, taken back or accepted, a question about the map costs nobody the race.
  const rounds = goes(host);
  await askMap(host, guest, "Seven Seas");
  await shot(guest.page, "map-asked");
  await shot(host.page, "map-asking");
  await answer(guest, "Decline");
  await says(host, "would like to finish the race on this map");
  await shot(host.page, "map-declined");
  await mapAsk(guest).waitFor({ state: "hidden" });
  await askMap(guest, host, "Sands");
  await answer(guest, "Cancel");
  await mapAsk(host).waitFor({ state: "hidden" });
  assert.equal(goes(host), rounds);
  for (const { page } of players) assert.deepEqual(await page.evaluate(() => [game.state, game.P1.n + game.P2.n]), ["play", 1]);
  await changeMap(host, "Genesis");
  for (const player of players) await mapAsk(player).waitFor({ state: "hidden" });
  await records([[2, 0], [0, 2]]);
  await collectOne();
  for (const key of ["KeyM", "ArrowUp", "Enter"]) await guest.page.keyboard.press(key);
  await waitForState(guest.page, "menu");
  await waitForState(host.page, "lobby");
  await records([[3, 0], [0, 3]]);
  // Each race counted on the map it was flown on, and the ones called off or
  // left for another map aren't there.
  for (const [{ page }, genesis] of [[host, [3, 0]], [guest, [0, 3]]]) {
    const maps = await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem("sa_record_maps"));
      return Object.fromEntries(Object.entries(saved).map(([seed, r]) => [NAMES[MAPS.findIndex((m) => m[4].seed == seed)], r.humans]));
    });
    assert.deepEqual(maps, { Genesis: genesis });
  }
  await shot(host.page, "opponent-left");
  await guest.page.close();
  await waitForState(host.page, "lobby");

  // Challenge a friend on a particular map: pick it in the waiting room, and the link you share carries it.
  const tap = (page, y) => page.evaluate((y) => {
    const c = document.getElementById("c"), r = c.getBoundingClientRect();
    c.dispatchEvent(new PointerEvent("pointerdown", {
      clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 + ((y - 300) * r.height) / game.H, bubbles: true,
    }));
  }, y);
  const peers = async (player, map) => {
    while (player.messages.findLast((m) => m.t === "peer")?.map !== map) await player.page.waitForTimeout(50);
  };
  const share = async ({ page }) => {
    await page.evaluate(() => {
      navigator.share = async ({ url }) => { window.shared = url; };
    });
    await tap(page, 390);
    return page.evaluate(() => window.shared);
  };
  const first = ({ messages }) => messages.find((m) => m.t === "go").map;
  const nameOf = (player) => player.page.evaluate((i) => NAMES[i], first(player));
  const ann = await join(origin, ["ArrowDown", "ArrowDown", "Enter"]);
  await peers(ann, null);
  await shot(ann.page, "pick-any");
  assert.equal(new URL(await share(ann)).searchParams.get("map"), null);
  // Backing out of the list changes nothing, and closes it.
  await tap(ann.page, 325);
  await shot(ann.page, "pick-list");
  await press(ann, "Escape", "Escape");
  await waitForState(ann.page, "menu");
  const bob = await join(origin, ["ArrowDown", "ArrowDown", "Enter"]);
  await peers(bob, null);
  const wanted = await bob.page.evaluate(() => NAMES.indexOf("L'Hexagone"));
  await tap(bob.page, 325);
  // The list opens on "Any map", below the maps in alphabetical order.
  const up = await bob.page.evaluate(() => NAMES.length - 1 - [...NAMES].sort((a, b) => a.localeCompare(b)).indexOf("L'Hexagone"));
  await press(bob, "ArrowUp", ...Array(up).fill("ArrowLeft"), "Enter");
  await peers(bob, wanted);
  await shot(bob.page, "picked");
  const link = await share(bob);
  assert.equal(new URL(link).searchParams.get("map"), "lhexagone");
  const cat = await browser.newPage();
  await cat.addInitScript(() => localStorage.setItem("sa_country", "DE"));
  await cat.goto(link);
  await cat.evaluate(async () => { window.game = await import("/game.js"); });
  assert.equal(await cat.evaluate(() => game.state), "join");
  await shot(cat, "invited");
  await cat.close();
  const dan = await join(link);
  await peers(dan, wanted);
  await shot(dan.page, "guest-waiting");
  await shot(bob.page, "friend-here");
  await press(bob, "Enter");
  for (const player of [bob, dan]) {
    await waitForState(player.page, "play");
    assert.equal(await nameOf(player), "L'Hexagone");
  }
  // With nobody in the room, the link alone is enough.
  const code = randomUUID().slice(0, 8);
  const eve = await join(`${origin}/?r=${code}&map=seven-seas`);
  const fay = await join(`${origin}/?r=${code}&map=genesis`);
  await peers(fay, await fay.page.evaluate(() => NAMES.indexOf("Seven Seas")));
  await press(eve, "Enter");
  await waitForState(fay.page, "play");
  assert.equal(await nameOf(fay), "Seven Seas");
  // On Fission, both see the same grey ships. Eve has the first seat, so her page flies them.
  const pair = [eve, fay];
  await askMap(eve, fay, "Fission");
  await answer(fay, "Accept");
  for (const { page } of pair) await page.waitForFunction(() => NAMES[game.map] === "Fission", null, { polling: 50, timeout: 5000 });
  for (const { page } of pair) await page.evaluate(() => { Math.random = () => 0.5; for (let i = 0; i < 180; i++) game.update(); }); // no ship splits by itself
  const both = async () => {
    for (let i = 0; i < 5; i++)
      for (const { page } of pair) {
        await page.evaluate(() => { for (let i = 0; i < 3; i++) { game.P1.vy -= 0.03; game.update(); } });
        await page.waitForTimeout(20);
      }
  };
  const put = ({ page }, x, y) => page.evaluate(([x, y]) => Object.assign(game.P1, { x, y, vx: 0, vy: 0 }), [x, y]);
  const greys = ({ page }) => page.evaluate(() => game.fission.greys.map((s) => s.id).sort((a, b) => a - b).join());
  const same = async (ids) => assert.deepEqual([await greys(eve), await greys(fay)], [ids, ids]);
  // They start flying at each other and touch, and each makes a grey ship.
  for (let i = 0; i < 4; i++) await both();
  await same("3,4");
  for (const player of pair) assert.ok(await player.page.evaluate(() => Math.abs(game.P1.vx) > 2.8), "nobody is knocked off course");
  // So does each one's circle.
  for (const [{ page }, i] of [[eve, 1], [fay, 2]]) {
    await page.evaluate((i) => { const { x, y } = game.circ[i]; Object.assign(game.P1, { x, y, vx: 0, vy: 0 }); game.update(); }, i);
    await both();
  }
  await same("3,4,5,6");
  await shot(fay.page, "fission");
  // A grey ship collects a circle, which moves on both pages.
  const circle = ({ page }) => page.evaluate(() => [game.circ[0].x, game.circ[0].y, game.P1.n + game.P2.n].join());
  const old = await circle(fay);
  await eve.page.evaluate(() => {
    let n = 1;
    Math.random = () => (n = (n * 16807) % 2147483647) / 2147483647;
    const [s] = game.fission.greys, { x, y } = game.circ[0];
    Object.assign(s, { x, y, vx: 0, vy: 0 });
    game.update();
  });
  await both();
  assert.notEqual(await circle(fay), old);
  assert.equal(await circle(fay), await circle(eve));
  // Fay crashes, and two grey ships come out of it on both pages.
  const ids = async (player) => (await greys(player)).split(",");
  const before = await ids(eve);
  await eve.page.evaluate(() => { Math.random = () => 0.5; });
  await put(fay, 1195, 1600); // the left wall of the core
  await both();
  assert.equal((await ids(eve)).filter((id) => !before.includes(id)).length, 2);
  assert.deepEqual(await ids(fay), await ids(eve));

  assert.deepEqual(errors, []);
  console.log("Two-player race, scoring, rematch, changing the map, withdrawing, resigning and disconnect passed.");
} finally {
  await browser.close();
}
