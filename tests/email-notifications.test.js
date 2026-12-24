const test = require("node:test");
const assert = require("node:assert/strict");
const { buildOrderEmail, escapeHtml, sendOrderEmail } = require("../server/modules/email-notifications");

test("escapeHtml neutraliza conteúdo fornecido pelo cliente", () => {
  assert.equal(escapeHtml("<script>"), "&lt;script&gt;");
});

test("template de pedido inclui resumo, total, Pix pendente e link da conta", () => {
  const email = buildOrderEmail({
    event: "created",
    customerName: "Ana <Cliente>",
    orderCode: "AC-123",
    total: 65,
    items: [{ name: "Brigadeiro", quantity: 50, total: 65 }],
    accountUrl: "https://arrudaschocolates.com.br/minha-conta.html",
  });
  assert.match(email.subject, /AC-123/);
  assert.match(email.html, /#23140d/);
  assert.match(email.html, /#faf6f2/);
  assert.match(email.html, /#5e8b7e/);
  assert.match(email.html, /aguardando confirmação manual/);
  assert.match(email.html, /minha-conta\.html/);
  assert.doesNotMatch(email.html, /<Cliente>/);
  assert.match(email.text, /R\$\s*65,00/);
});

test("template de confirmação identifica pagamento confirmado", () => {
  const email = buildOrderEmail({ event: "pix_confirmed", customerName: "Cliente", orderCode: "AC-456", total: 95 });
  assert.match(email.subject, /Pix confirmado/);
  assert.match(email.html, /Pagamento confirmado/);
});

test("sem chave Resend o envio é ignorado sem lançar exceção", async () => {
  const previous = process.env.RESEND_API_KEY;
  delete process.env.RESEND_API_KEY;
  try {
    const result = await sendOrderEmail({ to: "cliente@example.com", event: "created", orderCode: "AC-1", total: 10 });
    assert.equal(result.skipped, true);
    assert.equal(result.reason, "missing_api_key");
  } finally {
    if (previous !== undefined) process.env.RESEND_API_KEY = previous;
  }
});
