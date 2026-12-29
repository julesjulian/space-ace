import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

// Clicks through the in-game menu, during a race and after it, with a mouse and with a finger.
const browser = await chromium.launch();
async function run(touch) {
  const context = await browser.newContext(
    touch ? { viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true } : { viewport: { width: 1000, height: 700 } },
  );
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "http://localhost") return route.abort();
    return route.fulfill({ path: fileURLToPath(new URL("../public" + url.pathname, import.meta.url)) });
  });
  await page.addInitScript(() => {
    localStorage.setItem("sa_country", "DE");
    window.requestAnimationFrame = () => {};
    // The buttons after a race appear after three seconds. Skip the wait.
    const now = performance.now.bind(performance);
    window.skipped = 0;
    performance.now = () => now() + window.skipped;
    // Remember where each text was drawn, to click on it.
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (s, x, y, ...rest) {
      const at = this.getTransform().transformPoint({ x, y }), r = this.canvas.getBoundingClientRect();
      window.texts?.set(s, [r.left + (at.x / this.canvas.width) * r.width, r.top + (at.y / this.canvas.height) * r.height]);
      return fillText.call(this, s, x, y, ...rest);
    };
  });
  await page.goto("http://localhost/index.html");
  const texts = () => page.evaluate(async () => {
    const game = await import("/game.js");
    window.texts = new Map();
    game.draw();
    return [...window.texts];
  });
  const press = async (s) => {
    const at = new Map(await texts()).get(s);
    assert(at, `"${s}" is not on the screen`);
    if (touch) await page.touchscreen.tap(at[0] + 6, at[1] - 6);
    else await page.mouse.click(at[0] + 6, at[1] - 6);
  };
  const shows = async (s, why) => assert(new Map(await texts()).has(s), why);
  const state = () => page.evaluate(async () => (await import("/game.js")).state);
  const start = async (over) => {
    await page.evaluate(async (over) => {
      const game = await import("/game.js");
      game.changeMap(0);
      if (!over) return;
      for (let i = 0; i < 200; i++) game.update(); // the countdown
      const { P1, circ } = game;
      P1.n = game.need - 1;
      const c = circ.find((c) => !c.got);
      Object.assign(P1, { x: c.x, y: c.y, land: null });
      game.update();
      window.skipped += 4000;
      game.draw();
    }, over);
    assert.equal(await state(), over ? "over" : "play");
    await page.keyboard.press("p");
  };
  for (const over of [false, true]) {
    const when = `${touch ? "touch" : "mouse"}, ${over ? "after" : "during"} a race`;
    await start(over);
    await press("Change Controls");
    await shows("Back", `Change Controls ignored a click (${when})`);
    await press("Back");
    await shows("Restart", `Back ignored a click (${when})`);
    await press("Change Map");
    await press("Seven Seas");
    assert.equal(await state(), "play", `the map list ignored a click (${when})`);
    await start(over);
    await press("Restart");
    assert.equal(await state(), "play", `Restart ignored a click (${when})`);
    await start(over);
    await press("Exit to Main Menu");
    assert.equal(await state(), "menu", `Exit ignored a click (${when})`);
  }
  assert.deepEqual(errors, []);
  await context.close();
}
try {
  await Promise.all([run(false), run(true)]);
  console.log("In-game menu: every line takes clicks and taps, during a race and after it.");
} finally {
  await browser.close();
}
