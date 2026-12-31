import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

// Clicks through the in-game menu, during a race and after it, with a mouse and with a finger. Opens it with its button and
// with the browser's Back. Then opens links that go straight to a race.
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
    if (url.origin !== "http://localhost" || ["/times", "/version"].includes(url.pathname)) return route.abort(); // no Worker here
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
  // The square below the minimap, and the minimap itself, open the menu with one tap, with each kind of touch controls, also right after a race.
  const menuOpen = async () => new Map(await texts()).has("Exit to Main Menu");
  const button = async (down = 185) => {
    const at = await page.evaluate((down) => {
      const r = document.querySelector("canvas").getBoundingClientRect(),
        px = r.width / game.W; // the page's pixels for one of the game's
      return [r.right - 30 * px, r.top + down * px];
    }, down);
    if (touch) await page.touchscreen.tap(...at);
    else await page.mouse.click(...at);
  };
  await page.evaluate(async () => {
    window.game = await import("/game.js");
  });
  for (const ctrl of touch ? ["Multi-touch", "Aim stick", "Slider"] : [""]) {
    await start(false);
    if (ctrl) {
      await press("Change Controls");
      const label = [...new Map(await texts()).keys()].find((s) => String(s).endsWith(ctrl));
      await press(label);
    }
    if (await menuOpen()) await page.keyboard.press("p");
    assert(!(await menuOpen()));
    await button();
    assert(await menuOpen(), `the menu button ignored a press (${ctrl || "mouse"})`);
    await page.keyboard.press("p");
    await button(80);
    assert(await menuOpen(), `the minimap ignored a press (${ctrl || "mouse"})`);
    await page.keyboard.press("p");
    await start(true);
    await page.keyboard.press("p");
    await page.evaluate(() => (window.skipped -= 3500)); // back to the first moments after the race
    await button();
    assert(await menuOpen(), `the menu button ignored a press after a race (${ctrl || "mouse"})`);
  }
  // The other square switches fullscreen on and off, and doesn't open the menu.
  for (const on of [true, false]) {
    await start(false);
    await page.keyboard.press("p");
    const at = await page.evaluate(() => {
      const r = document.querySelector("canvas").getBoundingClientRect(),
        px = r.width / game.W;
      return [r.right - 135 * px, r.top + 185 * px];
    });
    if (touch) await page.touchscreen.tap(...at);
    else await page.mouse.click(...at);
    await page.waitForFunction((on) => !!document.fullscreenElement === on, on);
    assert(!(await menuOpen()), "the fullscreen button opened the menu");
  }
  // Back opens the menu and closes it, and the race goes on. In the main menu, it leaves the page.
  const back = async (open, why) => {
    await page.goBack();
    assert.equal(await state(), "play", why);
    assert.equal(await menuOpen(), open, why);
  };
  for (let i = 0; i < 2; i++) {
    await start(false);
    await page.keyboard.press("p");
    await back(true, "Back opens the menu");
    await back(false, "Back again closes it");
    await page.keyboard.press("ArrowUp"); // the next key or touch gets Back ready again
    await back(true, "Back opens the menu once more");
    await press("Exit to Main Menu");
    await texts(); // a frame, in which the game drops its spare entries
    await page.waitForFunction(() => !history.state?.spare);
  }
  // What a link opens, and which map: its name is on the screen during the countdown.
  const open = async (query) => {
    await page.goto("http://localhost/index.html" + query);
    const drawn = new Set((await texts()).map(([s]) => s));
    return page.evaluate(async (drawn) => {
      const { state, mode } = await import("/game.js");
      return [state, mode, state == "play" ? NAMES.find((name) => drawn.includes(name)) : null];
    }, [...drawn]);
  };
  assert.deepEqual(await open("?mode=bot&map=seven-seas"), ["play", "bot", "Seven Seas"]);
  assert.deepEqual(await open("?mode=time&map=lhexagone"), ["play", "time", "L'Hexagone"]);
  for (const query of ["?mode=bot", "?mode=time", "?mode=time&map=atlantis"]) {
    const [state, mode, map] = await open(query);
    assert.deepEqual([state, mode], ["play", query.slice(6).split("&")[0]]);
    assert(map, `${query} has no map`);
  }
  for (const query of ["?mode=online", "?map=genesis"]) assert.equal((await open(query))[0], "menu");
  assert.equal((await open("?r=TEST&mode=bot"))[0], "join", "an invite comes first");
  // Leaving for the menu forgets the link, so that a reload doesn't start the race again.
  await open("?mode=time&map=seven-seas");
  await page.keyboard.press("p");
  await press("Exit to Main Menu");
  assert.equal(await state(), "menu");
  assert.equal(new URL(page.url()).search, "");
  assert.deepEqual(errors, []);
  await context.close();
}
try {
  await Promise.all([run(false), run(true)]);
  console.log("In-game menu: every line takes clicks and taps, during a race and after it. Links go straight to a race.");
} finally {
  await browser.close();
}
