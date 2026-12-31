import { WD } from "./physics.js";

export function postRoundActionsActive(state, elapsedMs, durationMs = 3000) {
  return state == "over" && elapsedMs >= durationMs;
}

export function resolvePostRoundActionPhase(elapsedMs, durationMs = 3000) {
  return elapsedMs < durationMs ? "steering" : "actions";
}

export function resolvePostRoundSelection(key, selected = "next") {
  if (key == "ArrowLeft" || key == "KeyA") return "rematch";
  if (key == "ArrowRight" || key == "KeyD") return "next";
  return selected;
}

export function resolvePostRoundControls(mode, { keyboard = {}, slider = {}, multi = {}, aimStick = {} } = {}) {
  if (mode == "keyboard") return { l: !!keyboard.l, r: !!keyboard.r, t: false };
  if (mode == "slider") return { l: !!slider.l, r: !!slider.r, t: false };
  if (mode == "multi") return { l: false, r: false, t: false };
  if (mode == "stick") return { l: !!aimStick.l, r: !!aimStick.r, t: false };
  return { l: false, r: false, t: false };
}


const refresh = "Map list changed. Refresh this page to play.";
const roundCommands = new Set(["s", "map", "next", "take", "side", "resign", "withdraw", "mapyes", "mapno", "mapoff"]);
const roundEvents = new Set(["s", "took", "side", "result", "withdrawn", "mapask", "mapno", "mapoff"]);

function socketUrl(path, origin, params, maps) {
  const url = new URL(path, origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  const catalog = "1." + maps.map((map) => map[4].seed).join(".");
  url.search = new URLSearchParams({ ...params, catalog });
  return url;
}
// map: the position of the map picked for the first race, if any.
export const roomUrl = (origin, code, pid, maps, map = null) =>
  socketUrl("/ws", origin, { room: code, pid, ...(map != null && { map }) }, maps);
export const lobbyUrl = (origin, pid, maps) => socketUrl("/lobby", origin, { pid }, maps);

// A map's name in an invite link: "L'Hexagone" is lhexagone, "Seven Seas" is seven-seas.
export const mapSlug = (name) =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f'\u2019]/g, "")
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
// The position of the map a link names, or null. Links get typed by hand too, so "Seven Seas" and "sevenseas" also work.
export function findMap(names, text) {
  const bare = (s) => mapSlug(s).replaceAll("-", "");
  const i = text ? names.findIndex((name) => bare(name) === bare(text)) : -1;
  return i < 0 ? null : i;
}

// The connection owns the slot, round and readiness state. The game handles
// only events for its current race, with scores ordered as [you, opponent].
export function connectRoom(ws, maps, { onOpen, onMessage, onClose }) {
  let reason = "";
  const room = {
    open: false,
    closed: false,
    full: false,
    stale: false, // this page is out of date
    held: false, // the room keeps your seat, and notifies you when your friend is here
    friendHeld: false, // the same for your friend, who isn't here now
    slot: 0,
    rid: 0,
    send(message) {
      if (!room.open) return;
      if (roundCommands.has(message.t)) message = { ...message, rid: room.rid };
      ws.send(JSON.stringify(message));
    },
    leave() {
      ws.onopen = ws.onmessage = ws.onclose = null;
      room.open = false;
      ws.close();
    },
  };

  ws.onopen = () => {
    room.open = true;
    onOpen();
  };
  ws.onclose = ({ code }) => {
    room.open = false;
    room.closed = true;
    if (code === 4001) reason = refresh;
    room.stale = reason === refresh;
    if (code === 4000) reason = "You opened this race somewhere else.";
    room.full = Boolean(reason);
    onClose(reason || "Connection lost.");
  };
  ws.onmessage = ({ data }) => {
    let m;
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if (!m || (roundEvents.has(m.t) && m.rid !== room.rid)) return;
    switch (m.t) {
      case "refresh":
        reason = refresh;
        return;
      case "full":
        reason = "That room already has two players.";
        return;
      case "hello":
        room.slot = m.slot;
        return;
      case "peer":
        m.friendJoined = room.n === 1 && m.n === 2 && !m.me && m.them;
        room.n = m.n;
        room.me = !!m.me;
        room.friendHeld = !!m.held;
        break;
      case "go":
        if (!maps[m.map]) {
          reason = refresh;
          ws.close(4001, "refresh required");
          return;
        }
        if (m.rid <= room.rid) return;
        room.rid = m.rid;
        room.held = false;
        break;
      case "held":
        room.held = !!m.on;
        break;
    }
    if (m.t === "go" || m.t === "result") {
      m.wins = [m.wins[room.slot], m.wins[1 - room.slot]];
    }
    onMessage(m);
  };
  return room;
}

export function interpolateShip(ship, WRAP, TORUS) {
  ship.tx += ship.vx;
  ship.ty += ship.vy;
  // wraparound map: the guess follows the same edge rules as a real ship, and the glide takes the short way across the seam
  if (TORUS) {
    ship.tx = ((ship.tx % WD) + WD) % WD;
    ship.ty = ((ship.ty % WD) + WD) % WD;
  } else if (WRAP) {
    if (ship.ty < 0) {
      ship.ty = -ship.ty;
      ship.vy = -ship.vy;
      ship.tx += WD / 2;
      ship.a = -ship.a;
    }
    ship.tx = ((ship.tx % WD) + WD) % WD;
  }
  let dX = ship.tx - ship.x,
    dY = ship.ty - ship.y;
  if (WRAP) dX -= Math.round(dX / WD) * WD;
  if (TORUS) dY -= Math.round(dY / WD) * WD;
  if (Math.abs(dX) > WD / 4 || (TORUS && Math.abs(dY) > WD / 4)) {
    ship.x = ship.tx;
    ship.y = ship.ty;
  } else {
    ship.x += dX * 0.3;
    ship.y += dY * 0.3;
  }
  if (WRAP) ship.x = ((ship.x % WD) + WD) % WD;
  if (TORUS) ship.y = ((ship.y % WD) + WD) % WD;
}
