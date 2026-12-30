import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = fs.readFileSync(path.join(root, "src/worker.js"), "utf8");

// Node cannot import Cloudflare's built-in module, so swap in the same tiny base class for tests.
const testable = source.replace(
  'import { DurableObject } from "cloudflare:workers";',
  'class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }',
);
const moduleUrl = `data:text/javascript;base64,${Buffer.from(testable + "\nexport { MAPS, catalog };").toString("base64")}`;
globalThis.WebSocketRequestResponsePair = class {};
const { Room, Lobby, Ranking, MAPS, catalog, default: worker } = await import(moduleUrl);

class FakeSocket {
  constructor(attachment = {}) {
    this.attachment = structuredClone(attachment);
    this.sent = [];
    this.closed = [];
  }
  accept() {}
  send(message) { this.sent.push(JSON.parse(message)); }
  close(code, reason) { this.closed.push({ code, reason }); }
  serializeAttachment(value) { this.attachment = structuredClone(value); }
  deserializeAttachment() { return this.attachment ? structuredClone(this.attachment) : {}; }
}

class FakeCtx {
  constructor() {
    this.data = new Map();
    this.sockets = [];
    this.puts = 0;
    this.loading = Promise.resolve();
  }
  get storage() {
    return {
      transaction: async (fn) => fn(this.storage),
      get: async (key) => this.data.get(key),
      put: async (key, value) => { this.puts++; this.data.set(key, value); },
    };
  }
  blockConcurrencyWhile(fn) { this.loading = fn(); }
  acceptWebSocket(ws) { this.sockets.push(ws); }
  getWebSockets() { return this.sockets; }
  setWebSocketAutoResponse() {}
  getWebSocketAutoResponseTimestamp(ws) { return ws.ponged || null; }
}

async function makeRoom(env = {}) {
  const ctx = new FakeCtx();
  const room = new Room(ctx, env);
  await ctx.loading;
  return { room, ctx, env };
}

function join(ctx, attachment) {
  const ws = new FakeSocket(attachment);
  ctx.acceptWebSocket(ws);
  return ws;
}

const send = (room, ws, payload) => room.webSocketMessage(ws, JSON.stringify(payload));

test("nextMap shuffles through every map without repeating across bags", async () => {
  const { room } = await makeRoom();
  const count = MAPS.length;
  for (let cycle = 0; cycle < 5; cycle++) {
    const seen = Array.from({ length: count }, () => room.nextMap());
    assert.deepEqual([...seen].sort((a, b) => a - b), [...MAPS.keys()]);
  }
  for (let i = 0; i < 50; i++) {
    room.st.bag = [];
    room.st.map = 2;
    assert.notEqual(room.nextMap(), 2, "new bag should not start by repeating the last map");
  }
});

test("a race starts only after both players are ready and broadcasts the same map", async () => {
  const { room, ctx } = await makeRoom();
  const a = join(ctx, { slot: 0, pid: "a", room: "TEST", ready: true });
  const b = join(ctx, { slot: 1, pid: "b", room: "TEST", ready: false });
  a.sent = [];
  b.sent = [];

  assert.equal(room.st.live, false);
  await send(room, b, { t: "start" });

  assert.equal(room.st.live, true);
  assert.equal(room.att(b).ready, true);
  const goA = a.sent.find((m) => m.t === "go");
  const goB = b.sent.find((m) => m.t === "go");
  assert.ok(Number.isInteger(goA.layout));
  assert.equal(goB.layout, goA.layout, "both players build the same layout");
  assert.ok(goA && goB);
  assert.equal(goA.map, room.st.map);
  assert.equal(goA.rid, 1);
  assert.deepEqual(goA, goB);
});

test("the map picked while waiting is raced first, and only once", async () => {
  const { room, ctx } = await makeRoom();
  const host = join(ctx, { slot: 0, pid: "a", room: "TEST", ready: false });
  for (const i of [-1, MAPS.length, 1.5, "3"]) await send(room, host, { t: "pick", i });
  assert.equal(room.st.pick, null);
  await send(room, host, { t: "pick", i: 3 });
  await send(room, host, { t: "pick", i: null });
  assert.equal(host.sent.at(-1).map, null);
  await send(room, host, { t: "pick", i: 5 });
  assert.equal(host.sent.at(-1).map, 5);

  const guest = join(ctx, { slot: 1, pid: "b", room: "TEST", ready: true });
  await send(room, guest, { t: "pick", i: 7 });
  assert.equal(room.st.pick, 5, "the map is up to whoever is waiting");
  await send(room, host, { t: "start" });
  assert.equal(guest.sent.find((m) => m.t === "go").map, 5);
  assert.equal(room.st.pick, null);
  await send(room, host, { t: "pick", i: 6 });
  assert.equal(room.st.pick, null, "not during a race");
  assert.notEqual(room.nextMap(), 5, "not twice in a row");
});

