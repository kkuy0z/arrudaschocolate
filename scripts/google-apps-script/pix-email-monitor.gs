/**
 * Arruda's Chocolates — monitor de avisos Pix do Nubank.
 *
 * Propriedades do script:
 *   PIX_WEBHOOK_URL
 *   PIX_WEBHOOK_SECRET
 *
 * O segredo PIX_WEBHOOK_SECRET deve ser igual a PIX_EMAIL_WEBHOOK_SECRET
 * configurado no serviço Render.
 *
 * O processamento é individual por ID da mensagem. Labels do Gmail são
 * somente visuais, pois o Gmail aplica labels à conversa inteira.
 */
const CONFIG = {
  SENDER: "todomundo@nubank.com.br",
  LABEL: "PixProcessado",
  REVIEW_LABEL: "PixRevisaoManual",
  // Busca somente pelo remetente. Não depende de label nem de palavras
  // no assunto, evitando perder avisos por diferenças no título do e-mail.
  SEARCH: "newer_than:90d from:(todomundo@nubank.com.br)",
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

  [CONFIG.LABEL, CONFIG.REVIEW_LABEL].forEach(name => {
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

  if (!url || !secret) {
    throw new Error("PIX_WEBHOOK_URL ou PIX_WEBHOOK_SECRET não configurado.");
  }

  pruneHandledMessages_(props);

  const processedLabel =
    GmailApp.getUserLabelByName(CONFIG.LABEL) || GmailApp.createLabel(CONFIG.LABEL);
  const reviewLabel =
    GmailApp.getUserLabelByName(CONFIG.REVIEW_LABEL) || GmailApp.createLabel(CONFIG.REVIEW_LABEL);

  const threads = GmailApp.search(CONFIG.SEARCH, 0, CONFIG.MAX_THREADS);

  threads.forEach(thread => {
    let foundCandidate = false;
    let allHandled = true;
    let needsReview = false;

    thread.getMessages().forEach(message => {
      if (extractEmail(message.getFrom()) !== CONFIG.SENDER) return;
      if (!isPixNotification_(message)) return;

      foundCandidate = true;

      // A chave é o ID da mensagem, nunca o ID da conversa.
      const previousOutcome = getMessageOutcome_(props, message.getId());
      if (previousOutcome) {
        if (previousOutcome === "review") needsReview = true;
        return;
      }

      const authResults = message.getHeader("Authentication-Results") || "";
      if (!hasTrustedAuthentication(authResults)) {
        console.warn("Autenticação SPF/DKIM/DMARC não validada. ID " + message.getId());
        markMessageHandled_(props, message.getId(), "review");
        needsReview = true;
        return;
      }

      const parsed = parsePixEmail(message);
      if (!parsed) {
        console.warn("E-mail Pix com extração ambígua; revisão manual. ID " + message.getId());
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
        // 202 significa recebido para revisão; demais 2xx significam aceito.
        const outcome = status === 202 ? "review" : "processed";
        markMessageHandled_(props, message.getId(), outcome);
        if (outcome === "review") needsReview = true;
        return;
      }

      if (status >= 400 && status < 500 && status !== 401 && status !== 429) {
        // Erros permanentes de conteúdo/validação seguem para revisão manual.
        markMessageHandled_(props, message.getId(), "review");
        needsReview = true;
        console.error("Webhook HTTP " + status + "; mensagem enviada para revisão: " + message.getId());
        return;
      }

      // 401, 429, 5xx e falhas temporárias não são marcados como concluídos.
      // Assim, haverá nova tentativa na próxima execução.
      allHandled = false;
      console.error("Webhook Pix retornou HTTP " + status + " para mensagem " + message.getId());
    });

    // O label é apenas visual e nunca é consultado para bloquear processamento.
    if (foundCandidate && allHandled) {
      thread.addLabel(needsReview ? reviewLabel : processedLabel);
    }
  });
}

function isPixNotification_(message) {
  const subject = String(message.getSubject() || "");
  const body = htmlToText(message.getPlainBody() || message.getBody());
  const searchable = normalizeText_(subject + " " + body);

  return /\bpix\b|transferencia/.test(searchable);
}

function normalizeText_(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function getMessageOutcome_(props, messageId) {
  const value = props.getProperty(CONFIG.HANDLED_PREFIX + messageId);
  if (!value) return "";

  try {
    return JSON.parse(value).outcome || "processed";
  } catch (_) {
    return "processed";
  }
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
      if (!record.handledAt || record.handledAt < cutoff) {
        props.deleteProperty(key);
      }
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
  const values = Array.from(new Set(
    matches.map(value => value.replace(/R\$\s*/i, "").trim())
  ));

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

  return {
    amount: Number(amount).toFixed(2),
    payerName: payerName.slice(0, 180)
  };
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

/**
 * Diagnóstico seguro: informa quantas conversas e mensagens do remetente
 * foram encontradas. Não registra corpo do e-mail nem segredos.
 */
function testarLeituraPix() {
  const threads = GmailApp.search(CONFIG.SEARCH, 0, 10);
  let messagesFound = 0;

  Logger.log("Consulta: " + CONFIG.SEARCH);
  Logger.log("Conversas encontradas: " + threads.length);

  threads.forEach((thread, index) => {
    Logger.log("Conversa " + (index + 1));

    thread.getMessages().forEach(message => {
      if (extractEmail(message.getFrom()) !== CONFIG.SENDER) return;
      messagesFound += 1;

      Logger.log(JSON.stringify({
        id: message.getId(),
        remetente: message.getFrom(),
        assunto: message.getSubject(),
        data: message.getDate(),
        pixDetectado: isPixNotification_(message)
      }));
    });
  });

  Logger.log("Mensagens do remetente encontradas: " + messagesFound);
}

/**
 * Diagnóstico de autenticação sem registrar conteúdo integral da mensagem.
 */
function diagnosticarAutenticacaoPix() {
  const threads = GmailApp.search(CONFIG.SEARCH, 0, 10);

  Logger.log("Conversas encontradas: " + threads.length);

  threads.forEach(thread => {
    thread.getMessages().forEach(message => {
      if (extractEmail(message.getFrom()) !== CONFIG.SENDER) return;
      if (!isPixNotification_(message)) return;

      const authResults = message.getHeader("Authentication-Results") || "";
      Logger.log("ID: " + message.getId());
      Logger.log("ASSUNTO: " + message.getSubject());
      Logger.log("AUTHENTICATION-RESULTS: " + (authResults || "NÃO ENCONTRADO"));
      Logger.log("AUTENTICAÇÃO ACEITA PELA REGRA ATUAL: " + hasTrustedAuthentication(authResults));
      Logger.log("DKIM-SIGNATURE: " + (message.getHeader("DKIM-Signature") ? "PRESENTE" : "AUSENTE"));
    });
  });
}
