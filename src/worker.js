import { DurableObject } from "cloudflare:workers";
import { createKeys, push, validSub } from "./push.js";
const j = (o) => JSON.stringify(o);
const enc = new TextEncoder();
async function hmac(key, data) {
  const k = await crypto.subtle.importKey("raw", typeof key === "string" ? enc.encode(key) : key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(data)));
}
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
// Ordered [map seed, circle count] pairs. The map tests check these against the game.
const MAPS = [
  [13,13], [7932,13], [15851,13], [23770,9], [31689,13], [39608,7],
  [47527,5], [55446,13], [63365,13], [71284,13], [79203,13], [87122,13],
  [95041,13], [102960,13], [110879,3], [118798,5], [126717,7], [134636,7],
  [142555,5], [150474,7], [158394,7], [166312,9], [174231,5], [182150,11],
  [190069,7], [77331,9], [398200,9], [271828,9],
  [314159,7], [700192,9], [441476,9], [161803,15], [137081,31], [424242,83],
];
const catalog = "1." + MAPS.map(([seed]) => seed).join(".");

const HOLD_MS = 24 * 3600 * 1000; // how long a room keeps the seat of a player who asked to be notified
const TELL_MS = 60000; // at most one notification a minute, however often the friend comes and goes
const KEYS = "push:keys"; // the Room that keeps the key pair for notifications; no invite code can contain a colon
const ASK_MS = 30000; // how long a question to another player stands; the page hides it after the same time

