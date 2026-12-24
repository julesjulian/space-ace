// Keep dismissal behind any pending show, even if the player returns immediately.
let pending = Promise.resolve();
self.addEventListener("message", (event) => {
  const { type, room, title, options } = event.data || {};
  if (!event.source || typeof room !== "string" || !/^[A-Z0-9]{1,12}$/.test(room)) return;
  const clientId = event.source.id;
  pending = pending
    .then(async () => {
      if (type === "show") {
        await self.registration.showNotification(title, { ...options, data: { clientId, room } });
      } else if (type === "dismiss") {
        const notices = await self.registration.getNotifications({ tag: "space-ace-join-" + room });
        for (const notice of notices) {
          if (notice.data?.clientId === clientId) notice.close();
        }
      }
    })
    .catch(() => {
      // Permissions can be revoked while a notification is pending.
    });
  event.waitUntil(pending);
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { clientId, room } = event.notification.data;
  event.waitUntil(
    (async () => {
      const tab = await self.clients.get(clientId);
      if (tab) return tab.focus();
      return self.clients.openWindow("/?r=" + room + "_back");
    })(),
  );
});
