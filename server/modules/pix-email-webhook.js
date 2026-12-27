"use strict";

const crypto = require("crypto");
const { notifyPixConfirmed } = require("./email-notifications");

function toCents(value) {
  const raw = String(value ?? "").trim();
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(raw)) return null;
  const normalized = raw.replace(",", ".");
  const [whole, fraction = ""] = normalized.split(".");
  const cents = Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
  return Number.isSafeInteger(cents) ? cents : null;
}

function normalizeName(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

function senderIsNubank(sender) {
  const value = String(sender || "").trim().toLowerCase();
  const match = value.match(/<([^<>]+)>/) || [null, value];
  const address = String(match[1] || "").trim();
  return /^[^\s@<>]+@nubank\.com\.br$/.test(address);
}

function authenticationIsValid(results) {
  const value = String(results || "").trim().toLowerCase();
  if (!/^mx\.google\.com\s*;/.test(value)) return false;

  // O Gmail pode expor a identidade DKIM como header.i, e o Nubank
  // envia por um subdomínio próprio no envelope SPF (ex.: sendgrid-inbound).
  const dkim = /dkim=pass\b[^;]*\b(?:header\.d=nubank\.com\.br|header\.i=@nubank\.com\.br)(?:\s|;|$)/.test(value);
  const spf = /spf=pass\b[^;]*\bsmtp\.mailfrom=(?:"?[^"\s;]+@(?:[a-z0-9-]+\.)*nubank\.com\.br"?)(?:\s|;|$)/.test(value);
  const dmarc = /dmarc=pass\b[^;]*\bheader\.from=nubank\.com\.br(?:\s|;|$)/.test(value);
  return dkim && spf && dmarc;
}

function secretIsValid(provided, expected) {
  if (typeof expected !== "string" || expected.length < 32 || typeof provided !== "string") return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function evaluateMatch({ candidates, amountCents, receivedAt, payerName }) {
  if (!Array.isArray(candidates) || candidates.length === 0) return { action: "review", reason: "no_unique_pending_order" };
  if (candidates.length !== 1) return { action: "review", reason: "ambiguous_amount_multiple_orders" };
  const candidate = candidates[0];
  if (toCents(candidate.amount) !== amountCents) return { action: "review", reason: "amount_mismatch" };

  const received = new Date(receivedAt);
  const created = new Date(candidate.created_at);
  const expires = candidate.expires_at ? new Date(candidate.expires_at) : null;
  if (!Number.isFinite(received.getTime()) || !Number.isFinite(created.getTime())) {
    return { action: "review", reason: "invalid_payment_time" };
  }
  if (received.getTime() < created.getTime() - 5 * 60 * 1000 ||
      (expires && received.getTime() > expires.getTime() + 15 * 60 * 1000)) {
    return { action: "review", reason: "payment_outside_order_time_window" };
  }

  // O nome do pagador é apenas informativo: não bloqueia a confirmação.
  // A confirmação continua exigindo remetente autenticado, valor exato,
  // uma única tentativa pendente e janela temporal válida.
  return { action: "confirm", candidate };
}

function toMysqlUtc(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toISOString().slice(0, 19).replace("T", " ");
}

function registerPixEmailWebhook(app, pool) {
  app.post("/api/webhooks/pix-email", async (req, res) => {
    const expectedSecret = process.env.PIX_EMAIL_WEBHOOK_SECRET;
    const providedSecret = req.get("X-Pix-Email-Secret") || "";
    if (!secretIsValid(providedSecret, expectedSecret)) {
      return res.status(401).json({ erro: "Webhook não autorizado." });
    }

    const body = req.body || {};
    const messageId = String(body.email_message_id || "").trim();
    const sender = String(body.sender_email || "").trim();
    const authResults = String(body.authentication_results || "");
    const cents = toCents(body.amount);
    const receivedAt = toMysqlUtc(body.received_at);
    const payerName = String(body.payer_name || "").trim().slice(0, 180);

    if (!messageId || messageId.length > 191 || !senderIsNubank(sender) ||
        !authenticationIsValid(authResults) || cents === null || cents <= 0 || !receivedAt) {
      return res.status(400).json({ erro: "Dados do aviso Pix inválidos ou autenticação do remetente insuficiente." });
    }

    let connection = null;
    let notification = null;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();
      try {
        await connection.execute(
          "INSERT INTO pix_email_receipts(email_message_id,sender_email,amount,payer_name,received_at,status) VALUES(?,?,?,?,?,'processing')",
          [messageId, sender.toLowerCase(), cents / 100, payerName || null, receivedAt],
        );
      } catch (error) {
        if (error.code === "ER_DUP_ENTRY") {
          await connection.rollback();
          return res.status(200).json({ processed: true, duplicate: true, action: "ignored" });
        }
        throw error;
      }

      const [candidates] = await connection.execute(
        "SELECT a.id AS attempt_id,a.pedido_id,a.external_reference,a.amount,a.criado_em AS created_at,a.expires_at,p.id AS order_id,p.codigo,p.cliente_id,p.cliente_nome,p.cliente_email,p.total,p.fulfillment_status " +
        "FROM storefront_payment_attempts a " +
        "INNER JOIN payment_methods pm ON pm.id=a.payment_method_id AND pm.provider='nubank_pix' " +
        "INNER JOIN pedidos p ON p.id=a.pedido_id " +
        "WHERE a.metodo='pix' AND a.status='pending' AND a.confirmed_at IS NULL AND a.payment_recorded_at IS NULL " +
        "AND p.status='pendente' AND a.amount=? AND (a.expires_at IS NULL OR a.expires_at>UTC_TIMESTAMP()) " +
        "AND NOT EXISTS (SELECT 1 FROM pagamentos pg WHERE pg.pedido_id=p.id AND pg.metodo='pix' AND pg.status='recebido') " +
        "ORDER BY a.id FOR UPDATE",
        [cents / 100],
      );

      const match = evaluateMatch({
        candidates: candidates.map(row => ({
          ...row,
          amount: row.amount,
          customer_name: row.cliente_nome,
          created_at: row.created_at,
          expires_at: row.expires_at,
        })),
        amountCents: cents,
        receivedAt,
        payerName,
      });

      if (match.action !== "confirm") {
        await connection.execute(
          "UPDATE pix_email_receipts SET status='manual_review',review_reason=?,processed_at=UTC_TIMESTAMP() WHERE email_message_id=?",
          [match.reason, messageId],
        );
        await connection.commit();
        console.warn("[PixEmail] manual_review reason=" + match.reason + " message_id=" + messageId);
        return res.status(202).json({ processed: true, confirmed: false, manual_review: true, reason: match.reason });
      }

      const order = match.candidate;
      await connection.execute(
        "INSERT INTO pagamentos(pedido_id,valor,metodo,status,referencia) VALUES(?,?,?,?,?)",
        [order.pedido_id, cents / 100, "pix", "recebido", order.external_reference],
      );
      const [attemptUpdate] = await connection.execute(
        "UPDATE storefront_payment_attempts SET status='confirmed',status_detail='auto_confirmed_email',confirmed_by='auto:nubank-email',confirmed_at=UTC_TIMESTAMP(),confirmed_amount=?,payment_recorded_at=UTC_TIMESTAMP() WHERE id=? AND status='pending' AND confirmed_at IS NULL AND payment_recorded_at IS NULL",
        [cents / 100, order.attempt_id],
      );
      if (Number(attemptUpdate.affectedRows) !== 1) {
        const error = new Error("O pagamento foi alterado por outra operação.");
        error.status = 409;
        throw error;
      }
      const [orderUpdate] = await connection.execute(
        "UPDATE pedidos SET status='confirmado' WHERE id=? AND status='pendente'",
        [order.pedido_id],
      );
      if (Number(orderUpdate.affectedRows) !== 1) {
        const error = new Error("O pedido não está mais pendente.");
        error.status = 409;
        throw error;
      }
      const [items] = await connection.execute(
        "SELECT produto_nome,quantidade,total FROM pedido_itens WHERE pedido_id=? ORDER BY id",
        [order.pedido_id],
      );
      notification = {
        to: order.cliente_email,
        customerName: order.cliente_nome,
        orderCode: order.codigo,
        total: cents / 100,
        items: items.map(item => ({ name: item.produto_nome, quantity: item.quantidade, total: item.total })),
        accountUrl: (process.env.PUBLIC_BASE_URL || "https://www.arrudaschocolates.com.br") + "/minha-conta.html",
        confirmedBy: "auto:nubank-email",
        confirmedAt: new Date().toISOString(),
      };
      await connection.execute(
        "UPDATE pix_email_receipts SET status='confirmed',matched_attempt_id=?,processed_at=UTC_TIMESTAMP() WHERE email_message_id=?",
        [order.attempt_id, messageId],
      );
      await connection.commit();
      app.locals.publishOrderUpdate?.({
        type: "order:updated",
        customerId: order.cliente_id,
        order: {
          id: order.order_id,
          codigo: order.codigo,
          status: "confirmado",
          pagamento_status: "confirmed",
          fulfillment_status: order.fulfillment_status || "em_preparo",
          confirmed_at: notification.confirmedAt,
        },
      });
      if (notification.to) notifyPixConfirmed(notification);
      return res.status(200).json({ processed: true, confirmed: true, order_code: order.codigo });
    } catch (error) {
      try { await connection.rollback(); } catch {}
      if (error.status === 409) return res.status(409).json({ erro: error.message });
      console.error("[PixEmail] processing_failed code=" + String(error.code || "unknown"));
      return res.status(500).json({ erro: "Falha ao processar o aviso Pix; tente novamente." });
    } finally {
      if (connection) connection.release();
    }
  });
}

module.exports = {
  registerPixEmailWebhook,
  evaluateMatch,
  secretIsValid,
  senderIsNubank,
  authenticationIsValid,
  toCents,
};