// One Room per invite code. It relays ship positions, decides who touched each circle first, and picks the maps.
// Everything else (drawing the maps, physics) runs on the phones. A race starts once both players are ready: whoever joins is ready at once;
// whoever was waiting taps to start, since they may have gone off to send the invite.
//
// Someone waiting who asked for a notification can close the game. The room holds their seat and, when the friend
// arrives, sends it. The friend then waits in the room, and the race starts as soon as both are there.
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.st = { map: -1, pick: null, rid: 0, taken: {}, live: false, catalog, bag: [], wins: [0, 0], players: [] };
    this.holds = []; // the held seats: { pid, slot, sub, origin, at, told }
    ctx.blockConcurrencyWhile(async () => {
      const s = await ctx.storage.get("st");
      this.holds = (await ctx.storage.get("holds")) || [];
      if (s?.catalog === catalog) Object.assign(this.st, s);
      else if (s) this.st.rid = s.rid;
      for (const ws of this.socks()) {
        if (this.att(ws).catalog !== catalog) {
          this.set(ws, { gone: 1 });
          ws.close(4001, "refresh required");
        }
      }
    });
  }
  save() { this.ctx.storage.put("st", this.st); }
  att(w) { try { return w.deserializeAttachment() || {}; } catch { return {}; } }
  set(w, o) { try { w.serializeAttachment({ ...this.att(w), ...o }); } catch {} }
  socks(except) { return this.ctx.getWebSockets().filter((w) => w !== except && !this.att(w).gone); }
  all(o, except) {
    for (const w of this.socks(except)) { try { w.send(j(o)); } catch {} }
  }
  // A seat held for someone other than this player.
  held(pid) { return this.holds.find((h) => h.pid !== pid && Date.now() - h.at < HOLD_MS); }
  setHolds(holds) {
    if (!holds.length && !this.holds.length) return;
    this.holds = holds;
    this.ctx.storage.put("holds", holds);
    if (holds.length) this.ctx.storage.setAlarm(Math.max(...holds.map((h) => h.at)) + HOLD_MS);
    else this.ctx.storage.deleteAlarm();
  }
  // Nobody came for a day: forget where to send the notification.
  alarm() { this.setHolds(this.holds.filter((h) => Date.now() - h.at < HOLD_MS)); }
  hold(ws, s) {
    const { pid, slot, origin } = this.att(ws);
    const sub = pid && validSub(s, this.env.PUSH_TEST);
    const others = this.holds.filter((h) => h.pid !== pid);
    this.setHolds(sub ? [...others, { pid, slot, sub, origin, at: Date.now(), told: this.holds.find((h) => h.pid === pid)?.told || 0 }] : others);
    try { ws.send(j({ t: "held", on: !!sub })); } catch {}
  }
  // This player has just arrived: notify the other one if they've left the game or aren't looking at it.
  async tell(pid, room) {
    const h = this.held(pid);
    if (!h || Date.now() - h.told < TELL_MS) return;
    const there = this.socks().find((w) => this.att(w).pid === h.pid);
    if (there && !this.att(there).away) return;
    h.told = Date.now();
    this.setHolds(this.holds);
    let sent = false;
    try {
      const keys = await this.env.ROOMS.get(this.env.ROOMS.idFromName(KEYS)).pushKeys();
      sent = await push(h.sub, { room }, keys, h.origin);
    } catch {}
    if (sent || !this.holds.includes(h)) return;
    // They can't be reached, so don't promise the friend that they've been notified.
    this.setHolds(this.holds.filter((x) => x !== h));
    if (!there) for (const w of this.socks()) this.set(w, { ready: false });
    this.peers();
  }
  // Only for other objects and the Worker below; nothing a page sends gets here.
  async pushKeys() {
    if (!this.keys) {
      await this.ctx.blockConcurrencyWhile(async () => {
        this.keys = await this.ctx.storage.get("keys");
        if (this.keys) return;
        this.keys = await createKeys();
        await this.ctx.storage.put("keys", this.keys);
      });
    }
    return this.keys;
  }
  // Tell each player how many are here, who is ready, and which map was picked for the first race, if any. held: your
  // friend isn't here, but the room keeps their seat.
  peers(except) {
    const s = this.socks(except);
    for (const w of s) {
      const o = s.find((x) => x !== w);
      try { w.send(j({ t: "peer", n: s.length, me: !!this.att(w).ready, them: !!(o && this.att(o).ready), map: this.st.pick ?? null, ...(!o && this.held(this.att(w).pid) && { held: 1 }) })); } catch {}
    }
  }
  maybeGo() {
    const s = this.socks();
    if (s.length === 2 && !this.st.live && s.every((w) => this.att(w).ready)) this.go(this.st.pick ?? this.nextMap());
  }
  // Maps come in a shuffled order: a random first map, then none again until the room has raced them all, and
  // never the same map twice in a row. The room picks, so both players always fly the same one.
  nextMap() {
    const st = this.st, n = MAPS.length;
    if (!Array.isArray(st.bag) || !st.bag.length) {
      const b = [...Array(n).keys()];
      for (let i = n - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [b[i], b[k]] = [b[k], b[i]]; }
      if (n > 1 && b[n - 1] === st.map) [b[0], b[n - 1]] = [b[n - 1], b[0]];
      st.bag = b;
    }
    return st.bag.pop();
  }
  go(map) {
    const players = [];
    for (const ws of this.socks()) {
      const { slot, pid } = this.att(ws);
      players[slot] = pid;
    }
    // Keep the score across reconnects, but start fresh for a different pairing.
    if (players.some((pid, i) => pid !== this.st.players[i])) this.st.wins = [0, 0];
    this.st = { ...this.st, players, winner: null, map, pick: null, ask: null, bag: this.st.bag.filter((i) => i !== map), rid: this.st.rid + 1, taken: {}, side: 0, live: true };
    this.save();
    this.setHolds([]); // both are here
    // Some maps are different every round. The layout number makes both players build the same one.
    const layout = crypto.getRandomValues(new Uint32Array(1))[0];
    this.all({ t: "go", map, layout, rid: this.st.rid, wins: this.st.wins });
  }
  // During a race, a new map takes both players: one asks, and the race goes on until the other accepts. It then
  // counts for nobody. Asking again, or asking back for another map, replaces the question. If both want the same
  // map, that's a yes. Once the race is over, either player can pick the next map.
  askMap(slot, i) {
    const st = this.st;
    if (st.winner != null || this.askedMap(1 - slot) === i) return this.go(i);
    st.ask = { slot, i, at: Date.now() };
    this.save();
    this.all({ t: "mapask", rid: st.rid, i, p: slot });
  }
  // The map this player has asked for, while the question stands.
  askedMap(slot) {
    const { ask, winner } = this.st;
    return ask && winner == null && ask.slot === slot && Date.now() - ask.at < ASK_MS ? ask.i : null;
  }
  // t: "mapno" from whoever was asked, or "mapoff" from whoever asked.
  dropAsk(t) {
    this.st.ask = null;
    this.save();
    this.all({ t, rid: this.st.rid });
  }
  // On Penrose, flying through a crossing turns the world to one side for both players, and only the circles there count.
  turn(side) {
    const st = this.st;
    if (st.winner != null || (side !== 0 && side !== 1) || side === st.side) return;
    st.side = side;
    this.save();
    this.all({ t: "side", rid: st.rid, side });
  }
  take(slot, i) {
    const st = this.st;
    const count = MAPS[st.map][1];
    if (st.winner != null || !Number.isInteger(i) || i < 0 || i >= count || st.taken[i] !== undefined) return;
    st.taken[i] = slot;
    if (Object.values(st.taken).filter(p => p === slot).length > count / 2) {
      st.winner = slot;
      st.wins[slot]++;
    }
    this.save();
    this.all({ t: "took", rid: st.rid, i, p: slot });
    if (st.winner != null) this.all({ t: "result", rid: st.rid, winner: slot, wins: st.wins });
  }
  // Giving up hands the race to the other player, unless it's already decided.
  resign(slot) {
    const st = this.st;
    if (st.winner != null) return;
    st.winner = 1 - slot;
    st.wins[st.winner]++;
    this.save();
    this.all({ t: "result", rid: st.rid, winner: st.winner, wins: st.wins, resigned: true });
  }
  // Before the first circle, either player can call the race off. It has no winner, and nobody can win it any more.
  withdraw(slot) {
    const st = this.st;
    if (st.winner != null || Object.keys(st.taken).length) return;
    st.winner = -1;
    this.save();
    this.all({ t: "withdrawn", rid: st.rid, p: slot });
  }
  async fetch(req) {
    if (req.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
    const u = new URL(req.url);
    const pid = (u.searchParams.get("pid") || "").replace(/[^a-z0-9]/gi, "").slice(0, 16);
    const room = (u.searchParams.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
    const [client, server] = Object.values(new WebSocketPair());
    // Reject a stale page before it can take over a seat or change the shuffle.
    if (u.searchParams.get("catalog") !== catalog) {
      server.accept();
      server.send(j({ t: "refresh" }));
      server.close(4001, "refresh required");
      return new Response(null, { status: 101, webSocket: client });
    }
    // The same player connecting again (a reload, or back from a notification) takes over their old seat.
    let slot;
    const old = pid && this.socks().find((w) => this.att(w).pid === pid);
    if (old) {
      slot = this.att(old).slot;
      this.set(old, { gone: 1 });
      try { old.close(4000, "replaced"); } catch {}
      this.st.live = false; this.save();
    }
    const socks = this.socks(), mine = this.holds.find((h) => h.pid === pid), held = this.held(pid);
    const there = socks.map((w) => this.att(w).pid);
    if (socks.length + this.holds.filter((h) => h.pid !== pid && h.at > Date.now() - HOLD_MS && !there.includes(h.pid)).length >= 2) {
      server.accept(); server.send(j({ t: "full" })); server.close(1000, "full");
      return new Response(null, { status: 101, webSocket: client });
    }
    if (!old && !socks.length && !mine && !held) {
      this.st.players = [];
      this.st.wins = [0, 0];
      this.st.pick = null;
      this.save();
    }
    // An invite link can name the map for the first race. What was picked in the room comes first, since the link may
    // be older, and once the two have raced, opening the link again changes nothing.
    const map = u.searchParams.get("map");
    if (/^\d{1,3}$/.test(map) && +map < MAPS.length && this.st.pick == null && !this.st.players.length) {
      this.st.pick = +map;
      this.save();
    }
    slot ??= mine?.slot ?? ([...socks.map((w) => this.att(w).slot), held?.slot].includes(0) ? 1 : 0);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ slot, pid, room, catalog, origin: u.origin, ready: socks.length > 0 || !!held });
    server.send(j({ t: "hello", slot }));
    this.peers(); this.maybeGo();
    if (!old || this.att(old).away) this.ctx.waitUntil(this.tell(pid, room));
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws, msg) {
    if (typeof msg !== "string" || msg.length > 2048) return;
    let m; try { m = JSON.parse(msg); } catch { return; }
    if (!m || typeof m !== "object" || (msg.length > 400 && m.t !== "sub")) return;
    const a = this.att(ws), st = this.st;
    if (a.gone) return;
    const n = (v) => Math.max(-9999, Math.min(9999, +v || 0));
    if (["s", "take", "side", "resign", "withdraw", "next", "map", "mapyes", "mapno", "mapoff"].includes(m.t) && (!st.live || m.rid !== st.rid)) return;
    if (m.t === "s") {
      this.all({ t: "s", rid: st.rid, x: n(m.x), y: n(m.y), vx: n(m.vx), vy: n(m.vy), a: n(m.a), d: m.d ? 1 : 0, th: m.th ? 1 : 0 }, ws);
    } else if (m.t === "take") {
      // Too late if the other player has just turned the world away from that circle.
      if (m.side === undefined || m.side === st.side) this.take(a.slot, m.i);
    } else if (m.t === "side") {
      this.turn(m.side);
    } else if (m.t === "resign") {
      this.resign(a.slot);
    } else if (m.t === "withdraw") {
      this.withdraw(a.slot);
    } else if (m.t === "next") {
      this.go(this.nextMap());
    } else if (m.t === "map" && Number.isInteger(m.i) && m.i >= 0 && m.i < MAPS.length) {
      this.askMap(a.slot, m.i);
    } else if (m.t === "mapyes" || m.t === "mapno") {
      // The answer names the map, in case the question has just changed.
      if (!Number.isInteger(m.i) || this.askedMap(1 - a.slot) !== m.i) return;
      if (m.t === "mapyes") this.go(m.i);
      else this.dropAsk("mapno");
    } else if (m.t === "mapoff") {
      if (this.askedMap(a.slot) != null) this.dropAsk("mapoff");
    } else if (m.t === "pick" && !st.live && !a.ready && !this.held(a.pid) && (m.i === null || (Number.isInteger(m.i) && m.i >= 0 && m.i < MAPS.length))) {
      // Whoever is waiting picks the map for the first race, or null for any.
      st.pick = m.i;
      this.save(); this.peers();
    } else if (m.t === "sub" && !st.live) {
      // Notify this player when their friend comes, and hold their seat. Without a subscription: don't any more.
      this.hold(ws, m.s);
    } else if (m.t === "away") {
      this.set(ws, { away: !!m.on });
      // Someone waiting for a held seat to fill who looks away taps to start after all, so the race can't start unseen.
      if (m.on && a.ready && !st.live && this.socks().length === 1) {
        this.set(ws, { ready: false });
        this.peers();
      }
    } else if (m.t === "start") {
      this.set(ws, { ready: true }); this.peers(); this.maybeGo();
    } else if (m.t === "me" && typeof m.c === "string" && /^[A-Z]{2}$/.test(m.c)) {
      // A player's country: remember it, tell the other player, send back the other's.
      this.set(ws, { c: m.c });
      this.all({ t: "me", c: m.c }, ws);
      for (const w of this.socks(ws)) {
        const o = this.att(w);
        if (o.c) ws.send(j({ t: "me", c: o.c }));
      }
    }
  }
  webSocketClose(ws, code) {
    try { ws.close(code && code < 1005 ? code : 1000, "bye"); } catch {}
    if (this.att(ws).gone) return;// replaced by the same player's new connection
    this.set(ws, { gone: 1 });
    // Whoever stays is waiting again, and taps to start when someone (re)joins, unless they're waiting for a player
    // whose seat is held.
    const back = this.holds.some((h) => h.pid === this.att(ws).pid);
    for (const w of this.socks(ws)) this.set(w, { ready: back && !!this.att(w).ready });
    this.st.live = false; this.save(); this.peers(ws);
  }
  webSocketError(ws) { this.webSocketClose(ws, 1011); }
}

