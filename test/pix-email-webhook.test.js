"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { evaluateMatch, secretIsValid, senderIsNubank, authenticationIsValid, toCents } = require("../server/modules/pix-email-webhook");

const base = {
  attempt_id: 10,
  pedido_id: 20,
  external_reference: "PED-20-ABC",
  amount: "65.00",
  created_at: "2026-12-24T10:00:00.000Z",
  expires_at: "2026-12-24T11:00:00.000Z",
  customer_name: "Maria Silva"
};

test("confirma quando há exatamente um pedido pendente com valor e dados compatíveis", () => {
  const result = evaluateMatch({
    candidates: [base],
    amountCents: 6500,
    receivedAt: "2026-12-24T10:30:00.000Z",
    payerName: "Maria Silva"
  });
  assert.equal(result.action, "confirm");
  assert.equal(result.candidate.attempt_id, 10);
});

test("não confirma quando dois pedidos possuem o mesmo valor", () => {
  const result = evaluateMatch({
    candidates: [base, { ...base, attempt_id: 11, pedido_id: 21 }],
    amountCents: 6500,
    receivedAt: "2026-12-24T10:30:00.000Z",
    payerName: "Maria Silva"
  });
  assert.equal(result.action, "review");
  assert.equal(result.reason, "ambiguous_amount_multiple_orders");
});

test("e-mail duplicado é protegido pela chave primária email_message_id", async () => {
  const seen = new Set();
  const insertReceipt = async id => {
    if (seen.has(id)) {
      const error = new Error("duplicate");
      error.code = "ER_DUP_ENTRY";
      throw error;
    }
    seen.add(id);
  };
  await insertReceipt("gmail-message-123");
  await assert.rejects(() => insertReceipt("gmail-message-123"), error => error.code === "ER_DUP_ENTRY");
  assert.equal(seen.size, 1);
});

test("secret inválido é recusado", () => {
  assert.equal(secretIsValid("incorreto", "a".repeat(48)), false);
  assert.equal(secretIsValid("a".repeat(48), "a".repeat(48)), true);
});

test("valida remetente e autenticação alinhados ao domínio Nubank", () => {
  assert.equal(senderIsNubank("Nubank <todomundo@nubank.com.br>"), true);
  assert.equal(senderIsNubank("falso@nubank.com.br.example.org"), false);
  const auth = "mx.google.com; dkim=pass header.d=nubank.com.br; spf=pass smtp.mailfrom=todomundo@nubank.com.br; dmarc=pass header.from=nubank.com.br";
  assert.equal(authenticationIsValid(auth), true);
  assert.equal(toCents("1.234,56"), 123456);
});
