const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const rateLimit = require("express-rate-limit");

const money = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const emailValid = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const mpBase = "https://api.mercadopago.com";

module.exports = function registerStorefront(app, pool) {
  const secret = process.env.JWT_SECRET;
  const accessToken = () => process.env.MERCADO_PAGO_ACCESS_TOKEN || "";
  const publicKey = () => process.env.MERCADO_PAGO_PUBLIC_KEY || "";
  const webhookSecret = () => process.env.MERCADO_PAGO_WEBHOOK_SECRET || "";

  const mpRequest = async (url, options = {}) => {
    if (!accessToken()) throw Object.assign(new Error("Pagamento online ainda não configurado pela loja."), { status: 503 });
    const response = await fetch(mpBase + url, {
      ...options,
      headers: {
        Authorization: "Bearer " + accessToken(),
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = data.message || data.error || "Falha ao comunicar com o Mercado Pago.";
      throw Object.assign(new Error(String(message).slice(0, 300)), { status: 502, provider: data });
    }
    return data;
  };

  const customerAuth = async (req, res, next) => {
    const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!token) return res.status(401).json({ erro: "Entre ou crie sua conta para continuar." });
    try {
      const payload = jwt.verify(token, secret);
      if (payload.role !== "customer" || !Number.isSafeInteger(Number(payload.id))) throw new Error("invalid");
      const [[customer]] = await pool.execute(
        "SELECT id,nome,email,telefone,mercado_pago_customer_id FROM clientes WHERE id=? AND ativo=TRUE LIMIT 1",
        [Number(payload.id)]
      );
      if (!customer) return res.status(401).json({ erro: "Sessão inválida. Entre novamente." });
      req.customer = customer;
      next();
    } catch {
      return res.status(401).json({ erro: "Sessão inválida ou expirada. Entre novamente." });
    }
  };

  const customerLoginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: "draft-7", legacyHeaders: false, message: { erro: "Muitas tentativas. Aguarde alguns minutos." } });

  const issueCustomerToken = (customer) => jwt.sign(
    { id: Number(customer.id), role: "customer" },
    secret,
    { expiresIn: "30d" }
  );

  const ensureMpCustomer = async (customer) => {
    if (customer.mercado_pago_customer_id) return customer.mercado_pago_customer_id;
    const created = await mpRequest("/v1/customers", {
      method: "POST",
      body: JSON.stringify({ email: customer.email, first_name: customer.nome }),
    });
    await pool.execute("UPDATE clientes SET mercado_pago_customer_id=? WHERE id=?", [created.id, customer.id]);
    return created.id;
  };

  app.post("/api/storefront/register", customerLoginLimiter, async (req, res, next) => {
    try {
      const nome = String(req.body?.nome || "").trim().slice(0, 160);
      const email = String(req.body?.email || "").trim().toLowerCase();
      const telefone = String(req.body?.telefone || "").trim().slice(0, 40) || null;
      const senha = String(req.body?.senha || "");
      if (nome.length < 2 || !emailValid(email) || senha.length < 10 || senha.length > 72) {
        return res.status(400).json({ erro: "Informe nome, e-mail válido e senha com pelo menos 10 caracteres." });
      }
      const hash = await bcrypt.hash(senha, 12);
      const [result] = await pool.execute(
        "INSERT INTO clientes(nome,email,telefone,senha_hash) VALUES(?,?,?,?)",
        [nome, email, telefone, hash]
      );
      const customer = { id: result.insertId, nome, email, telefone, mercado_pago_customer_id: null };
      return res.status(201).json({ token: issueCustomerToken(customer), cliente: customer });
    } catch (error) { next(error); }
  });

  app.post("/api/storefront/login", customerLoginLimiter, async (req, res, next) => {
    try {
      const email = String(req.body?.email || "").trim().toLowerCase();
      const senha = String(req.body?.senha || "");
      const [[customer]] = await pool.execute(
        "SELECT id,nome,email,telefone,senha_hash,mercado_pago_customer_id FROM clientes WHERE email=? AND ativo=TRUE LIMIT 1",
        [email]
      );
      if (!customer || !(await bcrypt.compare(senha, customer.senha_hash))) {
        return res.status(401).json({ erro: "E-mail ou senha inválidos." });
      }
      delete customer.senha_hash;
      res.json({ token: issueCustomerToken(customer), cliente: customer });
    } catch (error) { next(error); }
  });

  app.get("/api/storefront/me", customerAuth, (req, res) => res.json({ cliente: req.customer }));

  app.get("/api/storefront/orders", customerAuth, async (req, res, next) => {
    try {
      const [orders] = await pool.execute(
        `SELECT p.id,p.codigo,p.status,p.total,p.tipo_entrega,p.criado_em,
          a.status AS pagamento_status,a.metodo
         FROM pedidos p
         LEFT JOIN storefront_payment_attempts a ON a.id=(
           SELECT a2.id FROM storefront_payment_attempts a2
           WHERE a2.pedido_id=p.id AND a2.cliente_id=?
           ORDER BY a2.criado_em DESC,a2.id DESC LIMIT 1
         )
         WHERE p.cliente_id=? AND p.origem='site'
         ORDER BY p.criado_em DESC LIMIT 50`,
        [req.customer.id, req.customer.id]
      );
      res.json(orders);
    } catch (error) { next(error); }
  });

  app.get("/api/storefront/config", (_req, res) => {
    res.json({ publicKey: publicKey(), paymentsReady: Boolean(accessToken() && publicKey()) });
  });

  app.get("/api/storefront/cards", customerAuth, async (req, res, next) => {
    try {
      if (!req.customer.mercado_pago_customer_id) return res.json([]);
      const [ownedRows] = await pool.execute(
        "SELECT mercado_pago_card_id FROM storefront_saved_cards WHERE cliente_id=?",
        [req.customer.id]
      );
      const ownedIds = new Set(ownedRows.map(row => String(row.mercado_pago_card_id)));
      if (!ownedIds.size) return res.json([]);
      const cards = await mpRequest("/v1/customers/" + encodeURIComponent(req.customer.mercado_pago_customer_id) + "/cards");
      res.json((Array.isArray(cards) ? cards : []).filter(card => ownedIds.has(String(card.id))).map(card => ({
        id: String(card.id),
        bandeira: card.payment_method?.name || card.payment_method?.id || "Cartão",
        payment_method_id: card.payment_method?.id || "",
        ultimos_quatro: card.last_four_digits || "",
        validade: card.expiration_month && card.expiration_year ? String(card.expiration_month).padStart(2, "0") + "/" + card.expiration_year : "",
        security_code_length: Number(card.security_code?.length) || 3,
      })));
    } catch (error) { next(error); }
  });

  app.post("/api/storefront/cards", customerAuth, async (req, res, next) => {
    try {
      const token = String(req.body?.cardToken || "");
      if (token.length < 32 || token.length > 100) return res.status(400).json({ erro: "Token de cartão inválido." });
      const customerId = await ensureMpCustomer(req.customer);
      const card = await mpRequest("/v1/customers/" + encodeURIComponent(customerId) + "/cards", {
        method: "POST", body: JSON.stringify({ token }),
      });
      await pool.execute(
        "INSERT IGNORE INTO storefront_saved_cards(cliente_id,mercado_pago_card_id,bandeira,ultimos_quatro) VALUES(?,?,?,?)",
        [req.customer.id, card.id, card.payment_method?.name || card.payment_method?.id || null, card.last_four_digits || null]
      );
      res.status(201).json({ id: card.id, bandeira: card.payment_method?.name || "Cartão", ultimos_quatro: card.last_four_digits || "" });
    } catch (error) { next(error); }
  });

  app.delete("/api/storefront/cards/:id", customerAuth, async (req, res, next) => {
    try {
      const [[saved]] = await pool.execute(
        "SELECT mercado_pago_card_id FROM storefront_saved_cards WHERE cliente_id=? AND mercado_pago_card_id=?",
        [req.customer.id, String(req.params.id)]
      );
      if (!saved || !req.customer.mercado_pago_customer_id) return res.status(404).json({ erro: "Cartão não encontrado." });
      await mpRequest("/v1/customers/" + encodeURIComponent(req.customer.mercado_pago_customer_id) + "/cards/" + encodeURIComponent(saved.mercado_pago_card_id), { method: "DELETE" });
      await pool.execute("DELETE FROM storefront_saved_cards WHERE cliente_id=? AND mercado_pago_card_id=?", [req.customer.id, saved.mercado_pago_card_id]);
      res.json({ removido: true });
    } catch (error) { next(error); }
  });

  app.post("/api/storefront/orders", customerAuth, async (req, res, next) => {
    const connection = await pool.getConnection();
    let orderId;
    let orderCode;
    try {
      const body = req.body || {};
      const items = Array.isArray(body.itens) ? body.itens : [];
      const delivery = body.tipo_entrega === "retirada" ? "retirada" : "entrega";
      const address = String(body.endereco || "").trim().slice(0, 1500);
      const method = body.metodo === "credito" ? "credito" : body.metodo === "pix" ? "pix" : "";
      if (!items.length || items.length > 50 || !method) return res.status(400).json({ erro: "Confira os itens e escolha Pix ou cartão." });
      if (delivery === "entrega" && address.length < 8) return res.status(400).json({ erro: "Informe o endereço completo para entrega." });
      if (method === "credito" && !String(body.cardToken || "").match(/^[A-Za-z0-9_-]{32,100}$/)) return res.status(400).json({ erro: "Não foi possível tokenizar o cartão." });
      const savedCardId = String(body.savedCardId || "").trim();
      if (savedCardId) {
        const [[ownedCard]] = await pool.execute("SELECT mercado_pago_card_id FROM storefront_saved_cards WHERE cliente_id=? AND mercado_pago_card_id=? LIMIT 1", [req.customer.id, savedCardId]);
        if (!ownedCard || !req.customer.mercado_pago_customer_id) return res.status(403).json({ erro: "Este cartão salvo não pertence à sua conta." });
      }

      await connection.beginTransaction();
      let subtotal = 0;
      const snapshot = [];
      for (const item of items) {
        const productId = Number(item.produto_id);
        const quantity = Number(item.quantidade);
        if (!Number.isSafeInteger(productId) || productId < 1 || !Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
          throw Object.assign(new Error("Item ou quantidade inválida."), { status: 400 });
        }
        const [[product]] = await connection.execute(
          "SELECT id,nome,preco,disponivel,opcoes FROM produtos WHERE id=? FOR SHARE",
          [productId]
        );
        if (!product || !product.disponivel) throw Object.assign(new Error("Um dos produtos não está mais disponível."), { status: 409 });
        let options = product.opcoes;
        if (typeof options === "string") { try { options = JSON.parse(options); } catch { options = {}; } }
        const tiers = Array.isArray(options?.tiers) ? options.tiers : [];
        const tier = tiers.filter(row => Number(row.min) <= quantity).sort((a,b) => Number(a.min)-Number(b.min)).pop();
        const unitPrice = Number(tier ? tier.unitPrice : product.preco);
        const lineTotal = money(unitPrice * quantity);
        subtotal = money(subtotal + lineTotal);
        const selection = String(item.selecao || "").trim().slice(0, 300);
        snapshot.push({ id: product.id, name: product.nome + (selection ? " — " + selection : ""), quantity, unitPrice, total: lineTotal });
      }
      const fee = delivery === "entrega" ? money(Math.max(0, Number(process.env.DELIVERY_FEE || 0))) : 0;
      const total = money(subtotal + fee);
      if (total <= 0) throw Object.assign(new Error("O total do pedido é inválido."), { status: 400 });
      orderCode = "AC-" + crypto.randomUUID().replace(/-/g, "").slice(0, 20).toUpperCase();
      const [created] = await connection.execute(
        "INSERT INTO pedidos(cliente_id,codigo,cliente_nome,cliente_telefone,cliente_email,tipo_entrega,endereco,plataforma,origem,status,subtotal,taxa_entrega,total,observacoes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        [req.customer.id, orderCode, req.customer.nome, req.customer.telefone, req.customer.email, delivery, delivery === "entrega" ? address : null, "site", "site", "pendente", subtotal, fee, total, String(body.observacoes || "").slice(0, 1000) || null]
      );
      orderId = created.insertId;
      for (const item of snapshot) {
        await connection.execute(
          "INSERT INTO pedido_itens(pedido_id,produto_id,produto_nome,quantidade,preco_unitario,total) VALUES(?,?,?,?,?,?)",
          [orderId, item.id, item.name, item.quantity, item.unitPrice, item.total]
        );
      }
      await connection.execute(
        "INSERT INTO storefront_payment_attempts(pedido_id,cliente_id,external_reference,metodo,amount) VALUES(?,?,?,?,?)",
        [orderId, req.customer.id, orderCode, method, total]
      );
      await connection.commit();

      const payer = { email: req.customer.email, entity_type: "individual", first_name: req.customer.nome, ...(savedCardId ? { id: req.customer.mercado_pago_customer_id } : {}), ...(body.identificationType && body.identificationNumber ? { identification: { type: String(body.identificationType).slice(0,10), number: String(body.identificationNumber).replace(/\D/g, "").slice(0,20) } } : {}) };
      const paymentMethod = method === "pix"
        ? { id: "pix", type: "bank_transfer" }
        : { id: String(body.paymentMethodId || ""), type: "credit_card", token: String(body.cardToken), installments: Math.max(1, Math.min(12, Number(body.installments) || 1)), ...(Number(body.issuerId) ? { issuer_id: Number(body.issuerId) } : {}) };
      if (method === "credito" && !paymentMethod.id) throw Object.assign(new Error("Bandeira do cartão não identificada pelo formulário seguro."), { status: 400 });

      const mpOrder = await mpRequest("/v1/orders", {
        method: "POST",
        headers: { "X-Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({
          type: "online",
          external_reference: orderCode,
          total_amount: total.toFixed(2),
          processing_mode: "automatic",
          capture_mode: "automatic",
          transactions: { payments: [{ amount: total.toFixed(2), payment_method: paymentMethod }] },
          payer,
          description: "Pedido " + orderCode + " — Arruda's Chocolates",
        }),
      });
      const payment = mpOrder.transactions?.payments?.[0] || {};
      await pool.execute(
        "UPDATE storefront_payment_attempts SET provider_order_id=?,status=?,status_detail=?,payment_id=?,qr_code=?,qr_code_base64=?,ticket_url=?,raw_response=? WHERE external_reference=?",
        [mpOrder.id, mpOrder.status || "created", mpOrder.status_detail || payment.status_detail || null, payment.id || null, payment.payment_method?.qr_code || null, payment.payment_method?.qr_code_base64 || null, payment.payment_method?.ticket_url || null, JSON.stringify(mpOrder), orderCode]
      );
      if (mpOrder.status === "processed" || payment.status === "processed") {
        await settlePayment(orderId, orderCode, method, payment.id || mpOrder.id, total);
      }
      res.status(201).json({
        pedido: { id: orderId, codigo: orderCode, total, status: mpOrder.status || "created" },
        pagamento: {
          metodo: method,
          status: payment.status || mpOrder.status || "created",
          status_detail: payment.status_detail || mpOrder.status_detail || null,
          qr_code: payment.payment_method?.qr_code || null,
          qr_code_base64: payment.payment_method?.qr_code_base64 || null,
          ticket_url: payment.payment_method?.ticket_url || null,
        },
      });
    } catch (error) {
      if (connection) { try { await connection.rollback(); } catch {} }
      if (orderCode) {
        try { await pool.execute("UPDATE storefront_payment_attempts SET status='failed',status_detail=? WHERE external_reference=? AND provider_order_id IS NULL", [String(error.message || "Falha no pagamento").slice(0,100), orderCode]); } catch {}
      }
      next(error);
    } finally { connection.release(); }
  });

  async function settlePayment(orderId, reference, method, paymentId, amount) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[attempt]] = await connection.execute("SELECT * FROM storefront_payment_attempts WHERE external_reference=? FOR UPDATE", [reference]);
      if (!attempt || attempt.payment_recorded_at) { await connection.commit(); return; }
      await connection.execute(
        "INSERT INTO pagamentos(pedido_id,valor,metodo,status,referencia) VALUES(?,?,?,?,?)",
        [orderId, amount, method, "recebido", String(paymentId || reference).slice(0, 190)]
      );
      await connection.execute("UPDATE storefront_payment_attempts SET payment_recorded_at=NOW(),status='processed' WHERE id=?", [attempt.id]);
      await connection.execute("UPDATE pedidos SET status='confirmado' WHERE id=? AND status='pendente'", [orderId]);
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  }

  const validWebhookSignature = (req) => {
    const secretValue = webhookSecret();
    const signature = String(req.headers["x-signature"] || "");
    const requestId = String(req.headers["x-request-id"] || "");
    const dataId = String(req.query["data.id"] || req.body?.data?.id || "").toLowerCase();
    if (!secretValue || !signature || !requestId || !dataId) return false;
    const parts = Object.fromEntries(signature.split(",").map(part => {
      const [key, ...rest] = part.trim().split("=");
      return [key, rest.join("=")];
    }));
    if (!parts.ts || !parts.v1) return false;
    const manifest = "id:" + dataId + ";request-id:" + requestId + ";ts:" + parts.ts + ";";
    const digest = crypto.createHmac("sha256", secretValue).update(manifest).digest("hex");
    const a = Buffer.from(digest);
    const b = Buffer.from(parts.v1);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };

  app.post("/api/payments/mercado-pago/webhook", async (req, res, next) => {
    try {
      if (!validWebhookSignature(req)) return res.status(401).json({ erro: "Assinatura de webhook inválida." });
      const providerId = String(req.query["data.id"] || req.body?.data?.id || "");
      const order = await mpRequest("/v1/orders/" + encodeURIComponent(providerId));
      const reference = String(order.external_reference || "");
      const [[attempt]] = await pool.execute(
        "SELECT pedido_id,metodo,amount FROM storefront_payment_attempts WHERE external_reference=? AND provider_order_id=?",
        [reference, providerId]
      );
      if (!attempt) return res.status(200).json({ received: true, ignored: true });
      const payment = order.transactions?.payments?.[0] || {};
      const paid = order.status === "processed" || payment.status === "processed";
      await pool.execute(
        "UPDATE storefront_payment_attempts SET status=?,status_detail=?,payment_id=?,raw_response=? WHERE external_reference=? AND payment_recorded_at IS NULL",
        [order.status || payment.status || "unknown", order.status_detail || payment.status_detail || null, payment.id || null, JSON.stringify(order), reference]
      );
      if (paid) await settlePayment(attempt.pedido_id, reference, attempt.metodo, payment.id || providerId, Number(attempt.amount));
      res.json({ received: true });
    } catch (error) { next(error); }
  });

  app.get("/api/storefront/orders/:code", customerAuth, async (req, res, next) => {
    try {
      const [[order]] = await pool.execute(
        "SELECT p.id,p.codigo,p.status,p.total,p.tipo_entrega,p.criado_em,a.status AS pagamento_status,a.metodo FROM pedidos p LEFT JOIN storefront_payment_attempts a ON a.pedido_id=p.id WHERE p.codigo=? AND p.cliente_id=? LIMIT 1",
        [String(req.params.code), req.customer.id]
      );
      if (!order) return res.status(404).json({ erro: "Pedido não encontrado." });
      res.json({ pedido: order });
    } catch (error) { next(error); }
  });

  app.get("/api/storefront/orders/:code/events", async (req, res) => {
    const token = String(req.query.token || "");
    let customerId;
    try {
      const payload = jwt.verify(token, secret);
      if (payload.role !== "customer") throw new Error("invalid");
      customerId = Number(payload.id);
    } catch { return res.status(401).end(); }
    const code = String(req.params.code).slice(0, 32);
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();
    let last = "";
    const send = async () => {
      const [[row]] = await pool.execute(
        "SELECT p.codigo,p.status,p.total,a.status pagamento_status FROM pedidos p LEFT JOIN storefront_payment_attempts a ON a.pedido_id=p.id WHERE p.codigo=? AND p.cliente_id=? LIMIT 1",
        [code, customerId]
      );
      if (!row) { res.write("event: error\ndata: {}\n\n"); return; }
      const state = JSON.stringify(row);
      if (state !== last) { last = state; res.write("event: update\ndata: " + state + "\n\n"); }
    };
    const timer = setInterval(() => send().catch(() => {}), 4000);
    req.on("close", () => clearInterval(timer));
    send().catch(() => {});
  });
};