// One Lobby for everyone, so that people who have the game open can find each other. Being connected means being
// free to race: a player's page connects while they're in the menu or flying alone, and disconnects when it's hidden
// or in an online room. Two players who agree to race get a fresh room code each, and the Room takes it from there.
//
// Everything about a player lives on their socket, so the object can hibernate between events. No timers: that would
// keep it awake, and an object that is awake all day uses most of the free plan's daily duration.
// Other players see only { id, c }. The pid stays here, because it is what lets a player reclaim a seat in a Room.
const STALE_MS = 70000; // the page pings every 25 s, so by now the phone has lost its connection
const LISTED = 10;
export class Lobby extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // Cloudflare answers these pings itself, without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    ctx.blockConcurrencyWhile(async () => {
      // Public ids are derived from the pid with a secret salt: the same player keeps the same id when they
      // reconnect (so dismissing someone lasts), and nobody can work back to the pid.
      this.salt = await ctx.storage.get("salt");
      if (!this.salt) {
        this.salt = crypto.randomUUID();
        await ctx.storage.put("salt", this.salt);
      }
      for (const ws of this.socks()) if (this.att(ws).catalog !== catalog) this.drop(ws, 4001, "refresh required");
    });
  }
  att(w) { try { return w.deserializeAttachment() || {}; } catch { return {}; } }
  set(w, o) { try { w.serializeAttachment({ ...this.att(w), ...o }); } catch {} }
  tell(w, o) { try { w.send(j(o)); } catch {} }
  socks() { return this.ctx.getWebSockets().filter((w) => !this.att(w).gone); }
  drop(w, code, reason) {
    this.set(w, { gone: 1 });
    try { w.close(code, reason); } catch {}
  }
  // Everyone who can be challenged: they've said who they are, and their connection is alive.
  free() {
    const now = Date.now();
    return this.socks().filter((w) => {
      const a = this.att(w), ping = this.ctx.getWebSocketAutoResponseTimestamp(w);
      return a.c && now - Math.max(a.at, ping ? ping.getTime() : 0) < STALE_MS;
    });
  }
  find(id) { return this.free().find((w) => this.att(w).id === id); }
  // The player this one has challenged, while the challenge stands.
  asked(w) { const { ask } = this.att(w); return ask && Date.now() - ask.at < ASK_MS ? ask.to : null; }
  who(w) { const { id, c } = this.att(w); return { id, c }; }
  // Tell everyone who else is here.
  list() {
    const free = this.free();
    for (const w of free) this.tell(w, { t: "here", p: free.filter((x) => x !== w).slice(0, LISTED).map((x) => this.who(x)) });
  }
  // Withdraw a player's own challenge.
  unask(w) {
    const to = this.asked(w);
    this.set(w, { ask: null });
    const other = to && this.find(to);
    if (other) this.tell(other, { t: "off", id: this.att(w).id });
  }
  // A player is no longer free: withdraw their challenge, and tell whoever was challenging them.
  left(w) {
    const { id } = this.att(w);
    this.unask(w);
    for (const x of this.socks()) {
      if (x === w || this.asked(x) !== id) continue;
      this.set(x, { ask: null });
      this.tell(x, { t: "off", id });
    }
  }
  match(a, b) {
    const room = [...crypto.getRandomValues(new Uint8Array(10))].map((v) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[v % 32]).join("");
    const pa = this.who(a), pb = this.who(b);
    for (const w of [a, b]) this.set(w, { ask: null, gone: 1 });
    this.left(a); this.left(b);
    this.tell(a, { t: "go", room, c: pb.c });
    this.tell(b, { t: "go", room, c: pa.c });
    for (const w of [a, b]) this.drop(w, 1000, "matched");
    this.list();
  }
  async fetch(req) {
    const u = new URL(req.url);
    const pid = (u.searchParams.get("pid") || "").replace(/[^a-z0-9]/gi, "").slice(0, 16);
    if (!pid) return new Response("missing player", { status: 400 });
    const [client, server] = Object.values(new WebSocketPair());
    if (u.searchParams.get("catalog") !== catalog) {
      server.accept();
      server.close(4001, "refresh required");
      return new Response(null, { status: 101, webSocket: client });
    }
    const id = hex(await hmac(this.salt, pid)).slice(0, 16);
    // One entry per player: a newer tab takes over from an older one.
    for (const w of this.socks()) {
      if (this.att(w).id !== id) continue;
      this.left(w);
      this.drop(w, 4000, "replaced");
    }
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ id, catalog, at: Date.now() });
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws, msg) {
    if (typeof msg !== "string" || msg.length > 400) return;
    let m; try { m = JSON.parse(msg); } catch { return; }
    if (!m || typeof m !== "object") return;
    const a = this.att(ws);
    if (a.gone) return;
    this.set(ws, { at: Date.now() });
    if (m.t === "me" && typeof m.c === "string" && /^[A-Z]{2}$/.test(m.c)) {
      this.set(ws, { c: m.c });
      this.list();
      return;
    }
    if (!a.c) return;
    if (m.t === "cancel") return this.unask(ws);
    if (typeof m.id !== "string" || m.id === a.id) return;
    const other = this.find(m.id);
    if (m.t === "ask") {
      if (this.asked(ws) === m.id) return;
      this.unask(ws);
      if (!other) return this.tell(ws, { t: "off", id: m.id });
      if (this.asked(other) === a.id) return this.match(other, ws); // both asked: that's a yes
      this.set(ws, { ask: { to: m.id, at: Date.now() } });
      this.tell(other, { t: "ask", ...this.who(ws) });
    } else if (m.t === "yes") {
      if (other && this.asked(other) === a.id) this.match(other, ws);
      else this.tell(ws, { t: "off", id: m.id });
    } else if (m.t === "no" && other && this.asked(other) === a.id) {
      this.set(other, { ask: null });
      this.tell(other, { t: "off", id: a.id });
    }
  }
  webSocketClose(ws, code) {
    try { ws.close(code && code < 1005 ? code : 1000, "bye"); } catch {}
    if (this.att(ws).gone) return;
    this.set(ws, { gone: 1 });
    this.left(ws);
    this.list();
  }
  webSocketError(ws) { this.webSocketClose(ws, 1011); }
}

