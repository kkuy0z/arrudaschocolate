"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { confirmPixPayment, toCents } = require("../server/modules/pix-manual-confirmation");

function createFakeDatabase({ amount = "25.00", expired = false, status = "pending" } = {}) {
  const state = {
    attempt: {
      id: 7, pedido_id: 31, external_reference: "AC-TEST-001",
      amount, status, confirmed_at: null,
      payment_recorded_at: null, is_expired: expired ? 1 : 0,
    },
    orderStatus: "pendente",
    payments: [],
    lockTail: Promise.resolve(),
  };

  function connection() {
    let releaseLock = null;
    return {
      async beginTransaction() {},
      async execute(sql, params = []) {
        if (sql.includes("FOR UPDATE")) {
          const previous = state.lockTail;
          let release;
          state.lockTail = new Promise(resolve => { release = resolve; });
          await previous;
          releaseLock = release;
          return [[{ ...state.attempt }]];
        }
        if (sql.startsWith("INSERT INTO pagamentos")) {
          state.payments.push({ pedido_id: params[0], valor: params[1], referencia: params[4] });
          return [{ affectedRows: 1 }];
        }
        if (sql.startsWith("UPDATE storefront_payment_attempts")) {
          if (state.attempt.confirmed_at || state.attempt.payment_recorded_at || !["pending", "expired"].includes(state.attempt.status)) {
            return [{ affectedRows: 0 }];
          }
          state.attempt.status = "confirmed";
          state.attempt.status_detail = params[0];
          state.attempt.confirmed_by = params[1];
          state.attempt.confirmed_amount = params[2];
          state.attempt.confirmed_at = new Date();
          state.attempt.payment_recorded_at = new Date();
          return [{ affectedRows: 1 }];
        }
        if (sql.startsWith("UPDATE pedidos")) {
          if (state.orderStatus !== "pendente") return [{ affectedRows: 0 }];
          state.orderStatus = "confirmado";
          return [{ affectedRows: 1 }];
        }
        throw new Error("SQL inesperado no teste: " + sql);
      },
      async commit() { releaseLock?.(); releaseLock = null; },
      async rollback() { releaseLock?.(); releaseLock = null; },
    };
  }

  return { state, connection };
}

const input = (db, overrides = {}) => ({
  connection: db.connection(),
  reference: "AC-TEST-001",
  confirmedAmount: "25.00",
  adminEmail: "admin@example.test",
  adminProfile: "proprietario",
  statementReviewed: true,
  ...overrides,
});

test("toCents compara valores monetários em centavos sem tolerância", () => {
  assert.equal(toCents("25.00"), 2500);
  assert.equal(toCents("25.0"), 2500);
  assert.equal(toCents("25.01"), 2501);
  assert.equal(toCents("25.001"), null);
});

test("recusa perfis sem permissão para confirmar Pix", async () => {
  const db = createFakeDatabase();
  await assert.rejects(confirmPixPayment(input(db, { adminProfile: "atendimento" })), error => error.status === 403);
  assert.equal(db.state.payments.length, 0);
});

test("não permite confirmar sem atestar a conferência do extrato", async () => {
  const db = createFakeDatabase();
  await assert.rejects(
    confirmPixPayment(input(db, { statementReviewed: false })),
    error => error.status === 400,
  );
  assert.equal(db.state.payments.length, 0);
});

test("confirmação concorrente mantém uma única baixa e retorna 409 na segunda", async () => {
  const db = createFakeDatabase();
  const results = await Promise.allSettled([
    confirmPixPayment(input(db)),
    confirmPixPayment(input(db)),
  ]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  const rejected = results.find(result => result.status === "rejected");
  assert.equal(rejected.reason.status, 409);
  assert.equal(db.state.payments.length, 1);
  assert.equal(db.state.attempt.confirmed_by, "admin@example.test");
  assert.equal(db.state.attempt.confirmed_amount, 25);
});

test("duplicidade após confirmação retorna 409 sem inserir outro pagamento", async () => {
  const db = createFakeDatabase();
  await confirmPixPayment(input(db));
  await assert.rejects(confirmPixPayment(input(db)), error => error.status === 409);
  assert.equal(db.state.payments.length, 1);
});

test("valor divergente retorna 422 e não grava pagamento", async () => {
  const db = createFakeDatabase();
  await assert.rejects(
    confirmPixPayment(input(db, { confirmedAmount: "25.01" })),
    error => error.status === 422,
  );
  assert.equal(db.state.payments.length, 0);
  assert.equal(db.state.attempt.status, "pending");
});

test("Pix expirado exige revisão explícita e observação; após revisão mantém confirmação manual", async () => {
  const db = createFakeDatabase({ expired: true, status: "expired" });
  await assert.rejects(confirmPixPayment(input(db)), error => error.status === 409);
  assert.equal(db.state.payments.length, 0);

  const result = await confirmPixPayment(input(db, {
    reviewExpired: true,
    observation: "Crédito conferido no extrato PJ",
  }));
  assert.equal(result.reviewed_expired, true);
  assert.equal(db.state.payments.length, 1);
  assert.match(db.state.attempt.status_detail, /^manual_confirmed_expired:/);
});
