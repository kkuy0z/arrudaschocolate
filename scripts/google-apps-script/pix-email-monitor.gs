/**
 * Arruda's Chocolates — monitor de avisos Pix do Nubank.
 * Configure PIX_WEBHOOK_URL e PIX_WEBHOOK_SECRET nas propriedades do script.
 * O segredo deve ser igual ao PIX_EMAIL_WEBHOOK_SECRET do Render.
 */
const CONFIG = {
  SENDER: "todomundo@nubank.com.br",
  LABEL: "PixProcessado",
  SEARCH: 'from:(todomundo@nubank.com.br) {subject:pix subject:transferência subject:transferencia} -label:PixProcessado',
  MAX_THREADS: 30
};

function setupPixMonitor() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty("PIX_WEBHOOK_URL") || !props.getProperty("PIX_WEBHOOK_SECRET")) {
    throw new Error("Configure PIX_WEBHOOK_URL e PIX_WEBHOOK_SECRET nas propriedades do script.");
  }
  let label = GmailApp.getUserLabelByName(CONFIG.LABEL);
  if (!label) label = GmailApp.createLabel(CONFIG.LABEL);
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === "scanPixEmails").forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("scanPixEmails").timeBased().everyMinutes(1).create();
}

function scanPixEmails() {
  const props = PropertiesService.getScriptProperties();
  const url = props.getProperty("PIX_WEBHOOK_URL");
  const secret = props.getProperty("PIX_WEBHOOK_SECRET");
  if (!url || !secret) throw new Error("URL ou segredo não configurado.");

  let label = GmailApp.getUserLabelByName(CONFIG.LABEL);
  if (!label) label = GmailApp.createLabel(CONFIG.LABEL);
  const threads = GmailApp.search(CONFIG.SEARCH, 0, CONFIG.MAX_THREADS);

  threads.forEach(thread => {
    thread.getMessages().forEach(message => {
      if (message.getLabels().some(item => item.getName() === CONFIG.LABEL)) return;
      const from = extractEmail(message.getFrom());
      if (from !== CONFIG.SENDER) return;

      const authResults = message.getHeader("Authentication-Results") || "";
      if (!hasTrustedAuthentication(authResults)) {
        console.warn("Pix email ignorado: autenticação SPF/DKIM/DMARC não comprovada. ID " + message.getId());
        return;
      }

      const parsed = parsePixEmail(message);
      if (!parsed) {
        console.warn("Pix email enviado para revisão: não foi possível extrair valor. ID " + message.getId());
        continue;
      }

      const payload = {
        email_message_id: message.getId(),
        sender_email: from,
        authentication_results: authResults,
        amount: parsed.amount,
        payer_name: parsed.payerName,
        received_at: message.getDate().toISOString(),
        subject: message.getSubject()
      };

      const response = UrlFetchApp.fetch(url, {
        method: "post",
        contentType: "application/json",
        headers: { "X-Pix-Email-Secret": secret },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });
      const status = response.getResponseCode();
      if (status >= 200 && status < 300) {
        message.getThread().addLabel(label);
      } else {
        console.error("Webhook Pix retornou HTTP " + status + " para mensagem " + message.getId());
      }
    });
  });
}

function extractEmail(fromHeader) {
  const match = String(fromHeader || "").match(/<([^<>]+)>/);
  return (match ? match[1] : fromHeader).trim().toLowerCase();
}

function hasTrustedAuthentication(header) {
  const value = String(header || "").toLowerCase();
  return /dkim=pass[^;]*\bheader\.d=nubank\.com\.br\b/.test(value) &&
    /spf=pass[^;]*\bsmtp\.mailfrom=[^;\s]*@nubank\.com\.br\b/.test(value) &&
    /dmarc=pass[^;]*\bheader\.from=nubank\.com\.br\b/.test(value);
}

function parsePixEmail(message) {
  const text = htmlToText(message.getBody()) + "\n" + message.getPlainBody();
  const amountMatches = text.match(/R\$\s*\d{1,3}(?:\.\d{3})*(?:,\d{2})|R\$\s*\d+(?:,\d{2})?/gi) || [];
  const normalized = amountMatches.map(value => value.replace(/R\$\s*/i, "").trim());
  const unique = Array.from(new Set(normalized));
  if (unique.length !== 1) return null;
  const amount = unique[0].replace(/\./g, "").replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) return null;

  const payerPatterns = [
    /(?:de|por)\s+([A-ZÀ-Ú][A-ZÀ-Ú\s.'-]{3,90})\s+(?:via|atrav[eé]s|no dia|em\s+\d)/i,
    /(?:pagador|quem enviou|transfer[eê]ncia de)\s*:?\s*([A-ZÀ-Ú][A-ZÀ-Ú\s.'-]{3,90})/i
  ];
  let payerName = "";
  for (const pattern of payerPatterns) {
    const match = text.match(pattern);
    if (match) { payerName = match[1].trim(); break; }
  }
  return { amount: Number(amount).toFixed(2), payerName: payerName.slice(0, 180) };
}

function htmlToText(html) {
  return String(html || "").replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ").trim();
}

/**
 * Execute uma vez manualmente para criar o gatilho.
 * Configure em Apps Script > Configurações do projeto > Propriedades do script:
 * PIX_WEBHOOK_URL=https://arrudas-chocolates.onrender.com/api/webhooks/pix-email
 * PIX_WEBHOOK_SECRET=<mesmo segredo forte definido no Render>
 */
