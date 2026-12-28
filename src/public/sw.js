"use strict";

// Este worker existe para notificações Push; não armazena nem entrega arquivos da interface.
self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith("arruda-client-")).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("push", event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch {}
  const target = new URL(data.url || "/", self.location.origin);
  if (target.origin !== self.location.origin || !target.pathname.startsWith("/") || target.pathname.startsWith("/admin/")) target.pathname = "/";
  event.waitUntil(self.registration.showNotification(String(data.title || "Arruda's Chocolates").slice(0, 80), {
    body: String(data.body || "Você tem uma atualização.").slice(0, 180),
    icon: "/pwa-icon.svg", badge: "/pwa-icon.svg",
    tag: String(data.tag || "arruda-client-update").slice(0, 100),
    data: { url: target.pathname + target.search }
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin);
  if (target.origin !== self.location.origin || !target.pathname.startsWith("/") || target.pathname.startsWith("/admin/")) target.pathname = "/";
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    const existing = list.find(client => new URL(client.url).origin === self.location.origin && !new URL(client.url).pathname.startsWith("/admin/"));
    return existing ? existing.navigate(target.href).then(() => existing.focus()) : self.clients.openWindow(target.href);
  }));
});
