"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { assertRequiredTables } = require("../server/modules/storefront");

test("valida tabelas existentes usando somente INFORMATION_SCHEMA", async () => {
  let captured;
  const pool = {
    async execute(sql, params) {
      captured = { sql, params };
      return [[{ TABLE_NAME: "storefront_auth_codes" }, { TABLE_NAME: "storefront_customer_sessions" }]];
    },
  };

  await assertRequiredTables(
    pool,
    ["storefront_auth_codes", "storefront_customer_sessions"],
    "teste",
  );

  assert.match(captured.sql, /^\s*SELECT\s+TABLE_NAME/i);
  assert.match(captured.sql, /INFORMATION_SCHEMA\.TABLES/i);
  assert.doesNotMatch(captured.sql, /\b(CREATE|ALTER|DROP|TRUNCATE|INSERT|UPDATE|DELETE)\b/i);
  assert.deepEqual(captured.params, ["storefront_auth_codes", "storefront_customer_sessions"]);
});

test("falha com mensagem explícita quando faltam tabelas", async () => {
  const pool = {
    async execute() {
      return [[{ TABLE_NAME: "storefront_auth_codes" }]];
    },
  };

  await assert.rejects(
    assertRequiredTables(
      pool,
      ["storefront_auth_codes", "storefront_customer_sessions"],
      "autenticação",
    ),
    /faltam as tabelas storefront_customer_sessions.*Aplique previamente.*não executa CREATE/s,
  );
});

test("rejeita lista vazia para impedir validação acidental", async () => {
  await assert.rejects(
    assertRequiredTables({ execute: async () => [[]] }, [], "teste"),
    /ao menos uma tabela/,
  );
});
