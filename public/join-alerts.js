// "Notify me when my friend joins": the button in the waiting room and the browser's side of the notification. With a
// push subscription, the Room holds your seat and sends the notification itself, so the game can be closed. In browsers
// without push, the page shows it, which works for as long as the browser keeps the page connected.
// onChange: the button was used. onReturn: the notification for a room was tapped while the game was still open.
export function createJoinAlerts(button, store, { onChange, onReturn }) {
  if (!window.isSecureContext || !window.Notification?.requestPermission || !navigator.serviceWorker) return null;

  const key = "sa_join_alerts";
  let enabled = store.get(key) === "on";
  let last = 0;
  let pending = false;
  let shown = ""; // the room of a notification that may still be up
  let worker, subscribing;
  async function registerWorker() {
    try {
      await navigator.serviceWorker.register("/join-worker.js");
      return await navigator.serviceWorker.ready;
    } catch {
      return null;
    }
  }
  const allowed = () => enabled && Notification.permission === "granted";

  async function subscribe() {
    try {
      const reg = await (worker ??= registerWorker());
      if (!reg?.pushManager) return null;
      const old = await reg.pushManager.getSubscription();
      if (old) return old.toJSON();
      const response = await fetch("/push-key");
      if (!response.ok) return null;
      const applicationServerKey = await response.text();
      return (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })).toJSON();
    } catch {
      return null; // some browsers have push switched off
    }
  }
  // Where the Room can send the notification, or null if you don't want one or the browser can't.
  async function subscription() {
    if (!allowed()) return null;
    const s = await (subscribing ??= subscribe());
    if (!s) subscribing = null; // try again next time
    return allowed() ? s : null;
  }

  function refresh() {
    const blocked = Notification.permission === "denied";
    const on = allowed();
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
      if (allowed()) {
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
      onChange();
    }
  });

  // You're looking at the game again, so the notification has done its job.
  async function clear(room = shown) {
    if (!room) return;
    shown = "";
    (await worker)?.active?.postMessage({ type: "dismiss", room });
  }

  const away = () => document.hidden || !document.hasFocus();
  // The page's own notification, for when the Room can't send one.
  async function joined(room) {
    if (!allowed() || !away() || shown) return;
    const now = Date.now();
    if (now - Math.max(last, Number(store.get("sa_join_alert_time")) || 0) < 60000) return;
    shown = room;
    const reg = await (worker ??= registerWorker());
    if (!shown || !away() || !allowed() || !reg?.active) {
      shown = "";
      return;
    }
    reg.active.postMessage({ type: "show", room });
    last = Date.now();
    store.set("sa_join_alert_time", String(last));
  }

  navigator.serviceWorker.addEventListener("message", ({ data }) => {
    if (data?.type === "return" && typeof data.room === "string") onReturn(data.room);
  });
  window.addEventListener("storage", (event) => {
    if (event.key !== key) return;
    enabled = event.newValue === "on";
    if (!enabled) clear();
    refresh();
    onChange();
  });
  window.addEventListener("focus", refresh);
  refresh();
  return { joined, clear, subscription, away };
}
