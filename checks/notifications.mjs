import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { chromium } from "playwright-core";

const origin = "http://127.0.0.1:" + Number(process.env.WRANGLER_PORT || 8787);
const browser = await chromium.launch();
const errors = [];

// Stands in for the browser maker's push service. `npm run dev` lets the Worker post here.
const pushes = [];
const service = createServer((req, res) => {
  pushes.push({ path: req.url, encoding: req.headers["content-encoding"], from: req.headers.authorization });
  req.resume();
  res.writeHead(201).end();
}).listen(8788, "127.0.0.1");
async function until(what, ms = 5000) {
  for (const end = Date.now() + ms; !(await what()); await new Promise((r) => setTimeout(r, 50))) assert.ok(Date.now() < end, String(what));
}

const profile = () => browser.newContext({ viewport: { width: 390, height: 750 }, hasTouch: true });
// push: whether the browser has a push service. Permission and display are mocked, so nothing changes in the browser or
// appears on the developer's desktop.
async function open(context, path, { push = true, enter = false } = {}) {
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  );
  await page.addInitScript((push) => {
    localStorage.setItem("sa_country", "DE");
    window.prompts = 0;
    window.permission = localStorage.getItem("permission") || "default";
    window.away = false;
    document.hasFocus = () => !window.away;
    Object.defineProperty(Notification, "permission", { get: () => window.permission });
    Notification.requestPermission = async () => {
      window.prompts++;
      localStorage.setItem("permission", window.answer);
      return (window.permission = window.answer);
    };
    PushManager.prototype.getSubscription = async () => null;
    PushManager.prototype.subscribe = async ({ applicationServerKey }) => {
      if (!push) throw new Error("no push service");
      if (applicationServerKey.length !== 87) throw new Error("bad key");
      const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
      const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      const keys = { p256dh: b64(await crypto.subtle.exportKey("raw", pair.publicKey)), auth: b64(new Uint8Array(16)) };
      return { toJSON: () => ({ endpoint: "http://127.0.0.1:8788/host", keys }) };
    };
    window.notices = [];
    navigator.serviceWorker.addEventListener("message", (e) => notices.push(e.data));
  }, push);
  const connected = page.waitForEvent("websocket", (ws) => ws.url().includes("/ws?"));
  await page.goto(origin + path);
  if (enter) await page.keyboard.press("Enter");
  await (await connected).waitForEvent("framereceived", { predicate: ({ payload }) => JSON.parse(payload).t === "peer" }).catch(() => {});
  return page;
}
const newRoom = () => randomUUID().slice(0, 8).toUpperCase();
const state = (page, expected) => page.waitForFunction(async (s) => (await import("/game.js")).state === s, expected);
const look = (page, away) =>
  page.evaluate((away) => {
    window.away = away;
    window.dispatchEvent(new Event(away ? "blur" : "focus"));
  }, away);
// Replace the worker's display with a list, and tell the pages about it.
async function mockDisplay(worker) {
  await worker.evaluate(() => {
    let shown = [];
    const tell = async (m) => (await self.clients.matchAll({ includeUncontrolled: true })).forEach((c) => c.postMessage(m));
    self.registration.showNotification = async (title, options) => {
      const notice = { data: options.data, close: () => ((shown = shown.filter((n) => n !== notice)), tell("dismissed")) };
      shown.push(notice);
      await tell(options.body + " " + options.data.room);
    };
    self.registration.getNotifications = async () => shown;
    self.shown = () => shown.length;
  });
}

