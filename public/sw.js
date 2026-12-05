// Service worker: shows reminders sent by the "reminders" Edge Function and
// opens the app when one is tapped. No offline caching on purpose.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Pralnia DS3", {
      body: data.body || "",
      tag: data.tag,
      renotify: Boolean(data.tag),
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      lang: data.locale || "pl",
      // The reminder before a slot stays until tapped (computers) and buzzes longer.
      requireInteraction: Boolean(data.requireInteraction),
      ...(Array.isArray(data.vibrate) ? { vibrate: data.vibrate } : {}),
      // A button such as "Wywieszam pranie" (Android); it opens the same page as a tap.
      actions: data.action ? [{ action: data.action.action, title: data.action.title }] : [],
      data: { url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Only ever navigate within this app.
  const target = new URL(event.notification.data?.url || "/", self.location.origin);
  const url = target.origin === self.location.origin ? target.href : self.location.origin + "/";

  // A tap and a button ("Wywieszam pranie", event.action "hang") both open the
  // notification's page: in an open window of the app, or a new one when the app
  // is closed (a notification click may open windows).
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windows) => {
      const own = windows.find((client) => client.url.startsWith(self.location.origin) && "focus" in client);
      if (own) {
        try {
          // navigate() works only in windows this service worker controls.
          const moved = await own.navigate(url);
          return (moved ?? own).focus();
        } catch {
          // An uncontrolled tab (the first visit): open the page in a new window instead.
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
