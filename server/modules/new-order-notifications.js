const DEFAULT_EMAIL = "lucienejjm@gmail.com";
const DEFAULT_WHATSAPP = "5511947802179";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function money(value) {
  return Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function buildOrderMessage(order) {
  const items = Array.isArray(order.items) ? order.items : [];
  const itemLines = items.map((item) => {
    const name = String(item.name || "Produto").slice(0, 160);
    const quantity = Math.max(1, Number(item.quantity || 1));
    const total = money(item.total);
    const variation = item.variation ? " (" + String(item.variation).slice(0, 120) + ")" : "";
    const observations = item.observations ? " | Obs.: " + String(item.observations).slice(0, 300) : "";
    return "- " + name + variation + " x" + quantity + " — " + total + observations;
  });
  const address = order.deliveryType === "entrega"
    ? String(order.address || "Endereço não informado").slice(0, 500)
    : "Retirada";
  return [
    "NOVO PEDIDO — ARRUDA'S CHOCOLATES",
    "Pedido: " + String(order.orderCode || "—"),
    "Cliente: " + String(order.customerName || "Não informado").slice(0, 160),
    "Telefone: " + String(order.phone || "Não informado").slice(0, 40),
    "Valor: " + money(order.total),
    "Entrega: " + (order.deliveryType === "entrega" ? "Entrega" : "Retirada"),
    "Endereço: " + address,
    "",
    "ITENS:",
    ...(itemLines.length ? itemLines : ["- Não informado"]),
    "",
    "Observações do pedido: " + String(order.observations || "Nenhuma").slice(0, 1000),
  ].join("\n");
}

function createNewOrderNotifier(options = {}) {
  const sentOrders = new Map();
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const logger = options.logger || console;

  async function sendEmail(order, message) {
    if (String(env.NEW_ORDER_EMAIL_ENABLED ?? "true").toLowerCase() === "false") {
      logger.info("[NewOrder] email_skipped reason=disabled order=" + order.orderCode);
      return { skipped: true, reason: "disabled" };
    }
    if (!env.RESEND_API_KEY) {
      logger.warn("[NewOrder] email_skipped reason=missing_resend_api_key order=" + order.orderCode);
      return { skipped: true, reason: "missing_api_key" };
    }
    const from = env.RESEND_FROM || "Arruda's Chocolates <contato@arrudaschocolates.com.br>";
    const html = "<!doctype html><html lang=\"pt-BR\"><meta charset=\"utf-8\"><body style=\"font-family:Arial,sans-serif;color:#23140d;background:#faf6f2;padding:24px\"><main style=\"max-width:640px;margin:auto;background:#fff;padding:24px;border-radius:12px\"><h1>Novo pedido recebido</h1><pre style=\"white-space:pre-wrap;font:14px/1.6 Arial,sans-serif\">" + escapeHtml(message) + "</pre></main></body></html>";
    const response = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: [DEFAULT_EMAIL],
        subject: "Novo pedido " + order.orderCode + " | Arruda's Chocolates",
        text: message,
        html,
      }),
      signal: AbortSignal.timeout(10000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error("Resend HTTP " + response.status + ": " + String(result.message || "falha no envio").slice(0, 180));
    logger.info("[NewOrder] email_sent order=" + order.orderCode + " provider=resend http_status=" + response.status);
    return { sent: true, status: response.status };
  }

  async function sendWhatsApp(order, message) {
    const webhookUrl = String(env.NEW_ORDER_WHATSAPP_WEBHOOK_URL || "").trim();
    const configuredEnabled = env.NEW_ORDER_WHATSAPP_ENABLED;
    const enabled = configuredEnabled == null
      ? Boolean(webhookUrl)
      : String(configuredEnabled).toLowerCase() === "true";
    const fallbackMessage = "Novo pedido " + order.orderCode + " — " + money(order.total) + ". Consulte o painel da Arruda's Chocolates.";
    const fallbackLink = "https://wa.me/" + DEFAULT_WHATSAPP + "?text=" + encodeURIComponent(fallbackMessage);

    if (!enabled || !webhookUrl) {
      logger.info("[NewOrder] whatsapp_fallback order=" + order.orderCode + " reason=" + (!enabled ? "disabled" : "webhook_not_configured") + " link=" + fallbackLink);
      return { fallback: true, link: fallbackLink };
    }

    let url;
    try { url = new URL(webhookUrl); } catch { throw new Error("NEW_ORDER_WHATSAPP_WEBHOOK_URL inválida"); }
    if (url.protocol !== "https:") throw new Error("Webhook WhatsApp exige HTTPS");

    const headers = {
      "Content-Type": "application/json",
      "Idempotency-Key": "arruda-new-order-" + String(order.orderId || order.orderCode).slice(0, 80),
    };
    if (env.NEW_ORDER_WHATSAPP_WEBHOOK_TOKEN) {
      headers.Authorization = "Bearer " + env.NEW_ORDER_WHATSAPP_WEBHOOK_TOKEN;
    }
    const response = await fetchImpl(url.toString(), {
      method: "POST",
      headers,
      body: JSON.stringify({
        to: DEFAULT_WHATSAPP,
        phone: DEFAULT_WHATSAPP,
        message,
        orderCode: order.orderCode,
        event: "new_order",
      }),
      signal: AbortSignal.timeout(10000),
    });
    const responseBody = await response.text().catch(() => "");
    if (!response.ok) {
      throw new Error("WhatsApp webhook HTTP " + response.status + ": " + responseBody.replaceAll(String.fromCharCode(13), " ").replaceAll(String.fromCharCode(10), " ").slice(0, 180));
    }
    let providerMessageId = "";
    try { const providerResponse = JSON.parse(responseBody); providerMessageId = String(providerResponse.messageId || providerResponse.id || "").slice(0, 80); } catch {}
    logger.info("[NewOrder] whatsapp_sent order=" + order.orderCode + " to=" + DEFAULT_WHATSAPP + " http_status=" + response.status + (providerMessageId ? " provider_message_id=" + providerMessageId : ""));
    return { sent: true, status: response.status, providerMessageId };
  }

  const notificationQueue = [];
  const settledKeys = new Set();
  let activeNotifications = 0;
  const MAX_CONCURRENT_NOTIFICATIONS = 2;
  const MAX_QUEUED_NOTIFICATIONS = 20;
  const MAX_REMEMBERED_ORDERS = 200;

  function pruneRememberedOrders() {
    if (sentOrders.size <= MAX_REMEMBERED_ORDERS) return;
    for (const key of sentOrders.keys()) {
      if (sentOrders.size <= MAX_REMEMBERED_ORDERS) break;
      if (settledKeys.has(key)) {
        sentOrders.delete(key);
        settledKeys.delete(key);
      }
    }
  }

  function runNotificationQueue() {
    while (activeNotifications < MAX_CONCURRENT_NOTIFICATIONS && notificationQueue.length) {
      const job = notificationQueue.shift();
      activeNotifications += 1;
      const message = buildOrderMessage(job.order);
      Promise.allSettled([sendEmail(job.order, message), sendWhatsApp(job.order, message)])
        .then((results) => {
          for (const [index, result] of results.entries()) {
            if (result.status === "rejected") {
              logger.error("[NewOrder] channel_failed channel=" + (index === 0 ? "email" : "whatsapp") +
                " order=" + String(job.order.orderCode || job.key).slice(0, 40) +
                " error=" + String(result.reason?.message || "unknown").slice(0, 180));
              if (index === 1) {
                const link = "https://wa.me/" + DEFAULT_WHATSAPP + "?text=" +
                  encodeURIComponent("Novo pedido " + String(job.order.orderCode || job.key) + " — " + money(job.order.total));
                logger.warn("[NewOrder] whatsapp_manual_fallback order=" + String(job.order.orderCode || job.key).slice(0, 40) + " link=" + link);
              }
            }
          }
          job.resolve({ orderKey: job.key, channels: results.map((result) => result.status) });
        })
        .catch((error) => {
          logger.error("[NewOrder] dispatch_failed order=" + String(job.key).slice(0, 40) + " error=" + String(error.message || "unknown").slice(0, 180));
          job.resolve({ orderKey: job.key, channels: ["rejected"] });
        })
        .finally(() => {
          activeNotifications -= 1;
          settledKeys.add(job.key);
          pruneRememberedOrders();
          runNotificationQueue();
        });
    }
  }

  function notify(order) {
    const key = String(order?.orderId || order?.orderCode || "").trim();
    if (!key) return Promise.resolve({ skipped: true, reason: "missing_order_identity" });
    if (sentOrders.has(key)) return sentOrders.get(key);
    if (activeNotifications >= MAX_CONCURRENT_NOTIFICATIONS && notificationQueue.length >= MAX_QUEUED_NOTIFICATIONS) {
      logger.warn("[NewOrder] notification_skipped reason=queue_full order=" + String(order.orderCode || key).slice(0, 40));
      return Promise.resolve({ skipped: true, reason: "queue_full" });
    }
    const task = new Promise((resolve) => notificationQueue.push({ key, order, resolve }));
    sentOrders.set(key, task);
    pruneRememberedOrders();
    runNotificationQueue();
    return task;
  }

  return { notify, buildOrderMessage };
}

module.exports = { createNewOrderNotifier, buildOrderMessage };
