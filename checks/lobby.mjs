import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const origin = "http://127.0.0.1:" + Number(process.env.WRANGLER_PORT || 8787);
const browser = await chromium.launch();
const errors = [];

// Each page is another player: a new context has its own localStorage player ID.
async function open(country, viewport = { width: 1000, height: 700 }, hasTouch = false) {
  const context = await browser.newContext({ viewport, hasTouch });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  );
  await page.addInitScript((c) => {
    if (!localStorage.getItem("sa_country")) localStorage.setItem("sa_country", c);
  }, country);
  await page.goto(origin);
  await page.evaluate(async () => {
    window.game = await import("/game.js");
  });
  return page;
}
const line = (page) => page.locator("#online");
const says = (page, text) => line(page).filter({ hasText: text }).waitFor();
const state = (page, s) => page.waitForFunction((want) => game.state === want, s);
const shot = async (page, name) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

try {
  // Alone: nothing new on screen.
  const ann = await open("DE");
  await ann.waitForTimeout(1500);
  assert.ok(await line(ann).isHidden());

  // Someone arrives, and both see it.
  const bob = await open("FR", { width: 390, height: 750 }, true);
  await says(ann, /France\s*Someone is here/);
  await says(bob, /Germany\s*Someone is here/);
  await shot(ann, "menu-wide");
  await shot(bob, "menu-phone");

  // It shows up during a solo run too, without pausing it.
  await bob.keyboard.press("Enter");
  await state(bob, "play");
  await says(bob, /Germany\s*Someone is here/);
  await shot(bob, "play-phone");

  // Decline, and the challenger is told; they aren't offered to you again.
  await line(ann).getByRole("button", { name: "Race" }).click();
  await says(bob, /Germany\s*wants to race/);
  await shot(bob, "asked-phone");
  await line(bob).getByLabel("Decline").click();
  await says(ann, /France\s*can’t race right now/);
  await line(bob).waitFor({ state: "hidden" });
  assert.equal(await bob.evaluate(() => game.state), "play");

  // Accept: the race starts for both without another tap.
  await bob.reload();
  await bob.evaluate(async () => {
    window.game = await import("/game.js");
  });
  await says(bob, /Germany\s*Someone is here/);
  await bob.keyboard.press("Enter");
  await state(bob, "play");
  await line(ann).getByRole("button", { name: "Race" }).click();
  await says(bob, "wants to race");
  const cat = await open("IT");
  await says(cat, "is here");
  await line(bob).getByRole("button", { name: "Accept" }).click();
  await bob.waitForFunction(() => game.mode === "online" && game.state === "play");
  await ann.waitForFunction(() => game.mode === "online" && game.state === "play");
  assert.ok(await line(ann).isHidden());
  assert.ok(await line(bob).isHidden());
  // People in a race aren't offered to others.
  await line(cat).waitFor({ state: "hidden" });

  // The opponent leaves for good: back to the menu, and free again.
  await bob.context().close();
  await state(ann, "lobby");
  await shot(ann, "waiting");
  await ann.waitForFunction(() => game.state === "menu", null, { timeout: 15000 });
  await says(ann, /France\s*left/);
  await says(cat, /Germany\s*Someone is here/);

  // Switching it off in the settings hides you.
  await ann.evaluate(() => {
    const c = document.getElementById("c"), r = c.getBoundingClientRect();
    window.tap = (y) => c.dispatchEvent(new PointerEvent("pointerdown", {
      clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 + ((y - 300) * r.height) / game.H, bubbles: true,
    }));
    tap(540);
  });
  await state(ann, "settings");
  await shot(ann, "settings");
  await ann.evaluate(() => tap(488));
  await line(cat).waitFor({ state: "hidden" });
  assert.equal(await ann.evaluate(() => localStorage.getItem("sa_lobby")), "off");
  await shot(ann, "settings-off");
  await ann.evaluate(() => tap(556));
  await state(ann, "menu");
  await line(ann).waitFor({ state: "hidden" });

  assert.deepEqual(errors, []);
  console.log("Lobby line, challenge, decline, race start and opt-out passed.");
} finally {
  await browser.close();
}
