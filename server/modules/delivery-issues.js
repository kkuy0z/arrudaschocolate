const jwt = require("jsonwebtoken");

module.exports = function registerDeliveryIssues(app, pool, authenticate) {
  const customerAuth = async (req, res, next) => {
    const cookie = String(req.headers.cookie || "").split(";").map(v => v.trim()).find(v => v.startsWith("arruda_customer_session="));
    let payload;
    try {
      if (!cookie) throw new Error("missing");
      payload = jwt.verify(decodeURIComponent(cookie.slice("arruda_customer_session=".length)), process.env.JWT_SECRET);
      if (payload.role !== "customer" || !Number.isSafeInteger(Number(payload.id)) || !payload.jti) throw new Error("invalid");
      const [[session]] = await pool.execute(
        "SELECT jti FROM storefront_customer_sessions WHERE jti=? AND cliente_id=? AND revoked_at IS NULL AND expires_at>UTC_TIMESTAMP() LIMIT 1",
        [String(payload.jti), Number(payload.id)]
      );
      if (!session) throw new Error("expired");
      const [[customer]] = await pool.execute("SELECT id,nome,email,telefone FROM clientes WHERE id=? AND ativo=TRUE LIMIT 1", [Number(payload.id)]);
      if (!customer) throw new Error("inactive");
      req.customer = customer;
      next();
    } catch {
      return res.status(401).json({ erro: "Sessão inválida ou expirada. Entre novamente." });
    }
  };
  const adminAllowed = (req, res, next) => {
    const allowed = new Set(String(process.env.ADMIN_EMAILS || "").split(",").map(v => v.trim().toLowerCase()).filter(Boolean));
    if (!allowed.size || !allowed.has(String(req.admin?.email || "").toLowerCase())) return res.status(403).json({ erro: "Administrador não autorizado." });
    next();
  };
  const publish = (row, type = "order:updated") => {
    app.locals.publishOrderUpdate?.({ type, customerId: Number(row.cliente_id), order: { id: Number(row.id), codigo: row.codigo, fulfillment_status: row.fulfillment_status, delivery_status: row.delivery_status } });
  };
  const validReasons = new Set(["not_arrived", "wrong_address", "missing_items", "damaged_package", "other"]);
  const baseUrl = () => String(process.env.BASE_URL || "https://arrudaschocolates.com.br").replace(/\/+$/, "");

  async function sendIssueAlert(order, reason, note) {
    const recipients = String(process.env.ADMIN_EMAILS || "").split(",").map(v => v.trim()).filter(v => /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(v));
    const apiKey = process.env.RESEND_API_KEY;
    if (!recipients.length || !apiKey) { console.warn("[Delivery] issue_alert_skipped reason=" + (!recipients.length ? "no_admin_recipients" : "missing_resend_key") + " order=" + order.codigo); return; }
    const labels = { not_arrived: "Pedido não chegou", wrong_address: "Endereço incorreto", missing_items: "Itens faltando", damaged_package: "Embalagem danificada", other: "Outro problema" };
    const subject = "Ocorrência de entrega · " + order.codigo;
    const text = ["Uma ocorrência de entrega foi registrada.", "", "Pedido: " + order.codigo, "Cliente: " + String(order.cliente_nome || "Não informado"), "Motivo: " + (labels[reason] || reason), "Observação: " + (note || "Sem observação adicional."), "", "Abra o painel administrativo: " + baseUrl() + "/admin/pedidos.html"].join("\\n");
    const from = process.env.RESEND_FROM || "Arruda's Chocolates <contato@arrudaschocolates.com.br>";
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST", headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: recipients, subject, text }),
        signal: AbortSignal.timeout(10000)
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(String(result.message || result.name || "Resend recusou o alerta.").slice(0, 180));
      console.info("[Delivery] issue_alert_sent order=" + order.codigo);
    } catch (error) {
      console.error("[Delivery] issue_alert_failed order=" + order.codigo + " message=" + String(error.message || "unknown").slice(0, 160));
    }
  }

  app.get("/api/storefront/orders/:code/delivery", customerAuth, async (req, res, next) => {
    try {
      const [[order]] = await pool.execute(
        "SELECT id,codigo,cliente_id,tipo_entrega,fulfillment_status,CASE WHEN tipo_entrega='entrega' AND delivery_status='not_applicable' AND (fulfillment_status='saiu_para_entrega' OR status='saiu_entrega') THEN 'out_for_delivery' ELSE delivery_status END AS delivery_status,delivery_issue_reason,delivery_issue_note,delivered_at,delivery_issue_opened_at,delivery_issue_resolved_at,delivery_issue_resolution,delivery_issue_resolution_note FROM pedidos WHERE codigo=? AND cliente_id=? AND origem='site' LIMIT 1",
        [String(req.params.code), req.customer.id]
      );
      if (!order) return res.status(404).json({ erro: "Pedido não encontrado." });
      res.json(order);
    } catch (error) { next(error); }
  });

  app.post("/api/storefront/orders/:code/confirm-delivery", customerAuth, async (req, res, next) => {
    const c = await pool.getConnection();
    try {
      await c.beginTransaction();
      const [[order]] = await c.execute(
        "SELECT id,codigo,cliente_id,tipo_entrega,status,fulfillment_status,delivery_status FROM pedidos WHERE codigo=? AND cliente_id=? AND origem='site' FOR UPDATE",
        [String(req.params.code), req.customer.id]
      );
      if (!order) { await c.rollback(); return res.status(404).json({ erro: "Pedido não encontrado." }); }
      if (order.delivery_status === "delivered") { await c.commit(); return res.json({ delivery_status: "delivered", idempotent: true }); }
      if (order.tipo_entrega === "retirada") {
        if (order.fulfillment_status !== "pronto" && order.status !== "pronto") {
          await c.rollback(); return res.status(409).json({ erro: "A confirmação estará disponível quando o pedido estiver pronto para retirada." });
        }
        const [updated] = await c.execute(
          "UPDATE pedidos SET delivery_status='delivered',delivered_at=UTC_TIMESTAMP(),fulfillment_status='entregue',fulfillment_updated_at=UTC_TIMESTAMP() WHERE id=? AND tipo_entrega='retirada' AND (fulfillment_status='pronto' OR status='pronto') AND delivery_status<>'delivered'",
          [order.id]
        );
        if (updated.affectedRows !== 1) { await c.rollback(); return res.status(409).json({ erro: "O pedido mudou de situação. Atualize o acompanhamento." }); }
      } else {
        if (order.tipo_entrega !== "entrega") { await c.rollback(); return res.status(409).json({ erro: "Modalidade de recebimento inválida." }); }
        if (order.delivery_status !== "out_for_delivery" && order.fulfillment_status !== "saiu_para_entrega" && order.status !== "saiu_entrega") {
          await c.rollback(); return res.status(409).json({ erro: "A confirmação estará disponível quando o pedido sair para entrega." });
        }
        const [updated] = await c.execute(
          "UPDATE pedidos SET delivery_status='delivered',delivered_at=UTC_TIMESTAMP(),fulfillment_status='entregue',fulfillment_updated_at=UTC_TIMESTAMP() WHERE id=? AND tipo_entrega='entrega' AND (delivery_status='out_for_delivery' OR (delivery_status='not_applicable' AND (fulfillment_status='saiu_para_entrega' OR status='saiu_entrega')))",
          [order.id]
        );
        if (updated.affectedRows !== 1) { await c.rollback(); return res.status(409).json({ erro: "O pedido mudou de situação. Atualize o acompanhamento." }); }
      }
      await c.commit(); return res.json({ delivery_status: "delivered", idempotent: true }); }
      if (order.delivery_status !== "out_for_delivery" && order.fulfillment_status !== "saiu_para_entrega" && order.status !== "saiu_entrega") {
        await c.rollback(); return res.status(409).json({ erro: "A confirmação estará disponível quando o pedido sair para entrega." });
      }
      await c.execute("UPDATE pedidos SET delivery_status='delivered',delivered_at=UTC_TIMESTAMP(),fulfillment_status='entregue',fulfillment_updated_at=UTC_TIMESTAMP() WHERE id=? AND (delivery_status='out_for_delivery' OR (delivery_status='not_applicable' AND (fulfillment_status='saiu_para_entrega' OR status='saiu_entrega'))) ", [order.id]);
      await c.commit();
      publish({ ...order, fulfillment_status: "entregue", delivery_status: "delivered" });
      res.json({ delivery_status: "delivered", delivered_at: new Date().toISOString() });
    } catch (error) { try { await c.rollback(); } catch {} next(error); }
    finally { c.release(); }
  });

  app.post("/api/storefront/orders/:code/delivery-issue", customerAuth, async (req, res, next) => {
    const reason = String(req.body?.reason || "").trim();
    const note = String(req.body?.note || "").trim().slice(0, 1000);
    if (!validReasons.has(reason)) return res.status(400).json({ erro: "Selecione um motivo válido." });
    const c = await pool.getConnection();
    let alertOrder = null;
    try {
      await c.beginTransaction();
      const [[order]] = await c.execute(
        "SELECT id,codigo,cliente_id,cliente_nome,cliente_email,total,tipo_entrega,fulfillment_status,delivery_status FROM pedidos WHERE codigo=? AND cliente_id=? AND origem='site' FOR UPDATE",
        [String(req.params.code), req.customer.id]
      );
      if (!order) { await c.rollback(); return res.status(404).json({ erro: "Pedido não encontrado." }); }
      if (order.delivery_status === "delivery_issue") {
        await c.commit(); return res.json({ delivery_status: "delivery_issue", already_open: true });
      }
      if (order.tipo_entrega !== "entrega" || (order.delivery_status !== "out_for_delivery" && order.fulfillment_status !== "saiu_para_entrega" && order.status !== "saiu_entrega")) {
        await c.rollback(); return res.status(409).json({ erro: "Só é possível relatar um problema enquanto o pedido está em rota de entrega." });
      }
      await c.execute(
        "UPDATE pedidos SET delivery_status='delivery_issue',delivery_issue_reason=?,delivery_issue_note=?,delivery_issue_opened_at=UTC_TIMESTAMP(),delivery_issue_resolved_at=NULL,delivery_issue_resolution=NULL,delivery_issue_resolution_note=NULL WHERE id=? AND (delivery_status='out_for_delivery' OR (delivery_status='not_applicable' AND (fulfillment_status='saiu_para_entrega' OR status='saiu_entrega'))) ",
        [reason, note || null, order.id]
      );
      await c.commit();
      alertOrder = order;
      publish({ ...order, delivery_status: "delivery_issue" });
      res.status(201).json({ delivery_status: "delivery_issue", message: "Ocorrência registrada. Nossa equipe foi avisada." });
    } catch (error) { try { await c.rollback(); } catch {} next(error); }
    finally { c.release(); if (alertOrder) void sendIssueAlert(alertOrder, reason, note); }
  });

  app.get("/api/admin/orders/delivery-issues", authenticate, adminAllowed, async (req, res, next) => {
    try {
      const [rows] = await pool.execute(
        "SELECT p.id,p.codigo,p.cliente_id,p.criado_em,p.cliente_nome,p.cliente_telefone,p.cliente_email,p.total,p.subtotal,p.taxa_entrega,p.tipo_entrega,p.endereco,p.endereco_rua,p.endereco_numero,p.endereco_complemento,p.endereco_bairro,p.endereco_cep,p.endereco_referencia,p.observacoes,p.fulfillment_status,p.delivery_status,p.delivery_issue_reason,p.delivery_issue_note,p.delivery_issue_opened_at,CASE WHEN EXISTS(SELECT 1 FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND (a.confirmed_at IS NOT NULL OR a.payment_recorded_at IS NOT NULL OR a.status IN ('processed','confirmed'))) THEN 'confirmed' ELSE 'pending' END AS pagamento_status,COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('produto_nome',pi.produto_nome,'variacao',pi.variacao,'quantidade',pi.quantidade,'preco_unitario',pi.preco_unitario,'total',pi.total,'observacoes',pi.observacoes)) FROM pedido_itens pi WHERE pi.pedido_id=p.id),JSON_ARRAY()) AS itens FROM pedidos p WHERE p.delivery_status='delivery_issue' ORDER BY p.delivery_issue_opened_at ASC LIMIT 200"
      );
      res.json(rows);
    } catch (error) { next(error); }
  });

  app.patch("/api/admin/orders/:id/delivery-issue", authenticate, adminAllowed, async (req, res, next) => {
    const id = Number(req.params.id), action = String(req.body?.action || "");
    const note = String(req.body?.note || "").trim().slice(0, 1000);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ erro: "Pedido inválido." });
    if (action === "mark_delivered") return res.status(403).json({ erro: "A confirmação de entrega deve ser feita pelo cliente no painel de acompanhamento." });
    if (!["resume_delivery", "manual_resolution"].includes(action)) return res.status(400).json({ erro: "Ação de resolução inválida." });
    if (action === "manual_resolution" && !note) return res.status(400).json({ erro: "Informe uma observação para a resolução manual." });
    const c = await pool.getConnection();
    try {
      await c.beginTransaction();
      const [[order]] = await c.execute("SELECT id,codigo,cliente_id,tipo_entrega,fulfillment_status,delivery_status FROM pedidos WHERE id=? FOR UPDATE", [id]);
      if (!order) { await c.rollback(); return res.status(404).json({ erro: "Pedido não encontrado." }); }
      if (order.delivery_status !== "delivery_issue") { await c.rollback(); return res.status(409).json({ erro: "A ocorrência não está aberta ou já foi resolvida." }); }
      let deliveryStatus = "resolved", fulfillment = order.fulfillment_status;
      if (action === "resume_delivery") { deliveryStatus = "out_for_delivery"; fulfillment = "saiu_para_entrega"; }
      await c.execute(
        "UPDATE pedidos SET delivery_status=?,fulfillment_status=?,fulfillment_updated_at=UTC_TIMESTAMP(),delivered_at=CASE WHEN ?='delivered' THEN UTC_TIMESTAMP() ELSE delivered_at END,delivery_issue_resolved_at=UTC_TIMESTAMP(),delivery_issue_resolution=?,delivery_issue_resolution_note=?,delivery_issue_resolved_by=? WHERE id=? AND delivery_status='delivery_issue'",
        [deliveryStatus, fulfillment, deliveryStatus, action, note || null, Number(req.admin.id), id]
      );
      await c.commit();
      publish({ ...order, fulfillment_status: fulfillment, delivery_status: deliveryStatus });
      res.json({ delivery_status: deliveryStatus, fulfillment_status: fulfillment });
    } catch (error) { try { await c.rollback(); } catch {} next(error); }
    finally { c.release(); }
  });
};
