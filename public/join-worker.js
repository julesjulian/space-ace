// Shows "your friend joined", and brings you back to the room when you tap it. The Worker's push gets here even when the
// game is closed. While it's open but the browser has no push service, the page sends a message instead.
const icons = { icon: "/icon-192.png" };
const isRoom = (room) => typeof room === "string" && /^[A-Z0-9]{1,12}$/.test(room);
const show = (room) =>
  self.registration.showNotification("Space Ace", {
    ...icons,
    body: "Your friend is here. Tap to start the race.",
    tag: "space-ace-join-" + room,
    data: { room },
  });

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("push", (event) => {
  let room;
  try {
    room = event.data.json().room;
  } catch {
    // Browsers insist on a notification for every push, so show one below in any case.
  }
  event.waitUntil(show(isRoom(room) ? room : ""));
});

// Keep dismissal behind any pending show, even if the player returns immediately.
let pending = Promise.resolve();
self.addEventListener("message", (event) => {
  const { type, room } = event.data || {};
  if (!event.source || !isRoom(room)) return;
  pending = pending
    .then(async () => {
      if (type === "show") await show(room);
      else if (type === "dismiss") {
        for (const notice of await self.registration.getNotifications({ tag: "space-ace-join-" + room })) notice.close();
      }
    })
    .catch(() => {
      // Permissions can be revoked while a notification is pending.
    });
  event.waitUntil(pending);
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { room } = event.notification.data;
  event.waitUntil(
    (async () => {
      const [tab] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      if (tab) {
        try {
          await tab.focus();
          if (room) tab.postMessage({ type: "return", room });
          return;
        } catch {
          // The browser may have put the page to sleep for good. Open a new one.
        }
      }
      await self.clients.openWindow(room ? "/?r=" + room + "_back" : "/");
    })(),
  );
});
