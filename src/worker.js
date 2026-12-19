import { DurableObject } from "cloudflare:workers";
const j = (o) => JSON.stringify(o);

// One Room per invite code. It relays ship positions and decides who touched
// each circle first. Everything else (maps, physics) runs on the phones.
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.st = { map: 0, rid: 0, taken: {}, live: false };
    ctx.blockConcurrencyWhile(async () => {
      const s = await ctx.storage.get("st");
      if (s) this.st = s;
    });
  }
  save() { this.ctx.storage.put("st", this.st); }
  all(o, except) {
    for (const w of this.ctx.getWebSockets()) if (w !== except) { try { w.send(j(o)); } catch {} }
  }
  peers(except) {
    const n = this.ctx.getWebSockets().filter((w) => w !== except).length;
    this.all({ t: "peer", n }, except);
    return n;
  }
  go(map) {
    this.st = { map, rid: this.st.rid + 1, taken: {}, live: true };
    this.save();
    this.all({ t: "go", map, rid: this.st.rid });
  }
  async fetch(req) {
    if (req.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
    const socks = this.ctx.getWebSockets();
    const [client, server] = Object.values(new WebSocketPair());
    if (socks.length >= 2) {
      server.accept(); server.send(j({ t: "full" })); server.close(1000, "full");
      return new Response(null, { status: 101, webSocket: client });
    }
    const slot = socks.map((w) => w.deserializeAttachment()?.slot).includes(0) ? 1 : 0;
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ slot });
    server.send(j({ t: "hello", slot }));
    const n = this.peers();
    if (n === 2 && !this.st.live) this.go(this.st.map);
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws, msg) {
    if (typeof msg !== "string" || msg.length > 400) return;
    let m; try { m = JSON.parse(msg); } catch { return; }
    const slot = ws.deserializeAttachment()?.slot, st = this.st;
    const n = (v) => Math.max(-9999, Math.min(9999, +v || 0));
    if (m.t === "s") {
      this.all({ t: "s", x: n(m.x), y: n(m.y), vx: n(m.vx), vy: n(m.vy), a: n(m.a), d: m.d ? 1 : 0, th: m.th ? 1 : 0 }, ws);
    } else if (m.t === "take" && st.live && Number.isInteger(m.i) && m.i >= 0 && m.i < 64 && st.taken[m.i] === undefined) {
      st.taken[m.i] = slot; this.save(); this.all({ t: "took", i: m.i, p: slot });
    } else if (m.t === "next" && st.live && m.rid === st.rid && Number.isInteger(m.map) && m.map >= 0 && m.map < 64) {
      this.go(m.map);
    } else if (m.t === "me" && typeof m.c === "string" && /^[A-Z]{2}$/.test(m.c)) {
      // A player's country, and first name when playing in Telegram (plain text, at most 20 characters):
      // remember them on their socket, tell the other player, and send back the other's.
      const name = typeof m.n === "string"
        ? [...m.n.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, "").trim()].slice(0, 20).join("")
        : "";
      ws.serializeAttachment({ ...ws.deserializeAttachment(), c: m.c, n: name });
      this.all({ t: "me", c: m.c, n: name }, ws);
      for (const w of this.ctx.getWebSockets()) {
        const a = w !== ws && w.deserializeAttachment();
        if (a?.c) ws.send(j({ t: "me", c: a.c, n: a.n || "" }));
      }
    }
  }
  webSocketClose(ws, code) {
    try { ws.close(code && code < 1005 ? code : 1000, "bye"); } catch {}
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
