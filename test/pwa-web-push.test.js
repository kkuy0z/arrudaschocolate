"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("manifests PWA mantêm escopos separados", () => {
  const client = JSON.parse(read("src/public/manifest.webmanifest"));
  const admin = JSON.parse(read("src/public/admin/manifest.webmanifest"));
  assert.equal(client.scope, "/");
  assert.equal(client.start_url, "/");
  assert.equal(admin.scope, "/admin/");
  assert.equal(admin.start_url, "/admin/gestao.html");
  assert.equal(admin.name, "Arruda's Admin");
});

test("service workers não armazenam nem interceptam arquivos da interface", () => {
  for (const file of ["src/public/sw.js", "src/public/admin/sw.js"]) {
    const sw = read(file);
    assert.doesNotMatch(sw, /addEventListener\("fetch"/);
    assert.match(sw, /skipWaiting/);
    assert.match(sw, /caches\.keys\(\)/);
    assert.match(sw, /caches\.delete\(key\)/);
    assert.match(sw, /addEventListener\("push"/);
    assert.match(sw, /addEventListener\("notificationclick"/);
  }
  assert.match(read("src/public/sw.js"), /arruda-client-/);
  assert.match(read("src/public/admin/sw.js"), /arruda-admin-/);
});

test("documentos HTML recebem política no-store em qualquer rota", () => {
  const backend = read("server.js");
  assert.match(backend, /no-store, no-cache, must-revalidate, proxy-revalidate/);
  assert.match(backend, /surrogate-control/);
  assert.match(backend, /cdn-cache-control/);
  assert.match(backend, /res\.setHeader = \(name, value\) =>/);
});

test("interface Push explica incompatibilidade e oferece acompanhamento alternativo", () => {
  const ui = read("src/public/push-ui.js");
  assert.match(ui, /AbortError/);
  assert.match(ui, /PushTimeoutError/);
  assert.match(ui, /applicationServerKey/);
  assert.match(ui, /expectedScope/);
  assert.match(ui, /subscribeWithTimeout/);
  assert.match(ui, /mesmo após uma nova tentativa/);
  assert.match(ui, /maxAttempts = 2/);
  assert.match(ui, /subscribe-retry/);
  assert.match(ui, /HTTP /);
  assert.match(ui, /explainPermission/);
  assert.match(ui, /pushDebug/);
  assert.match(ui, /showFallback/);
  assert.match(ui, /Acompanhar pedidos/);
  assert.doesNotMatch(ui, /navigator\.serviceWorker\.ready/);
  assert.match(ui, /Notification\.permission === "denied"/);
  assert.match(ui, /\[A-Za-z0-9_-\]\{87\}/);
  assert.match(ui, /subtle\.importKey\("raw", bytes, \{ name: "ECDH", namedCurve: "P-256" \}/);
  assert.match(ui, /serviço de notificações Push/);
  assert.match(ui, /arruda-push-floating/);
  assert.match(ui, /arruda-push-enter/);
  assert.match(ui, /prefers-reduced-motion:reduce/);
  assert.match(ui, /setButtonLabel/);
  assert.match(ui, /requireAuthenticated/);
  assert.match(ui, /const accountData = await requireAuthenticated\(\)/);
  assert.match(ui, /response\.status === 401 \|\| data\.authenticated !== true/);
  assert.match(ui, /right:24px;left:auto/);
  assert.match(ui, /Permitir notificações/);
  assert.match(ui, /#arruda-push-label/);
  assert.match(ui, /display:none!important/);
  assert.match(ui, /expectedWorker/);
  assert.match(ui, /registration\.active\?\.scriptURL !== expectedWorker/);
  assert.match(ui, /getSubscription\(\)/);
  assert.match(ui, /current && accountData\.subscribed === true && Notification\.permission === "granted"/);
  assert.match(ui, /\/api\/push\/vapid-public-key/);
  assert.match(ui, /typeof data\.publicKey !== "string"/);
  assert.match(ui, /server-route/);
  assert.match(ui, /server-config/);
});

test("backend usa Web Push VAPID e remove endpoints inválidos", () => {
  const backend = read("server/modules/push-notifications.js");
  assert.match(backend, /setVapidDetails/);
  assert.match(backend, /\/api\/push\/vapid-public-key/);
  assert.match(backend, /\/api\/push\/public-key/);
  assert.match(backend, /\/api\/push\/subscriptions/);
  assert.match(backend, /\/api\/push\/test/);
  assert.match(backend, /Cache-Control/);
  assert.match(backend, /status\(503\)/);
  assert.match(backend, /sendNotification/);
  assert.match(backend, /status === 404 \|\| status === 410/);
  assert.match(backend, /DELETE FROM push_subscriptions/);
  assert.match(backend, /role/);
});

test("schema push existe apenas como SQL estático, sem DDL em runtime", () => {
  const sql = read("database/sql/push_subscriptions.sql");
  const backend = read("server/modules/push-notifications.js");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS push_subscriptions/);
  assert.doesNotMatch(backend, /CREATE\s+TABLE|ALTER\s+TABLE|DROP\s+TABLE/i);
});
