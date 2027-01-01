"use strict";

function toCents(value) {
  const raw = String(value ?? "").trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) return null;
  const [whole, fraction = ""] = raw.split(".");
  const cents = Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
  return Number.isSafeInteger(cents) ? cents : null;
}

function httpError(status, message, extra = {}) {
  return Object.assign(new Error(message), { status, ...extra });
}

async function confirmPixPayment({
  connection,
  reference,
  confirmedAmount,
  adminEmail,
  adminProfile,
  observation = "",
  statementReviewed = false,
  reviewExpired = false,
}) {
  const ref = String(reference || "").trim();
  const cents = toCents(confirmedAmount);
  const email = String(adminEmail || "").trim().toLowerCase();
  const note = String(observation || "").trim().slice(0, 160);

  if (!ref || cents === null || cents <= 0) {
    throw httpError(400, "Informe referência e valor recebido com até duas casas decimais.");
  }
  if (!email) throw httpError(403, "Administrador não identificado.");
  if (!["proprietario", "gerente"].includes(String(adminProfile || ""))) throw httpError(403, "Somente Proprietário ou Gerente pode confirmar Pix.");
  if (statementReviewed !== true) throw httpError(400, "Confirme que o crédito foi conferido no extrato Nubank PJ.");

  await connection.beginTransaction();
  try {
    const [[attempt]] = await connection.execute(
      "SELECT a.*,CASE WHEN a.expires_at IS NOT NULL AND a.expires_at<=UTC_TIMESTAMP() THEN 1 ELSE 0 END AS is_expired FROM storefront_payment_attempts a INNER JOIN payment_methods pm ON pm.id=a.payment_method_id AND pm.provider='nubank_pix' WHERE a.external_reference=? AND a.metodo='pix' FOR UPDATE",
      [ref],
    );

    if (!attempt) throw httpError(404, "Pagamento não encontrado.");
    if (attempt.confirmed_at || attempt.payment_recorded_at) {
      throw httpError(409, "Pagamento já confirmado.");
    }
    const attemptStatus = String(attempt.status);
    if (!["pending", "expired"].includes(attemptStatus)) {
      throw httpError(409, "Somente pagamentos pendentes ou expirados em revisão podem ser confirmados.");
    }

    const expired = attemptStatus === "expired" || Number(attempt.is_expired) === 1;
    if (expired && (!reviewExpired || !note)) {
      throw httpError(
        409,
        "Este Pix expirou. Confira o crédito no extrato Nubank PJ, marque a revisão de Pix expirado e registre uma observação antes de confirmar.",
      );
    }

    const expectedCents = toCents(attempt.amount);
    if (expectedCents === null || expectedCents !== cents) {
      throw httpError(422, "Valor recebido diferente do valor do pedido.", {
        expected_amount: Number(attempt.amount),
      });
    }

    const detailPrefix = expired ? "manual_confirmed_expired" : "manual_confirmed";
    const confirmationDetail = note
      ? detailPrefix + ": " + note
      : detailPrefix;

    await connection.execute(
      "INSERT INTO pagamentos(pedido_id,valor,metodo,status,referencia) VALUES(?,?,?,?,?)",
      [attempt.pedido_id, cents / 100, "pix", "recebido", ref],
    );

    const [attemptUpdate] = await connection.execute(
      "UPDATE storefront_payment_attempts SET status='confirmed',status_detail=?,confirmed_by=?,confirmed_at=UTC_TIMESTAMP(),confirmed_amount=?,payment_recorded_at=UTC_TIMESTAMP() WHERE id=? AND confirmed_at IS NULL AND payment_recorded_at IS NULL AND status IN ('pending','expired')",
      [confirmationDetail, email, cents / 100, attempt.id],
    );
    if (Number(attemptUpdate.affectedRows) !== 1) {
      throw httpError(409, "O pagamento foi alterado por outra operação. Atualize a fila.");
    }

    const [orderUpdate] = await connection.execute(
      "UPDATE pedidos SET status='confirmado' WHERE id=? AND status='pendente'",
      [attempt.pedido_id],
    );
    if (Number(orderUpdate.affectedRows) !== 1) {
      throw httpError(409, "O pedido não está mais pendente. Nenhuma confirmação foi registrada.");
    }

    await connection.commit();
    return {
      confirmed: true,
      reference: ref,
      confirmed_by: email,
      confirmed_amount: cents / 100,
      reviewed_expired: expired,
    };
  } catch (error) {
    try { await connection.rollback(); } catch {}
    throw error;
  }
}

module.exports = { confirmPixPayment, toCents };