test("ship updates relay only to the other player with clamped values", async () => {
  const { room, ctx } = await makeRoom();
  const a = join(ctx, { slot: 0, pid: "a", room: "TEST", ready: true });
  const b = join(ctx, { slot: 1, pid: "b", room: "TEST", ready: true });
  a.sent = [];
  b.sent = [];
  room.st.live = true;

  await send(room, a, { t: "s", rid: room.st.rid, x: 123456, y: -123456, vx: "5", vy: 20000, a: 0.5, d: 1, th: 1 });
  assert.equal(a.sent.length, 0);
  assert.deepEqual(b.sent.at(-1), { t: "s", rid: room.st.rid, x: 9999, y: -9999, vx: 5, vy: 9999, a: 0.5, d: 1, th: 1 });

  b.sent = [];
  await send(room, a, { t: "s", rid: room.st.rid, pad: "x".repeat(420) });
  assert.equal(b.sent.length, 0, "oversized non-Telegram messages are ignored");
  await room.webSocketMessage(a, "not json");
  await room.webSocketMessage(a, 123);
  assert.equal(b.sent.length, 0);
});

test("a circle can only be taken once per round and only while live", async () => {
  const { room, ctx } = await makeRoom();
  room.go(0);
  const a = join(ctx, { slot: 0, pid: "a", room: "TEST" });
  const b = join(ctx, { slot: 1, pid: "b", room: "TEST" });
  a.sent = [];
  b.sent = [];

  await send(room, a, { t: "take", rid: room.st.rid, i: 4 });
  assert.deepEqual(a.sent.at(-1), { t: "took", rid: room.st.rid, i: 4, p: 0 });
  assert.deepEqual(b.sent.at(-1), { t: "took", rid: room.st.rid, i: 4, p: 0 });

  const before = [a.sent.length, b.sent.length];
  for (const bad of [{ t: "take", rid: room.st.rid, i: 4 }, { t: "take", rid: room.st.rid, i: -1 }, { t: "take", rid: room.st.rid, i: 64 }, { t: "take", rid: room.st.rid, i: 1.5 }]) {
    await send(room, b, bad);
  }
  assert.deepEqual([a.sent.length, b.sent.length], before);

  room.st.live = false;
  await send(room, b, { t: "take", rid: room.st.rid, i: 5 });
  assert.deepEqual([a.sent.length, b.sent.length], before);
});

test("turning the world tells both players, and rules out circles on the other side", async () => {
  const { room, ctx } = await makeRoom();
  room.go(0);
  const a = join(ctx, { slot: 0, pid: "a", room: "TEST" });
  const b = join(ctx, { slot: 1, pid: "b", room: "TEST" });
  const { rid } = room.st;
  await send(room, a, { t: "side", rid, side: 1 });
  for (const ws of [a, b]) assert.deepEqual(ws.sent.at(-1), { t: "side", rid, side: 1 });
  const before = [a.sent.length, b.sent.length];
  for (const bad of [{ side: 1 }, { side: 2 }, { side: "0" }, {}, { side: 0, rid: rid - 1 }]) await send(room, b, { t: "side", rid, ...bad });
  await send(room, b, { t: "take", rid, i: 3, side: 0 });
  assert.deepEqual([a.sent.length, b.sent.length], before);
  assert.deepEqual(room.st.taken, {});
  await send(room, b, { t: "take", rid, i: 3, side: 1 });
  assert.deepEqual(room.st.taken, { 3: 1 });
  room.go(0);
  assert.equal(room.st.side, 0);
});

test("next round requires the current round id and resets claimed circles", async () => {
  const { room, ctx } = await makeRoom();
  room.st = { ...room.st, rid: 3, live: true, taken: { 1: 0 }, map: 2 };
  const a = join(ctx, { slot: 0, pid: "a", room: "TEST" });
  const b = join(ctx, { slot: 1, pid: "b", room: "TEST" });
  a.sent = [];
  b.sent = [];

  await send(room, a, { t: "next", rid: 2 });
  assert.equal(room.st.rid, 3);
  assert.deepEqual(room.st.taken, { 1: 0 });

  await send(room, a, { t: "next", rid: 3 });
  assert.equal(room.st.rid, 4);
  assert.deepEqual(room.st.taken, {});
  assert.ok(a.sent.some((m) => m.t === "go" && m.rid === 4));
  assert.deepEqual(b.sent.find((m) => m.t === "go"), a.sent.find((m) => m.t === "go"));
});

