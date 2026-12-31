import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = fs.readFileSync(path.join(root, "src/worker.js"), "utf8");

// Node cannot import Cloudflare's built-in module, so swap in the same tiny base class for tests.
const testable = source.replace(
  'import { DurableObject } from "cloudflare:workers";',
  'class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }',
).replace("./push.js", pathToFileURL(path.join(root, "src/push.js")).href);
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
      get: async (key) => this.data.get(key),
      put: async (key, value) => { this.puts++; this.data.set(key, value); },
      setAlarm: (at) => { this.alarm = at; },
      deleteAlarm: () => { this.alarm = null; },
    };
  }
  blockConcurrencyWhile(fn) { return (this.loading = fn()); }
  waitUntil(promise) { this.background = promise; }
  acceptWebSocket(ws) { this.sockets.push(ws); }
  getWebSockets() { return this.sockets; }
  setWebSocketAutoResponse() {}
  getWebSocketAutoResponseTimestamp(ws) { return ws.ponged || null; }
}

async function makeRoom() {
  const ctx = new FakeCtx();
  const room = new Room(ctx, {});
  await ctx.loading;
  return { room, ctx };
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
  assert.equal(b.sent.length, 0, "oversized messages are ignored");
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

test("a player's country is checked and shared with the peer, and nothing else is", async () => {
  const { room, ctx } = await makeRoom();
  const a = join(ctx, { slot: 0, pid: "a", room: "TEST" });
  const b = join(ctx, { slot: 1, pid: "b", room: "TEST" });
  a.sent = [];
  b.sent = [];

  await send(room, a, { t: "me", c: "de" });
  assert.equal(room.att(a).c, undefined, "country codes must be uppercase");

  await send(room, a, { t: "me", c: "DE", n: "Alice" });
  assert.equal(room.att(a).c, "DE");
  assert.deepEqual(b.sent.at(-1), { t: "me", c: "DE" });
  assert.equal(a.sent.length, 0);

  await send(room, b, { t: "me", c: "FR" });
  assert.deepEqual(a.sent.at(-1), { t: "me", c: "FR" });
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

async function makeLobby(t) {
  const connect = mockUpgrades(t);
  const ctx = new FakeCtx();
  const lobby = new Lobby(ctx, {});
  await ctx.loading;
  const enter = async (pid, c = "DE") => {
    const ws = await connect(lobby, pid);
    send(lobby, ws, { t: "me", c });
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
  const b = await enter("bbbbbbbbbb", "FR");
  assert.deepEqual(last(a, "here").p, [{ id: idOf(b), c: "FR" }]);
  assert.deepEqual(last(b, "here").p, [{ id: idOf(a), c: "DE" }]);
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
  const a = await enter("a", "DE"), b = await enter("b", "FR"), c = await enter("c", "IT");
  send(lobby, b, { t: "yes", id: idOf(a) }); // nobody asked
  assert.ok(!last(a, "go") && !last(b, "go"));
  send(lobby, a, { t: "ask", id: idOf(b) });
  assert.deepEqual(last(b, "ask"), { t: "ask", id: idOf(a), c: "DE" });
  send(lobby, c, { t: "yes", id: idOf(a) }); // it wasn't c who was asked
  assert.ok(!last(a, "go"));
  send(lobby, c, { t: "ask", id: idOf(b) });
  send(lobby, b, { t: "yes", id: idOf(a) });
  const { room } = last(a, "go");
  assert.match(room, /^[A-Z0-9]{10}$/);
  assert.deepEqual(last(a, "go"), { t: "go", room, c: "FR" });
  assert.deepEqual(last(b, "go"), { t: "go", room, c: "DE" });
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
  assert.deepEqual(await fame(1), { records: {}, medals: [] });
  await ask(13, { pid: player(1), c: "DE", f: 2000 });
  await ask(13, { pid: player(2), c: "FR", f: 1500 });
  await ask(13, { pid: player(3), c: "IT", f: 1500 });
  await ask(7932, { pid: player(1), c: "DE", f: 1800 });
  assert.deepEqual((await fame(1)).records, { 13: { c: "FR", f: 1500 }, 7932: { c: "DE", f: 1800, you: 1 } });
  assert.equal((await ask("")).status, 400, "an empty map is still a mistake");
});

test("a country gets one medal per map, for its best run, and gold counts first", async () => {
  const { ranking, ask } = makeRanking();
  const send = (map, c, f, i = 1) => ask(map, { pid: player(i), c, f }, c + map + f);
  for (const f of [1000, 1010, 1020]) await send(13, "KY", f);
  await send(13, "NR", 1500, 2);
  await send(13, "DE", 1500, 3); // as quick as Nauru, but later
  await send(13, "FR", 1600, 4); // fourth
  await send(7932, "NR", 900, 2);
  await send(15851, "DE", 900, 5);
  await send(15851, "NR", 950, 6); // another device for the same country
  await send(23770, "DE", 1200);
  await send(23770, "KY", 1100);
  const { medals } = await (await ranking.fetch(new Request("https://x/times?pid=" + player(1)))).json();
  assert.deepEqual(medals, [
    { c: "KY", g: 2, s: 0, b: 0 },
    { c: "NR", g: 1, s: 2, b: 0 },
    { c: "DE", g: 1, s: 1, b: 1 },
  ]);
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

// A browser's side of a subscription, with the push service played by fetch().
async function subscriber(t, status = 201) {
  const b64 = (b) => Buffer.from(b).toString("base64url");
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const theirs = Buffer.from(await crypto.subtle.exportKey("raw", pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const got = [];
  t.mock.method(globalThis, "fetch", async (url, { headers, body }) => {
    // Decrypt as RFC 8291 says a browser does, with Node's own HKDF.
    const { hkdfSync, createDecipheriv } = await import("node:crypto");
    body = Buffer.from(body);
    const salt = body.subarray(0, 16), sender = body.subarray(21, 86), sealed = body.subarray(86);
    const key = await crypto.subtle.importKey("raw", sender, { name: "ECDH", namedCurve: "P-256" }, false, []);
    const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: key }, pair.privateKey, 256);
    const secret = hkdfSync("sha256", Buffer.from(shared), auth, Buffer.concat([Buffer.from("WebPush: info\0"), theirs, sender]), 32);
    const part = (info, n) => Buffer.from(hkdfSync("sha256", Buffer.from(secret), salt, Buffer.from(info), n));
    const open = createDecipheriv("aes-128-gcm", part("Content-Encoding: aes128gcm\0", 16), part("Content-Encoding: nonce\0", 12));
    open.setAuthTag(sealed.subarray(-16));
    const text = Buffer.concat([open.update(sealed.subarray(0, -16)), open.final()]);
    assert.equal(text.at(-1), 2);
    got.push({ url, headers, data: JSON.parse(text.subarray(0, -1)) });
    return { ok: status < 300, status };
  });
  return { got, sub: { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: b64(theirs), auth: b64(auth) } } };
}
async function pushRoom() {
  const { room, ctx } = await makeRoom();
  const keeper = new Room(new FakeCtx(), {});
  room.env = { ROOMS: { idFromName: (name) => name, get: (id) => (assert.equal(id, "push:keys"), keeper) } };
  return { room, ctx, keeper };
}

test("a player who has closed the game is notified, keeps their seat and map, and the race starts when they're back", async (t) => {
  const connect = mockUpgrades(t);
  const { got, sub } = await subscriber(t);
  const { room, ctx, keeper } = await pushRoom();
  const host = await connect(room, "host");
  await send(room, host, { t: "pick", i: 5 });
  await send(room, host, { t: "sub", s: sub });
  assert.deepEqual(host.sent.at(-1), { t: "held", on: true });
  room.webSocketClose(host, 1001);

  const guest = await connect(room, "guest");
  await ctx.background;
  assert.deepEqual(guest.sent.at(-1), { t: "peer", n: 1, me: true, them: false, map: 5, held: 1 });
  assert.equal(got.length, 1);
  assert.deepEqual(got[0].data, { room: "TEST" });
  assert.ok(!JSON.stringify(guest.sent).includes("fcm"), "the friend never sees where the notification goes");

  // The signature is the Worker's, for this push service.
  const [, jwt, k] = got[0].headers.Authorization.match(/^vapid t=(.+), k=(.+)$/);
  const [head, claims, signature] = jwt.split(".");
  assert.equal(k, (await keeper.pushKeys()).publicKey);
  const key = await crypto.subtle.importKey("raw", Buffer.from(k, "base64url"), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, Buffer.from(signature, "base64url"), Buffer.from(head + "." + claims)));
  const { aud, sub: subject, exp } = JSON.parse(Buffer.from(claims, "base64url"));
  assert.equal(aud, "https://fcm.googleapis.com");
  assert.equal(subject, "https://example.test");
  assert.ok(exp * 1000 - Date.now() < 86400000);

  assert.equal((await connect(room, "stranger")).sent[0].t, "full");
  await send(room, guest, { t: "pick", i: 1 });
  const back = await connect(room, "host");
  assert.equal(back.sent.find((m) => m.t === "go").map, 5);
  assert.equal(room.att(back).slot, 0);
  assert.deepEqual(room.holds, []);
  assert.equal(ctx.alarm, null);
});

test("no notification while you're looking, or twice in a minute, or after leaving", async (t) => {
  const connect = mockUpgrades(t);
  const { got, sub } = await subscriber(t);
  const { room, ctx } = await pushRoom();
  const host = await connect(room, "host");
  await send(room, host, { t: "sub", s: sub });
  const visit = async () => {
    const guest = await connect(room, "guest");
    await ctx.background;
    room.webSocketClose(guest, 1001);
  };
  await visit();
  assert.equal(got.length, 0);
  await send(room, host, { t: "away", on: true });
  await visit();
  await visit();
  assert.equal(got.length, 1);
  room.holds[0].told -= 60000;
  await visit();
  assert.equal(got.length, 2);
  room.holds[0].told = 0;
  await send(room, host, { t: "sub", s: null });
  await visit();
  assert.equal(got.length, 2);
});

test("a friend waiting for a held seat who looks away has to tap, and can be notified too", async (t) => {
  const connect = mockUpgrades(t);
  const { got, sub } = await subscriber(t);
  const { room, ctx } = await pushRoom();
  const host = await connect(room, "host");
  await send(room, host, { t: "sub", s: sub });
  room.webSocketClose(host, 1001);
  const guest = await connect(room, "guest");
  await ctx.background;
  await send(room, guest, { t: "sub", s: sub });
  await send(room, guest, { t: "away", on: true });
  await connect(room, "host");
  await ctx.background;
  assert.equal(room.st.live, false);
  assert.equal(got.length, 2);
  await send(room, guest, { t: "start" });
  assert.equal(room.st.live, true);
});

test("a seat is given up when the notification can't be delivered or nobody comes for a day", async (t) => {
  const connect = mockUpgrades(t);
  const { sub } = await subscriber(t, 410);
  const { room, ctx } = await pushRoom();
  const host = await connect(room, "host");
  await send(room, host, { t: "sub", s: sub });
  room.webSocketClose(host, 1001);
  const guest = await connect(room, "guest");
  await ctx.background;
  assert.deepEqual(guest.sent.at(-1), { t: "peer", n: 1, me: false, them: false, map: null });

  await send(room, guest, { t: "sub", s: sub });
  assert.ok(ctx.alarm > Date.now());
  room.holds[0].at -= 86400000;
  room.alarm();
  assert.deepEqual(ctx.data.get("holds"), []);
});

test("notifications only go to the browsers' push services", async (t) => {
  const { sub } = await subscriber(t);
  const { room, ctx } = await pushRoom();
  const host = join(ctx, { slot: 0, pid: "host", room: "TEST" });
  for (const endpoint of ["https://evil.test/", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.test/x", "https://evil.test/?.push.apple.com/", undefined]) {
    await send(room, host, { t: "sub", s: { ...sub, endpoint } });
    assert.deepEqual(host.sent.at(-1), { t: "held", on: false });
  }
  for (const endpoint of ["https://web.push.apple.com/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-par02p.notify.windows.com/w/?token=x"]) {
    await send(room, host, { t: "sub", s: { ...sub, endpoint } });
    assert.deepEqual(host.sent.at(-1), { t: "held", on: true });
  }
});
