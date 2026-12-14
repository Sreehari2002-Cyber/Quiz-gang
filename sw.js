// Lets phones install Magellan as an app. It caches nothing, so every visit loads the latest version.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
