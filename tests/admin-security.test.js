"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { hasPermission, permissionFor } = require("../server/modules/admin-security");

test("Proprietário possui acesso integral às rotas administrativas", () => {
  assert.equal(hasPermission("proprietario", "POST", "/api/admin/administradores"), true);
  assert.equal(hasPermission("proprietario", "POST", "/api/admin/storefront/payments/ABC/confirm"), true);
});

test("Gerente administra operação e Pix, mas não perfis administrativos", () => {
  assert.equal(hasPermission("gerente", "POST", "/api/admin/produtos"), true);
  assert.equal(hasPermission("gerente", "POST", "/api/admin/storefront/payments/ABC/confirm"), true);
  assert.equal(hasPermission("gerente", "POST", "/api/admin/administradores"), false);
});

test("Atendimento acessa pedidos e ocorrências, sem alterar catálogo ou pagamentos", () => {
  assert.equal(hasPermission("atendimento", "GET", "/api/admin/orders"), true);
  assert.equal(hasPermission("atendimento", "PATCH", "/api/admin/orders/12/delivery-issue"), true);
  assert.equal(hasPermission("atendimento", "POST", "/api/admin/produtos"), false);
  assert.equal(hasPermission("atendimento", "POST", "/api/admin/storefront/payments/ABC/confirm"), false);
});

test("Produção acessa fila operacional, mas não pagamentos nem gestão comercial", () => {
  assert.equal(hasPermission("producao", "GET", "/api/admin/orders"), true);
  assert.equal(hasPermission("producao", "PATCH", "/api/admin/orders/12/status"), true);
  assert.equal(hasPermission("producao", "POST", "/api/admin/lotes"), true);
  assert.equal(hasPermission("producao", "POST", "/api/admin/storefront/payments/ABC/confirm"), false);
  assert.equal(hasPermission("producao", "POST", "/api/admin/produtos"), false);
});

test("rotas administrativas desconhecidas são negadas a perfis operacionais", () => {
  assert.deepEqual(permissionFor("POST", "/api/admin/unknown"), ["proprietario", "gerente"]);
  assert.equal(hasPermission("atendimento", "POST", "/api/admin/unknown"), false);
});
