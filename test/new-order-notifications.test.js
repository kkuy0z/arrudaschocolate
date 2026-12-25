const test = require("node:test");
const assert = require("node:assert/strict");
const { createNewOrderNotifier } = require("../server/modules/new-order-notifications");

function sampleOrder() {
  return {
    orderId: 123,
    orderCode: "AC-TEST123",
    customerName: "Cliente Teste",
    phone: "11999990000",
    total: 42.5,
    deliveryType: "entrega",
    address: "Rua Teste, 10 — Centro",
    observations: "Entregar após as 18h",
    items: [{ name: "Brigadeiro", quantity: 10, total: 42.5, variation: "tradicional", observations: "Sem granulado extra" }],
  };
}

test("notifica apenas uma vez por pedido mesmo com chamadas simultâneas", async () => {
  let emailCalls = 0;
  let whatsappCalls = 0;
  const logger = { info() {}, warn() {}, error() {} };
  const notifier = createNewOrderNotifier({
    env: {
      RESEND_API_KEY: "test-key",
      RESEND_FROM: "contato@arrudaschocolates.com.br",
      NEW_ORDER_WHATSAPP_ENABLED: "true",
      NEW_ORDER_WHATSAPP_WEBHOOK_URL: "https://example.test/whatsapp",
    },
    logger,
    fetchImpl: async (url) => {
      if (url === "https://api.resend.com/emails") emailCalls += 1;
      else whatsappCalls += 1;
      return { ok: true, status: 200, json: async () => ({ id: "test" }), text: async () => "" };
    },
  });

  await Promise.all([notifier.notify(sampleOrder()), notifier.notify(sampleOrder()), notifier.notify(sampleOrder())]);
  assert.equal(emailCalls, 1);
  assert.equal(whatsappCalls, 1);
});

test("falha de provedor não rejeita notificação nem impede o outro canal", async () => {
  let emailCalls = 0;
  const errors = [];
  const notifier = createNewOrderNotifier({
    env: {
      RESEND_API_KEY: "test-key",
      NEW_ORDER_WHATSAPP_ENABLED: "true",
      NEW_ORDER_WHATSAPP_WEBHOOK_URL: "https://example.test/whatsapp",
    },
    logger: { info() {}, warn() {}, error(message) { errors.push(message); } },
    fetchImpl: async (url) => {
      if (url === "https://api.resend.com/emails") {
        emailCalls += 1;
        throw new Error("Resend indisponível");
      }
      return { ok: true, status: 200, json: async () => ({}), text: async () => "" };
    },
  });

  const result = await notifier.notify(sampleOrder());
  assert.equal(emailCalls, 1);
  assert.deepEqual(result.channels, ["rejected", "fulfilled"]);
  assert.equal(errors.length, 1);
});

test("habilita WhatsApp automaticamente quando o webhook está configurado e envia chave idempotente", async () => {
  let capturedHeaders = null;
  const notifier = createNewOrderNotifier({
    env: {
      RESEND_API_KEY: "test-key",
      NEW_ORDER_WHATSAPP_WEBHOOK_URL: "https://example.test/whatsapp",
    },
    logger: { info() {}, warn() {}, error() {} },
    fetchImpl: async (url, options) => {
      if (url === "https://api.resend.com/emails") {
        return { ok: true, status: 200, json: async () => ({ id: "email-test" }) };
      }
      capturedHeaders = options.headers;
      return { ok: true, status: 202, text: async () => JSON.stringify({ messageId: "wa-test" }) };
    },
  });

  await notifier.notify(sampleOrder());
  assert.equal(capturedHeaders["Idempotency-Key"], "arruda-new-order-123");
});
