"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const createCsrfProtection = require("../server/modules/csrf-protection");

const middleware = createCsrfProtection(new Set([
  "https://arrudaschocolates.com.br",
  "https://www.arrudaschocolates.com.br",
]));

function invoke({ method = "POST", path = "/api/storefront/orders", headers = {} } = {}) {
  const req = { method, path, headers };
  const result = { status: 200, body: null, next: false };
  const res = {
    status(code) { result.status = code; return this; },
    json(body) { result.body = body; return this; },
  };
  middleware(req, res, () => { result.next = true; });
  return result;
}

test("allows same-origin state-changing requests", () => {
  assert.equal(invoke({ headers: { origin: "https://arrudaschocolates.com.br" } }).next, true);
});

test("blocks origins not explicitly trusted", () => {
  const result = invoke({ headers: { origin: "https://evil.example" } });
  assert.equal(result.status, 403);
  assert.equal(result.body.code, "CSRF_ORIGIN_DENIED");
});

test("blocks cross-site requests using Fetch Metadata", () => {
  const result = invoke({ headers: { "sec-fetch-site": "cross-site" } });
  assert.equal(result.status, 403);
  assert.equal(result.body.code, "CSRF_CROSS_SITE");
});

test("checks Referer when Origin is absent", () => {
  assert.equal(invoke({ headers: { referer: "https://www.arrudaschocolates.com.br/minha-conta.html" } }).next, true);
  assert.equal(invoke({ headers: { referer: "https://evil.example/page" } }).status, 403);
});

test("does not block safe methods or signed webhook endpoints", () => {
  assert.equal(invoke({ method: "GET", headers: { "sec-fetch-site": "cross-site" } }).next, true);
  assert.equal(invoke({ path: "/api/webhooks/pix-email", headers: { "sec-fetch-site": "cross-site" } }).next, true);
});

test("keeps server-to-server clients without browser origin metadata compatible", () => {
  assert.equal(invoke().next, true);
});