test("after a race, either player can jump to a chosen map, but invalid map indices are ignored", async () => {
  const { room, ctx } = await makeRoom();
  room.st = { ...room.st, live: true, rid: 2, map: 1, winner: 0 };
  const a = join(ctx, { slot: 0, pid: "a", room: "TEST" });
  const b = join(ctx, { slot: 1, pid: "b", room: "TEST" });
  a.sent = [];
  b.sent = [];

  await send(room, a, { t: "map", rid: room.st.rid, i: 4 });
  assert.equal(room.st.map, 4);
  assert.equal(room.st.rid, 3);
  assert.ok(a.sent.some((m) => m.t === "go" && m.map === 4 && m.rid === 3));
  assert.ok(b.sent.some((m) => m.t === "go" && m.map === 4 && m.rid === 3));

  await send(room, a, { t: "map", rid: room.st.rid, i: MAPS.length });
  await send(room, a, { t: "map", rid: room.st.rid, i: -1 });
  await send(room, a, { t: "map", rid: room.st.rid, i: "2" });
  assert.equal(room.st.map, 4);
  assert.equal(room.st.rid, 3);

  room.st.live = false;
  await send(room, a, { t: "map", rid: room.st.rid, i: 2 });
  assert.equal(room.st.map, 4);
});

test("player country and name are sanitized and shared with the peer", async () => {
  const { room, ctx } = await makeRoom();
  const a = join(ctx, { slot: 0, pid: "a", room: "TEST" });
  const b = join(ctx, { slot: 1, pid: "b", room: "TEST" });
  a.sent = [];
  b.sent = [];

  await send(room, a, { t: "me", c: "de", n: "Nope" });
  assert.equal(room.att(a).c, undefined, "country codes must be uppercase");

  const rawName = "  Alice\u0000\n" + "x".repeat(30);
  const expectedName = ("Alice" + "x".repeat(30)).slice(0, 20);
  await send(room, a, { t: "me", c: "DE", n: rawName });
  assert.equal(room.att(a).c, "DE");
  assert.equal(room.att(a).n, expectedName);
  assert.deepEqual(b.sent.at(-1), { t: "me", c: "DE", n: expectedName });
  assert.equal(a.sent.length, 0);

  await send(room, b, { t: "me", c: "FR", n: "Bob" });
  assert.deepEqual(a.sent.at(-1), { t: "me", c: "FR", n: "Bob" });
});

test("closing one connection makes the remaining player wait again", async () => {
  const { room, ctx } = await makeRoom();
  room.st.live = true;
  const a = join(ctx, { slot: 0, pid: "a", room: "TEST", ready: true });
  const b = join(ctx, { slot: 1, pid: "b", room: "TEST", ready: true });
  b.sent = [];

  room.webSocketClose(a, 1000);
  assert.equal(room.att(a).gone, 1);
  assert.equal(room.att(b).ready, false);
  assert.equal(room.st.live, false);
  assert.deepEqual(b.sent.at(-1), { t: "peer", n: 1, me: false, them: false, map: null });
});

