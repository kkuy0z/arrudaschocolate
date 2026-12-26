"use strict";

const crypto = require("crypto");
const { authenticationIsValid } = require("./pix-email-webhook");

const REDIRECT_URI = "https://www.arrudaschocolates.com.br/api/integrations/gmail/oauth/callback";
const SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const SENDER = "todomundo@nubank.com.br";
const POLL_INTERVAL_MS = 2 * 60 * 1000;
const MAX_MESSAGES_PER_POLL = 300;
const GMAIL_QUERY = "from:(todomundo@nubank.com.br) newer_than:180d";
let pollingTimer = null;
let pollingBusy = false;
let accessTokenCache = { token: "", expiresAt: 0 };

function requiredEnv(name) {
  const value = String(process.env[name] || "").trim();
  if (!value) throw new Error("missing_" + name.toLowerCase());
  return value;
}

function encryptionKey() {
  const raw = requiredEnv("GMAIL_TOKEN_ENCRYPTION_KEY");
  let key;
  if (/^[a-f0-9]{64}$/i.test(raw)) key = Buffer.from(raw, "hex");
  else key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("invalid_gmail_encryption_key");
  return key;
}

function encryptToken(token) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("hex"),
    tag: cipher.getAuthTag().toString("hex"),
  };
}

function decryptToken(row) {
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(row.refresh_token_iv, "hex"),
  );
  decipher.setAuthTag(Buffer.from(row.refresh_token_tag, "hex"));
  return Buffer.concat([
    decipher.update(Buffer.from(row.refresh_token_ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
}

function normalizeText(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/\s+/g, " ").trim();
}

const MAX_GMAIL_BODY_CHARS = 100000;

function htmlToText(html) {
  return String(html || "").slice(0, MAX_GMAIL_BODY_CHARS)
    .replace(/<(script|style|noscript|svg|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<(footer|address)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<img\b[^>]*>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|tr|td|th|li|h[1-6]|table)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;|&#xA0;/gi, " ")
    .replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff)))
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ").trim();
}

function stripFooter(text) {
  let value = String(text || "");
  const markers = [
    /\bcentral de ajuda\b/i, /\bprecisa de ajuda\b/i, /\bnu pagamentos\s+s\.?a\.?\b/i,
    /\bbanco nubank\s+s\.?a\.?\b/i, /\btermos de uso\b/i, /\bpol[ií]tica de privacidade\b/i,
    /\besta mensagem [eé] autom[aá]tica\b/i, /\bn[aã]o responda a este e-?mail\b/i,
  ];
  let cutAt = value.length;
  for (const marker of markers) {
    const match = marker.exec(value);
    if (match && match.index < cutAt) cutAt = match.index;
  }
  return value.slice(0, cutAt).replace(/\s+/g, " ").trim();
}

