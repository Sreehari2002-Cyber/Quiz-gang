// Lets phones install Magellan as an app, and shows quiz reminders. It caches nothing, so every visit loads the latest version.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});

// a reminder from tools/reminders/Code.gs: { title, body, tag, go }
self.addEventListener("push", e => {
  let m = {};
  try { m = e.data.json(); } catch (err) { /* still show something: iPhones stop notifications from a site that stays silent */ }
  e.waitUntil(self.registration.showNotification(m.title || "A quiz closes soon", {
    body: m.body || "Open Magellan to play it.", tag: m.tag || "quiz", icon: "icons/icon-192.png", badge: "icons/badge.png", data: { go: m.go || "daily" },
  }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil((async () => {
    // an open page is only brought forward, never reloaded: a quiz may be running in it
    const open = (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).find(c => c.url.startsWith(self.registration.scope));
    if (open) return open.focus();
    return self.clients.openWindow("./?go=" + encodeURIComponent((e.notification.data || {}).go || "daily"));
  })());
});