const enc = new TextEncoder();
const hmac = async (key, data) => {
  const k = await crypto.subtle.importKey(
    "raw", typeof key === "string" ? enc.encode(key) : key,
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(data)));
};
const hex = (bytes) => [...bytes].map((x) => x.toString(16).padStart(2, "0")).join("");
async function initData(user, token, authDate = Math.floor(Date.now() / 1000)) {
  const params = new URLSearchParams({
    auth_date: String(authDate),
    query_id: "AA",
    user: JSON.stringify(user),
  });
  const secret = await hmac("WebAppData", token);
  const check = [...params].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`).join("\n");
  params.set("hash", hex(await hmac(secret, check)));
  return params.toString();
}

test("Telegram launch data must have a fresh valid signature", async () => {
  const token = "123456:test-token";
  const { room, ctx } = await makeRoom({ TG_BOT_TOKEN: token });
  const ws = join(ctx, { slot: 0, pid: "a", room: "TEST" });

  const good = await initData({ id: 42, first_name: "Ann" }, token);
  await send(room, ws, { t: "tg", d: good });
  assert.ok(ws.sent.some((m) => m.t === "tgok"));
  assert.equal(room.att(ws).tg, 42);

  const other = join(ctx, { slot: 1, pid: "b", room: "TEST" });
  const bad = good.replace(/hash=[0-9a-f]+/, "hash=" + "0".repeat(64));
  await send(room, other, { t: "tg", d: bad });
  assert.equal(room.att(other).tg, undefined);
  assert.ok(!other.sent.some((m) => m.t === "tgok"));

  const stale = await initData({ id: 43 }, token, Math.floor(Date.now() / 1000) - 90000);
  await send(room, other, { t: "tg", d: stale });
  assert.equal(room.att(other).tg, undefined);
  assert.ok(!other.sent.some((m) => m.t === "tgok"));
});

test("worker routing rejects missing rooms, missing upgrades, and unknown paths", async () => {
  const env = {};
  const noUpgrade = await worker.fetch(new Request("https://example.test/ws?room=ABC"), env);
  assert.equal(noUpgrade.status, 426);
  const noRoom = await worker.fetch(
    new Request("https://example.test/ws", { headers: { Upgrade: "websocket" } }), env,
  );
  assert.equal(noRoom.status, 400);
  const notFound = await worker.fetch(new Request("https://example.test/nope"), env);
  assert.equal(notFound.status, 404);
});

test("the Worker catalog matches the maps loaded by the page in order", () => {
  const html = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
  const loaded = [];
  for (const [, file] of html.matchAll(/<script src="(maps\/[^"?]+)/g)) {
    new Function("addMap", fs.readFileSync(path.join(root, "public", file), "utf8"))(
      (_, map) => loaded.push([map[4].seed, map[4].circ?.length ?? 13]),
    );
  }
  assert.deepEqual(MAPS, loaded);
});

function mockUpgrades(t) {
  const saved = globalThis.Response;
  globalThis.Response = class { constructor(_, options) { Object.assign(this, options); } };
  globalThis.WebSocketPair = class {
    constructor() {
      const server = new FakeSocket();
      return [{ server }, server];
    }
  };
  t.after(() => { globalThis.Response = saved; delete globalThis.WebSocketPair; });
  return async (room, pid, version = catalog) => {
    const req = new Request(`https://example.test/ws?room=TEST&pid=${pid}&catalog=${version}`, {
      headers: { Upgrade: "websocket" },
    });
    return (await room.fetch(req)).webSocket.server;
  };
}

test("stale and extra clients cannot replace a player or change the room", async (t) => {
  const connect = mockUpgrades(t);
  const { room } = await makeRoom();
  const a = await connect(room, "a");
  await connect(room, "b");
  await send(room, a, { t: "start" });
  const before = structuredClone(room.st);
  for (const stale of ["", catalog.slice(0, -1), catalog.split(".").reverse().join(".")]) {
    const ws = await connect(room, "a", stale);
    assert.equal(ws.sent[0].t, "refresh");
    assert.equal(ws.closed[0].code, 4001);
  }
  assert.equal((await connect(room, "c")).sent[0].t, "full");
  assert.deepEqual(room.st, before);
  assert.equal(a.closed.length, 0);
  assert.equal(room.socks().length, 2);
});

test("only the first rematch wins and late messages cannot affect the next race", async () => {
  const { room, ctx } = await makeRoom();
  const a = join(ctx, { slot: 0 });
  const b = join(ctx, { slot: 1 });
  room.go(2);
  room.st.winner = 0;
  const rematch = { t: "map", rid: 1, i: 2 };
  await send(room, a, rematch);
  await send(room, b, rematch);
  for (const rid of [undefined, 1, 3]) {
    await send(room, b, { t: "s", rid, x: 500 });
    await send(room, b, { t: "take", rid, i: 1 });
    await send(room, b, { t: "map", rid, i: 1 });
    await send(room, b, { t: "next", rid });
  }
  assert.equal(room.st.rid, 2);
  assert.deepEqual(room.st.taken, {});
  assert.deepEqual(a.sent.map(m => m.t), ["go", "go"]);
});