function parseBodyText(value) {
  const body = stripFooter(String(value || "").slice(0, MAX_GMAIL_BODY_CHARS));
  if (!body) return null;
  const matches = body.match(/R\$\s*((?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{2})?)(?![\d.,])/gi) || [];
  const amounts = Array.from(new Set(matches.map(match => {
    const raw = match.replace(/^R\$\s*/i, "").trim();
    if (!/^(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{2})?$/.test(raw)) return "";
    const number = Number(raw.replace(/\./g, "").replace(",", "."));
    return Number.isFinite(number) && number > 0 ? number.toFixed(2) : "";
  }).filter(Boolean)));
  if (amounts.length !== 1) return null;

  const notice = body.match(/([A-ZÀ-Ú][A-ZÀ-Ú\s.'-]{2,90}?)\s+e\s+o valor\s+j[aá]\s+est[aá]\s+dispon[ií]vel\s+na\s+sua\s+conta Nu Empresas/i);
  const patterns = [
    /(?:pagador|quem enviou|transfer[eê]ncia de)\s*:?\s*([A-ZÀ-Ú][A-ZÀ-Ú\s.'-]{3,90}?)(?=\s+(?:e o valor|valor recebido|no dia|em\s+\d)|[.,;]|$)/i,
    /(?:de|por)\s+([A-ZÀ-Ú][A-ZÀ-Ú\s.'-]{3,90}?)\s+(?:via|atrav[eé]s|no dia|em\s+\d)/i,
  ];
  let payer = notice ? notice[1].trim() : "";
  if (!payer) {
    for (const pattern of patterns) {
      const match = body.match(pattern);
      if (match) { payer = match[1].trim(); break; }
    }
  }
  payer = payer.replace(/^voc[eê]\s+recebeu\s+uma\s+transfer[eê]ncia\s+(?:pelo\s+pix\s+)?de\s+/i, "")
    .replace(/\s+(?:e o valor|valor recebido|j[aá] est[aá]\s+dispon[ií]vel).*$/i, "")
    .replace(/[.,;]+$/, "").trim();
  if (payer.length < 3) return null;
  return { amount: amounts[0], payerName: payer.slice(0, 180) };
}

function decodeBase64Url(value) {
  if (!value) return "";
  const normalized = String(value).replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(normalized, "base64").toString("utf8");
}

function collectBodies(payload, output, depth = 0) {
  if (!payload || depth > 12 || output.totalChars >= MAX_GMAIL_BODY_CHARS) return;
  const mime = String(payload.mimeType || "").toLowerCase();
  if (payload.body && payload.body.data && (mime === "text/plain" || mime === "text/html")) {
    const decoded = decodeBase64Url(payload.body.data);
    const remaining = MAX_GMAIL_BODY_CHARS - output.totalChars;
    const bounded = decoded.slice(0, remaining);
    output[mime === "text/plain" ? "plain" : "html"].push(bounded);
    output.totalChars += bounded.length;
  }
  for (const part of (Array.isArray(payload.parts) ? payload.parts.slice(0, 40) : [])) collectBodies(part, output, depth + 1);
}

function parseMessage(message) {
  const headers = {};
  for (const header of ((message.payload && message.payload.headers) || []).slice(0, 100)) {
    const key = String(header.name || "").toLowerCase();
    if (key === "authentication-results" || key === "from" || key === "subject" || key === "date") {
      headers[key] = headers[key] ? headers[key] + "; " + header.value : header.value;
    }
  }
  const from = String(headers.from || "").trim().toLowerCase();
  const sender = (from.match(/<([^<>]+)>/) || [null, from])[1];
  if (sender !== SENDER) return { skip: "sender" };
  if (normalizeText(headers.subject) !== "voce recebeu uma transferencia pelo pix") return { skip: "subject" };

  const auth = String(headers["authentication-results"] || "");
  if (!authenticationIsValid(auth)) return { review: "authentication_failed" };

  const bodies = { plain: [], html: [], totalChars: 0 };
  collectBodies(message.payload, bodies);
  const plain = bodies.plain.map(value => stripFooter(value)).filter(Boolean).join("\n");
  const html = bodies.html.map(value => stripFooter(htmlToText(value))).filter(Boolean).join("\n");
  const parsedPlain = plain ? parseBodyText(plain) : null;
  const parsedHtml = html ? parseBodyText(html) : null;

  if (plain && html && (!parsedPlain || !parsedHtml ||
      parsedPlain.amount !== parsedHtml.amount ||
      normalizeText(parsedPlain.payerName) !== normalizeText(parsedHtml.payerName))) {
    return { review: "body_variants_disagree" };
  }
  const parsed = parsedPlain || parsedHtml;
  if (!parsed) return { review: "ambiguous_or_unparseable_body" };

  const receivedAt = Number(message.internalDate);
  if (!Number.isFinite(receivedAt) || receivedAt <= 0) return { review: "invalid_internal_date" };
  return {
    sender_email: SENDER,
    authentication_results: auth,
    amount: parsed.amount,
    payer_name: parsed.payerName,
    received_at: new Date(receivedAt).toISOString(),
  };
}

async function googleFetch(url, options) {
  const response = await fetch(url, options);
  const body = await response.text();
  let data = {};
  try { data = body ? JSON.parse(body) : {}; } catch { data = {}; }
  if (!response.ok) {
    const error = new Error("google_api_http_" + response.status);
    error.status = response.status;
    error.googleError = String(data.error || "");
    throw error;
  }
  return data;
}

async function getAccessToken(pool) {
  if (accessTokenCache.token && accessTokenCache.expiresAt > Date.now() + 60000) return accessTokenCache.token;
  const [rows] = await pool.execute(
    "SELECT refresh_token_ciphertext,refresh_token_iv,refresh_token_tag,enabled FROM gmail_integrations WHERE id=1 LIMIT 1",
  );
  const row = rows[0];
  if (!row || !row.enabled || !row.refresh_token_ciphertext) throw new Error("gmail_not_connected");
  const refreshToken = decryptToken(row);
  const params = new URLSearchParams({
    client_id: requiredEnv("GMAIL_OAUTH_CLIENT_ID"),
    client_secret: requiredEnv("GMAIL_OAUTH_CLIENT_SECRET"),
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  const tokens = await googleFetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });
  if (!tokens.access_token) throw new Error("google_access_token_missing");
  accessTokenCache = { token: tokens.access_token, expiresAt: Date.now() + Number(tokens.expires_in || 3600) * 1000 };
  return accessTokenCache.token;
}

async function gmailRequest(pool, path) {
  const token = await getAccessToken(pool);
  return googleFetch("https://gmail.googleapis.com/gmail/v1/users/me/" + path, {
    headers: { Authorization: "Bearer " + token },
  });
}

async function processOneMessage(pool, messageId, accessToken) {
  const [existing] = await pool.execute(
    "SELECT outcome FROM gmail_pix_message_sync WHERE gmail_message_id=? LIMIT 1",
    [messageId],
  );
  if (existing[0] && existing[0].outcome !== "retry") return;

  const message = await googleFetch(
    "https://gmail.googleapis.com/gmail/v1/users/me/messages/" + encodeURIComponent(messageId) + "?format=full",
    { headers: { Authorization: "Bearer " + accessToken } },
  );
  const parsed = parseMessage(message);
  if (parsed.skip) return;
  if (parsed.review) {
    await pool.execute(
      "INSERT INTO gmail_pix_message_sync(gmail_message_id,outcome,attempts,last_error_code,processed_at) VALUES(?,'manual_review',1,?,UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE outcome='manual_review',attempts=attempts+1,last_error_code=VALUES(last_error_code),processed_at=UTC_TIMESTAMP()",
      [messageId, parsed.review],
    );
    return;
  }

  const webhookUrl = String(process.env.PIX_EMAIL_WEBHOOK_URL ||
    ((process.env.BASE_URL && /^https:\/\//i.test(process.env.BASE_URL) ? process.env.BASE_URL : "https://www.arrudaschocolates.com.br") + "/api/webhooks/pix-email")).trim();
  const webhookResponse = await fetch(webhookUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Pix-Email-Secret": requiredEnv("PIX_EMAIL_WEBHOOK_SECRET"),
    },
    body: JSON.stringify({ email_message_id: messageId, ...parsed }),
  });
  let result = {};
  try { result = await webhookResponse.json(); } catch {}
  const confirmed = webhookResponse.status === 200 && result.confirmed === true;
  const manualReview = webhookResponse.status === 202 ||
    (webhookResponse.status === 200 && result.duplicate === true) ||
    (webhookResponse.status >= 400 && webhookResponse.status < 500 &&
      ![401, 408, 409, 425, 429].includes(webhookResponse.status));
  const outcome = confirmed ? "confirmed" : manualReview ? "manual_review" : "retry";
  const errorCode = confirmed ? null : manualReview ? "webhook_manual_review_or_duplicate" :
    "webhook_http_" + webhookResponse.status;
  await pool.execute(
    "INSERT INTO gmail_pix_message_sync(gmail_message_id,outcome,attempts,last_http_status,last_error_code,processed_at) VALUES(?,?,1,?,?,IF(? IN ('confirmed','manual_review'),UTC_TIMESTAMP(),NULL)) ON DUPLICATE KEY UPDATE outcome=VALUES(outcome),attempts=attempts+1,last_http_status=VALUES(last_http_status),last_error_code=VALUES(last_error_code),processed_at=VALUES(processed_at)",
    [messageId, outcome, webhookResponse.status, errorCode, outcome],
  );
  if (!confirmed && !manualReview) {
    throw new Error("pix_webhook_not_confirmed_http_" + webhookResponse.status);
  }
}

async function syncInbox(pool) {
  if (pollingBusy) return { skipped: "already_running" };
  pollingBusy = true;
  try {
    const token = await getAccessToken(pool);
    const [stateRows] = await pool.execute(
      "SELECT UNIX_TIMESTAMP(last_sync_at) AS last_sync_epoch,gmail_next_page_token FROM gmail_integrations WHERE id=1 LIMIT 1",
    );
    const state = stateRows[0] || {};
    const query = state.last_sync_epoch
      ? "from:(todomundo@nubank.com.br) after:" + Math.max(0, Math.floor(Number(state.last_sync_epoch)) - 300)
      : GMAIL_QUERY;
    let pageToken = String(state.gmail_next_page_token || "");
    let handled = 0;
    let pages = 0;
    do {
      const params = new URLSearchParams({ q: query, maxResults: "100" });
      if (pageToken) params.set("pageToken", pageToken);
      let page;
      try {
        page = await googleFetch(
          "https://gmail.googleapis.com/gmail/v1/users/me/messages?" + params.toString(),
          { headers: { Authorization: "Bearer " + token } },
        );
      } catch (error) {
        // Tokens de paginação do Gmail podem expirar. Reinicia a busca a
        // partir do último checkpoint completo; mensagens já tratadas são deduplicadas.
        if (pageToken && error.status === 400) {
          await pool.execute("UPDATE gmail_integrations SET gmail_next_page_token=NULL WHERE id=1");
          return { handled, pages, backlog_pending: true, pagination_restarted: true };
        }
        throw error;
      }
      for (const item of page.messages || []) {
        if (handled >= MAX_MESSAGES_PER_POLL) break;
        await processOneMessage(pool, item.id, token);
        handled += 1;
      }
      pageToken = page.nextPageToken || "";
      pages += 1;
      if (pageToken) {
        await pool.execute("UPDATE gmail_integrations SET gmail_next_page_token=? WHERE id=1", [pageToken]);
      } else {
        await pool.execute(
          "UPDATE gmail_integrations SET last_sync_at=UTC_TIMESTAMP(),gmail_next_page_token=NULL WHERE id=1",
        );
      }
    } while (pageToken && handled < MAX_MESSAGES_PER_POLL && pages < 3);
    return { handled, pages, backlog_pending: Boolean(pageToken) };
  } finally {
    pollingBusy = false;
  }
}

function registerGmailIntegration(app, pool, authenticate) {
  app.post("/api/admin/integrations/gmail/oauth/start", authenticate, async (_req, res) => {
    try {
      const state = crypto.randomBytes(32).toString("hex");
      const stateHash = crypto.createHash("sha256").update(state).digest("hex");
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
      await pool.execute(
        "INSERT INTO gmail_integrations(id,pending_state_hash,pending_state_expires_at,enabled) VALUES(1,?,?,FALSE) ON DUPLICATE KEY UPDATE pending_state_hash=VALUES(pending_state_hash),pending_state_expires_at=VALUES(pending_state_expires_at)",
        [stateHash, expiresAt.toISOString().slice(0, 19).replace("T", " ")],
      );
      const params = new URLSearchParams({
        client_id: requiredEnv("GMAIL_OAUTH_CLIENT_ID"),
        redirect_uri: REDIRECT_URI,
        response_type: "code",
        scope: SCOPE,
        access_type: "offline",
        prompt: "consent",
        state,
      });
      res.json({ authorization_url: "https://accounts.google.com/o/oauth2/v2/auth?" + params.toString() });
    } catch (error) {
      res.status(503).json({ erro: "Não foi possível iniciar a conexão Gmail.", code: error.message });
    }
  });

  app.get("/api/integrations/gmail/oauth/callback", async (req, res) => {
    let connection;
    try {
      const code = String(req.query.code || "");
      const state = String(req.query.state || "");
      if (!code || !/^[a-f0-9]{64}$/.test(state)) return res.status(400).send("Autorização Gmail inválida.");
      const stateHash = crypto.createHash("sha256").update(state).digest("hex");
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const [rows] = await connection.execute(
        "SELECT pending_state_hash,UNIX_TIMESTAMP(pending_state_expires_at) AS pending_state_expires_at_unix FROM gmail_integrations WHERE id=1 FOR UPDATE",
      );
      const pending = rows[0];
      if (!pending || !safeEqual(pending.pending_state_hash, stateHash) ||
          !pending.pending_state_expires_at_unix || Number(pending.pending_state_expires_at_unix) * 1000 < Date.now()) {
        await connection.rollback();
        return res.status(400).send("Solicitação expirada. Inicie a conexão novamente pelo painel.");
      }
      await connection.execute(
        "UPDATE gmail_integrations SET pending_state_hash=NULL,pending_state_expires_at=NULL WHERE id=1",
      );
      await connection.commit();
      connection.release();
      connection = null;

      const params = new URLSearchParams({
        code,
        client_id: requiredEnv("GMAIL_OAUTH_CLIENT_ID"),
        client_secret: requiredEnv("GMAIL_OAUTH_CLIENT_SECRET"),
        redirect_uri: REDIRECT_URI,
        grant_type: "authorization_code",
      });
      const tokens = await googleFetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString(),
      });
      if (!tokens.refresh_token) throw new Error("google_refresh_token_missing_reauthorize");
      const profile = await googleFetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
        headers: { Authorization: "Bearer " + tokens.access_token },
      });
      const encrypted = encryptToken(tokens.refresh_token);
      await pool.execute(
        "UPDATE gmail_integrations SET account_email=?,refresh_token_ciphertext=?,refresh_token_iv=?,refresh_token_tag=?,enabled=TRUE,last_sync_at=NULL,last_history_id=? WHERE id=1",
        [String(profile.emailAddress || "").toLowerCase(), encrypted.ciphertext, encrypted.iv, encrypted.tag, String(profile.historyId || "") || null],
      );
      accessTokenCache = { token: tokens.access_token, expiresAt: Date.now() + Number(tokens.expires_in || 3600) * 1000 };
      res.status(200).send("Gmail conectado com sucesso. Você já pode fechar esta janela.");
    } catch (error) {
      if (connection) {
        try { await connection.rollback(); } catch {}
        connection.release();
      }
      console.error("[GmailPix] oauth_callback_failed code=" + String(error.message || "unknown").slice(0, 100));
      res.status(500).send("Não foi possível concluir a conexão Gmail. Verifique a configuração no painel.");
    }
  });

  app.get("/api/admin/integrations/gmail/status", authenticate, async (_req, res) => {
    try {
      const [rows] = await pool.execute(
        "SELECT account_email,enabled,last_sync_at,last_history_id FROM gmail_integrations WHERE id=1 LIMIT 1",
      );
      const row = rows[0] || {};
      res.json({ connected: Boolean(row.enabled), account_email: row.account_email || null, last_sync_at: row.last_sync_at || null });
    } catch {
      res.status(503).json({ erro: "Migração Gmail ainda não aplicada." });
    }
  });

  app.post("/api/admin/integrations/gmail/sync", authenticate, async (_req, res) => {
    try {
      const result = await syncInbox(pool);
      res.json({ ok: true, ...result });
    } catch (error) {
      console.error("[GmailPix] manual_sync_failed code=" + String(error.message || "unknown").slice(0, 100));
      res.status(503).json({ erro: "Sincronização não concluída. Verifique a conexão e os logs do servidor." });
    }
  });

  if (String(process.env.GMAIL_PIX_POLLING_ENABLED || "").toLowerCase() === "true" && !pollingTimer) {
    pollingTimer = setInterval(() => {
      syncInbox(pool).catch(error => {
        console.error("[GmailPix] scheduled_sync_failed code=" + String(error.message || "unknown").slice(0, 100));
      });
    }, POLL_INTERVAL_MS);
    if (typeof pollingTimer.unref === "function") pollingTimer.unref();
  }
}

module.exports = { registerGmailIntegration, parseMessage, parseBodyText, encryptToken, decryptToken };