try {
  // With push: the host turns notifications on, closes the game, and comes back into a running race.
  {
    const room = newRoom(),
      hosts = await profile();
    let host = await open(hosts, "/?r=" + room, { enter: true });
    const button = host.locator("#join-alerts");
    await button.waitFor();
    assert.equal(await host.evaluate(() => prompts), 0);
    await host.evaluate(() => (window.answer = "granted"));
    await button.tap();
    await host.waitForFunction((room) => localStorage.getItem("sa_waiting")?.startsWith(room), room);
    await button.tap();
    await host.waitForFunction(() => !localStorage.getItem("sa_waiting"));
    assert.equal(await button.getAttribute("aria-pressed"), "false");
    await button.tap();
    await host.waitForFunction(() => localStorage.getItem("sa_waiting"));
    assert.equal(await host.evaluate(() => prompts), 1);
    await host.close();

    const guest = await open(await profile(), "/?r=" + room, { enter: true });
    await until(() => pushes.length === 1);
    assert.equal(pushes[0].encoding, "aes128gcm");
    assert.match(pushes[0].from, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]{87}$/);
    assert.equal(await guest.evaluate(async () => (await import("/game.js")).state), "lobby");

    // Opening the game without a link leads back to the held seat too.
    host = await open(hosts, "/");
    await state(host, "play");
    await state(guest, "play");
    assert.equal(await host.evaluate(() => localStorage.getItem("sa_waiting")), "");

    // Leaving a room gives up its seat.
    await guest.close();
    await host.waitForFunction(() => localStorage.getItem("sa_waiting"));
    await host.keyboard.press("Escape");
    await state(host, "menu");
    assert.equal(await host.evaluate(() => localStorage.getItem("sa_waiting")), "");
    await open(await profile(), "/?r=" + room, { enter: true });
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(pushes.length, 1);

    // What the service worker does with a push, and with a tap on it.
    const worker = hosts.serviceWorkers()[0];
    await mockDisplay(worker);
    const cdp = await hosts.newCDPSession(host);
    const registered = new Promise((done) =>
      cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations: [r] }) => r && done(r.registrationId)),
    );
    await cdp.send("ServiceWorker.enable");
    const other = newRoom();
    await cdp.send("ServiceWorker.deliverPushMessage", { origin, registrationId: await registered, data: JSON.stringify({ room: other }) });
    await host.waitForFunction((room) => notices.some((n) => String(n).endsWith("start the race. " + room)), other);
    await worker.evaluate(() => {
      WindowClient.prototype.focus = async function () {
        return this;
      };
    });
    await worker.evaluate((room) => {
      const event = new Event("notificationclick");
      event.notification = { data: { room }, close() {} };
      event.waitUntil = () => {};
      self.dispatchEvent(event);
    }, other);
    await state(host, "lobby");
    await until(async () => (await worker.evaluate(() => shown())) === 0);
    await hosts.close();
  }

  // Without a push service, the page shows the notification while it stays connected.
  {
    const room = newRoom(),
      path = "/?r=" + room,
      hosts = await profile();
    const host = await open(hosts, path, { push: false, enter: true });
    const button = host.locator("#join-alerts");
    await button.waitFor();
    await host.evaluate(() => (window.answer = "granted"));
    const ready = hosts.waitForEvent("serviceworker");
    await button.tap();
    const worker = await ready;
    await host.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await mockDisplay(worker);

    // A foreground join updates the lobby only.
    const first = await open(await profile(), path, { enter: true });
    await button.waitFor({ state: "hidden" });
    assert.equal(await host.evaluate(() => localStorage.getItem("sa_join_alert_time")), null);
    await first.close();
    await button.waitFor();

    await look(host, true);
    const guest = await open(await profile(), path, { enter: true });
    await host.waitForFunction(() => notices.length === 1);
    assert.match(await host.evaluate(() => notices[0]), new RegExp(room));
    await guest.close();
    await host.waitForFunction(() => notices.includes("dismissed"));
    await button.waitFor();

    // Rejoining during the cooldown must not generate a second alert.
    const next = await open(await profile(), path, { enter: true });
    await button.waitFor({ state: "hidden" });
    await look(host, false);
    await host.keyboard.press("Enter");
    await state(next, "play");
    assert.equal(await host.evaluate(() => notices.length), 2);
    await host.close();

    const blocked = next.locator("#join-alerts");
    await blocked.waitFor();
    await next.evaluate(() => (window.answer = "denied"));
    await blocked.tap();
    await until(() => blocked.isDisabled());
    await next.close();
    assert.equal(pushes.length, 1);
  }

  // After a deploy, the page reloads in the menu, but not during a race.
  {
    const context = await profile();
    let version = "1",
      loads = 0;
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("load", () => loads++);
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/version") return route.fulfill({ body: version });
      return url.origin === origin ? route.continue() : route.abort();
    });
    await page.addInitScript(() => {
      localStorage.setItem("sa_country", "DE");
      localStorage.setItem("sa_tutorial", "done");
    });
    await page.goto(origin + "/?mode=bot");
    await state(page, "play");
    version = "2";
    const checked = page.waitForResponse("**/version");
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await checked;
    await page.waitForTimeout(4500);
    assert.equal(loads, 1);
    await page.goto(origin + "/");
    await state(page, "menu");
    version = "3";
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await until(() => loads === 3, 8000);
    await page.waitForTimeout(4500);
    assert.equal(loads, 3);
  }

  assert.deepEqual(errors, []);
  console.log("Notifications with the game closed and open, and reloading after a deploy, passed with mocked permission, push service and display.");
} finally {
  service.close();
  await browser.close();
}
