// Shows notifications when the app is closed. It keeps no copies of pages.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  let m = {};
  try { m = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(m.title || "Host Tracker", { body: m.body || "Open the app to see what's new.", icon: "/icon-512.png", data: { url: m.url || "/" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const to = new URL(e.notification.data?.url || "/", self.location.origin);
  if (to.origin !== self.location.origin) return;
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: "window" }))[0];
    if (open) {
      try { await open.focus(); await open.navigate(to.href); return; } catch {}
    }
    await self.clients.openWindow(to.href);
  })());
});
