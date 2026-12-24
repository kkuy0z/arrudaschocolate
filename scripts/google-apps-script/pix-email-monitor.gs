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

  Logger.log("[PIX] Início da varredura.");
  pruneHandledMessages_(props);

  const processedLabel =
    GmailApp.getUserLabelByName(CONFIG.LABEL) || GmailApp.createLabel(CONFIG.LABEL);
  const reviewLabel =
    GmailApp.getUserLabelByName(CONFIG.REVIEW_LABEL) || GmailApp.createLabel(CONFIG.REVIEW_LABEL);

  const threads = GmailApp.search(CONFIG.SEARCH, 0, CONFIG.MAX_THREADS);
  let stats = { threads: threads.length, messages: 0, senderMatches: 0, pixCandidates: 0, alreadyHandled: 0, authRejected: 0, parseRejected: 0, webhookAttempts: 0, http2xx: 0, http202: 0, httpErrors: 0, connectionErrors: 0 };
  Logger.log("[PIX] Conversas encontradas: " + threads.length);

  threads.forEach(thread => {
    let foundCandidate = false;
    let allHandled = true;
    let needsReview = false;

    thread.getMessages().forEach(message => {
      stats.messages += 1;
      if (extractEmail(message.getFrom()) !== CONFIG.SENDER) return;
      stats.senderMatches += 1;
      if (!isPixNotification_(message)) return;

      stats.pixCandidates += 1;
      foundCandidate = true;

      const previousOutcome = getMessageOutcome_(props, message.getId());
      if (previousOutcome) {
        stats.alreadyHandled += 1;
        if (previousOutcome === "review") needsReview = true;
        return;
      }

      const authResults = message.getHeader("Authentication-Results") || "";
      if (!hasTrustedAuthentication(authResults)) {
        stats.authRejected += 1;
        console.warn("Autenticação SPF/DKIM/DMARC não validada. ID " + message.getId());
        markMessageHandled_(props, message.getId(), "review");
        needsReview = true;
        return;
      }

      const parsed = parsePixEmail(message);
      if (!parsed) {
        stats.parseRejected += 1;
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
        stats.webhookAttempts += 1;
        Logger.log("[PIX] Enviando notificação ao servidor.");
        response = UrlFetchApp.fetch(url, {
          method: "post",
          contentType: "application/json",
          headers: { "X-Pix-Email-Secret": secret },
          payload: JSON.stringify(payload),
          muteHttpExceptions: true
        });
      } catch (error) {
        stats.connectionErrors += 1;
        allHandled = false;
        console.error("[PIX] Falha de conexão com webhook: " + String(error).slice(0, 240));
        return;
      }

      const status = response.getResponseCode();
      Logger.log("[PIX] Resposta HTTP do servidor: " + status);

      if (status >= 200 && status < 300) {
        stats.http2xx += 1;
        if (status === 202) stats.http202 += 1;
        const outcome = status === 202 ? "review" : "processed";
        markMessageHandled_(props, message.getId(), outcome);
        if (outcome === "review") needsReview = true;
        return;
      }

      if (status >= 400 && status < 500 && status !== 401 && status !== 429) {
        stats.httpErrors += 1;
        markMessageHandled_(props, message.getId(), "review");
        needsReview = true;
        console.error("Webhook HTTP " + status + "; mensagem enviada para revisão: " + message.getId());
        return;
      }

      stats.httpErrors += 1;
      allHandled = false;
      console.error("[PIX] Webhook retornou HTTP " + status + ".");
    });

    if (foundCandidate && allHandled) {
      thread.addLabel(needsReview ? reviewLabel : processedLabel);
    }
  });

  Logger.log("[PIX] Resultado da varredura: " + JSON.stringify(stats));
  Logger.log("[PIX] Fim da varredura.");
}

function isPixNotification_(message) {
  // Só aceita o aviso de crédito recebido; transferências enviadas,
  // portabilidade e outros avisos do Nubank ficam fora do fluxo.
  const subject = normalizeText_(String(message.getSubject() || "").trim());
  return subject === "voce recebeu uma transferencia pelo pix";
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

/**
 * Aceita alinhamento DMARC relaxado para nubank.com.br:
 * - DKIM precisa ter ao menos uma assinatura pass com header.i em nubank.com.br.
 * - SPF precisa passar com envelope-from em nubank.com.br ou subdomínio.
 * - DMARC precisa passar com header.from exatamente nubank.com.br.
 *
 * Não confia no segundo DKIM (sendgrid.info) isoladamente.
 */
function hasTrustedAuthentication(header) {
  const value = String(header || "").toLowerCase();

  if (!/^\s*mx\.google\.com\s*;/.test(value)) return false;

  const dkimTrusted =
    /dkim=pass\b[^;]*\bheader\.i=@nubank\.com\.br(?:\s|;|$)/.test(value);

  const spfTrusted =
    /spf=pass\b[^;]*\bsmtp\.mailfrom=(?:"?[^"\s;]+@(?:[a-z0-9-]+\.)*nubank\.com\.br"?)(?:\s|;|$)/.test(value);

  const dmarcTrusted =
    /dmarc=pass\b[^;]*\bheader\.from=nubank\.com\.br(?:\s|;|$)/.test(value);

  return dkimTrusted && spfTrusted && dmarcTrusted;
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

  const normalizedBody = htmlToText(text);

  // No modelo de aviso recebido observado: o nome vem imediatamente antes
  // de "e o valor já está disponível na sua conta Nu Empresas".
  const receivedNotice = normalizedBody.match(
    /([A-ZÀ-Ú][A-ZÀ-Ú\s.'-]{2,90}?)\s+e\s+o\s+valor\s+j[aá]\s+est[aá]\s+dispon[ií]vel\s+na\s+sua\s+conta\s+Nu\s+Empresas/i
  );

  const payerPatterns = [
    /(?:pagador|quem enviou|transfer[eê]ncia de)\s*:?\s*([A-ZÀ-Ú][A-ZÀ-Ú\s.'-]{3,90}?)(?=\s+(?:e o valor|valor recebido|no dia|em\s+\d)|[.,;]|$)/i,
    /(?:de|por)\s+([A-ZÀ-Ú][A-ZÀ-Ú\s.'-]{3,90}?)\s+(?:via|atrav[eé]s|no dia|em\s+\d)/i
  ];

  let payerName = receivedNotice ? receivedNotice[1].trim() : "";
  if (!payerName) {
    for (const pattern of payerPatterns) {
      const found = normalizedBody.match(pattern);
      if (found) {
        payerName = found[1].trim();
        break;
      }
    }
  }

  payerName = payerName
    .replace(/^voc[eê]\s+recebeu\s+uma\s+transfer[eê]ncia\s+(?:pelo\s+pix\s+)?de\s+/i, "")
    .replace(/\s+(?:e o valor|valor recebido|j[aá] est[aá] dispon[ií]vel).*$/i, "")
    .replace(/[.,;]+$/, "")
    .trim();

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
