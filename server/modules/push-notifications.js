"use strict";

const crypto = require("crypto");
const webpush = require("web-push");

const clean = (value, max = 2048) => String(value || "").trim().slice(0, max);
const endpointHash = value => crypto.createHash("sha256").update(value).digest("hex");

module.exports = function registerPushNotifications(app, pool, readAdminSession, readCustomerSession) {
  const publicKey = clean(process.env.VAPID_PUBLIC_KEY, 256);
  const privateKey = clean(process.env.VAPID_PRIVATE_KEY, 512);
  const subject = clean(process.env.VAPID_SUBJECT, 180);
  const configured = Boolean(publicKey && privateKey && /^mailto:|^https:\/\//.test(subject));
  if (configured) webpush.setVapidDetails(subject, publicKey, privateKey);

  const authenticateRole = async (req, res) => {
    const admin = await readAdminSession(req);
    if (admin) return { role: "admin", id: Number(admin.id) };
    const customer = await readCustomerSession(req);
    if (customer) return { role: "cliente", id: Number(customer.id) };
    res.status(401).json({ erro: "Entre na sua conta para gerenciar notificações." });
    return null;
  };

  const sendPublicKey = (_req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    if (!configured) {
      return res.status(503).json({
        enabled: false,
        erro: "Serviço Push indisponível: configure VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY e VAPID_SUBJECT no ambiente do servidor.",
      });
    }
    return res.status(200).json({ enabled: true, publicKey });
  };

  // Caminho canônico usado pelo cliente e pelo painel; mantém alias legado.
  app.get(["/api/push/vapid-public-key", "/api/push/public-key"], sendPublicKey);

  app.get("/api/push/status", async (req, res, next) => {
    try {
      const admin = await readAdminSession(req);
      const customer = admin ? null : await readCustomerSession(req);
      const owner = admin
        ? { role: "admin", id: Number(admin.id) }
        : customer
          ? { role: "cliente", id: Number(customer.id) }
          : null;

      // A consulta de status é pública e não altera assinaturas.
      // Visitantes recebem um estado neutro; operações de escrita continuam autenticadas.
      if (!owner) return res.json({ enabled: configured, authenticated: false, subscribed: false });
      if (!configured) return res.status(503).json({ enabled: false, authenticated: true, erro: "Notificações ainda não configuradas." });

      const [rows] = await pool.execute(
        "SELECT id FROM push_subscriptions WHERE owner_id=? AND role=? ORDER BY updated_at DESC LIMIT 1",
        [owner.id, owner.role],
      );
      return res.json({ enabled: true, authenticated: true, role: owner.role, subscribed: rows.length > 0 });
    } catch (error) { return next(error); }
  });

  app.post("/api/push/subscriptions", async (req, res, next) => {
    try {
      if (!configured) return res.status(503).json({ erro: "Notificações ainda não configuradas." });
      const owner = await authenticateRole(req, res);
      if (!owner) return;
      const sub = req.body?.subscription;
      const endpoint = clean(sub?.endpoint, 2048);
      const p256dh = clean(sub?.keys?.p256dh, 256);
      const auth = clean(sub?.keys?.auth, 256);
      let endpointHost = "";
      try { endpointHost = new URL(endpoint).hostname.toLowerCase(); } catch {}
      const trustedPushHost = endpointHost === "fcm.googleapis.com" || endpointHost === "updates.push.services.mozilla.com" || endpointHost === "web.push.apple.com" || endpointHost.endsWith(".notify.windows.com");
      const validP256dh = /^[A-Za-z0-9_-]+$/.test(p256dh) && Buffer.from(p256dh, "base64url").length === 65;
      const validAuth = /^[A-Za-z0-9_-]+$/.test(auth) && Buffer.from(auth, "base64url").length === 16;
      if (!/^https:\/\//i.test(endpoint) || !trustedPushHost || !validP256dh || !validAuth || endpoint.length < 20) {
        return res.status(400).json({ erro: "Assinatura de notificações inválida." });
      }
      await pool.execute(
        "INSERT INTO push_subscriptions (owner_id,role,endpoint_hash,endpoint,p256dh,auth_key,created_at,updated_at) VALUES (?,?,?,?,?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE owner_id=VALUES(owner_id),role=VALUES(role),endpoint=VALUES(endpoint),p256dh=VALUES(p256dh),auth_key=VALUES(auth_key),updated_at=UTC_TIMESTAMP()",
        [owner.id, owner.role, endpointHash(endpoint), endpoint, p256dh, auth],
      );
      return res.status(201).json({ saved: true });
    } catch (error) { return next(error); }
  });

  app.delete("/api/push/subscriptions", async (req, res, next) => {
    try {
      const owner = await authenticateRole(req, res);
      if (!owner) return;
      const endpoint = clean(req.body?.endpoint, 2048);
      if (endpoint) {
        await pool.execute("DELETE FROM push_subscriptions WHERE endpoint_hash=? AND owner_id=? AND role=?", [endpointHash(endpoint), owner.id, owner.role]);
      } else {
        await pool.execute("DELETE FROM push_subscriptions WHERE owner_id=? AND role=?", [owner.id, owner.role]);
      }
      return res.json({ removed: true });
    } catch (error) { return next(error); }
  });

  app.post("/api/push/test", async (req, res, next) => {
    try {
      if (!configured) {
        return res.status(503).json({ erro: "Serviço Push indisponível: as chaves VAPID não estão configuradas." });
      }
      const owner = await authenticateRole(req, res);
      if (!owner) return;
      const [rows] = await pool.execute(
        "SELECT id,endpoint,p256dh,auth_key FROM push_subscriptions WHERE owner_id=? AND role=? ORDER BY updated_at DESC LIMIT 1",
        [owner.id, owner.role],
      );
      if (!rows.length) return res.status(404).json({ sent: false, erro: "Este dispositivo ainda não possui uma assinatura Push ativa." });
      const row = rows[0];
      try {
        await webpush.sendNotification(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth_key } },
          JSON.stringify({ title: "Teste de notificações", body: "As notificações da Arruda's Chocolates estão funcionando.", url: owner.role === "admin" ? "/admin/gestao.html" : "/minha-conta.html", tag: "push-test" }),
          { TTL: 60, urgency: "normal" },
        );
      } catch (error) {
        const status = Number(error.statusCode || error.status);
        if (status === 404 || status === 410) {
          await pool.execute("DELETE FROM push_subscriptions WHERE id=?", [row.id]);
          return res.status(410).json({ sent: false, erro: "A assinatura deste dispositivo expirou. Ative as notificações novamente." });
        }
        throw error;
      }
      return res.json({ sent: true });
    } catch (error) { return next(error); }
  });

  async function sendToRole(role, ownerId, payload) {
    if (!configured) return;
    const params = ownerId == null ? [role] : [role, Number(ownerId)];
    const where = ownerId == null ? "role=?" : "role=? AND owner_id=?";
    const [rows] = await pool.execute(
      "SELECT id,endpoint, p256dh,auth_key FROM push_subscriptions WHERE " + where + " ORDER BY updated_at DESC LIMIT 100",
      params,
    );
    const body = JSON.stringify(payload);
    for (const row of rows) {
      try {
        await webpush.sendNotification(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth_key } },
          body,
          { TTL: 60 * 60, urgency: "normal" },
        );
      } catch (error) {
        const status = Number(error.statusCode || error.status);
        if (status === 404 || status === 410) {
          await pool.execute("DELETE FROM push_subscriptions WHERE id=?", [row.id]).catch(() => {});
        } else {
          console.error("[WebPush] delivery_failed", { status: status || 0 });
        }
      }
    }
  }

  async function handleOrderEvent(event) {
    if (!event || !event.order) return;
    const order = event.order;
    const code = clean(order.codigo, 40);
    if (event.type === "order:created") {
      await sendToRole("admin", null, {
        title: "Novo pedido recebido",
        body: code ? "Pedido " + code + " aguardando atendimento." : "Um novo pedido foi recebido.",
        url: "/admin/pedidos.html",
        tag: "order-created-" + clean(order.id, 24),
      });
      return;
    }
    if (event.type === "order:updated" && Number(event.customerId) > 0) {
      const confirmed = String(order.status || "").toLowerCase() === "confirmado" ||
        String(order.pagamento_status || "").toLowerCase() === "confirmed";
      await sendToRole("cliente", Number(event.customerId), {
        title: confirmed ? "Pagamento confirmado" : "Atualização do pedido",
        body: confirmed
          ? (code ? "O pagamento do pedido " + code + " foi confirmado." : "Seu pagamento foi confirmado.")
          : (code ? "O pedido " + code + " teve o status atualizado." : "Seu pedido teve uma atualização."),
        url: "/minha-conta.html?auth=customer",
        tag: "order-update-" + clean(order.id, 24),
      });
    }
  }

  app.locals.pushOrderEvent = event => {
    void handleOrderEvent(event).catch(error => console.error("[WebPush] event_failed", String(error.message || "unknown").slice(0, 160)));
  };
  app.locals.pushNotificationsConfigured = configured;
  return { handleOrderEvent, sendToRole };
};
