import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";

const origin = "http://127.0.0.1:" + Number(process.env.WRANGLER_PORT || 8787);
const browser = await chromium.launch();
const errors = [];

async function open({ path = "/", viewport = { width: 1000, height: 700 }, hasTouch = false, saved = {} } = {}) {
  const context = await browser.newContext({ viewport, hasTouch, isMobile: hasTouch });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  );
  await page.addInitScript((saved) => {
    for (const [k, v] of Object.entries(saved)) if (!localStorage.getItem(k)) localStorage.setItem(k, v);
  }, saved);
  await page.goto(origin + path);
  await load(page);
  return page;
}
const load = (page) =>
  page.evaluate(async () => {
    window.game = await import("/game.js");
  });
const panel = (page) => page.locator("#country");
const country = (page) => page.evaluate(() => localStorage.getItem("sa_country"));
const state = (page) => page.evaluate(() => game.state);
const shot = async (page, name) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

try {
  // A keyboard player is asked before the menu, and Enter alone doesn't answer.
  const ann = await open();
  await panel(ann).waitFor();
  await ann.keyboard.press("Enter");
  assert.equal(await country(ann), null);
  await shot(ann, "country-wide");
  // Typing searches, also after a click beside the list, and the game's own keys stay out of it.
  await ann.mouse.click(20, 350);
  await ann.keyboard.type("fran");
  await shot(ann, "country-search");
  await ann.keyboard.press("Enter");
  await panel(ann).waitFor({ state: "hidden" });
  assert.equal(await country(ann), "FR");
  assert.equal(await state(ann), "welcome", "a new player is offered the tutorial, and the same Enter doesn't start it");
  await ann.keyboard.press("ArrowDown");
  await ann.keyboard.press("Enter");
  assert.equal(await state(ann), "menu", "it can be skipped");
  await ann.keyboard.press("ArrowDown");
  await ann.keyboard.press("Enter");
  assert.equal(await state(ann), "play");
  // Only once.
  await ann.reload();
  await load(ann);
  await ann.waitForTimeout(300);
  assert.ok(await panel(ann).isHidden());

  // On a phone, one tap does it. Someone who played before the question existed is asked as well, and until they've
  // answered, nobody is offered a race with them.
  const bob = await open({ viewport: { width: 390, height: 750 }, hasTouch: true, saved: { sa_pid: "oldplayer1" } });
  await panel(bob).waitFor();
  await shot(bob, "country-phone");
  await ann.waitForTimeout(1500);
  assert.ok(await ann.locator("#online").isHidden());
  await bob.getByRole("option", { name: "Austria" }).tap();
  await panel(bob).waitFor({ state: "hidden" });
  assert.equal(await country(bob), "AT");
  assert.equal(await state(bob), "welcome");
  await bob.keyboard.press("Escape");
  assert.equal(await state(bob), "menu");
  await ann.locator("#online").filter({ hasText: "Austria" }).waitFor();
  // Multi-touch is the default, also for someone from before who never picked their controls.
  await bob.keyboard.press("ArrowDown"); // past the tutorial, to a race against the bot
  await bob.keyboard.press("Enter");
  await bob.locator("#mthrust").waitFor();

  // An invite: the question comes first, then the join screen, and the friend sees the right country.
  const room = randomUUID().slice(0, 8).toUpperCase();
  const cat = await open({ path: "/?r=" + room, viewport: { width: 750, height: 340 }, hasTouch: true });
  await panel(cat).filter({ hasText: room }).waitFor();
  await shot(cat, "country-invite-landscape");
  await cat.getByRole("option", { name: "Albania" }).tap();
  await panel(cat).waitFor({ state: "hidden" });
  assert.equal(await state(cat), "join");
  const me = cat.waitForEvent("websocket").then((ws) =>
    ws.waitForEvent("framesent", { predicate: ({ payload }) => String(payload).includes('"me"') }));
  await cat.keyboard.press("Enter");
  assert.equal(JSON.parse((await me).payload).c, "AL");

  // A link to a race: the question comes first, then the race, without the tutorial in between.
  const eve = await open({ path: "/?mode=time&map=seven-seas" });
  await panel(eve).waitFor();
  assert.equal(await state(eve), "menu");
  await eve.keyboard.type("fran");
  await eve.keyboard.press("Enter");
  await panel(eve).waitFor({ state: "hidden" });
  assert.deepEqual(await eve.evaluate(() => [game.state, game.mode]), ["play", "time"]);
  assert.equal(await eve.evaluate(() => localStorage.getItem("sa_tutorial")), "new", "it's still first in the menu");

  // Coming back into a room from the bot's message isn't held up. The question waits until you're in the menu.
  const dan = await open({ path: "/?r=" + randomUUID().slice(0, 8) + "_back" });
  await dan.waitForTimeout(500);
  assert.equal(await state(dan), "lobby");
  assert.ok(await panel(dan).isHidden());
  await dan.keyboard.press("Escape");
  await panel(dan).waitFor();

  assert.deepEqual(errors, []);
  console.log("Asking new players for their country passed.");
} finally {
  await browser.close();
}
