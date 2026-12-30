import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";

// Training wheels: against a person, then the suggestions while flying alone. Needs `npm run dev`.
const origin = `http://127.0.0.1:${Number(process.env.WRANGLER_PORT || 8787)}`;
const browser = await chromium.launch();
const errors = [];
async function open(url, wheels) {
  const context = await browser.newContext({ viewport: { width: 390, height: 760 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => (new URL(route.request().url()).origin === origin ? route.continue() : route.abort()));
  await page.addInitScript((wheels) => {
    window.requestAnimationFrame = () => {};
    if (wheels == null || localStorage.getItem("sa_country")) return;
    localStorage.setItem("sa_country", "DE");
    localStorage.setItem("sa_tutorial", "done");
    localStorage.setItem("sa_lobby", "off");
    localStorage.setItem("sa_wheels", wheels);
  }, wheels);
  await page.goto(origin + url);
  await page.evaluate(async () => {
    window.game = await import("/game.js");
    game.draw();
  });
  return page;
}
const until = (page, f, arg) => page.waitForFunction(f, arg, { polling: 50, timeout: 5000 });
const shot = async (page, name) => {
  await page.evaluate(() => game.draw());
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const pull = (page) => page.evaluate(() => game.physics.gravAt(0, 0)[1]);
const record = (page) => page.evaluate(() => localStorage.getItem("sa_record"));
const press = async (page, ...keys) => {
  for (const key of keys) await page.keyboard.press(key);
};
try {
  // Against a person, the newbie's setting makes the flight gentler for both, but only the newbie gets bigger circles.
  const invite = `/?r=${randomUUID().slice(0, 8)}&map=fjords`;
  const newbie = await open(invite, 2);
  await press(newbie, "Enter");
  await until(newbie, () => game.state === "lobby");
  const other = await open(invite, 0);
  await press(other, "Enter");
  await until(newbie, () => document.title.includes("Your friend is here"));
  await press(newbie, "Enter");
  for (const page of [newbie, other]) await until(page, () => game.state === "play");
  for (const page of [newbie, other]) assert.equal(await pull(page), 0.015);
  await shot(newbie, "online-newbie-countdown");
  await shot(other, "online-other-countdown");
  const nextTo = (page, d) =>
    page.evaluate((d) => {
      for (let i = 0; i < 181; i++) game.update();
      const c = game.circ[0];
      Object.assign(game.P1, { x: c.x - d, y: c.y, vx: 0, vy: 0, a: -1.2, land: 0, dead: 0 });
      game.update();
    }, d);
  await nextTo(other, 38);
  await other.waitForTimeout(300);
  assert.equal(await other.evaluate(() => game.P1.n), 0);
  await nextTo(newbie, 38);
  await until(newbie, () => game.P1.n === 1);
  await until(other, () => game.P2.n === 1);
  await shot(newbie, "online-newbie");
  await shot(other, "online-other");
  // A change during the race is for the next one, and this one still counts for nobody.
  await newbie.evaluate(() => game.setWheels(0));
  assert.equal(await pull(newbie), 0.015);
  await newbie.evaluate(() => {
    for (const c of game.circ) Object.assign(c, { x: game.P1.x, y: game.P1.y });
    game.update();
  });
  for (const page of [newbie, other]) await until(page, () => game.state === "over");
  await shot(other, "online-other-over");
  for (const page of [newbie, other]) assert.equal(await record(page), null);
  await newbie.waitForTimeout(3100);
  await newbie.evaluate(() => game.draw());
  await press(newbie, "ArrowLeft", "Enter");
  for (const page of [newbie, other]) await until(page, () => game.state === "play");
  for (const page of [newbie, other]) assert.equal(await pull(page), 0.03);
  await newbie.close();
  await other.close();

  // Alone, the game suggests a step after eight crashes without a circle, and yes starts over with it.
  const solo = await open("/?mode=bot&map=fjords", 0);
  const crash = (n) =>
    solo.evaluate((n) => {
      for (let i = 0; i < 181; i++) game.update();
      for (let k = 0; k < n; k++) {
        Object.assign(game.P1, { x: 4031, y: 5, land: 0, dead: 0 });
        game.update();
      }
      game.P1.dead = 0;
      game.draw();
    }, n);
  const line = solo.locator("#coach");
  await crash(7);
  assert.equal(await line.isVisible(), false);
  await crash(1);
  await line.filter({ hasText: "Try Small?" }).waitFor({ timeout: 2000 });
  await shot(solo, "coach-up");
  await line.getByRole("button", { name: "Yes" }).click();
  assert.equal(await pull(solo), 0.0225);
  await solo.evaluate(() => game.draw());
  assert.equal(await line.isVisible(), false);
  // The wheels collect circles too, as soon as they touch one. The ship itself is still too far away here.
  const touch = (wheels, d) =>
    solo.evaluate(([wheels, d]) => {
      game.setWheels(wheels);
      for (let i = 0; i < 181; i++) game.update();
      const c = game.circ[0];
      Object.assign(game.P1, { x: c.x - d, y: c.y, vx: 0, vy: 0, a: -Math.PI / 2, land: 0, dead: 0 });
      game.update();
      return game.P1.n;
    }, [wheels, d]);
  assert.deepEqual([await touch(3, 64), await touch(3, 72), await touch(1, 38), await touch(0, 38)], [1, 0, 1, 0]);
  await solo.evaluate(() => game.setWheels(1));
  // Two wins, and it suggests taking them off.
  for (let k = 0; k < 2; k++) {
    await solo.evaluate(() => {
      for (let i = 0; i < 181; i++) game.update();
      game.P1.n = game.need;
      game.update();
      game.draw();
    });
    assert.equal(await line.isVisible(), k === 1);
    if (k === 1) break;
    await solo.evaluate(() => game.changeMap(NAMES.indexOf("Fjords")));
  }
  await solo.waitForTimeout(3200);
  await shot(solo, "coach-off");
  await line.getByRole("button", { name: "No" }).click();
  await solo.evaluate(() => game.draw());
  assert.equal(await line.isVisible(), false);
  assert.equal(await solo.evaluate(() => game.state), "over");
  assert.equal(await record(solo), null);
  // A new player starts on the largest ones, in the tutorial too, and the setting stays.
  const beginner = await open("/", null);
  const saved = (page) => page.evaluate(() => localStorage.getItem("sa_wheels"));
  assert.equal(await saved(beginner), null);
  await beginner.locator("#country input").fill("France");
  await press(beginner, "Enter");
  // Learn to fly, with the controls it suggests. Drawing puts the list of countries away.
  for (let i = 0; i < 2; i++) {
    await beginner.evaluate(() => game.draw());
    await press(beginner, "Enter");
  }
  await until(beginner, () => game.state === "play" && game.mode === "learn");
  assert.equal(await saved(beginner), "3");
  assert.ok(Math.abs((await pull(beginner)) - 0.0105) < 1e-9);
  await shot(beginner, "learn-wheels");
  // Skipping the tutorial skips them. The settings bring them back, and so does a yes after many crashes.
  const skipper = await open("/", null);
  const texts = (page) => page.evaluate(() => {
    const all = new Map(), { fillText } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.fillText = function (s, x, y, ...rest) {
      const at = this.getTransform().transformPoint({ x, y }), r = this.canvas.getBoundingClientRect();
      all.set(s, [r.left + (at.x / this.canvas.width) * r.width, r.top + (at.y / this.canvas.height) * r.height]);
      return fillText.call(this, s, x, y, ...rest);
    };
    game.draw();
    CanvasRenderingContext2D.prototype.fillText = fillText;
    return [...all];
  });
  const tap = async (page, s) => {
    const at = new Map(await texts(page)).get(s);
    assert.ok(at, `"${s}" is not on the screen`);
    await page.touchscreen.tap(at[0], at[1] - 4);
  };
  await skipper.locator("#country input").fill("France");
  await press(skipper, "Enter");
  await tap(skipper, "Skip");
  await until(skipper, () => game.state === "menu");
  assert.equal(await saved(skipper), null);
  await tap(skipper, "⚙ Settings");
  await until(skipper, () => game.state === "settings");
  await shot(skipper, "settings-wheels");
  await tap(skipper, "Medium");
  assert.equal(await saved(skipper), "2");
  await tap(skipper, "Off");
  assert.equal(await saved(skipper), "0");
  await tap(skipper, "Back");
  await tap(skipper, "▶ Race the bot");
  await until(skipper, () => game.state === "play");
  await skipper.evaluate(() => {
    game.changeMap(NAMES.indexOf("Fjords"));
    for (let i = 0; i < 181; i++) game.update();
    for (let k = 0; k < 8; k++) {
      Object.assign(game.P1, { x: 4031, y: 5, land: 0, dead: 0 });
      game.update();
    }
    game.draw();
  });
  await skipper.locator("#coach").filter({ hasText: "Try Large?" }).waitFor({ timeout: 2000 });
  await skipper.locator("#coach").getByRole("button", { name: "Yes" }).click();
  assert.equal(await saved(skipper), "3");
  // A link that names a setting wins over that, and isn't kept.
  const linked = await open("/?mode=bot&map=fjords&wheels=1", null);
  await linked.locator("#country input").fill("France");
  await press(linked, "Enter");
  await until(linked, () => game.state === "play");
  assert.equal(await pull(linked), 0.0225);
  assert.equal(await saved(linked), null);
  // Whoever knows the game already keeps the real one.
  const old = await open("/?mode=bot&map=fjords", null);
  await old.evaluate(() => { localStorage.setItem("sa_country", "DE"); localStorage.removeItem("sa_wheels"); });
  await old.reload();
  await old.evaluate(async () => { window.game = await import("/game.js"); });
  assert.equal(await pull(old), 0.03);
  assert.deepEqual(errors, []);
  console.log("Training wheels: agreed with an opponent, counted for nobody, and suggested when they'd help.");
} finally {
  await browser.close();
}
