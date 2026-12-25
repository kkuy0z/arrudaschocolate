"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { evaluateMatch, secretIsValid, senderIsNubank, authenticationIsValid, toCents, registerPixEmailWebhook } = require("../server/modules/pix-email-webhook");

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

test("ignora divergência no nome do pagador quando os demais critérios são válidos", () => {
  const result = evaluateMatch({
    candidates: [base],
    amountCents: 6500,
    receivedAt: "2026-12-24T10:30:00.000Z",
    payerName: "Nome diferente do cadastro"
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

test("e-mail duplicado é respondido como duplicado sem reprocessar", async () => {
  process.env.PIX_EMAIL_WEBHOOK_SECRET = "s".repeat(48);
  let insertAttempts = 0;
  const connection = {
    beginTransaction: async () => {},
    rollback: async () => {},
    release: () => {},
    execute: async sql => {
      if (sql.startsWith("INSERT INTO pix_email_receipts")) {
        insertAttempts += 1;
        const error = new Error("duplicate");
        error.code = "ER_DUP_ENTRY";
        throw error;
      }
      throw new Error("SQL inesperado");
    }
  };
  const app = { post: (_path, handler) => { app.handler = handler; } };
  registerPixEmailWebhook(app, { getConnection: async () => connection });
  const req = {
    body: {
      email_message_id: "gmail-message-123",
      sender_email: "todomundo@nubank.com.br",
      authentication_results: "mx.google.com; dkim=pass header.d=nubank.com.br; spf=pass smtp.mailfrom=todomundo@nubank.com.br; dmarc=pass header.from=nubank.com.br",
      amount: "65.00",
      received_at: "2026-12-24T10:30:00.000Z",
      payer_name: "Maria Silva"
    },
    get: name => name === "X-Pix-Email-Secret" ? process.env.PIX_EMAIL_WEBHOOK_SECRET : ""
  };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  await app.handler(req, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.duplicate, true);
  assert.equal(insertAttempts, 1);
});

test("secret inválido retorna HTTP 401", async () => {
  process.env.PIX_EMAIL_WEBHOOK_SECRET = "s".repeat(48);
  const app = { post: (_path, handler) => { app.handler = handler; } };
  registerPixEmailWebhook(app, { getConnection: async () => { throw new Error("não deveria acessar o banco"); } });
  const req = { body: {}, get: () => "x".repeat(48) };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  await app.handler(req, res);
  assert.equal(res.statusCode, 401);
});

test("valida remetente e autenticação alinhados ao domínio Nubank", () => {
  assert.equal(senderIsNubank("Nubank <todomundo@nubank.com.br>"), true);
  assert.equal(senderIsNubank("falso@nubank.com.br.example.org"), false);
  const auth = "mx.google.com; dkim=pass header.d=nubank.com.br; spf=pass smtp.mailfrom=todomundo@nubank.com.br; dmarc=pass header.from=nubank.com.br";
  assert.equal(authenticationIsValid(auth), true);
  assert.equal(authenticationIsValid(auth.replace("mx.google.com;", "attacker.example;")), false);
  assert.equal(toCents("1234,56"), 123456);
});


test("aceita o Authentication-Results real do Nubank observado no Gmail", () => {
  const auth = "mx.google.com; dkim=pass header.i=@nubank.com.br header.s=m1; dkim=pass header.i=@sendgrid.info; spf=pass smtp.mailfrom=bounces+123@sendgrid-inbound.nubank.com.br; dmarc=pass header.from=nubank.com.br";
  assert.equal(authenticationIsValid(auth), true);
  assert.equal(authenticationIsValid(auth.replace("dkim=pass header.i=@nubank.com.br", "dkim=fail header.i=@nubank.com.br")), false);
  assert.equal(authenticationIsValid(auth.replace("dmarc=pass", "dmarc=fail")), false);
});


test("publica atualização em tempo real somente depois do commit da confirmação automática", async () => {
  process.env.PIX_EMAIL_WEBHOOK_SECRET = "s".repeat(48);
  let committed = false;
  let published = null;
  const candidate = {
    attempt_id: 10,
    pedido_id: 20,
    order_id: 20,
    external_reference: "PED-20-ABC",
    amount: "65.00",
    created_at: "2026-12-24T10:00:00.000Z",
    expires_at: "2026-12-24T11:00:00.000Z",
    codigo: "PED-20-ABC",
    cliente_id: 7,
    cliente_nome: "Maria Silva",
    cliente_email: "",
    total: "65.00",
    fulfillment_status: "em_preparo"
  };
  const connection = {
    beginTransaction: async () => {},
    commit: async () => { committed = true; },
    rollback: async () => {},
    release: () => {},
    execute: async sql => {
      if (sql.startsWith("INSERT INTO pix_email_receipts")) return [{ affectedRows: 1 }, []];
      if (sql.startsWith("SELECT a.id AS attempt_id")) return [[candidate], []];
      if (sql.startsWith("INSERT INTO pagamentos")) return [{ affectedRows: 1 }, []];
      if (sql.startsWith("UPDATE storefront_payment_attempts")) return [{ affectedRows: 1 }, []];
      if (sql.startsWith("UPDATE pedidos")) return [{ affectedRows: 1 }, []];
      if (sql.startsWith("SELECT produto_nome")) return [[{ produto_nome: "Doce", quantidade: 1, total: "65.00" }], []];
      if (sql.startsWith("UPDATE pix_email_receipts")) return [{ affectedRows: 1 }, []];
      throw new Error("SQL inesperado: " + sql);
    }
  };
  const app = {
    locals: {
      publishOrderUpdate: event => {
        assert.equal(committed, true);
        published = event;
      }
    },
    post: (_path, handler) => { app.handler = handler; }
  };
  registerPixEmailWebhook(app, { getConnection: async () => connection });
  const req = {
    body: {
      email_message_id: "gmail-message-realtime",
      sender_email: "todomundo@nubank.com.br",
      authentication_results: "mx.google.com; dkim=pass header.d=nubank.com.br; spf=pass smtp.mailfrom=todomundo@nubank.com.br; dmarc=pass header.from=nubank.com.br",
      amount: "65.00",
      received_at: "2026-12-24T10:30:00.000Z",
      payer_name: "Maria Silva"
    },
    get: name => name === "X-Pix-Email-Secret" ? process.env.PIX_EMAIL_WEBHOOK_SECRET : ""
  };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  await app.handler(req, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.confirmed, true);
  assert.deepEqual(published, {
    type: "order:updated",
    customerId: 7,
    order: {
      id: 20,
      codigo: "PED-20-ABC",
      status: "confirmado",
      pagamento_status: "confirmed",
      fulfillment_status: "em_preparo",
      confirmed_at: published.order.confirmed_at
    }
  });
});
