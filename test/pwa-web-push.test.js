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

test("service workers não interceptam endpoints nem armazenam APIs", () => {
  for (const file of ["src/public/sw.js", "src/public/admin/sw.js"]) {
    const sw = read(file);
    assert.match(sw, /url\.pathname\.startsWith\("\/api\/"\)/);
    assert.match(sw, /req\.method !== "GET"/);
    assert.match(sw, /addAll/);
    assert.match(sw, /addEventListener\("push"/);
    assert.match(sw, /addEventListener\("notificationclick"/);
  }
});

test("interface Push explica incompatibilidade e oferece acompanhamento alternativo", () => {\n  const ui = read("src/public/push-ui.js");\n  assert.match(ui, /AbortError/);\n  assert.match(ui, /serviço Push deste navegador não respondeu/);\n  assert.match(ui, /showFallback/);\n  assert.match(ui, /Acompanhar pedidos/);\n  assert.match(ui, /navigator\.serviceWorker\.ready/);\n  assert.match(ui, /Notification\.permission === "denied"/);\n});\n\ntest("backend usa Web Push VAPID e remove endpoints inválidos", () => {
  const backend = read("server/modules/push-notifications.js");
  assert.match(backend, /setVapidDetails/);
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
