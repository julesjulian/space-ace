import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const origin = "http://127.0.0.1:" + Number(process.env.WRANGLER_PORT || 8787);
const browser = await chromium.launch();
const errors = [];

// Each page is another player: a new context has its own localStorage player ID.
async function open(country, viewport) {
  const context = await browser.newContext({ viewport, hasTouch: viewport.width < 900 });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  );
  await page.addInitScript((c) => localStorage.setItem("sa_country", c), country);
  await page.goto(origin);
  await page.evaluate(async () => {
    window.game = await import("/game.js");
    // The second line of the menu.
    const c = document.getElementById("c"), r = c.getBoundingClientRect();
    c.dispatchEvent(new PointerEvent("pointerdown", {
      clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 + ((346 - 300) * r.height) / game.H, bubbles: true,
    }));
  });
  assert.equal(await page.evaluate(() => game.mode), "time");
  return page;
}
// Fly the first map for a while, then catch everything at once.
async function finish(page, frames) {
  const answer = page.waitForResponse((r) => r.url().includes("/times") && r.request().method() === "POST");
  await page.evaluate((frames) => {
    game.changeMap(0);
    for (let i = 0; i < 180 + frames - 1; i++) game.update();
    game.P1.n = game.circ.length;
    game.update();
  }, frames);
  const response = await answer;
  assert.equal(response.status(), 200);
  return response.json();
}
const shot = async (page, name) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

