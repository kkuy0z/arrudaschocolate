"use strict";
const crypto = require("crypto");
function safeEqual(provided, expected) {
  if (typeof expected !== "string" || expected.length < 32 || typeof provided !== "string") return false;
  const a = Buffer.from(provided); const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function verifyMetaSignature(rawBody, signatureHeader, appSecret) {
  if (!Buffer.isBuffer(rawBody) || typeof appSecret !== "string" || appSecret.length < 32) return false;
  const signature = String(signatureHeader || "").trim().toLowerCase();
  if (!/^sha256=[a-f0-9]{64}$/.test(signature)) return false;
  const expected = "sha256=" + crypto.createHmac("sha256", appSecret).update(rawBody).digest("hex");
  return safeEqual(signature, expected);
}
function summarizePayload(body) {
  const entries = Array.isArray(body?.entry) ? body.entry : []; let changes = 0, messages = 0, statuses = 0;
  for (const entry of entries) for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
    changes++; const value = change?.value || {};
    messages += Array.isArray(value.messages) ? value.messages.length : 0;
    statuses += Array.isArray(value.statuses) ? value.statuses.length : 0;
  }
  return { entries: entries.length, changes, messages, statuses };
}
function registerWhatsAppMetaWebhook(app, options = {}) {
  const env = options.env || process.env; const logger = options.logger || console;
  const route = options.path || "/api/webhooks/whatsapp/meta";
  app.get(route, (req, res) => {
    const mode = String(req.query?.["hub.mode"] || "");
    const token = String(req.query?.["hub.verify_token"] || "");
    const challenge = String(req.query?.["hub.challenge"] || "");
    if (mode !== "subscribe" || !challenge || !safeEqual(token, env.WHATSAPP_VERIFY_TOKEN)) return res.sendStatus(403);
    return res.status(200).type("text/plain").send(challenge);
  });
  app.post(route, (req, res) => {
    if (!verifyMetaSignature(req.rawBody, req.get("X-Hub-Signature-256"), env.WHATSAPP_APP_SECRET)) return res.sendStatus(401);
    const body = req.body || {};
    if (body.object !== "whatsapp_business_account" || !Array.isArray(body.entry)) return res.status(400).json({ erro: "Payload de webhook WhatsApp inválido." });
    const summary = summarizePayload(body);
    logger.info("[WhatsAppMeta] webhook_received entries=" + summary.entries + " changes=" + summary.changes + " messages=" + summary.messages + " statuses=" + summary.statuses);
    return res.status(200).json({ received: true });
  });
}
module.exports = { registerWhatsAppMetaWebhook, verifyMetaSignature, summarizePayload, safeEqual };