test("during a race, a new map needs the other player's yes", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1e12 });
  const { room, ctx } = await makeRoom();
  const a = join(ctx, { slot: 0 });
  const b = join(ctx, { slot: 1 });
  room.go(2);
  await send(room, a, { t: "take", rid: 1, i: 0 });
  await send(room, a, { t: "map", rid: 1, i: 5 });
  for (const ws of [a, b]) assert.deepEqual(ws.sent.at(-1), { t: "mapask", rid: 1, i: 5, p: 0 });
  // Nobody can answer their own question, or one that wasn't asked.
  await send(room, a, { t: "mapyes", rid: 1, i: 5 });
  for (const i of [6, null, undefined]) await send(room, b, { t: "mapyes", rid: 1, i });
  await send(room, b, { t: "mapoff", rid: 1 });
  assert.equal(room.st.rid, 1);
  // A no leaves the race as it was, circles included.
  await send(room, b, { t: "mapno", rid: 1, i: 5 });
  assert.deepEqual(a.sent.at(-1), { t: "mapno", rid: 1 });
  assert.deepEqual(room.st.taken, { 0: 0 });
  await send(room, b, { t: "mapyes", rid: 1, i: 5 });
  assert.equal(room.st.rid, 1, "too late to change your mind");
  // Taking the question back, or letting it expire.
  await send(room, a, { t: "map", rid: 1, i: 5 });
  await send(room, a, { t: "mapoff", rid: 1 });
  assert.deepEqual(b.sent.at(-1), { t: "mapoff", rid: 1 });
  await send(room, b, { t: "mapyes", rid: 1, i: 5 });
  await send(room, a, { t: "map", rid: 1, i: 5 });
  t.mock.timers.tick(30000);
  await send(room, b, { t: "mapyes", rid: 1, i: 5 });
  assert.equal(room.st.rid, 1);
  // Asking back for another map replaces the question.
  await send(room, a, { t: "map", rid: 1, i: 5 });
  await send(room, b, { t: "map", rid: 1, i: 6 });
  await send(room, b, { t: "mapyes", rid: 1, i: 5 });
  assert.equal(room.st.rid, 1);
  await send(room, a, { t: "mapyes", rid: 1, i: 6 });
  assert.deepEqual([room.st.rid, room.st.map, room.st.ask], [2, 6, null]);
  assert.deepEqual(room.st.wins, [0, 0], "the race they left counts for nobody");
  assert.ok(!a.sent.some((m) => m.t === "result"));
  // Both asking for the same map is a yes.
  await send(room, a, { t: "map", rid: 2, i: 7 });
  await send(room, b, { t: "map", rid: 2, i: 7 });
  assert.deepEqual([room.st.rid, room.st.map], [3, 7]);
  // A race that ends first settles it.
  await send(room, a, { t: "map", rid: 3, i: 8 });
  await send(room, a, { t: "resign", rid: 3 });
  await send(room, b, { t: "mapyes", rid: 3, i: 8 });
  assert.equal(room.st.rid, 3);
});

test("resigning gives the other player the win, once, and only while the race is undecided", async () => {
  const { room, ctx } = await makeRoom();
  const a = join(ctx, { slot: 0 });
  const b = join(ctx, { slot: 1 });
  room.go(2);
  await send(room, a, { t: "resign", rid: 0 });
  assert.equal(room.st.winner, null, "a late resignation from an earlier race is ignored");
  await send(room, a, { t: "resign", rid: 1 });
  const result = { t: "result", rid: 1, winner: 1, wins: [0, 1], resigned: true };
  assert.deepEqual(a.sent.at(-1), result);
  assert.deepEqual(b.sent.at(-1), result);
  await send(room, b, { t: "resign", rid: 1 });
  await send(room, b, { t: "take", rid: 1, i: 0 });
  assert.deepEqual(room.st.wins, [0, 1]);
  assert.deepEqual([a.sent.length, b.sent.length], [2, 2]);
  await send(room, a, { t: "next", rid: 1 });
  assert.equal(room.st.winner, null);
  assert.deepEqual(a.sent.at(-1).wins, [0, 1]);
});

test("a race can be withdrawn from until the first circle is taken, and then counts for nobody", async () => {
  const { room, ctx } = await makeRoom();
  const a = join(ctx, { slot: 0 });
  const b = join(ctx, { slot: 1 });
  room.go(2);
  await send(room, a, { t: "withdraw", rid: 1 });
  assert.deepEqual(a.sent.at(-1), { t: "withdrawn", rid: 1, p: 0 });
  assert.deepEqual(b.sent.at(-1), a.sent.at(-1));
  for (const t of ["withdraw", "resign", "take"]) await send(room, b, { t, rid: 1, i: 0 });
  assert.equal(b.sent.length, 2, "a race that has been called off can't be won or lost");
  assert.deepEqual(room.st.wins, [0, 0]);
  await send(room, b, { t: "next", rid: 1 });
  await send(room, b, { t: "take", rid: 2, i: 0 });
  await send(room, a, { t: "withdraw", rid: 2 });
  assert.equal(a.sent.at(-1).t, "took", "too late to withdraw");
  await send(room, a, { t: "resign", rid: 2 });
  assert.deepEqual(a.sent.at(-1).wins, [0, 1]);
});

