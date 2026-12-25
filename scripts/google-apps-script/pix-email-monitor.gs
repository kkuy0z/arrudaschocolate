/**
 * Arruda's Chocolates — monitor de avisos Pix do Nubank.
 *
 * Propriedades do script:
 *   PIX_WEBHOOK_URL
 *   PIX_WEBHOOK_SECRET
 *
 * O segredo PIX_WEBHOOK_SECRET deve ser igual a PIX_EMAIL_WEBHOOK_SECRET
 * configurado no serviço de backend. Nunca registrar ou expor esse valor.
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
  PRUNE_INTERVAL_MS: 24 * 60 * 60 * 1000,
  PARSER_VERSION: "2",
  PROPERTIES_WARN_BYTES: 400 * 1024,
  PROPERTIES_CRITICAL_BYTES: 475 * 1024,
  PROPERTIES_MAX_VALUE_BYTES: 9 * 1024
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

/**
 * Reprocessa uma mensagem que esteja em "review", exclusivamente por ação
 * manual. O ID precisa ser o GmailMessage.getId(), não o RFC Message-ID.
 *
 * Não apaga nem altera recibos no backend. A chave local é liberada apenas
 * para permitir uma nova tentativa; o webhook e o banco continuam sendo a
 * autoridade de idempotência por email_message_id.
 */
/**
 * Atalho para execução pelo editor do Apps Script: configure a propriedade
 * PIX_REPROCESS_MESSAGE_ID com o GmailMessage.getId() e execute esta função.
 * A propriedade de solicitação é removida somente após o reprocessamento.
 */
function reprocessPixReviewManual() {
  const props = PropertiesService.getScriptProperties();
  const messageId = String(props.getProperty("PIX_REPROCESS_MESSAGE_ID") || "").trim();
  if (!messageId) {
    throw new Error("Defina temporariamente PIX_REPROCESS_MESSAGE_ID nas propriedades do script.");
  }
  reprocessPixReview(messageId);
  props.deleteProperty("PIX_REPROCESS_MESSAGE_ID");
}

function reprocessPixReview(messageId) {
  const id = String(messageId || "").trim();
  if (!/^[a-zA-Z0-9_-]{8,200}$/.test(id)) {
    throw new Error("Informe um ID de mensagem do Gmail válido.");
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) {
    throw new Error("O monitor Pix já está em execução. Tente novamente em instantes.");
  }

  try {
    const props = PropertiesService.getScriptProperties();
    const record = getMessageOutcome_(props, id);
    if (!record || record.outcome !== "review") {
      throw new Error("A mensagem não possui estado review. Nenhum registro foi alterado.");
    }

    const message = GmailApp.getMessageById(id);
    if (extractEmail(message.getFrom()) !== CONFIG.SENDER || !isPixNotification_(message)) {
      throw new Error("A mensagem não corresponde a uma notificação Pix elegível.");
    }

    props.deleteProperty(CONFIG.HANDLED_PREFIX + id);
    Logger.log("[PIX] Reprocessamento manual autorizado para uma mensagem em revisão.");
    scanPixEmailsLocked_({ messageId: id });
  } finally {
    lock.releaseLock();
  }
}

