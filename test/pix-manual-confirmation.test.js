"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { confirmPixPayment, toCents } = require("../server/modules/pix-manual-confirmation");

function connectionWith({ attempt, attemptAffected = 1, orderAffected = 1 } = {}) {
  const calls = [];
  return {
    calls,
    async beginTransaction() { calls.push(["begin"]); },
    async commit() { calls.push(["commit"]); },
    async rollback() { calls.push(["rollback"]); },
    async execute(sql, params = []) {
      calls.push([sql, params]);
      if (sql.includes("SELECT a.*")) return [[attempt ? { ...attempt } : undefined].filter(Boolean)];
      if (sql.startsWith("INSERT INTO pagamentos")) return [{ insertId: 77, affectedRows: 1 }];
      if (sql.startsWith("UPDATE storefront_payment_attempts")) return [{ affectedRows: attemptAffected }];
      if (sql.startsWith("UPDATE pedidos")) return [{ affectedRows: orderAffected }];
      throw new Error("SQL inesperado no teste: " + sql);
    },
  };
}

const validAttempt = {
  id: 10,
  pedido_id: 20,
  amount: "125.50",
  status: "pending",
  confirmed_at: null,
  payment_recorded_at: null,
  is_expired: 0,
};

test("converte valores monetários em centavos sem arredondamento implícito", () => {
  assert.equal(toCents("125.50"), 12550);
  assert.equal(toCents("125.5"), 12550);
  assert.equal(toCents("125,50"), null);
  assert.equal(toCents("125.555"), null);
});

test("confirma Pix com valor exato e grava a confirmação dentro da transação", async () => {
  const connection = connectionWith({ attempt: validAttempt });
  const result = await confirmPixPayment({
    connection,
    reference: "AC-ORDER-123",
    confirmedAmount: "125.50",
    adminEmail: "admin@arrudaschocolates.com.br",
    adminProfile: "proprietario",
    statementReviewed: true,
  });

  assert.equal(result.confirmed, true);
  assert.equal(result.confirmed_amount, 125.5);
  assert.equal(result.confirmed_by, "admin@arrudaschocolates.com.br");
  assert.match(connection.calls.find(call => String(call[0]).includes("SELECT a.*"))[0], /FOR UPDATE/);
  assert.ok(connection.calls.some(call => String(call[0]).startsWith("INSERT INTO pagamentos")));
  assert.ok(connection.calls.some(call => String(call[0]).startsWith("UPDATE storefront_payment_attempts")));
  assert.ok(connection.calls.some(call => String(call[0]).startsWith("UPDATE pedidos")));
  assert.deepEqual(connection.calls.at(-1), ["commit"]);
});

test("recusa valor divergente e reverte a transação", async () => {
  const connection = connectionWith({ attempt: validAttempt });
  await assert.rejects(
    confirmPixPayment({
      connection,
      reference: "AC-ORDER-123",
      confirmedAmount: "125.49",
      adminEmail: "admin@arrudaschocolates.com.br",
      adminProfile: "proprietario",
      statementReviewed: true,
    }),
    error => error.status === 422 && error.expected_amount === 125.5,
  );
  assert.deepEqual(connection.calls.at(-1), ["rollback"]);
  assert.equal(connection.calls.some(call => String(call[0]).startsWith("INSERT INTO pagamentos")), false);
});

test("retorna HTTP 409 quando o pagamento já foi confirmado", async () => {
  const connection = connectionWith({
    attempt: { ...validAttempt, confirmed_at: "2026-12-24 12:00:00" },
  });
  await assert.rejects(
    confirmPixPayment({
      connection,
      reference: "AC-ORDER-123",
      confirmedAmount: "125.50",
      adminEmail: "admin@arrudaschocolates.com.br",
      adminProfile: "proprietario",
      statementReviewed: true,
    }),
    error => error.status === 409,
  );
  assert.deepEqual(connection.calls.at(-1), ["rollback"]);
  assert.equal(connection.calls.some(call => String(call[0]).startsWith("INSERT INTO pagamentos")), false);
});

test("recusa confirmação sem conferência do extrato", async () => {
  const connection = connectionWith({ attempt: validAttempt });
  await assert.rejects(
    confirmPixPayment({
      connection,
      reference: "AC-ORDER-123",
      confirmedAmount: "125.50",
      adminEmail: "admin@arrudaschocolates.com.br",
      adminProfile: "proprietario",
      statementReviewed: false,
    }),
    error => error.status === 400,
  );
  assert.equal(connection.calls.length, 0);
});