test("one authoritative result survives an immediate rematch and reconnect, but not a new opponent", async (t) => {
  const connect = mockUpgrades(t);
  const { room } = await makeRoom();
  const a = await connect(room, "a");
  const b = await connect(room, "b");
  const genesis = MAPS.findIndex(([, count]) => count === 3);
  room.go(genesis);
  const rid = room.st.rid;
  for (const i of [3, 0, 1, 2]) await send(room, b, { t: "take", rid, i });
  assert.deepEqual(room.st.taken, { 0: 1, 1: 1 });
  const result = { t: "result", rid, winner: 1, wins: [0, 1] };
  assert.deepEqual(a.sent.at(-1), result);
  assert.deepEqual(b.sent.at(-1), result);
  assert.equal(b.sent.filter(m => m.t === "result").length, 1);
  await send(room, a, { t: "map", rid, i: genesis });
  assert.deepEqual(a.sent.at(-1).wins, [0, 1]);
  assert.equal(room.st.winner, null);
  room.webSocketClose(b, 1000);
  const rejoined = await connect(room, "b");
  await send(room, a, { t: "start" });
  assert.deepEqual(rejoined.sent.at(-1).wins, [0, 1]);
  room.webSocketClose(rejoined, 1000);
  const other = await connect(room, "c");
  await send(room, a, { t: "start" });
  assert.deepEqual(other.sent.at(-1).wins, [0, 0]);
  assert.deepEqual(a.sent.at(-1), other.sent.at(-1));
});

test("Telegram joins wait for verification and share a per-user cooldown across rooms", async (t) => {
  const token = "123456:test-token";
  const calls = [];
  const gates = new Map();
  const env = {
    TG_BOT_TOKEN: token,
    ROOMS: {
      idFromName: name => name,
      get(id) {
        if (!gates.has(id)) gates.set(id, new Room(new FakeCtx(), {}));
        return gates.get(id);
      },
    },
  };
  t.mock.method(globalThis, "fetch", async (url, { body }) => {
    if (url.endsWith("/sendMessage")) calls.push(JSON.parse(body));
    return Response.json({ result: { username: "ExampleBot" } });
  });

  async function meet(id, verifyFirst, leaveFirst = false) {
    const { room, ctx } = await makeRoom(env);
    const host = join(ctx, { room: "TEST", ready: false });
    const verify = async () => send(room, host, { t: "tg", d: await initData({ id }, token) });
    if (verifyFirst) await verify();
    const guest = join(ctx, { ready: true });
    const profile = { t: "me", c: "DE", n: "Alice" };
    await send(room, guest, profile);
    if (leaveFirst) room.webSocketClose(guest, 1000);
    if (!verifyFirst) await verify();
    if (!leaveFirst) await send(room, guest, profile);
  }

  await meet(42, false, true);
  assert.equal(calls.length, 0);
  await meet(42, false);
  assert.equal(calls.length, 1);
  assert.match(calls[0].text, /Alice joined/);
  await meet(42, true);
  assert.equal(calls.length, 1);
  await meet(43, true);
  assert.deepEqual(calls.map(c => c.chat_id), [42, 43]);
  gates.get("tg:42").ctx.data.set("lastNotification", Date.now() - 60000);
  await meet(42, true);
  assert.deepEqual(calls.map(c => c.chat_id), [42, 43, 42]);
});

async function makeLobby(t) {
  const connect = mockUpgrades(t);
  const ctx = new FakeCtx();
  const lobby = new Lobby(ctx, {});
  await ctx.loading;
  const enter = async (pid, c = "DE", n = "") => {
    const ws = await connect(lobby, pid);
    send(lobby, ws, { t: "me", c, n });
    return ws;
  };
  return { lobby, ctx, connect, enter };
}
const last = (ws, type) => ws.sent.filter((m) => m.t === type).at(-1);
const idOf = (ws) => ws.attachment.id;

test("the lobby lists only other free players and never reveals a player id", async (t) => {
  const { lobby, connect, enter } = await makeLobby(t);
  const a = await enter("aaaaaaaaaa", "DE");
  assert.deepEqual(last(a, "here").p, []);
  await connect(lobby, "silent"); // hasn't said who they are yet
  const b = await enter("bbbbbbbbbb", "FR", "Bea\u202e");
  assert.deepEqual(last(a, "here").p, [{ id: idOf(b), c: "FR", n: "Bea" }]);
  assert.deepEqual(last(b, "here").p, [{ id: idOf(a), c: "DE", n: "" }]);
  assert.doesNotMatch(JSON.stringify([a.sent, b.sent]), /aaaaaaaaaa|bbbbbbbbbb/);
  lobby.webSocketClose(b, 1001);
  assert.deepEqual(last(a, "here").p, []);
});

