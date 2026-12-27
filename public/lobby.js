// The lobby connection and the line it shows. While you're free to race, the page stays connected to the Worker's
// Lobby. Nothing is on screen until someone else is there too; then one line offers a race with them.
const PING_MS = 25000;
const ASK_MS = 30000; // the Lobby forgets a challenge after the same time
const GLANCE_MS = 10000; // how long "someone is here" stays up while you're flying

export function personName({ c, n }, cname) {
  return n ? `${n} from ${cname(c)}` : `Someone from ${cname(c)}`;
}

// What the line says: text, the main button, the small button. A challenge to you comes before everything else.
export function lobbyLine({ asker, asking, notice, here }, cname) {
  const name = (p) => personName(p, cname);
  if (asker) return { kind: "ask", text: `${asker.n || cname(asker.c)} wants to race`, go: "Accept", x: "✕", label: "Decline" };
  if (asking) return { kind: "wait", text: `Asking ${name(asking)}…`, go: "", x: "✕", label: "Cancel" };
  if (notice) return { kind: "note", text: notice, go: "", x: "", label: "" };
  if (here) return { kind: "here", text: `${name(here)} is here`, go: "Race", x: "✕", label: "Dismiss" };
  return null;
}

export function createLobby(el, { store, cname, url, me, free, busy, place, onMatch }) {
  const [text, go, x] = el.children;
  const name = (p) => personName(p, cname);
  const muted = new Set(); // people you've dismissed, until the page reloads
  let on = store.get("sa_lobby") !== "off";
  let ws = null,
    pinger = 0,
    ponged = true,
    retryAt = 0,
    fails = 0,
    stopped = false; // another tab took over, or this page is out of date
  let people = [],
    offered = "", // whose name the line offers
    asker = null,
    asking = null,
    notice = "",
    askTimer = 0,
    askingTimer = 0,
    noticeTimer = 0;
  let glance = "", // who the line showed while flying, and since when
    glanceAt = 0,
    shown = "";

  const send = (m) => {
    if (ws?.readyState === 1) ws.send(JSON.stringify(m));
  };
  function setAsker(p) {
    clearTimeout(askTimer);
    asker = p;
    if (p) askTimer = setTimeout(() => setAsker(null), ASK_MS);
  }
  function setAsking(p) {
    clearTimeout(askingTimer);
    asking = p;
    if (p)
      askingTimer = setTimeout(() => {
        setAsking(null);
        say("No answer from " + name(p));
      }, ASK_MS);
  }
  function say(s) {
    clearTimeout(noticeTimer);
    notice = s;
    noticeTimer = setTimeout(() => {
      notice = "";
    }, 4000);
  }

  // One person at a time. Stick with whoever is already on the line, so a newcomer can't slip in under your finger.
  function someone() {
    const free = people.filter((p) => !muted.has(p.id));
    const p = free.find((q) => q.id === offered) || free[0];
    offered = p ? p.id : "";
    return p;
  }

  function disconnect() {
    clearInterval(pinger);
    const old = ws;
    ws = null;
    people = [];
    setAsker(null);
    setAsking(null);
    if (!old) return;
    old.onopen = old.onmessage = old.onclose = null;
    old.close();
  }
  function lost(code) {
    disconnect();
    if (code === 4000 || code === 4001) stopped = true;
    // 2 s, 4 s, 8 s … up to 2 minutes, a little apart so that everyone doesn't return at once after an outage.
    retryAt = performance.now() + Math.min(120000, 2000 * 2 ** fails++) * (0.75 + Math.random() / 2);
  }
  function connect() {
    ws = new WebSocket(url());
    ws.onopen = () => {
      ponged = true;
      send({ t: "me", ...me() });
      pinger = setInterval(() => {
        if (!ponged) return lost();
        ponged = false;
        ws.send("ping");
      }, PING_MS);
    };
    ws.onclose = ({ code }) => lost(code);
    ws.onmessage = ({ data }) => {
      if (data === "pong") {
        ponged = true;
        return;
      }
      let m;
      try {
        m = JSON.parse(data);
      } catch {
        return;
      }
      fails = 0;
      if (m.t === "here") people = m.p;
      else if (m.t === "ask") {
        if (muted.has(m.id)) send({ t: "no", id: m.id });
        else if (!asker) setAsker(m);
        else if (asker.id !== m.id) send({ t: "no", id: m.id });
      } else if (m.t === "off") {
        if (asker?.id === m.id) setAsker(null);
        if (asking?.id === m.id) {
          say(name(asking) + " can't race right now");
          setAsking(null);
        }
      } else if (m.t === "go") {
        disconnect();
        onMatch(m.room, { c: m.c, n: m.n });
      }
      render();
    };
  }

  go.addEventListener("click", () => {
    go.blur(); // Space is thrust, so it mustn't press this button again
    if (asker) {
      send({ t: "yes", id: asker.id });
      return;
    }
    const p = someone();
    if (!p || asking) return;
    setAsking(p);
    send({ t: "ask", id: p.id });
    render();
  });
  x.addEventListener("click", () => {
    x.blur();
    if (asker) {
      send({ t: "no", id: asker.id });
      muted.add(asker.id);
      setAsker(null);
    } else if (asking) {
      send({ t: "cancel" });
      setAsking(null);
    } else {
      const p = someone();
      if (p) muted.add(p.id);
    }
    render();
  });
  // Keep the keyboard on the game when the line is clicked.
  el.addEventListener("pointerdown", (e) => e.preventDefault());

  function render() {
    let here = someone();
    // While you're flying, the line is only a glance. It's back once the run is over.
    if (!busy()) glance = "";
    else if (here) {
      if (glance !== here.id) {
        glance = here.id;
        glanceAt = performance.now();
      }
      if (performance.now() - glanceAt > GLANCE_MS) here = null;
    }
    const line = free() ? lobbyLine({ asker, asking, notice, here }, cname) : null;
    const at = line && place();
    const key = line ? [line.kind, line.text, ...at].join("|") : "";
    if (key === shown) return;
    shown = key;
    el.hidden = !line;
    if (!line) return;
    el.className = line.kind;
    text.textContent = line.text;
    go.textContent = line.go;
    go.hidden = !line.go;
    x.textContent = line.x;
    x.hidden = !line.x;
    x.setAttribute("aria-label", line.label);
    el.style.left = at[0] + "px";
    el.style.top = at[1] + "px";
  }

  // Runs every frame: connect or disconnect to match what you're doing, and keep the line up to date.
  function sync() {
    const want = on && !stopped && !document.hidden && free();
    if (!want) {
      if (ws) disconnect();
    } else if (!ws && performance.now() >= retryAt) connect();
    render();
  }
  // Frames stop in a hidden tab, so leave the lobby from here: nobody should challenge an empty chair.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      stopped = false;
      retryAt = 0;
    }
    sync();
  });

  return {
    get on() {
      return on;
    },
    toggle() {
      on = !on;
      store.set("sa_lobby", on ? "on" : "off");
      sync();
    },
    me: () => send({ t: "me", ...me() }),
    notice(s) {
      say(s);
      render();
    },
    sync,
  };
}
