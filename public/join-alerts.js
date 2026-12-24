// The lobby WebSocket supplies the event. No push subscription or server-side
// browser identifier is needed while the game is connected.
export function createJoinAlerts(button, store) {
  if (!window.isSecureContext || !window.Notification?.requestPermission) return null;

  const key = "sa_join_alerts";
  let enabled = store.get(key) === "on";
  let last = 0;
  let pending = false;
  let active = null;
  let worker;
  async function registerWorker() {
    try {
      await navigator.serviceWorker.register("/join-worker.js");
      return await navigator.serviceWorker.ready;
    } catch {
      return null;
    }
  }

  function refresh() {
    const blocked = Notification.permission === "denied";
    const on = enabled && Notification.permission === "granted";
    button.disabled = pending || blocked;
    button.setAttribute("aria-pressed", String(on));
    button.textContent = blocked
      ? "Notifications blocked in browser settings"
      : on
        ? "Join notifications on · Turn off"
        : "Notify me when my friend joins";
    if (on) worker ??= registerWorker();
  }

  button.addEventListener("click", async () => {
    if (pending || Notification.permission === "denied") return;
    pending = true;
    button.disabled = true;
    try {
      if (enabled && Notification.permission === "granted") {
        enabled = false;
        clear();
      } else {
        // Request only from this explicit user gesture, never on room entry.
        enabled = Notification.permission === "granted" || (await Notification.requestPermission()) === "granted";
      }
      store.set(key, enabled ? "on" : "off");
    } catch {
      enabled = false;
    } finally {
      pending = false;
      refresh();
    }
  });

  function clear() {
    if (!active) return;
    const previous = active;
    active = null;
    try {
      previous.notice?.close();
      previous.worker?.postMessage({ type: "dismiss", room: previous.room });
    } catch {
      // A worker update can retire the registration while the lobby is open.
    }
  }

  const away = () => document.hidden || !document.hasFocus();
  async function joined(room) {
    if (!enabled || Notification.permission !== "granted" || !away() || active) return;
    const now = Date.now();
    if (now - Math.max(last, Number(store.get("sa_join_alert_time")) || 0) < 60000) return;
    const alert = { room };
    active = alert;
    try {
      const reg = await (worker ??= registerWorker());
      if (active !== alert || !away() || Notification.permission !== "granted") return;
      const title = "Space Ace";
      const options = {
        body: `Your friend joined room ${room}. Return to start the race.`,
        tag: "space-ace-join-" + room,
        icon: "/favicon.svg",
      };
      if (reg?.active && reg.showNotification) {
        // The worker can identify the sending tab even if several games share a URL.
        alert.worker = reg.active;
        alert.worker.postMessage({ type: "show", room, title, options });
      } else {
        alert.notice = new Notification(title, options);
        alert.notice.onclick = () => {
          window.focus();
          clear();
        };
      }
      last = Date.now();
      store.set("sa_join_alert_time", String(last));
    } catch {
      // A browser may block notifications even after permission was granted.
      // The lobby and document title still announce the join.
      if (active === alert) active = null;
    }
  }

  window.addEventListener("storage", (event) => {
    if (event.key !== key) return;
    enabled = event.newValue === "on";
    if (!enabled) clear();
    refresh();
  });
  window.addEventListener("focus", () => {
    clear();
    refresh();
  });
  document.addEventListener("visibilitychange", () => {
    if (!away()) clear();
  });
  window.addEventListener("pagehide", clear);
  refresh();
  return { joined, clear };
}