test("a player keeps their lobby id, and a newer tab replaces the older one", async (t) => {
  const { lobby, connect, enter } = await makeLobby(t);
  const old = await enter("same");
  const next = await enter("same");
  assert.equal(idOf(old), idOf(next));
  assert.equal(old.closed[0].code, 4000);
  assert.equal(lobby.free().length, 1);
  assert.equal((await connect(lobby, "stale", "1.2")).closed[0].code, 4001);
});

test("accepting a challenge sends both players, and nobody else, to one new room", async (t) => {
  const { lobby, enter } = await makeLobby(t);
  const a = await enter("a", "DE", "Ann"), b = await enter("b", "FR"), c = await enter("c", "IT");
  send(lobby, b, { t: "yes", id: idOf(a) }); // nobody asked
  assert.ok(!last(a, "go") && !last(b, "go"));
  send(lobby, a, { t: "ask", id: idOf(b) });
  assert.deepEqual(last(b, "ask"), { t: "ask", id: idOf(a), c: "DE", n: "Ann" });
  send(lobby, c, { t: "yes", id: idOf(a) }); // it wasn't c who was asked
  assert.ok(!last(a, "go"));
  send(lobby, c, { t: "ask", id: idOf(b) });
  send(lobby, b, { t: "yes", id: idOf(a) });
  const { room } = last(a, "go");
  assert.match(room, /^[A-Z0-9]{10}$/);
  assert.deepEqual(last(a, "go"), { t: "go", room, c: "FR", n: "" });
  assert.deepEqual(last(b, "go"), { t: "go", room, c: "DE", n: "Ann" });
  assert.ok(!last(c, "go"));
  assert.equal(last(c, "off").id, idOf(b));
  assert.deepEqual(last(c, "here").p, []);
});

test("two players who challenge each other are matched at once", async (t) => {
  const { lobby, enter } = await makeLobby(t);
  const a = await enter("a"), b = await enter("b");
  send(lobby, a, { t: "ask", id: idOf(b) });
  send(lobby, b, { t: "ask", id: idOf(a) });
  assert.equal(last(a, "go").room, last(b, "go").room);
});

test("a challenge ends when declined, cancelled, expired or abandoned", async (t) => {
  const { lobby, enter } = await makeLobby(t);
  const a = await enter("a"), b = await enter("b");
  const ask = () => send(lobby, a, { t: "ask", id: idOf(b) });
  const cannotAccept = () => {
    send(lobby, b, { t: "yes", id: idOf(a) });
    assert.ok(!last(a, "go") && !last(b, "go"));
  };
  ask();
  send(lobby, b, { t: "no", id: idOf(a) });
  assert.equal(last(a, "off").id, idOf(b));
  cannotAccept();
  ask();
  send(lobby, a, { t: "cancel" });
  assert.equal(last(b, "off").id, idOf(a));
  cannotAccept();
  ask();
  lobby.set(a, { ask: { to: idOf(b), at: Date.now() - 31000 } });
  cannotAccept();
  ask();
  b.sent = [];
  lobby.webSocketClose(a, 1001);
  assert.equal(last(b, "off").id, idOf(a));
  cannotAccept();
});

test("a player whose connection died is not listed, while pings keep a quiet one", async (t) => {
  const { lobby, enter } = await makeLobby(t);
  const a = await enter("a"), b = await enter("b");
  lobby.set(b, { at: Date.now() - 80000 });
  assert.deepEqual(lobby.free(), [a]);
  send(lobby, a, { t: "ask", id: idOf(b) });
  assert.equal(last(a, "off").id, idOf(b));
  b.ponged = new Date();
  assert.deepEqual(lobby.free(), [a, b]);
});

function makeRanking() {
  const db = new DatabaseSync(":memory:");
  const sql = {
    exec(query, ...values) {
      const rows = db.prepare(query).all(...values);
      return { toArray: () => rows.map((row) => ({ ...row })), [Symbol.iterator]: () => rows[Symbol.iterator]() };
    },
  };
  const ranking = new Ranking({ storage: { sql } }, {});
  const ask = (map, body, ip = "1.1.1.1") => ranking.fetch(new Request("https://x/times?map=" + map, body && {
    method: "POST", headers: { "CF-Connecting-IP": ip }, body: JSON.stringify(body),
  }));
  return { ranking, ask };
}
const player = (i) => "player" + String(i).padStart(4, "0");