function scanPixEmailsLocked_(options) {
  const props = PropertiesService.getScriptProperties();
  const url = props.getProperty("PIX_WEBHOOK_URL");
  const secret = props.getProperty("PIX_WEBHOOK_SECRET");

  if (!url || !secret) {
    throw new Error("PIX_WEBHOOK_URL ou PIX_WEBHOOK_SECRET não configurado.");
  }

  Logger.log("[PIX] Início da varredura.");
  pruneHandledMessages_(props);
  logPropertiesUsage_(props);

  const processedLabel =
    GmailApp.getUserLabelByName(CONFIG.LABEL) || GmailApp.createLabel(CONFIG.LABEL);
  const reviewLabel =
    GmailApp.getUserLabelByName(CONFIG.REVIEW_LABEL) || GmailApp.createLabel(CONFIG.REVIEW_LABEL);

  const targetMessageId = options && options.messageId ? String(options.messageId) : "";
  const threads = targetMessageId
    ? [GmailApp.getMessageById(targetMessageId).getThread()]
    : GmailApp.search(CONFIG.SEARCH, 0, CONFIG.MAX_THREADS);

  const stats = {
    threads: threads.length,
    messages: 0,
    senderMatches: 0,
    pixCandidates: 0,
    alreadyHandled: 0,
    parserVersionRetries: 0,
    authRejected: 0,
    parseRejected: 0,
    webhookAttempts: 0,
    http2xx: 0,
    http202: 0,
    httpErrors: 0,
    connectionErrors: 0
  };
  Logger.log("[PIX] Conversas encontradas: " + threads.length);

  threads.forEach(thread => {
    let foundCandidate = false;
    let allHandled = true;
    let needsReview = false;

    thread.getMessages().forEach(message => {
      if (targetMessageId && message.getId() !== targetMessageId) return;

      stats.messages += 1;
      if (extractEmail(message.getFrom()) !== CONFIG.SENDER) return;
      stats.senderMatches += 1;
      if (!isPixNotification_(message)) return;

      stats.pixCandidates += 1;
      foundCandidate = true;

      const messageId = message.getId();
      const previous = getMessageOutcome_(props, messageId);
      if (previous && previous.outcome === "processed") {
        stats.alreadyHandled += 1;
        return;
      }

      if (previous && previous.outcome === "review") {
        const parserCanRetry =
          previous.reason === "parse" &&
          previous.parserVersion &&
          previous.parserVersion !== CONFIG.PARSER_VERSION;

        if (!parserCanRetry) {
          stats.alreadyHandled += 1;
          needsReview = true;
          return;
        }

        props.deleteProperty(CONFIG.HANDLED_PREFIX + messageId);
        stats.parserVersionRetries += 1;
        Logger.log("[PIX] Reprocessamento por nova versão do parser.");
      }

      const authResults = message.getHeader("Authentication-Results") || "";
      if (!hasTrustedAuthentication(authResults)) {
        stats.authRejected += 1;
        console.warn("[PIX] Autenticação SPF/DKIM/DMARC não validada; revisão manual. ID " + messageId);
        markMessageHandled_(props, messageId, "review", "auth");
        needsReview = true;
        return;
      }

      let parsed;
      try {
        parsed = parsePixEmail(message);
      } catch (error) {
        parsed = null;
        console.warn("[PIX] Exceção controlada no parser: " + safeErrorSummary_(error));
      }

      if (!parsed) {
        stats.parseRejected += 1;
        console.warn("[PIX] Valor ausente/ambíguo ou pagador não extraído; revisão manual. ID " + messageId);
        markMessageHandled_(props, messageId, "review", "parse");
        needsReview = true;
        return;
      }

      const payload = {
        email_message_id: messageId,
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
        console.error("[PIX] Falha transitória de conexão com webhook: " + safeErrorSummary_(error));
        return;
      }

      const status = response.getResponseCode();
      const responseSummary = summarizeWebhookResponse_(response);
      Logger.log("[PIX] Resposta HTTP do servidor: " + status);

      if (status >= 200 && status < 300) {
        stats.http2xx += 1;
        if (status === 202) stats.http202 += 1;
        const outcome = status === 202 ? "review" : "processed";
        markMessageHandled_(props, messageId, outcome, status === 202 ? "webhook_review" : "");
        if (outcome === "review") needsReview = true;
        return;
      }

      if (status >= 400 && status < 500 && ![401, 408, 425, 429].includes(status)) {
        stats.httpErrors += 1;
        markMessageHandled_(props, messageId, "review", "webhook_http_" + status);
        needsReview = true;
        console.error("[PIX] Webhook HTTP " + status + "; revisão manual. Resumo: " + responseSummary);
        return;
      }

      stats.httpErrors += 1;
      allHandled = false;
      console.error("[PIX] Webhook HTTP " + status + "; nova tentativa será feita. Resumo: " + responseSummary);
    });

    if (targetMessageId && foundCandidate && allHandled) {
      // Labels são por conversa. Ao reprocessar uma mensagem isolada, não
      // remova "review" se outra mensagem da mesma conversa ainda exigir ação.
      const eligibleMessages = thread.getMessages().filter(candidate =>
        extractEmail(candidate.getFrom()) === CONFIG.SENDER && isPixNotification_(candidate)
      );
      const threadHasReview = eligibleMessages.some(candidate => {
        const record = getMessageOutcome_(props, candidate.getId());
        return record && record.outcome === "review";
      });
      const threadAllProcessed = eligibleMessages.length > 0 && eligibleMessages.every(candidate => {
        const record = getMessageOutcome_(props, candidate.getId());
        return record && record.outcome === "processed";
      });
      if (threadHasReview) {
        thread.addLabel(reviewLabel);
      } else if (threadAllProcessed) {
        thread.addLabel(processedLabel);
        thread.removeLabel(reviewLabel);
      }
    } else if (foundCandidate && allHandled) {
      if (needsReview) {
        thread.addLabel(reviewLabel);
      } else {
        thread.addLabel(processedLabel);
        thread.removeLabel(reviewLabel);
      }
    }
  });

  logPropertiesUsage_(props);
  Logger.log("[PIX] Resultado da varredura: " + JSON.stringify(stats));
  Logger.log("[PIX] Fim da varredura.");
}

