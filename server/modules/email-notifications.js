const BRAND = {
  dark: "#23140d",
  cream: "#faf6f2",
  sage: "#5e8b7e",
  site: "https://www.arrudaschocolates.com.br",
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function money(value) {
  return Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function statusLabel(status) {
  const labels = {
    pendente: "Aguardando pagamento",
    confirmado: "Pagamento confirmado",
    em_producao: "Em produção",
    pronto: "Pedido pronto",
    saiu_entrega: "Saiu para entrega",
    concluido: "Pedido concluído",
    cancelado: "Pedido cancelado",
    expired: "Pix expirado",
  };
  return labels[String(status || "").toLowerCase()] || "Status atualizado";
}

function buildOrderEmail({ event, customerName, orderCode, total, items = [], status, accountUrl, confirmedBy, confirmedAt }) {
  const name = escapeHtml(customerName || "cliente");
  const code = escapeHtml(orderCode || "—");
  const value = money(total);
  const rows = items.map((item) => {
    const title = escapeHtml(item.name || item.produto_nome || "Produto");
    const quantity = Math.max(1, Number(item.quantity ?? item.quantidade ?? 1));
    const lineTotal = money(item.total ?? item.total_linha ?? 0);
    return { title, quantity, lineTotal };
  });
  const itemHtml = rows.length
    ? rows.map((item) => `<tr><td style="padding:10px 0;border-bottom:1px solid #eee5dc;color:#23140d;font-size:14px;">${item.title}<br><span style="color:#74665c;font-size:12px;">Quantidade: ${item.quantity}</span></td><td align="right" style="padding:10px 0;border-bottom:1px solid #eee5dc;color:#23140d;font-size:14px;white-space:nowrap;">${item.lineTotal}</td></tr>`).join("")
    : "";
  const heading = event === "created" ? "Recebemos seu pedido!"
    : event === "pix_confirmed" ? "Pagamento confirmado!"
    : event === "expired" ? "Seu Pix expirou"
    : status === "cancelado" ? "Pedido cancelado"
    : "Atualização do seu pedido";
  const intro = event === "created"
    ? "Seu pedido foi registrado. O pagamento via Pix está aguardando confirmação."
    : event === "pix_confirmed"
      ? "A equipe confirmou manualmente o recebimento do Pix. Seu pedido já pode seguir para a próxima etapa."
      : event === "expired"
        ? "O prazo do Pix terminou e o código não pode mais ser utilizado. Acesse sua conta para consultar o pedido e falar com a loja se precisar."
        : status === "cancelado"
          ? "Seu pedido foi cancelado. Se você acredita que isso aconteceu por engano, fale com a nossa equipe."
          : `O status do seu pedido foi atualizado para: ${statusLabel(status)}.`;
  const subject = event === "created" ? `Pedido ${orderCode} recebido | Arruda's Chocolates`
    : event === "pix_confirmed" ? `Pix confirmado — pedido ${orderCode} | Arruda's Chocolates`
    : event === "expired" ? `Pix expirado — pedido ${orderCode} | Arruda's Chocolates`
    : `Atualização do pedido ${orderCode} | Arruda's Chocolates`;
  const rawAccountUrl = String(accountUrl || "").trim();
  const finalAccountUrl = rawAccountUrl.startsWith("http://") || rawAccountUrl.startsWith("https://") ? rawAccountUrl : BRAND.site + (rawAccountUrl.startsWith("/") ? rawAccountUrl : "/" + rawAccountUrl);
  const url = escapeHtml(finalAccountUrl);
  const textItems = rows.map((item) => `- ${item.title.replace(/&amp;/g, "&")} x${item.quantity}: ${item.lineTotal}`).join("\n");
  const confirmationLine = event === "pix_confirmed" ? `Confirmação registrada pela equipe em: ${confirmedAt ? new Date(confirmedAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "data registrada no sistema"}.` : "";
  const text = [
    `Olá, ${customerName || "cliente"}!`, "", intro, "", `Pedido: ${orderCode}`,
    ...(textItems ? ["", "Itens:", textItems] : []), "", `Total: ${value}`,
    ...(event === "created" ? ["", "Pagamento: Pix aguardando confirmação manual."] : []),
    ...(event === "pix_confirmed" ? ["", "Pagamento: Pix confirmado pela equipe.", confirmationLine] : []),
    "", `Acompanhe seu pedido: ${finalAccountUrl}`,
    "", "Arruda's Chocolates", "Feito com carinho.",
  ].join("\n");
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:${BRAND.cream};font-family:Arial,Helvetica,sans-serif;color:${BRAND.dark};">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${BRAND.cream}" style="background:${BRAND.cream};padding:24px 10px;"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background:#fff;border:1px solid #eadfd5;border-radius:14px;overflow:hidden;">
<tr><td align="center" bgcolor="${BRAND.dark}" style="padding:26px 20px;background:${BRAND.dark};"><div style="font-family:Georgia,'Times New Roman',serif;font-size:25px;font-weight:bold;color:#fff;">Arruda's Chocolates</div><div style="padding-top:7px;color:#d9c5b2;font-size:10px;letter-spacing:2px;text-transform:uppercase;">Um carinho em cada detalhe</div></td></tr>
<tr><td style="padding:28px 24px 12px;"><p style="margin:0 0 8px;color:${BRAND.sage};font-size:14px;font-weight:bold;">Olá, ${name}!</p><h1 style="margin:0 0 12px;font-family:Georgia,'Times New Roman',serif;font-size:26px;font-weight:normal;line-height:1.25;color:${BRAND.dark};">${escapeHtml(heading)}</h1><p style="margin:0;color:#5c4d44;font-size:14px;line-height:1.7;">${escapeHtml(intro)}</p></td></tr>
<tr><td style="padding:14px 24px 8px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td style="padding:0 0 10px;color:#75665c;font-size:12px;">NÚMERO DO PEDIDO</td><td align="right" style="padding:0 0 10px;color:${BRAND.dark};font-size:13px;font-weight:bold;">${code}</td></tr>${itemHtml}<tr><td style="padding:16px 0;color:${BRAND.dark};font-size:15px;font-weight:bold;">Total do pedido</td><td align="right" style="padding:16px 0;color:${BRAND.dark};font-size:17px;font-weight:bold;white-space:nowrap;">${value}</td></tr></table></td></tr>
${event === "created" ? `<tr><td style="padding:0 24px 18px;"><div style="padding:13px 15px;border-radius:9px;background:#f5ebe2;color:${BRAND.dark};font-size:13px;line-height:1.6;"><strong>Pagamento via Pix:</strong> aguardando confirmação manual da loja. Guarde o comprovante até a atualização do pedido.</div></td></tr>` : ""}
${event === "pix_confirmed" ? `<tr><td style="padding:0 24px 18px;"><div style="padding:13px 15px;border-radius:9px;background:#edf4f1;color:${BRAND.dark};font-size:13px;line-height:1.6;"><strong>Pix confirmado.</strong> A confirmação foi registrada pela equipe da loja.${confirmedAt ? `<br><span style="font-size:12px;">Data: ${escapeHtml(new Date(confirmedAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }))}</span>` : ""}${confirmedBy ? `<br><span style="font-size:12px;">Registro interno: ${escapeHtml(confirmedBy)}</span>` : ""}</div></td></tr>` : ""}
<tr><td align="center" style="padding:8px 24px 28px;"><a href="${url}" style="display:inline-block;padding:13px 22px;border-radius:8px;background:${BRAND.sage};color:#fff;text-decoration:none;font-size:14px;font-weight:bold;">Acompanhar pedido</a></td></tr>
<tr><td align="center" bgcolor="${BRAND.cream}" style="padding:18px 20px;background:${BRAND.cream};border-top:1px solid #eadfd5;"><div style="font-family:Georgia,'Times New Roman',serif;color:${BRAND.dark};font-size:15px;">Arruda's Chocolates</div><div style="padding-top:5px;color:${BRAND.sage};font-size:11px;">Feito com carinho.</div><div style="padding-top:8px;font-size:11px;color:#74665c;"><a href="mailto:contato@arrudaschocolates.com.br" style="color:${BRAND.sage};">contato@arrudaschocolates.com.br</a></div></td></tr>
</table><div style="padding:14px 8px 0;color:#88796e;font-size:10px;text-align:center;">Mensagem automática sobre seu pedido. Não envie dados de pagamento por resposta a este e-mail.</div>
</td></tr></table></body></html>`;
  return { subject, text, html };
}

async function sendOrderEmail({ to, ...data }) {
  const recipient = String(to || "").trim().toLowerCase();
  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) return { skipped: true, reason: "invalid_recipient" };
  if (String(process.env.ORDER_EMAILS_ENABLED || "true").toLowerCase() === "false") return { skipped: true, reason: "disabled" };
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { skipped: true, reason: "missing_api_key" };
  const from = process.env.RESEND_FROM || "Arruda's Chocolates <contato@arrudaschocolates.com.br>";
  const replyTo = process.env.RESEND_REPLY_TO || "contato@arrudaschocolates.com.br";
  const message = buildOrderEmail(data);
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [recipient], reply_to: replyTo, subject: message.subject, text: message.text, html: message.html }),
    signal: AbortSignal.timeout(10000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(String(result.message || result.name || "Resend recusou o envio.").slice(0, 240));
    error.status = response.status;
    throw error;
  }
  return result;
}

function notifySafely(payload) {
  if (!payload?.to) return;
  setImmediate(() => {
    sendOrderEmail(payload).then((result) => {
      if (result?.skipped) console.info("[Email] notification_skipped reason=" + result.reason);
      else console.info("[Email] notification_sent event=" + payload.event + " order=" + String(payload.orderCode || "").slice(0, 40));
    }).catch((error) => {
      console.error("[Email] notification_failed event=" + String(payload.event || "unknown") + " order=" + String(payload.orderCode || "").slice(0, 40) + " status=" + String(error.status || "network") + " message=" + String(error.message || "unknown").slice(0, 180));
    });
  });
}

function notifyOrderCreated(data) {
  notifySafely({ ...data, event: "created", status: "pendente" });
}

function notifyPixConfirmed(data) {
  notifySafely({ ...data, event: "pix_confirmed", status: "confirmado" });
}

function notifyOrderStatus(data) {
  const status = String(data.status || "").toLowerCase();
  notifySafely({ ...data, event: status === "expired" ? "expired" : "status", status });
}

module.exports = { buildOrderEmail, sendOrderEmail, notifyOrderCreated, notifyPixConfirmed, notifyOrderStatus, notifySafely, escapeHtml };
