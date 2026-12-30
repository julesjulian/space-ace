import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const origin = "http://127.0.0.1:" + Number(process.env.WRANGLER_PORT || 8787);
const browser = await chromium.launch();
const errors = [];

async function open(viewport, saved = {}) {
  const hasTouch = viewport.width < 900;
  const context = await browser.newContext({ viewport, hasTouch, isMobile: hasTouch });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  );
  await page.addInitScript((saved) => {
    for (const [k, v] of Object.entries(saved)) if (!localStorage.getItem(k)) localStorage.setItem(k, v);
  }, saved);
  await page.goto(origin);
  await page.evaluate(async () => {
    window.game = await import("/game.js");
    // A pilot with a keyboard: aims for a spot and presses the keys a person would, one simulated frame at a time.
    window.fly = (done, spot, frames = 3000) => {
      const press = (code, on) => dispatchEvent(new KeyboardEvent(on ? "keydown" : "keyup", { code }));
      let f = 0;
      for (; f < frames && !done(); f++) {
        const s = game.P1, [x, y] = s.land ? [s.x, s.y - 300] : spot(); // straight up from a pad
        const ax = (x - s.x) * 0.0006 - s.vx * 0.045, ay = (y - s.y) * 0.0006 - s.vy * 0.045 - 0.03;
        const want = Math.atan2(Math.min(ay, -0.012), ax), e = Math.atan2(Math.sin(want - s.a), Math.cos(want - s.a));
        press("ArrowLeft", e < -0.05);
        press("ArrowRight", e > 0.05);
        press("ArrowUp", ay < 0 && Math.abs(e) < 0.4 && Math.random() < Math.hypot(ax, ay) / 0.13);
        game.update();
      }
      for (const code of ["ArrowLeft", "ArrowRight", "ArrowUp"]) press(code, false);
      return f;
    };
  });
  return page;
}
const state = (page) => page.evaluate(() => game.state);
// Tap a spot on the canvas, in game pixels, wherever the controls' layers lie on top of it.
const tap = async (page, x, y) => {
  const at = await page.evaluate(([x, y]) => {
    const r = document.getElementById("c").getBoundingClientRect();
    return [r.left + (x * r.width) / game.W, r.top + (y * r.height) / game.H];
  }, [x, y]);
  await page.touchscreen.tap(...at);
};
const learned = (page) => page.evaluate(() => localStorage.getItem("sa_tutorial"));
const shot = async (page, name) => {
  await page.waitForTimeout(80);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

try {
  for (const [name, viewport] of [["wide", { width: 1000, height: 700 }], ["phone", { width: 390, height: 750 }]]) {
    const page = await open(viewport);
    const list = page.locator("#country");
    await list.waitFor();
    await page.locator("#country input").fill("France");
    await page.keyboard.press("Enter");
    await list.waitFor({ state: "hidden" });
    assert.equal(await state(page), "welcome");
    await shot(page, `learn-offer-${name}`);
    await page.keyboard.press("Escape");
    assert.deepEqual([await state(page), await learned(page)], ["menu", "new"]);
    await shot(page, `learn-menu-new-${name}`);
    // Skipped, it's the first line of the menu.
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    if (name == "phone") {
      // On a touch screen you first pick how to steer, and can still change it in the cave.
      assert.equal(await state(page), "steer");
      await shot(page, "learn-steer");
      const mid = await page.evaluate(() => [game.W / 2, game.H / 2]);
      await tap(page, mid[0], mid[1] + 40); // the second of three
      assert.equal(await page.evaluate(() => localStorage.getItem("sa_controls")), "stick");
      await shot(page, "learn-stick");
      await tap(page, 60, 150);
      assert.equal(await page.evaluate(() => localStorage.getItem("sa_controls")), "multi");
    }
    assert.deepEqual(await page.evaluate(() => [game.state, game.mode, game.circ.length]), ["play", "learn", 1]);
    await shot(page, `learn-1-${name}`);
    // A crash starts again from the pad, and that doesn't count as landing.
    for (const i of [1, 2, 3]) {
      const frames = await page.evaluate((i) => fly(() => game.P1.n >= i || game.P1.dead, () => {
        const c = game.circ[i - 1];
        return [c.x, c.y];
      }), i);
      assert.deepEqual(await page.evaluate(() => [game.P1.n, game.P1.dead]), [i, 0], `circle ${i} after ${frames} frames`);
      await page.evaluate(() => game.update());
      await shot(page, `learn-${i + 1}-${name}`);
    }
    await page.evaluate(() => { Object.assign(game.P1, { x: 1400, y: 900 }); for (let i = 0; i < 5; i++) game.update(); });
    await shot(page, `learn-crash-${name}`);
    await page.evaluate(() => { for (let i = 0; i < 150; i++) game.update(); });
    assert.deepEqual(await page.evaluate(() => [game.state, game.P1.land]), ["play", 1]);
    await shot(page, `learn-again-${name}`);
    // Up, across to the other pad and down onto it.
    const pad = await page.evaluate(() => { const p = game.pads[1]; return [p.x, p.py]; });
    await page.evaluate(([x, y]) => fly(() => Math.abs(game.P1.x - x) < 15 && Math.abs(game.P1.vx) < 0.3 || game.P1.dead,
      () => [game.P1.y > y - 150 && Math.abs(game.P1.x - x) > 60 ? game.P1.x : x, y - 240]), pad);
    await page.evaluate(([x, y]) => fly(() => game.P1.land || game.P1.dead, () => [x, Math.min(y, game.P1.y + 25)]), pad);
    assert.deepEqual(await page.evaluate(() => [game.state, game.P1.dead, game.P1.home === game.pads[1]]), ["play", 0, true]);
    await page.evaluate(() => game.update());
    await shot(page, `learn-5-${name}`);
    // Then comes a race against a slow bot. Someone who does nothing at all still has half a minute.
    assert.equal(await page.evaluate(() => { for (let i = 0; i < 400; i++) game.update(); return game.circ.length; }), 5);
    assert.ok(await page.evaluate(() => game.P1.home === game.P2.home), "both start on the same pad");
    await shot(page, `learn-6-${name}`);
    // The bot never just hangs about: in any three seconds it gets somewhere, unless it has crashed.
    const lost = await page.evaluate(() => {
      const path = [];
      let i = 0, crashes = 0, idle = 0;
      while (game.state === "play" && i++ < 9000) {
        const { x, y, dead, land } = game.P2;
        game.update();
        if (game.P2.dead === 100) crashes++;
        path.push([x, y, dead || (land && i < 400)]); // the countdown aside
        const last = path.slice(-180);
        if (last.length == 180 && last.every((p) => !p[2] && Math.hypot(p[0] - x, p[1] - y) < 25)) idle++;
      }
      return [i / 60, game.P2.n, crashes, idle];
    });
    console.log(`The slow bot takes ${lost[0].toFixed(0)} s to win, with ${lost[2]} crashes.`);
    assert.equal(lost[3], 0, "the bot hung about");
    assert.ok(lost[0] > 30 && lost[1] === 3, String(lost));
    await page.waitForTimeout(3100);
    await shot(page, `learn-lost-${name}`);
    await page.keyboard.press("Enter"); // again, just the race
    assert.deepEqual(await page.evaluate(() => [game.state, game.mode, game.circ.length, game.P2.n]), ["play", "learn", 5, 0]);
    await page.evaluate(() => { for (let i = 0; i < 301; i++) game.update(); });
    await page.evaluate(() => fly(() => game.state !== "play", () => {
      const c = game.circ.filter((c) => !c.t).sort((a, b) => Math.hypot(a.x - game.P1.x, a.y - game.P1.y) - Math.hypot(b.x - game.P1.x, b.y - game.P1.y))[0];
      return [c.x, c.y];
    }));
    assert.deepEqual(await page.evaluate(() => [game.state, game.P1.n]), ["over", 3]);
    assert.equal(await learned(page), "done");
    await page.waitForTimeout(3100);
    await shot(page, `learn-done-${name}`);
    await page.keyboard.press("Enter");
    assert.deepEqual(await page.evaluate(() => [game.state, game.mode]), ["play", "bot"]);
    // From now on it's the last line but one.
    await page.reload();
    await page.evaluate(async () => { window.game = await import("/game.js"); });
    await shot(page, `learn-menu-done-${name}`);
    await page.evaluate(() => {
      const c = document.getElementById("c"), r = c.getBoundingClientRect();
      c.dispatchEvent(new PointerEvent("pointerdown", {
        clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 + ((492 - 300) * r.height) / game.H, bubbles: true,
      }));
    });
    assert.equal(await page.evaluate(() => (game.state === "steer" ? "learn" : game.mode)), "learn");
  }
  // Whoever uses the slider gets its buttons as soon as a round starts, and loses them on leaving.
  const page = await open({ width: 375, height: 600 }, { sa_country: "DE", sa_controls: "slider" });
  const pad = page.locator("#pad");
  await page.keyboard.press("Enter");
  await pad.waitFor();
  const box = await pad.boundingBox();
  assert.ok(box.y + box.height <= 601, "on screen, below the canvas");
  await shot(page, "slider");
  await page.keyboard.press("KeyM");
  await page.keyboard.press("ArrowUp"); // to the last line, which leaves
  await page.keyboard.press("Enter");
  assert.equal(await state(page), "menu");
  await pad.waitFor({ state: "hidden" });
  assert.deepEqual(errors, []);
  console.log("Tutorial: offer, skipping, every step, picking controls, crashing, the slow bot and the menu line passed.");
} finally {
  await browser.close();
}
