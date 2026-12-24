/**
 * Arruda's Chocolates — monitor de avisos Pix do Nubank.
 * Configure PIX_WEBHOOK_URL e PIX_WEBHOOK_SECRET nas propriedades do script.
 * O segredo deve ser igual ao PIX_EMAIL_WEBHOOK_SECRET do Render.
 *
 * Importante: marcadores do Gmail pertencem à conversa, não à mensagem.
 * Por isso, o controle de processamento é feito por ID individual da mensagem
 * nas Propriedades do Script; os marcadores servem apenas para visualização.
 */
const CONFIG = {
  SENDER: "todomundo@nubank.com.br",
  INPUT_LABEL: "NubankPixEntrada",
  LABEL: "PixProcessado",
  REVIEW_LABEL: "PixRevisaoManual",
  SEARCH: 'newer_than:90d label:NubankPixEntrada from:(todomundo@nubank.com.br) {subject:pix subject:transferência subject:transferencia}',
  MAX_THREADS: 50,
  HANDLED_PREFIX: "PIX_HANDLED_",
  HANDLED_RETENTION_DAYS: 90,
  PRUNE_INTERVAL_MS: 24 * 60 * 60 * 1000
};

function setupPixMonitor() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty("PIX_WEBHOOK_URL") || !props.getProperty("PIX_WEBHOOK_SECRET")) {
    throw new Error("Configure PIX_WEBHOOK_URL e PIX_WEBHOOK_SECRET nas propriedades do script.");
  }

  [CONFIG.INPUT_LABEL, CONFIG.LABEL, CONFIG.REVIEW_LABEL].forEach(name => {
    if (!GmailApp.getUserLabelByName(name)) GmailApp.createLabel(name);
  });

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

  pruneHandledMessages_(props);

  const processedLabel = GmailApp.getUserLabelByName(CONFIG.LABEL) || GmailApp.createLabel(CONFIG.LABEL);
  const reviewLabel = GmailApp.getUserLabelByName(CONFIG.REVIEW_LABEL) || GmailApp.createLabel(CONFIG.REVIEW_LABEL);
  const threads = GmailApp.search(CONFIG.SEARCH, 0, CONFIG.MAX_THREADS);

  threads.forEach(thread => {
    let foundCandidate = false;
    let allHandled = true;
    let needsReview = false;
    const messages = thread.getMessages();

    messages.forEach(message => {
      if (extractEmail(message.getFrom()) !== CONFIG.SENDER) return;
      foundCandidate = true;

      // Nunca use labels da conversa como trava: uma nova mensagem pode chegar
      // dentro de uma conversa que já recebeu PixProcessado/PixRevisaoManual.
      const previousOutcome = getMessageOutcome_(props, message.getId());
      if (previousOutcome) {
        if (previousOutcome === "review") needsReview = true;
        return;
      }

      const authResults = message.getHeader("Authentication-Results") || "";
      if (!hasTrustedAuthentication(authResults)) {
        console.warn("Pix email sem autenticação SPF/DKIM/DMARC válida. ID " + message.getId());
        markMessageHandled_(props, message.getId(), "review");
        needsReview = true;
        return;
      }

      const parsed = parsePixEmail(message);
      if (!parsed) {
        console.warn("Pix email marcado para revisão: extração ambígua. ID " + message.getId());
        markMessageHandled_(props, message.getId(), "review");
        needsReview = true;
        return;
      }

      const payload = {
        email_message_id: message.getId(),
        sender_email: CONFIG.SENDER,
        authentication_results: authResults,
        amount: parsed.amount,
        payer_name: parsed.payerName,
        received_at: message.getDate().toISOString(),
        subject: message.getSubject()
      };

      let response;
      try {
        response = UrlFetchApp.fetch(url, {
          method: "post",
          contentType: "application/json",
          headers: { "X-Pix-Email-Secret": secret },
          payload: JSON.stringify(payload),
          muteHttpExceptions: true
        });
      } catch (error) {
        allHandled = false;
        console.error("Falha de conexão com webhook para mensagem " + message.getId() + ": " + error);
        return;
      }

      const status = response.getResponseCode();
      if (status >= 200 && status < 300) {
        markMessageHandled_(props, message.getId(), status === 202 ? "review" : "processed");
        if (status === 202) needsReview = true;
      } else if (status >= 400 && status < 500 && status !== 401 && status !== 429) {
        // Erros permanentes de validação/conflito não devem ficar em loop.
        // A mensagem fica registrada para conferência manual.
        markMessageHandled_(props, message.getId(), "review");
        needsReview = true;
        console.error("Webhook Pix retornou HTTP " + status + "; mensagem enviada para revisão: " + message.getId());
      } else {
        // 401 pode indicar segredo incorreto; 429/5xx são transitórios.
        // Não marcar: a mensagem será tentada novamente após corrigir a causa.
        allHandled = false;
        console.error("Webhook Pix retornou HTTP " + status + " para mensagem " + message.getId());
      }
    });

    // Labels são apenas indicadores visuais no nível da conversa. Não impedem
    // que mensagens novas da mesma conversa sejam processadas em execuções futuras.
    if (foundCandidate && allHandled) {
      thread.addLabel(needsReview ? reviewLabel : processedLabel);
    }
  });
}

function getMessageOutcome_(props, messageId) {
  const value = props.getProperty(CONFIG.HANDLED_PREFIX + messageId);
  if (!value) return "";
  try { return JSON.parse(value).outcome || "processed"; }
  catch (_) { return "processed"; }
}

function markMessageHandled_(props, messageId, outcome) {
  props.setProperty(CONFIG.HANDLED_PREFIX + messageId, JSON.stringify({
    outcome: outcome,
    handledAt: Date.now()
  }));
}

function pruneHandledMessages_(props) {
  const now = Date.now();
  const lastPrune = Number(props.getProperty("PIX_LAST_PRUNE_AT") || 0);
  if (now - lastPrune < CONFIG.PRUNE_INTERVAL_MS) return;

  const cutoff = now - CONFIG.HANDLED_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const all = props.getProperties();
  Object.keys(all).forEach(key => {
    if (!key.startsWith(CONFIG.HANDLED_PREFIX)) return;
    try {
      const record = JSON.parse(all[key]);
      if (!record.handledAt || record.handledAt < cutoff) props.deleteProperty(key);
    } catch (_) {
      props.deleteProperty(key);
    }
  });
  props.setProperty("PIX_LAST_PRUNE_AT", String(now));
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
