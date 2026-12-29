// The lobby connection and the line it shows. While you're free to race, the page stays connected to the Worker's
// Lobby. Nothing is on screen until someone else is there too; then one line offers a race with them.
const PING_MS = 25000;
const ASK_MS = 30000; // the Lobby forgets a challenge after the same time
const GLANCE_MS = 10000; // how long "someone is here" stays up while you're flying

// What the line says: who, what they're up to, and labels for the race button and the small ✕ (no label, no button).
// A challenge to you comes before everything else.
export function lobbyLine({ asker, asking, notice, here }, cname) {
  const line = (kind, p, text, go, x) => ({
    kind,
    who: p.n || cname(p.c),
    text: p.n ? `from ${cname(p.c)} ${text}` : text,
    go,
    x,
  });
  if (asker) return line("ask", asker, "wants to race", "Accept", "Decline");
  if (asking) return line("wait", asking, "has been asked…", "", "Cancel");
  if (notice) return line("note", notice.who, notice.text, "", "");
  if (here) return line("here", here, here.n ? "is here" : "Someone is here", "Race", "Dismiss");
  return null;
}

// Puts such a line into its element, at a place on the page, or hides it. Touches the page only when something changed.
export function createLine(el) {
  const [who, text] = el.querySelectorAll("b, i"),
    [go, x] = el.querySelectorAll("button");
  let shown = "";
  return (line, at) => {
    const key = line ? [line.kind, line.who, line.text, ...Object.values(at)].join("|") : "";
    if (key === shown) return;
    shown = key;
    el.hidden = !line;
    if (!line) return;
    el.className = "line " + line.kind + (at.mid ? " mid" : "");
    who.textContent = line.who;
    text.textContent = line.text;
    go.hidden = !line.go;
    go.setAttribute("aria-label", line.go);
    x.hidden = !line.x;
    x.setAttribute("aria-label", line.x);
    el.style.left = at.left + "px";
    el.style.top = at.top + "px";
    el.style.maxWidth = at.width + "px";
  };
}

export function createLobby(el, { store, cname, url, me, free, busy, place, onMatch }) {
  const [go, x] = el.querySelectorAll("button"),
    show = createLine(el);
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
    notice = null, // { who, text }
    askTimer = 0,
    askingTimer = 0,
    noticeTimer = 0;
  let glance = "", // who the line showed while flying, and since when
    glanceAt = 0;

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
        say(p, "didn\u2019t answer");
      }, ASK_MS);
  }
  function say(who, text) {
    clearTimeout(noticeTimer);
    notice = { who, text };
    noticeTimer = setTimeout(() => {
      notice = null;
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
          say(asking, "can\u2019t race right now");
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
    show(line, line && place());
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
    notice(who, text) {
      say(who, text);
      render();
    },
    sync,
  };
}
