import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";

const origin = "http://127.0.0.1:" + Number(process.env.WRANGLER_PORT || 8787);
const room = randomUUID().slice(0, 8).toUpperCase();
const browser = await chromium.launch();
const errors = [];

async function join(hash = "") {
  const page = await browser.newPage({ viewport: { width: 390, height: 750 }, hasTouch: true });
  page.setDefaultTimeout(5000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  );
  // Exercise the actual lobby and worker without changing browser permissions
  // or displaying anything on the developer's desktop.
  await page.addInitScript(() => {
    localStorage.setItem("sa_country", "DE");
    window.prompts = 0;
    window.permission = "default";
    window.away = false;
    document.hasFocus = () => !window.away;
    Object.defineProperty(Notification, "permission", { get: () => window.permission });
    Notification.requestPermission = async () => {
      window.prompts++;
      return (window.permission = window.answer);
    };
    window.notices = [];
    navigator.serviceWorker.addEventListener("message", (e) => notices.push(e.data));
  });
  await page.goto(origin + "/?r=" + room + hash);
  const connected = page.waitForEvent("websocket").then((ws) =>
    ws.waitForEvent("framereceived", {
      predicate: ({ payload }) => JSON.parse(payload).t === "peer",
    }),
  );
  await page.keyboard.press("Enter");
  await connected;
  return page;
}

try {
  const host = await join();
  const button = host.locator("#join-alerts");
  await button.waitFor();
  assert.equal(await host.evaluate(() => prompts), 0);
  await host.evaluate(() => {
    window.answer = "granted";
  });
  const ready = host.context().waitForEvent("serviceworker");
  await button.tap();
  const worker = await ready;
  await host.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await worker.evaluate(() => {
    let notice;
    self.registration.showNotification = async (title, options) => {
      const client = await self.clients.get(options.data.clientId);
      notice = { data: options.data, close: () => client.postMessage("dismissed") };
      client.postMessage(options.body);
    };
    self.registration.getNotifications = async () => (notice ? [notice] : []);
  });
  await button.tap();
  assert.equal(await button.getAttribute("aria-pressed"), "false");
  await button.tap();
  assert.equal(await host.evaluate(() => prompts), 1);

  // A foreground join updates the lobby only.
  const first = await join();
  await button.waitFor({ state: "hidden" });
  assert.equal(await host.evaluate(() => localStorage.getItem("sa_join_alert_time")), null);
  await first.close();
  await button.waitFor();

  await host.evaluate(() => {
    window.away = true;
  });
  const guest = await join();
  await host.waitForFunction(() => notices.length === 1);
  assert.match(await host.evaluate(() => notices[0]), new RegExp(room));
  await guest.close();
  await host.waitForFunction(() => notices.includes("dismissed"));
  await button.waitFor();

  // Rejoining during the cooldown must not generate a second alert.
  const next = await join();
  await button.waitFor({ state: "hidden" });
  await host.keyboard.press("Enter");
  await next.waitForFunction(async () => (await import("/game.js")).state === "play");
  assert.equal(await host.evaluate(() => notices.length), 2);
  await host.close();

  const blocked = next.locator("#join-alerts");
  await blocked.waitFor();
  await next.evaluate(() => {
    window.answer = "denied";
  });
  await blocked.tap();
  assert.ok(await blocked.isDisabled());
  await next.close();

  const telegram = await join("#tgWebAppPlatform=ios");
  await telegram.waitForFunction(async () => (await import("/game.js")).state === "lobby");
  assert.ok(await telegram.locator("#join-alerts").isHidden());
  assert.equal(await telegram.evaluate(() => prompts), 0);
  assert.deepEqual(errors, []);
  console.log("Browser join alerts passed with mocked permission and notification display.");
} finally {
  await browser.close();
}
