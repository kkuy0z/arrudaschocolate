"use strict";

const jwt = require("jsonwebtoken");

const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const cleanText = (value, max) => String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const positiveId = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : 0;

module.exports = function registerReviewsOffers(app, pool, authenticate) {
  const customerAuth = asyncRoute(async (req, res, next) => {
    const cookie = String(req.headers.cookie || "").split(";").map((v) => v.trim()).find((v) => v.startsWith("arruda_customer_session="));
    if (!cookie) return res.status(401).json({ erro: "Entre na sua conta para enviar uma avaliação." });
    let token;
    try { token = decodeURIComponent(cookie.slice("arruda_customer_session=".length)); } catch { return res.status(401).json({ erro: "Sessão inválida." }); }
    let payload;
    try { payload = jwt.verify(token, process.env.JWT_SECRET); }
    catch { return res.status(401).json({ erro: "Sessão inválida ou expirada." }); }
    if (payload.role !== "customer" || !positiveId(payload.id) || !payload.jti) return res.status(401).json({ erro: "Sessão inválida." });
    const [[session]] = await pool.execute("SELECT jti FROM storefront_customer_sessions WHERE jti=? AND cliente_id=? AND revoked_at IS NULL AND expires_at>UTC_TIMESTAMP() LIMIT 1", [String(payload.jti), Number(payload.id)]);
    if (!session) return res.status(401).json({ erro: "Sessão expirada." });
    const [[customer]] = await pool.execute("SELECT id,nome FROM clientes WHERE id=? AND ativo=TRUE LIMIT 1", [Number(payload.id)]);
    if (!customer) return res.status(401).json({ erro: "Conta não encontrada." });
    req.customer = customer;
    next();
  });

  app.get("/api/public/analytics-config", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ measurementId: /^G-[A-Z0-9]+$/.test(String(process.env.GA_MEASUREMENT_ID || "")) ? process.env.GA_MEASUREMENT_ID : "" });
  });

  app.get("/api/public/spotlight", asyncRoute(async (_req, res) => {
    const [offers] = await pool.execute(
      "SELECT id,title,description,coupon_code,discount_rule,starts_at,ends_at FROM storefront_spotlight_offers WHERE active=TRUE AND starts_at<=UTC_TIMESTAMP() AND ends_at>UTC_TIMESTAMP() AND (coupon_code IS NULL OR EXISTS (SELECT 1 FROM promo_coupons c WHERE c.code=storefront_spotlight_offers.coupon_code AND c.active=TRUE AND (c.starts_at IS NULL OR c.starts_at<=UTC_TIMESTAMP()) AND (c.expires_at IS NULL OR c.expires_at>UTC_TIMESTAMP()))) ORDER BY priority DESC,starts_at ASC,id DESC LIMIT 3"
    );
    const [[settings]] = await pool.execute("SELECT max_featured FROM storefront_review_settings WHERE id=1");
    const maxFeatured = Math.max(3, Math.min(6, Number(settings?.max_featured) || 3));
    const [[summary]] = await pool.execute("SELECT COUNT(*) AS total,COALESCE(AVG(rating),0) AS average FROM storefront_reviews WHERE status='approved'");
    const [reviews] = await pool.execute(
      "SELECT r.id,r.rating,r.comment,DATE_FORMAT(r.created_at,'%Y-%m-%dT%H:%i:%sZ') AS created_at,LEFT(SUBSTRING_INDEX(c.nome,' ',1),24) AS customer_name,p.codigo AS order_code,(SELECT LEFT(GROUP_CONCAT(CONCAT(pi.produto_nome,' × ',pi.quantidade) ORDER BY pi.id SEPARATOR ', '),120) FROM pedido_itens pi WHERE pi.pedido_id=r.order_id) AS item_summary FROM storefront_reviews r INNER JOIN clientes c ON c.id=r.customer_id INNER JOIN pedidos p ON p.id=r.order_id WHERE r.status='approved' AND r.featured_on_home=TRUE ORDER BY r.featured_order ASC,r.approved_at DESC,r.id DESC LIMIT ?",
      [maxFeatured]
    );
    res.json({ offers, reviews, reviewSummary: { total: Number(summary?.total) || 0, average: Number(summary?.average) || 0 } });
  }));

  app.get("/api/storefront/orders/:code/review", customerAuth, asyncRoute(async (req, res) => {
    const [[order]] = await pool.execute(
      "SELECT id,delivery_status,fulfillment_status,status FROM pedidos WHERE codigo=? AND cliente_id=? AND origem='site' LIMIT 1",
      [cleanText(req.params.code, 40), req.customer.id]
    );
    if (!order) return res.status(404).json({ erro: "Pedido não encontrado." });
    const eligible = order.delivery_status === "delivered" || ["entregue","concluido"].includes(String(order.fulfillment_status || "").toLowerCase()) || String(order.status).toLowerCase() === "concluido";
    const [[existing]] = await pool.execute("SELECT id,status FROM storefront_reviews WHERE order_id=? AND customer_id=? LIMIT 1", [order.id, req.customer.id]);
    res.json({ eligible, submitted: Boolean(existing), review_status: existing?.status || null });
  }));

  app.post("/api/storefront/reviews", customerAuth, asyncRoute(async (req, res) => {
    const orderCode = cleanText(req.body?.order_code, 40);
    const rating = Number(req.body?.rating);
    const comment = cleanText(req.body?.comment, 500) || null;
    if (!orderCode || !Number.isInteger(rating) || rating < 1 || rating > 5 || (comment && comment.length > 500)) {
      return res.status(400).json({ erro: "Informe um pedido válido e uma nota de 1 a 5. O comentário é opcional e pode ter até 500 caracteres." });
    }
    const [[order]] = await pool.execute(
      "SELECT id FROM pedidos WHERE codigo=? AND cliente_id=? AND origem='site' AND (delivery_status='delivered' OR fulfillment_status IN ('entregue','concluido') OR status='concluido') LIMIT 1",
      [orderCode, req.customer.id]
    );
    if (!order) return res.status(404).json({ erro: "A avaliação fica disponível após a confirmação do recebimento deste pedido." });
    try {
      await pool.execute(
        "INSERT INTO storefront_reviews (order_id,customer_id,rating,comment,status,featured_on_home,created_at) VALUES (?,?,?,?,'pending',FALSE,UTC_TIMESTAMP())",
        [order.id, req.customer.id, rating, comment]
      );
    } catch (error) {
      if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ erro: "Este pedido já possui uma avaliação." });
      throw error;
    }
    res.status(201).json({ status: "pending", featured_on_home: false, message: "Avaliação enviada para moderação." });
  }));

  const adminNoStore = (_req, res, next) => { res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate"); res.setHeader("Pragma", "no-cache"); res.setHeader("Expires", "0"); res.setHeader("Surrogate-Control", "no-store"); next(); };

  app.get("/api/admin/reviews", adminNoStore, authenticate, asyncRoute(async (req, res) => {
    const status = ["pending", "approved", "rejected"].includes(String(req.query.status)) ? String(req.query.status) : "";
    const featured = req.query.featured_on_home === "true" ? "true" : req.query.featured_on_home === "false" ? "false" : "";
    const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 50));
    const filters = [];
    const params = [];
    if (status) { filters.push("r.status=?"); params.push(status); }
    if (featured) { filters.push("r.featured_on_home=?"); params.push(featured === "true"); }
    const where = filters.length ? "WHERE " + filters.join(" AND ") : "";
    params.push(limit);
    const [rows] = await pool.execute(
      `SELECT r.id,r.order_id,r.rating,r.comment,r.status,r.featured_on_home,r.featured_order,r.created_at,r.approved_at,LEFT(SUBSTRING_INDEX(c.nome,' ',1),24) AS customer_name,p.codigo AS order_code,(SELECT LEFT(GROUP_CONCAT(CONCAT(pi.produto_nome,' × ',pi.quantidade) ORDER BY pi.id SEPARATOR ', '),120) FROM pedido_itens pi WHERE pi.pedido_id=r.order_id) AS item_summary FROM storefront_reviews r INNER JOIN clientes c ON c.id=r.customer_id INNER JOIN pedidos p ON p.id=r.order_id ${where} ORDER BY FIELD(r.status,'pending','approved','rejected'),r.created_at DESC LIMIT ?`,
      params
    );
    res.setHeader("Cache-Control", "no-store");
    res.json(rows);
  }));

  app.get("/api/admin/reviews/settings", adminNoStore, authenticate, asyncRoute(async (_req, res) => {
    const [[settings]] = await pool.execute("SELECT max_featured FROM storefront_review_settings WHERE id=1");
    res.json({ max_featured: Math.max(3, Math.min(6, Number(settings?.max_featured) || 3)) });
  }));

  app.patch("/api/admin/reviews/settings", adminNoStore, authenticate, asyncRoute(async (req, res) => {
    const maxFeatured = Number(req.body?.max_featured);
    if (![3, 6].includes(maxFeatured)) return res.status(400).json({ erro: "Escolha um limite de 3 ou 6 avaliações." });
    const [[count]] = await pool.execute("SELECT COUNT(*) AS total FROM storefront_reviews WHERE status='approved' AND featured_on_home=TRUE");
    if (Number(count.total) > maxFeatured) return res.status(409).json({ erro: "Remova alguns destaques antes de reduzir o limite." });
    await pool.execute("UPDATE storefront_review_settings SET max_featured=?,updated_at=UTC_TIMESTAMP() WHERE id=1", [maxFeatured]);
    res.json({ max_featured: maxFeatured });
  }));

  app.patch("/api/admin/reviews/:id/moderation", adminNoStore, authenticate, asyncRoute(async (req, res) => {
    const id = positiveId(req.params.id);
    const status = String(req.body?.status || "");
    if (!id || !["approved", "rejected"].includes(status)) return res.status(400).json({ erro: "Ação de moderação inválida." });
    await pool.execute("UPDATE storefront_reviews SET status=?,featured_on_home=IF(?='approved',featured_on_home,FALSE),approved_at=IF(?='approved',UTC_TIMESTAMP(),NULL),moderated_by=? WHERE id=?", [status, status, status, req.admin?.id || null, id]);
    res.json({ success: true });
  }));

  app.patch("/api/admin/reviews/:id/featured", adminNoStore, authenticate, asyncRoute(async (req, res) => {
    const id = positiveId(req.params.id);
    const featured = req.body?.featured_on_home === true;
    if (!id) return res.status(400).json({ erro: "Avaliação inválida." });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[settings]] = await connection.execute("SELECT max_featured FROM storefront_review_settings WHERE id=1 FOR UPDATE");
      const maxFeatured = Math.max(3, Math.min(6, Number(settings?.max_featured) || 3));
      const [[current]] = await connection.execute("SELECT id,featured_on_home,status FROM storefront_reviews WHERE id=? FOR UPDATE", [id]);
      if (!current || current.status !== "approved") {
        await connection.rollback();
        return res.status(409).json({ erro: "A avaliação precisa estar aprovada antes de ser destacada." });
      }
      let featuredOrder = 0;
      if (featured) {
        const [[count]] = await connection.execute("SELECT COUNT(*) AS total FROM storefront_reviews WHERE status='approved' AND featured_on_home=TRUE AND id<>?", [id]);
        if (Number(count.total) >= maxFeatured) {
          await connection.rollback();
          return res.status(409).json({ erro: "O limite de " + maxFeatured + " avaliações em destaque foi atingido." });
        }
        const requestedOrder = Number(req.body?.featured_order);
        featuredOrder = Number.isInteger(requestedOrder) && requestedOrder >= 1 && requestedOrder <= maxFeatured
          ? requestedOrder
          : Number(count.total) + 1;
      }
      await connection.execute("UPDATE storefront_reviews SET featured_on_home=?,featured_order=? WHERE id=? AND status='approved'", [featured, featuredOrder, id]);
      await connection.commit();
      res.json({ success: true, featured_on_home: featured, featured_order: featuredOrder, max_featured: maxFeatured });
    } catch (error) {
      try { await connection.rollback(); } catch {}
      throw error;
    } finally { connection.release(); }
  }));

  app.delete("/api/admin/reviews/:id", adminNoStore, authenticate, asyncRoute(async (req, res) => {
    const id = positiveId(req.params.id);
    if (!id) return res.status(400).json({ erro: "Avaliação inválida." });
    await pool.execute("DELETE FROM storefront_reviews WHERE id=?", [id]);
    res.json({ success: true });
  }));

  const validateOffer = (body) => {
    const title = cleanText(body?.title, 100);
    const description = cleanText(body?.description, 220);
    const couponCode = cleanText(body?.coupon_code, 32).toUpperCase() || null;
    const discountRule = cleanText(body?.discount_rule, 100);
    const startsAt = String(body?.starts_at || "");
    const endsAt = String(body?.ends_at || "");
    const parseDate = (value) => {
      const match = /^(\\d{4})-(\\d{2})-(\\d{2})[T ](\\d{2}):(\\d{2})(?::(\\d{2}))?$/.exec(value);
      if (!match) return NaN;
      const [, year, month, day, hour, minute, second = "00"] = match;
      const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second)));
      if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() !== Number(month) - 1 || date.getUTCDate() !== Number(day) || date.getUTCHours() !== Number(hour) || date.getUTCMinutes() !== Number(minute) || date.getUTCSeconds() !== Number(second)) return NaN;
      return date.getTime();
    };
    const startTime = parseDate(startsAt);
    const endTime = parseDate(endsAt);
    if (!title || !description || !discountRule || !Number.isFinite(startTime) || !Number.isFinite(endTime) || endTime <= startTime) return null;
    if (couponCode && !/^[A-Z0-9_-]{3,32}$/.test(couponCode)) return null;
    return { title, description, couponCode, discountRule, startsAt: startsAt.replace("T", " "), endsAt: endsAt.replace("T", " "), active: body.active === true, priority: Math.max(0, Math.min(999, Number(body.priority) || 0)) };
  };
  const ensureCouponExists = async (couponCode) => {
    if (!couponCode) return true;
    const [[coupon]] = await pool.execute("SELECT id FROM promo_coupons WHERE code=? LIMIT 1", [couponCode]);
    return Boolean(coupon);
  };

  app.get("/api/admin/spotlight-offers", adminNoStore, authenticate, asyncRoute(async (_req, res) => {
    const [rows] = await pool.execute("SELECT id,title,description,coupon_code,discount_rule,starts_at,ends_at,active,priority FROM storefront_spotlight_offers ORDER BY priority DESC,id DESC LIMIT 100");
    res.setHeader("Cache-Control", "no-store");
    res.json(rows);
  }));

  app.post("/api/admin/spotlight-offers", adminNoStore, authenticate, asyncRoute(async (req, res) => {
    const offer = validateOffer(req.body);
    if (!offer) return res.status(400).json({ erro: "Revise título, descrição, regra e período de validade." });
    if (!await ensureCouponExists(offer.couponCode)) return res.status(400).json({ erro: "O cupom informado não existe. Cadastre-o primeiro em Promoções e cupons." });
    await pool.execute("INSERT INTO storefront_spotlight_offers (title,description,coupon_code,discount_rule,starts_at,ends_at,active,priority,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())", [offer.title,offer.description,offer.couponCode,offer.discountRule,offer.startsAt,offer.endsAt,offer.active,offer.priority]);
    res.status(201).json({ success: true });
  }));

  app.put("/api/admin/spotlight-offers/:id", adminNoStore, authenticate, asyncRoute(async (req, res) => {
    const id = positiveId(req.params.id);
    const offer = validateOffer(req.body);
    if (!id || !offer) return res.status(400).json({ erro: "Revise os dados da oferta." });
    if (!await ensureCouponExists(offer.couponCode)) return res.status(400).json({ erro: "O cupom informado não existe. Cadastre-o primeiro em Promoções e cupons." });
    await pool.execute("UPDATE storefront_spotlight_offers SET title=?,description=?,coupon_code=?,discount_rule=?,starts_at=?,ends_at=?,active=?,priority=?,updated_at=UTC_TIMESTAMP() WHERE id=?", [offer.title,offer.description,offer.couponCode,offer.discountRule,offer.startsAt,offer.endsAt,offer.active,offer.priority,id]);
    res.json({ success: true });
  }));

  app.delete("/api/admin/spotlight-offers/:id", adminNoStore, authenticate, asyncRoute(async (req, res) => {
    const id = positiveId(req.params.id);
    if (!id) return res.status(400).json({ erro: "Oferta inválida." });
    await pool.execute("DELETE FROM storefront_spotlight_offers WHERE id=?", [id]);
    res.json({ success: true });
  }));
};
