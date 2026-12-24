/**
 * Arruda's Chocolates — monitor de avisos Pix do Nubank.
 * Configure PIX_WEBHOOK_URL e PIX_WEBHOOK_SECRET nas propriedades do script.
 * O segredo deve ser igual ao PIX_EMAIL_WEBHOOK_SECRET do Render.
 */
const CONFIG = {
  SENDER: "todomundo@nubank.com.br",
  LABEL: "PixProcessado",
  REVIEW_LABEL: "PixRevisaoManual",
  SEARCH: 'from:(todomundo@nubank.com.br) {subject:pix subject:transferência subject:transferencia} -label:PixProcessado -label:PixRevisaoManual',
  MAX_THREADS: 30
};

function setupPixMonitor() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty("PIX_WEBHOOK_URL") || !props.getProperty("PIX_WEBHOOK_SECRET")) {
    throw new Error("Configure PIX_WEBHOOK_URL e PIX_WEBHOOK_SECRET nas propriedades do script.");
  }
  let processedLabel = GmailApp.getUserLabelByName(CONFIG.LABEL);
  if (!processedLabel) processedLabel = GmailApp.createLabel(CONFIG.LABEL);
  let reviewLabel = GmailApp.getUserLabelByName(CONFIG.REVIEW_LABEL);
  if (!reviewLabel) reviewLabel = GmailApp.createLabel(CONFIG.REVIEW_LABEL);

  ScriptApp.getProjectTriggers()
    .filter(trigger => trigger.getHandlerFunction() === "scanPixEmails")
    .forEach(trigger => ScriptApp.deleteTrigger(trigger));
  ScriptApp.newTrigger("scanPixEmails").timeBased().everyMinutes(1).create();
}

function scanPixEmails() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    scanPixEmailsLocked_();
  } finally {
    lock.releaseLock();
  }
}

function scanPixEmailsLocked_() {
  const props = PropertiesService.getScriptProperties();
  const url = props.getProperty("PIX_WEBHOOK_URL");
  const secret = props.getProperty("PIX_WEBHOOK_SECRET");
  if (!url || !secret) throw new Error("URL ou segredo não configurado.");

  let processedLabel = GmailApp.getUserLabelByName(CONFIG.LABEL);
  if (!processedLabel) processedLabel = GmailApp.createLabel(CONFIG.LABEL);
  let reviewLabel = GmailApp.getUserLabelByName(CONFIG.REVIEW_LABEL);
  if (!reviewLabel) reviewLabel = GmailApp.createLabel(CONFIG.REVIEW_LABEL);

  const threads = GmailApp.search(CONFIG.SEARCH, 0, CONFIG.MAX_THREADS);
  threads.forEach(thread => {
    const labels = thread.getLabels().map(label => label.getName());
    if (labels.includes(CONFIG.LABEL) || labels.includes(CONFIG.REVIEW_LABEL)) return;

    const messages = thread.getMessages();
    let foundCandidate = false;
    let allHandled = true;
    let needsReview = false;

    for (let index = 0; index < messages.length; index += 1) {
      const message = messages[index];
      const sender = extractEmail(message.getFrom());
      if (sender !== CONFIG.SENDER) continue;
      foundCandidate = true;

      const authResults = message.getHeader("Authentication-Results") || "";
      if (!hasTrustedAuthentication(authResults)) {
        console.warn("Pix email sem autenticação SPF/DKIM/DMARC válida. ID " + message.getId());
        needsReview = true;
        continue;
      }

      const parsed = parsePixEmail(message);
      if (!parsed) {
        console.warn("Pix email marcado para revisão: extração ambígua. ID " + message.getId());
        needsReview = true;
        continue;
      }

      const payload = {
        email_message_id: message.getId(),
        sender_email: sender,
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
      if (status < 200 || status >= 300) {
        allHandled = false;
        console.error("Webhook Pix retornou HTTP " + status + " para mensagem " + message.getId());
      }
    }

    // Labels do Gmail são aplicados à conversa inteira. Só rotulamos depois de
    // tratar todas as mensagens Nubank encontradas nessa conversa.
    if (foundCandidate && allHandled) {
      thread.addLabel(needsReview ? reviewLabel : processedLabel);
    }
  });
}

function extractEmail(fromHeader) {
  const match = String(fromHeader || "").match(/<([^<>]+)>/);
  return (match ? match[1] : fromHeader).trim().toLowerCase();
}

function hasTrustedAuthentication(header) {
  const value = String(header || "").trim().toLowerCase();
  return value.startsWith("mx.google.com;") &&
    /dkim=pass[^;]*\bheader\.d=nubank\.com\.br\b/.test(value) &&
    /spf=pass[^;]*\bsmtp\.mailfrom=[^;\s]*@nubank\.com\.br\b/.test(value) &&
    /dmarc=pass[^;]*\bheader\.from=nubank\.com\.br\b/.test(value);
}

function parsePixEmail(message) {
  const text = htmlToText(message.getBody()) + " " + message.getPlainBody();
  const matches = text.match(/R\$\s*\d{1,3}(?:\.\d{3})*(?:,\d{2})|R\$\s*\d+(?:,\d{2})?/gi) || [];
  const values = Array.from(new Set(matches.map(value => value.replace(/R\$\s*/i, "").trim())));
  if (values.length !== 1) return null;

  const amount = values[0].replace(/\./g, "").replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) return null;

  const payerPatterns = [
    /(?:de|por)\s+([A-ZÀ-Ú][A-ZÀ-Ú\s.'-]{3,90})\s+(?:via|atrav[eé]s|no dia|em\s+\d)/i,
    /(?:pagador|quem enviou|transfer[eê]ncia de)\s*:?\s*([A-ZÀ-Ú][A-ZÀ-Ú\s.'-]{3,90})/i
  ];
  let payerName = "";
  for (const pattern of payerPatterns) {
    const found = text.match(pattern);
    if (found) {
      payerName = found[1].trim();
      break;
    }
  }
  return { amount: Number(amount).toFixed(2), payerName: payerName.slice(0, 180) };
}

function htmlToText(html) {
  return String(html || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}