test("every run counts in the high scores, and only your own are marked", async () => {
  const { ask } = makeRanking();
  const send = async (i, c, f, map = 13) => (await ask(map, { pid: player(i), c, f }, "ip" + i)).json();
  await send(1, "DE", 2000);
  await send(2, "FR", 1500);
  const again = await send(1, "DE", 2500);
  assert.deepEqual(again, { top: [{ c: "FR", f: 1500 }, { c: "DE", f: 2000, you: 1 }, { c: "DE", f: 2500, you: 1, now: 1 }] });
  assert.ok((await send(3, "IT", 1500)).top[1].now, "an equal time ranks behind the earlier one");
  assert.deepEqual(await (await ask(13)).json(), { top: [{ c: "FR", f: 1500 }, { c: "IT", f: 1500 }, { c: "DE", f: 2000 }, { c: "DE", f: 2500 }] });
  assert.deepEqual(await (await ask(7932)).json(), { top: [] });
});

test("the Hall of Fame has each map's record, and marks only your own", async () => {
  const { ranking, ask } = makeRanking();
  const fame = async (i) => (await ranking.fetch(new Request("https://x/times?pid=" + player(i)))).json();
  assert.deepEqual(await fame(1), { records: {} });
  await ask(13, { pid: player(1), c: "DE", f: 2000 });
  await ask(13, { pid: player(2), c: "FR", f: 1500 });
  await ask(13, { pid: player(3), c: "IT", f: 1500 });
  await ask(7932, { pid: player(1), c: "DE", f: 1800 });
  assert.deepEqual(await fame(1), { records: { 13: { c: "FR", f: 1500 }, 7932: { c: "DE", f: 1800, you: 1 } } });
  assert.equal((await ask("")).status, 400, "an empty map is still a mistake");
});

test("one player can hold all five places, and a slower run isn't listed", async () => {
  const { ask } = makeRanking();
  const send = async (i, f) => (await ask(13, { pid: player(i), c: "IT", f }, "ip" + i)).json();
  for (let i = 0; i < 5; i++) await send(1, 1000 + i);
  const slow = await send(1, 3000);
  assert.deepEqual(slow.top.map((t) => t.you), [1, 1, 1, 1, 1]);
  assert.ok(slow.top.every((t) => !t.now));
});

test("the ranking refuses impossible times, bad input and floods", async () => {
  const { ask } = makeRanking();
  const ok = { pid: player(1), c: "DE", f: 2000 };
  const bad = [{ f: 6 }, { f: 359 }, { f: 1500.5 }, { f: "2000" }, { f: 1e9 }, { c: "de" }, { c: ["DE"] }, { pid: "x" }, { pid: "x".repeat(300) }];
  for (const [i, b] of bad.entries()) assert.equal((await ask(13, { ...ok, ...b }, "ip" + i)).status, 400, JSON.stringify(b));
  assert.equal((await ask(14, ok)).status, 400, "unknown map");
  assert.deepEqual(await (await ask(13)).json(), { top: [] });
  for (let i = 0; i < 10; i++) assert.equal((await ask(13, ok)).status, 200);
  assert.equal((await ask(13, ok)).status, 429);
  assert.equal((await ask(13, ok, "2.2.2.2")).status, 200);
});

test("training wheels are told to both players at the start and hold until the next race", async () => {
  const { room, ctx } = await makeRoom();
  const a = join(ctx, { slot: 0, pid: "a", catalog, ready: true, wheels: 2 });
  const b = join(ctx, { slot: 1, pid: "b", catalog, ready: true, wheels: 0 });
  const go = (ws) => ws.sent.findLast((m) => m.t === "go");
  room.go(3);
  assert.deepEqual(go(a).wheels, [2, 0]);
  assert.deepEqual(go(b).wheels, [2, 0]);
  for (const w of [4, -1, 1.5, "1", null]) await send(room, a, { t: "wheels", w });
  room.go(3);
  assert.deepEqual(go(a).wheels, [2, 0]);
  const sent = b.sent.length;
  await send(room, a, { t: "wheels", w: 0 });
  assert.equal(b.sent.length, sent);
  room.go(3);
  assert.equal(go(b).wheels, undefined);
});

test("training wheels stay off against a page that doesn't know them", async () => {
  const { room, ctx } = await makeRoom();
  const a = join(ctx, { slot: 0, pid: "a", catalog, ready: true, wheels: 3 });
  join(ctx, { slot: 1, pid: "b", catalog, ready: true });
  room.go(3);
  assert.equal(a.sent.findLast((m) => m.t === "go").wheels, undefined);
});