function isPixNotification_(message) {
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
  if (!value) return null;

  try {
    const parsed = JSON.parse(value);
    return {
      outcome: parsed.outcome || "processed",
      reason: parsed.reason || "",
      parserVersion: parsed.parserVersion || "",
      handledAt: Number(parsed.handledAt || 0)
    };
  } catch (_) {
    // Registros legados/corrompidos continuam bloqueados como processed:
    // falhar fechado evita reenvio acidental de um Pix já aceito.
    return { outcome: "processed", reason: "legacy_invalid", parserVersion: "", handledAt: 0 };
  }
}

function markMessageHandled_(props, messageId, outcome, reason) {
  props.setProperty(CONFIG.HANDLED_PREFIX + messageId, JSON.stringify({
    outcome: outcome,
    reason: reason || "",
    parserVersion: CONFIG.PARSER_VERSION,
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
      // Não apagar um registro inválido automaticamente: ele pode representar
      // uma mensagem previamente aceita. A função manual não o reprocessa.
      console.warn("[PIX] Registro local inválido mantido para revisão de armazenamento.");
    }
  });

  props.setProperty("PIX_LAST_PRUNE_AT", String(now));
}

/**
 * Estima o uso real em UTF-8 do Property Store. Limites publicados pelo Google:
 * 500 KB por armazenamento e 9 KB por valor. O alerta é preventivo; não apaga
 * registros recentes nem chaves de configuração automaticamente.
 */
function logPropertiesUsage_(props) {
  const all = props.getProperties();
  let totalBytes = 0;
  let largestValueBytes = 0;
  let oversizedValues = 0;

  Object.keys(all).forEach(key => {
    const keyBytes = Utilities.newBlob(key).getBytes().length;
    const valueBytes = Utilities.newBlob(String(all[key])).getBytes().length;
    totalBytes += keyBytes + valueBytes;
    largestValueBytes = Math.max(largestValueBytes, valueBytes);
    if (valueBytes > CONFIG.PROPERTIES_MAX_VALUE_BYTES) oversizedValues += 1;
  });

  const percent = Math.round((totalBytes / (500 * 1024)) * 100);
  const report = "uso estimado " + totalBytes + "/512000 bytes (" + percent +
    "%), propriedades " + Object.keys(all).length +
    ", maior valor " + largestValueBytes + " bytes, valores acima de 9 KB " + oversizedValues;

  if (totalBytes >= CONFIG.PROPERTIES_CRITICAL_BYTES || oversizedValues > 0) {
    console.error("[PIX] CRÍTICO: limite de PropertiesService próximo/ultrapassado: " + report);
  } else if (totalBytes >= CONFIG.PROPERTIES_WARN_BYTES) {
    console.warn("[PIX] ALERTA: PropertiesService acima de 80%: " + report);
  } else {
    Logger.log("[PIX] PropertiesService: " + report);
  }
}

