"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { buildOrderEmail, escapeHtml } = require("../server/modules/email-notifications");

test("e-mail de Pix confirmado informa pedido, valor e confirmação manual", () => {
  const message = buildOrderEmail({
    event: "pix_confirmed",
    customerName: "Cliente Teste",
    orderCode: "AC-TESTE-123",
    total: 125.5,
    items: [{ name: "Brigadeiro gourmet", quantity: 50, total: 125.5 }],
    accountUrl: "https://arrudaschocolates.com.br/minha-conta.html",
    confirmedBy: "admin@arrudaschocolates.com.br",
    confirmedAt: "2026-12-24T15:30:00.000Z",
  });

  assert.match(message.subject, /Pix confirmado.*AC-TESTE-123/);
  assert.match(message.text, /Pix confirmado pela equipe/);
  assert.match(message.text, /R\$\s?125,50/);
  assert.match(message.html, /Pagamento confirmado!/);
  assert.match(message.html, /Brigadeiro gourmet/);
  assert.match(message.html, /contato@arrudaschocolates\.com\.br/);
  assert.match(message.html, /admin@arrudaschocolates\.com\.br/);
});

test("conteúdo dinâmico do e-mail é escapado contra HTML injetado", () => {
  assert.equal(escapeHtml('<script>alert("x")</script>'), "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
  const message = buildOrderEmail({
    event: "pix_confirmed",
    customerName: '<img src=x onerror="alert(1)">',
    orderCode: "AC-123",
    total: 10,
    items: [{ name: "<b>Produto</b>", quantity: 1, total: 10 }],
  });
  assert.doesNotMatch(message.html, /<img src=x onerror=/);
  assert.match(message.html, /&lt;b&gt;Produto&lt;\/b&gt;/);
});
