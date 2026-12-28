"use strict";
const CACHE = "arruda-admin-shell-v17";
const SCOPE = "/admin/";
const SHELL = ["/admin/", "/admin/admin-nav.css?v=20261228-products-layout-fix-1", "/admin/gestao.html", "/admin/admin-nav.css?v=20261228-human-navigation-9", "/admin/gestao.css?v=20261228-gestao-human-tabs-3", "/admin/admin-nav.js?v=20261228-human-navigation-7", "/admin/promocoes.js?v=20261228-gestao-human-tabs-3", "/admin/avaliacoes.js?v=20261228-gestao-human-tabs-3", "/admin/manifest.webmanifest", "/pwa-icon.svg"];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL.map(path => new Request(path, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("arruda-admin-") && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE) || url.pathname.startsWith("/api/") || /pedido|saldo|auth|login|checkout|pagamento/i.test(url.pathname)) return;
  if (!SHELL.some(item => new URL(item, self.location.origin).pathname === url.pathname)) return;
  event.respondWith(caches.match(req).then(hit => hit || fetch(req)));
});
self.addEventListener("push", event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch {}
  const target = new URL(data.url || SCOPE, self.location.origin);
  if (target.origin !== self.location.origin || !target.pathname.startsWith(SCOPE)) target.pathname = SCOPE;
  event.waitUntil(self.registration.showNotification(String(data.title || "Arruda's Admin").slice(0, 80), {
    body: String(data.body || "Você tem uma atualização administrativa.").slice(0, 180),
    icon: "/pwa-icon.svg", badge: "/pwa-icon.svg",
    tag: String(data.tag || "arruda-admin-update").slice(0, 100),
    data: { url: target.pathname + target.search }
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || SCOPE, self.location.origin);
  if (target.origin !== self.location.origin || !target.pathname.startsWith(SCOPE)) target.pathname = SCOPE;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    const existing = list.find(client => new URL(client.url).origin === self.location.origin && new URL(client.url).pathname.startsWith(SCOPE));
    return existing ? existing.navigate(target.href).then(() => existing.focus()) : self.clients.openWindow(target.href);
  }));
});