function extractEmail(fromHeader) {
  const match = String(fromHeader || "").match(/<([^<>]+)>/);
  return (match ? match[1] : fromHeader).trim().toLowerCase();
}

function domainFromIdentity_(identity) {
  let value = String(identity || "").trim().replace(/^["'<]+|[">',;]+$/g, "");
  if (value.includes("@")) value = value.slice(value.lastIndexOf("@") + 1);
  return value.toLowerCase().replace(/\.$/, "");
}

function isNubankAlignedDomain_(domain) {
  const value = domainFromIdentity_(domain);
  return value === "nubank.com.br" || value.endsWith(".nubank.com.br");
}

/**
 * Gmail normalmente entrega:
 *   mx.google.com;
 *     dkim=pass header.d=nubank.com.br header.i=@nubank.com.br;
 *     spf=pass ... smtp.mailfrom=usuario@nubank.com.br;
 *     dmarc=pass ... header.from=nubank.com.br
 *
 * O parser aceita header.d OU header.i no resultado DKIM e identidades SPF
 * como endereço ou domínio. Continua exigindo os três resultados "pass",
 * authserv-id do Google e alinhamento com nubank.com.br.
 */
function hasTrustedAuthentication(header) {
  const value = String(header || "")
    .replace(/\r?\n[ \t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

  const authserv = value.match(/^mx\.google\.com\s*;([\s\S]*)$/);
  if (!authserv) return false;

  const segments = authserv[1].split(";").map(part => part.trim()).filter(Boolean);

  const dkimTrusted = segments.some(segment => {
    if (!/^dkim=pass\b/.test(segment)) return false;
    const headerD = segment.match(/\bheader\.d\s*=\s*("[^"]+"|'[^']+'|[^\s;]+)/);
    const headerI = segment.match(/\bheader\.i\s*=\s*("[^"]+"|'[^']+'|[^\s;]+)/);
    // DMARC alinha pelo d= da assinatura. Só usa i= como fallback quando
    // o Gmail não fornece header.d no resultado (compatibilidade legada).
    const signingIdentity = headerD ? headerD[1] : (headerI && headerI[1]);
    return Boolean(signingIdentity && isNubankAlignedDomain_(signingIdentity));
  });

  const spfTrusted = segments.some(segment => {
    if (!/^spf=pass\b/.test(segment)) return false;
    const match = segment.match(/\bsmtp\.mailfrom\s*=\s*("[^"]+"|'[^']+'|[^\s;]+)/);
    return Boolean(match && isNubankAlignedDomain_(match[1]));
  });

  const dmarcTrusted = segments.some(segment => {
    if (!/^dmarc=pass\b/.test(segment)) return false;
    const match = segment.match(/\bheader\.from\s*=\s*("[^"]+"|'[^']+'|[^\s;]+)/);
    return Boolean(match && domainFromIdentity_(match[1]) === "nubank.com.br");
  });

  return dkimTrusted && spfTrusted && dmarcTrusted;
}

function parsePixEmail(message) {
  const htmlText = stripNubankFooter_(htmlToText(message.getBody()));
  const plainText = stripNubankFooter_(htmlToText(message.getPlainBody()));
  const normalizedBody = [htmlText, plainText].filter(Boolean).join("\n");
  if (!normalizedBody) return null;

  const matches = normalizedBody.match(/R\$\s*((?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{2})?)(?![\d.,])/gi) || [];
  const amounts = Array.from(new Set(matches.map(match => {
    const raw = match.replace(/^R\$\s*/i, "").trim();
    if (!/^(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{2})?$/.test(raw)) return "";
    const canonical = raw.replace(/\./g, "").replace(",", ".");
    const number = Number(canonical);
    return Number.isFinite(number) && number > 0 ? number.toFixed(2) : "";
  }).filter(Boolean)));

  // Mais de um valor monetário distinto no corpo principal é ambíguo.
  if (amounts.length !== 1) return null;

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
    .replace(/\s+(?:e o valor|valor recebido|j[aá] est[aá]\s+dispon[ií]vel).*$/i, "")
    .replace(/[.,;]+$/, "")
    .trim();

  if (!payerName || payerName.length < 3) return null;

  return {
    amount: amounts[0],
    payerName: payerName.slice(0, 180)
  };
}

/**
 * Remove blocos HTML não visíveis e rodapés institucionais conhecidos antes
 * da extração. Se um valor adicional estiver no corpo útil, continua ambíguo.
 */
function stripNubankFooter_(text) {
  let value = String(text || "");
  const footerMarkers = [
    /\bcentral de ajuda\b/i,
    /\bprecisa de ajuda\b/i,
    /\bnu pagamentos\s+s\.?a\.?\b/i,
    /\bbanco nubank\s+s\.?a\.?\b/i,
    /\btermos de uso\b/i,
    /\bpol[ií]tica de privacidade\b/i,
    /\besta mensagem [eé] autom[aá]tica\b/i,
    /\bn[aã]o responda a este e-?mail\b/i
  ];

  let cutAt = value.length;
  footerMarkers.forEach(pattern => {
    const match = pattern.exec(value);
    if (match && match.index < cutAt) cutAt = match.index;
  });
  return value.slice(0, cutAt).replace(/\s+/g, " ").trim();
}

function htmlToText(html) {
  return String(html || "")
    .replace(/<(script|style|noscript|svg|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<(footer|address)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<img\b[^>]*>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|tr|td|th|li|h[1-6]|table)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;|&#xA0;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const number = Number(code);
      return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : " ";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => {
      const number = parseInt(code, 16);
      return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : " ";
    })
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function summarizeWebhookResponse_(response) {
  let body = "";
  try {
    body = String(response.getContentText() || "");
  } catch (_) {
    return "corpo da resposta indisponível";
  }
  if (!body) return "resposta sem corpo";

  let summary = body;
  try {
    const parsed = JSON.parse(body);
    const allowed = ["erro", "error", "message", "code", "requestId"];
    const parts = allowed
      .filter(key => typeof parsed[key] === "string" || typeof parsed[key] === "number")
      .map(key => key + "=" + String(parsed[key]));
    summary = parts.length ? parts.join("; ") : "resposta JSON sem campos resumíveis";
  } catch (_) {
    // Respostas não JSON são resumidas e sanitizadas abaixo.
  }

  return summary
    .replace(/(authorization|secret|token|password|senha|api[_ -]?key)\s*[:=]\s*[^,\s;"']+/gi, "$1=[redacted]")
    .replace(/bearer\s+[a-z0-9._~+/-]+=*/gi, "Bearer [redacted]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/\b(?:sk|whsec|rk)_[a-z0-9_-]{8,}\b/gi, "[credential]")
    .replace(/[\r\n\t]+/g, " ")
    .slice(0, 360);
}

function safeErrorSummary_(error) {
  return String(error && error.message ? error.message : error || "erro desconhecido")
    .replace(/(?:authorization|secret|token|password|senha|api[_ -]?key)\s*[:=]\s*[^,\s;"']+/gi, "[redacted]")
    .replace(/bearer\s+[a-z0-9._~+/-]+=*/gi, "Bearer [redacted]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/[\r\n\t]+/g, " ")
    .slice(0, 240);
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
        remetente: extractEmail(message.getFrom()),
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
      Logger.log("AUTENTICAÇÃO ACEITA: " + hasTrustedAuthentication(authResults));
      Logger.log("DKIM-SIGNATURE: " + (message.getHeader("DKIM-Signature") ? "PRESENTE" : "AUSENTE"));
    });
  });
}

function diagnosticarPropertiesPix() {
  logPropertiesUsage_(PropertiesService.getScriptProperties());
}
