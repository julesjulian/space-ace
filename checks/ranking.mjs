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
  await finish(bob, 1000 - Math.floor(Math.random() * 300)); // quicker than runs left over from an earlier check, most likely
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
    const { records } = await (await answer).json();
    assert.deepEqual([records[13].c, records[13].f], [record.c, record.f]);
    await page.waitForTimeout(300);
    await shot(page, name);
    await tap(H - 36);
    assert.equal(await page.evaluate(() => game.state), "menu");
    await page.waitForTimeout(100);
    await shot(page, name.replace("fame", "menu"));
  }
  assert.deepEqual(errors, []);
  console.log("Highscores: submitting, order, own place, privacy, restart and the Hall of Fame passed.");
} finally {
  await browser.close();
}