// The time trial high scores: one object with every finished run on each map, under the map's seed. As in an arcade,
// one player can hold all five places.
// There are no accounts. A player is the random id their browser made up, which marks their own runs for them; it
// never leaves this object, because it is also what reclaims a seat in a Room. Others see only country and time.
//
// Times come from the player's own device, so a determined cheat can make one up. These limits stop the lazy ones.
const MIN_FRAMES = 360; // 6 s at 60 frames a second: faster than anyone could fly through any map's circles
const MAX_FRAMES = 60 * 60 * 60; // an hour
const SENDS_PER_MINUTE = 10; // from one address
export class Ranking extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS runs (
      id INTEGER PRIMARY KEY, map INTEGER, player TEXT, country TEXT, frames INTEGER, at INTEGER)`);
    this.sql.exec("CREATE INDEX IF NOT EXISTS quickest ON runs (map, frames)");
    this.sends = new Map(); // address → sends in the current minute; forgetting it when the object sleeps is fine
    this.minute = 0;
  }
  tooMany(ip) {
    const minute = Math.floor(Date.now() / 60000);
    if (minute !== this.minute) { this.sends.clear(); this.minute = minute; }
    const n = (this.sends.get(ip) || 0) + 1;
    this.sends.set(ip, n);
    return n > SENDS_PER_MINUTE;
  }
  // The five fastest runs, with a mark on the asking player's own and on the run they've just flown.
  // Of two equal times, the earlier one stays ahead.
  top(map, pid = "", run = 0) {
    return this.sql.exec("SELECT country, frames, player, id FROM runs WHERE map = ? ORDER BY frames, id LIMIT 5", map).toArray()
      .map((r) => ({ c: r.country, f: r.frames, ...(r.player === pid && { you: 1 }), ...(r.id === run && { now: 1 }) }));
  }
  // For the Hall of Fame: the record on every map that has one, by seed, and the medal table. A map's gold, silver and
  // bronze go to the three quickest countries, one each, or whoever flies a map over and over would take all three.
  fame(pid) {
    const records = {}, table = new Map(); // country → its medals
    for (const [seed] of MAPS) {
      const placed = new Set();
      for (const r of this.sql.exec("SELECT country, frames, player FROM runs WHERE map = ? ORDER BY frames, id", seed)) {
        if (!placed.size) records[seed] = { c: r.country, f: r.frames, ...(r.player === pid && { you: 1 }) };
        if (placed.has(r.country)) continue;
        if (!table.has(r.country)) table.set(r.country, { c: r.country, g: 0, s: 0, b: 0 });
        table.get(r.country)["gsb"[placed.size]]++;
        placed.add(r.country);
        if (placed.size === 3) break;
      }
    }
    // As at the Olympics, one gold beats any number of silvers.
    const medals = [...table.values()].sort((x, y) => y.g - x.g || y.s - x.s || y.b - x.b || (x.c < y.c ? -1 : 1));
    return { records, medals };
  }
  submit(map, { pid, c, f }) {
    const [{ id }] = this.sql.exec("INSERT INTO runs (map, player, country, frames, at) VALUES (?, ?, ?, ?, ?) RETURNING id", map, pid, c, f, Date.now()).toArray();
    return { top: this.top(map, pid, id) };
  }
  async fetch(req) {
    const q = new URL(req.url).searchParams;
    if (req.method === "GET" && !q.has("map")) return Response.json(this.fame(q.get("pid")));
    const map = Number(q.get("map"));
    if (!MAPS.some(([seed]) => seed === map)) return new Response("unknown map", { status: 400 });
    if (req.method === "GET") return Response.json({ top: this.top(map) });
    if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
    if (this.tooMany(req.headers.get("CF-Connecting-IP") || "")) return new Response("too many times", { status: 429 });
    const text = await req.text();
    let m; try { m = text.length <= 200 && JSON.parse(text); } catch {}
    if (!m || typeof m.pid !== "string" || !/^[a-z0-9]{8,16}$/.test(m.pid) || typeof m.c !== "string" || !/^[A-Z]{2}$/.test(m.c) ||
      !Number.isInteger(m.f) || m.f < MIN_FRAMES || m.f > MAX_FRAMES) return new Response("bad time", { status: 400 });
    return Response.json(this.submit(map, m));
  }
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (u.pathname === "/ws") {
      if (req.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
      const code = (u.searchParams.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
      if (!code) return new Response("missing room", { status: 400 });
      return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
    }
    if (u.pathname === "/lobby") {
      if (req.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
      return env.LOBBY.get(env.LOBBY.idFromName("global")).fetch(req);
    }
    // For notifications: the public key that a browser's subscription is made with.
    if (u.pathname === "/push-key") return new Response((await env.ROOMS.get(env.ROOMS.idFromName(KEYS)).pushKeys()).publicKey);
    // Which deployment is live, so that a page left open can tell when it's out of date.
    if (u.pathname === "/version") return new Response(env.VERSION?.id || "", { headers: { "Cache-Control": "no-store" } });
    if (u.pathname === "/times") return env.RANKING.get(env.RANKING.idFromName("global")).fetch(req);
    return new Response("Not found", { status: 404 });
  },
};