try {
  const ann = await open("DE", { width: 1000, height: 700 });
  await finish(ann, 1500);
  const bob = await open("FR", { width: 390, height: 750 });
  const second = await finish(bob, 1200);
  const place = ({ top }) => top.findIndex((t) => t.now);
  assert.equal(second.top[place(second)].c, "FR");
  assert.ok(!JSON.stringify(second).includes(await bob.evaluate(() => localStorage.getItem("sa_pid"))));
  await bob.waitForTimeout(1700);
  await shot(bob, "ranking-phone");
  // A slower run is added, and doesn't push the faster one down.
  const again = await finish(bob, 1800);
  assert.ok(place(again) < 0 || again.top[place(again)].f === 1800);
  assert.deepEqual(again.top[place(second)], { c: "FR", f: 1200, you: 1 });
  await finish(ann, 1400);
  await ann.waitForTimeout(1700);
  await shot(ann, "ranking-wide");
  await ann.waitForTimeout(1500);
  assert.equal(await ann.locator("#post-rematch").innerText(), "RESTART", "there's no opponent to rematch");
  await shot(ann, "time-buttons");
  // Restart is the default, so Enter flies the same map again.
  assert.match(await ann.locator("#post-rematch").getAttribute("class"), /selected/);
  const circles = await ann.evaluate(() => game.circ.map((c) => [c.x, c.y]));
  await ann.keyboard.press("Enter");
  assert.equal(await ann.evaluate(() => game.state), "play");
  assert.deepEqual(await ann.evaluate(() => game.circ.map((c) => [c.x, c.y])), circles);
  await ann.evaluate(() => game.changeMap(0));
  await ann.waitForTimeout(500);
  await shot(ann, "world-best");
  // Restart, the first line of the in-game menu, flies the same map again from zero.
  await ann.evaluate(() => { for (let i = 0; i < 400; i++) game.update(); game.P1.n = 2; });
  const before = await ann.evaluate(() => game.circ.length);
  await ann.keyboard.press("KeyM");
  await ann.waitForTimeout(100);
  await shot(ann, "time-menu");
  await ann.keyboard.press("Enter");
  assert.deepEqual(await ann.evaluate(() => [game.state, game.P1.n, game.circ.length]), ["play", 0, before]);
  // The Hall of Fame, the fourth line of the main menu, has the record on every map and marks the holder's own.
  const record = (await (await fetch(origin + "/times?map=13")).json()).top[0];
  for (const [page, name] of [[ann, "fame-wide"], [bob, "fame-phone"]]) {
    await page.reload();
    await page.evaluate(async () => { window.game = await import("/game.js"); });
    const answer = page.waitForResponse((r) => r.url().includes("/times?pid="));
    const tap = (dy) => page.evaluate((dy) => {
      const c = document.getElementById("c"), r = c.getBoundingClientRect();
      c.dispatchEvent(new PointerEvent("pointerdown", {
        clientX: r.left + r.width / 2, clientY: r.top + (dy * r.height) / game.H, bubbles: true,
      }));
    }, dy);
    const H = await page.evaluate(() => game.H);
    await tap(H / 2 + 446 - 300);
    assert.equal(await page.evaluate(() => game.state), "fame");
    const { records, medals } = await (await answer).json();
    assert.ok(medals.some((m) => m.c === record.c && m.g > 0), "the record's country has its gold");
    assert.deepEqual([records[13].c, records[13].f], [record.c, record.f]);
    await page.waitForTimeout(300);
    await shot(page, name);
    // The medals are the second tab, by tap or arrow key, and the next visit starts with the records again.
    const tab = () => page.evaluate(() => game.fameTab);
    assert.equal(await tab(), "records");
    // The arrow keys follow the layout: columns, then down to the tabs, then Back.
    const { rows, n } = await page.evaluate(() => ({ rows: game.fameLayout().rows, n: game.MAP_ORDER.length }));
    const lastCol = (Math.ceil(n / rows) - 1) * rows;
    const press = async (key, times = 1) => {
      for (let i = 0; i < times; i++) await page.keyboard.press("Arrow" + key);
      return page.evaluate(() => game.fameSel);
    };
    assert.equal(await press("Left"), 0);
    assert.equal(await press("Right"), rows);
    assert.equal(await press("Down"), rows + 1);
    const end = Math.min(2 * rows, n) - 1; // the second column is the last one on a phone, and can be shorter
    assert.equal(await press("Down", end - rows - 1), end);
    assert.equal(await press("Right", 9), n - 1, "a shorter last column takes you to its end");
    assert.equal(await press("Up", 99), lastCol);
    assert.equal(await press("Left", 9), 0);
    assert.equal(await tab(), "records");
    assert.equal(await press("Down", rows), "tabs");
    assert.equal(await press("Up"), rows - 1);
    await press("Down");
    await press("Right");
    assert.equal(await tab(), "medals");
    assert.equal(await press("Up"), "tabs", "there's nothing to pick among the medals");
    await page.keyboard.press("Enter");
    assert.equal(await page.evaluate(() => game.state), "fame");
    await page.waitForTimeout(100);
    await shot(page, name.replace("fame", "tabs"));
    assert.equal(await press("Down", 2), "back");
    await page.waitForTimeout(100);
    await shot(page, name.replace("fame", "back"));
    for (const id of ["records", "medals"]) {
      await page.evaluate((id) => {
        const t = game.fameLayout().tabs.find((t) => t.id === id);
        const c = document.getElementById("c"), r = c.getBoundingClientRect();
        c.dispatchEvent(new PointerEvent("pointerdown", {
          clientX: r.left + ((t.x + t.w / 2) * r.width) / game.W, clientY: r.top + ((t.y + t.h / 2) * r.height) / game.H, bubbles: true,
        }));
      }, id);
      assert.equal(await tab(), id);
    }
    await page.waitForTimeout(100);
    await shot(page, name.replace("fame", "medals"));
    await tap(H - 36);
    assert.equal(await page.evaluate(() => game.state), "menu");
    await page.waitForTimeout(100);
    await shot(page, name.replace("fame", "menu"));
    // Pick a map to fly a time trial on it: the last one in the first column by tap, then the second in the list by key: the first is picked already.
    for (const byKey of [false, true]) {
      await page.reload();
      await page.evaluate(async () => { window.game = await import("/game.js"); });
      const loaded = page.waitForResponse((r) => r.url().includes("/times?pid="));
      await tap(H / 2 + 446 - 300);
      await loaded;
      await page.waitForTimeout(100);
      if (byKey) for (const key of ["ArrowDown", "Enter"]) await page.keyboard.press(key);
      else await page.evaluate(() => {
        const { x0, y0, cw, row, rows } = game.fameLayout();
        const c = document.getElementById("c"), r = c.getBoundingClientRect();
        c.dispatchEvent(new PointerEvent("pointerdown", {
          clientX: r.left + ((x0 + cw / 2) * r.width) / game.W, clientY: r.top + ((y0 + (rows - 0.5) * row) * r.height) / game.H, bubbles: true,
        }));
      });
      const [map, ...where] = await page.evaluate((byKey) =>
        [game.MAP_ORDER[byKey ? 1 : game.fameLayout().rows - 1], game.state, game.mode, game.map], byKey);
      assert.deepEqual(where, ["play", "time", map]);
    }
  }
  assert.deepEqual(errors, []);
  console.log("High scores: submitting, order, own place, privacy, restart and the Hall of Fame with its medals and time trials passed.");
} finally {
  await browser.close();
}
