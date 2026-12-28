"use strict";
const CACHE = "arruda-client-shell-v6";
const SCOPE = "/";
const SHELL = ["/", "/cardapio.html", "/performance.css?v=20261225-orders-live-1", "/spotlight.css?v=20261227-notification-panel-cleanup-2", "/pwa-icon.svg", "/push-ui.js?v=20261227-admin-nav-fix-1", "/cardapio-mobile-fix.css?v=20261228-brand-colors-2"];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL.map(path => new Request(path, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("arruda-client-") && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/") || /checkout|pedido|saldo|auth|login|pagamento/i.test(url.pathname)) return;
  if (!SHELL.some(item => new URL(item, self.location.origin).pathname === url.pathname)) return;
  event.respondWith(caches.match(req).then(hit => hit || fetch(req)));
});
self.addEventListener("push", event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch {}
  const target = new URL(data.url || "/", self.location.origin);
  if (target.origin !== self.location.origin || !target.pathname.startsWith(SCOPE) || target.pathname.startsWith("/admin/")) target.pathname = "/";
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
  if (target.origin !== self.location.origin || !target.pathname.startsWith(SCOPE) || target.pathname.startsWith("/admin/")) target.pathname = "/";
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    const existing = list.find(client => new URL(client.url).origin === self.location.origin && new URL(client.url).pathname.startsWith(SCOPE) && !new URL(client.url).pathname.startsWith("/admin/"));
    return existing ? existing.navigate(target.href).then(() => existing.focus()) : self.clients.openWindow(target.href);
  }));
});
