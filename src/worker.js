import { DurableObject } from "cloudflare:workers";
const j = (o) => JSON.stringify(o);
// Names are plain text, at most 20 characters.
const clean = (s) => typeof s === "string"
  ? [...s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, "").trim()].slice(0, 20).join("")
  : "";

// Telegram. With the bot's token set as the secret TG_BOT_TOKEN, a player in Telegram who is waiting for a friend
// gets a message from the bot when the friend joins. Without it, nothing here runs.
// Launch data is only trusted after checking Telegram's signature with the token
// (core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app), so nobody can make the bot message
// someone else.
const enc = new TextEncoder();
async function hmac(key, data) {
  const k = await crypto.subtle.importKey("raw", typeof key === "string" ? enc.encode(key) : key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(data)));
}
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
async function tgUser(initData, token) {
  const p = new URLSearchParams(initData), hash = p.get("hash") || "";
  if (!/^[0-9a-f]{64}$/.test(hash) || !(Date.now() / 1000 - Number(p.get("auth_date")) < 86400)) return null;
  const secret = await hmac("WebAppData", token);
  // Every field but the hash, sorted by name. Telegram later added a "signature" field; accept it either way.
  for (const skip of [["hash"], ["hash", "signature"]]) {
    const check = [...p].filter(([k]) => !skip.includes(k)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join("\n");
    if (hex(await hmac(secret, check)) === hash) {
      try { const u = JSON.parse(p.get("user")); return Number.isInteger(u?.id) ? u : null; } catch { return null; }
    }
  }
  return null;
}
let botName = null;
async function tgApi(env, method, body) {
  const r = await fetch(`${env.TG_API || "https://api.telegram.org"}/bot${env.TG_BOT_TOKEN}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: j(body || {}), signal: AbortSignal.timeout(4000),
  });
  return r.json();
}

// Ordered [map seed, circle count] pairs. The map tests check these against the game.
const MAPS = [
  [13,13], [7932,13], [15851,13], [23770,9], [31689,13], [39608,7],
  [47527,5], [55446,13], [63365,13], [71284,13], [79203,13], [87122,13],
  [95041,13], [102960,13], [110879,3], [118798,5], [126717,7], [134636,7],
  [142555,5], [150474,7], [158393,7], [166312,9], [174231,5], [182150,11],
  [190069,7], [77331,9], [398200,9],
];
const catalog = "1." + MAPS.map(([seed]) => seed).join(".");

// One Room per invite code. It relays ship positions, decides who touched each circle first, and picks the maps.
// Everything else (drawing the maps, physics) runs on the phones. A race starts once both players are ready: whoever joins is ready at once;
// whoever was waiting taps to start, since they may have gone off to send the invite.
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.st = { map: -1, rid: 0, taken: {}, live: false, catalog, bag: [], wins: [0, 0], players: [] };
    ctx.blockConcurrencyWhile(async () => {
      const s = await ctx.storage.get("st");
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
  // Tell each player how many are here and who is ready.
  peers(except) {
    const s = this.socks(except);
    for (const w of s) {
      const o = s.find((x) => x !== w);
      try { w.send(j({ t: "peer", n: s.length, me: !!this.att(w).ready, them: !!(o && this.att(o).ready) })); } catch {}
    }
  }
  maybeGo() {
    const s = this.socks();
    if (s.length === 2 && !this.st.live && s.every((w) => this.att(w).ready)) this.go(this.nextMap());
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
    this.st = { ...this.st, players, winner: null, map, rid: this.st.rid + 1, taken: {}, live: true };
    this.save();
    this.all({ t: "go", map, rid: this.st.rid, wins: this.st.wins });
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
  // Internal RPC on a dedicated object per verified Telegram user. Invite codes
  // cannot contain a colon, so these objects never host a race.
  async reserveNotification() {
    return this.ctx.storage.transaction(async tx => {
      const last = await tx.get("lastNotification");
      const now = Date.now();
      if (last != null && now - last < 60000) return false;
      await tx.put("lastNotification", now);
      return true;
    });
  }
  // Either the guest's profile or the host's verified identity can arrive first.
  async notifyWaiting() {
    const env = this.env;
    if (!env.TG_BOT_TOKEN) return;
    const sockets = this.socks();
    const host = sockets.find(w => !this.att(w).ready);
    const guest = sockets.find(w => this.att(w).ready);
    if (!host || !guest) return;
    const a = this.att(host), other = this.att(guest);
    if (!a.tg || !other.c || other.told) return;
    this.set(guest, { told: 1 });
    const name = other.n;
    try {
      if (!botName) botName = (await tgApi(env, "getMe")).result?.username || null;
      const gate = env.ROOMS.get(env.ROOMS.idFromName("tg:" + a.tg));
      if (!await gate.reserveNotification()) return;
      if (this.att(host).ready || !this.socks().includes(host) || !this.socks().includes(guest)) return;
      const body = { chat_id: a.tg, text: `${name || "Your friend"} joined your race in Space Ace (room ${a.room}).`, link_preview_options: { is_disabled: true } };
      if (botName) body.reply_markup = { inline_keyboard: [[{ text: "▶ Start the race", url: `https://t.me/${botName}?startapp=${a.room}_back` }]] };
      await tgApi(env, "sendMessage", body);
    } catch {}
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
    // The same player connecting again (a reload, or back from the bot's message) takes over their old seat.
    let slot;
    const old = pid && this.socks().find((w) => this.att(w).pid === pid);
    if (old) {
      slot = this.att(old).slot;
      this.set(old, { gone: 1 });
      try { old.close(4000, "replaced"); } catch {}
      this.st.live = false; this.save();
    }
    const socks = this.socks();
    if (socks.length >= 2) {
      server.accept(); server.send(j({ t: "full" })); server.close(1000, "full");
      return new Response(null, { status: 101, webSocket: client });
    }
    if (!old && !socks.length) {
      this.st.players = [];
      this.st.wins = [0, 0];
      this.save();
    }
    if (slot === undefined) slot = socks.map((w) => this.att(w).slot).includes(0) ? 1 : 0;
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ slot, pid, room, catalog, ready: socks.length > 0 });
    server.send(j({ t: "hello", slot }));
    this.peers(); this.maybeGo();
    return new Response(null, { status: 101, webSocket: client });
  }
  async webSocketMessage(ws, msg) {
    if (typeof msg !== "string" || msg.length > 4096) return;
    let m; try { m = JSON.parse(msg); } catch { return; }
    if (!m || typeof m !== "object" || (msg.length > 400 && m.t !== "tg")) return;
    const a = this.att(ws), st = this.st;
    if (a.gone) return;
    const n = (v) => Math.max(-9999, Math.min(9999, +v || 0));
    if (["s", "take", "next", "map"].includes(m.t) && (!st.live || m.rid !== st.rid)) return;
    if (m.t === "s") {
      this.all({ t: "s", rid: st.rid, x: n(m.x), y: n(m.y), vx: n(m.vx), vy: n(m.vy), a: n(m.a), d: m.d ? 1 : 0, th: m.th ? 1 : 0 }, ws);
    } else if (m.t === "take") {
      this.take(a.slot, m.i);
    } else if (m.t === "next") {
      this.go(this.nextMap());
    } else if (m.t === "map" && Number.isInteger(m.i) && m.i >= 0 && m.i < MAPS.length) {
      this.go(m.i);
    } else if (m.t === "start") {
      this.set(ws, { ready: true }); this.peers(); this.maybeGo();
    } else if (m.t === "me" && typeof m.c === "string" && /^[A-Z]{2}$/.test(m.c)) {
      // A player's country, and first name in Telegram: remember them, tell the other player, send back the other's.
      const name = clean(m.n);
      this.set(ws, { c: m.c, n: name });
      this.all({ t: "me", c: m.c, n: name }, ws);
      for (const w of this.socks(ws)) {
        const o = this.att(w);
        if (o.c) ws.send(j({ t: "me", c: o.c, n: o.n || "" }));
      }
      await this.notifyWaiting();
    } else if (m.t === "tg" && typeof m.d === "string" && this.env.TG_BOT_TOKEN && !a.tg) {
      const u = await tgUser(m.d, this.env.TG_BOT_TOKEN);
      if (u && this.socks().includes(ws) && !this.att(ws).tg) {
        this.set(ws, { tg: u.id });
        ws.send(j({ t: "tgok" }));
        await this.notifyWaiting();
      }
    }
  }
  webSocketClose(ws, code) {
    try { ws.close(code && code < 1005 ? code : 1000, "bye"); } catch {}
    if (this.att(ws).gone) return;// replaced by the same player's new connection
    this.set(ws, { gone: 1 });
    // Whoever stays is waiting again, and taps to start when someone (re)joins.
    for (const w of this.socks(ws)) this.set(w, { ready: false });
    this.st.live = false; this.save(); this.peers(ws);
  }
  webSocketError(ws) { this.webSocketClose(ws, 1011); }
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
    return new Response("Not found", { status: 404 });
  },
};
