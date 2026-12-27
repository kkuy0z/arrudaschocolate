"use strict";

const jwt = require("jsonwebtoken");

const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const reviewsHomeLimit = Math.max(1, Math.min(6, Number(process.env.REVIEWS_HOME_LIMIT) || 6));
const cleanText = (value, max) => String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const positiveId = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : 0;
const isMissingReviewSchema = (error) => ["ER_NO_SUCH_TABLE","ER_BAD_FIELD_ERROR"].includes(String(error?.code || ""));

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
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    // Prioridade positiva define o destaque editorial; sem ela, ofertas ativas válidas entram como fallback determinístico.
    const [editorialOffers] = await pool.execute(
      "SELECT id,title,description,coupon_code,discount_rule,starts_at,ends_at,priority FROM storefront_spotlight_offers WHERE active=TRUE AND starts_at<=UTC_TIMESTAMP() AND ends_at>UTC_TIMESTAMP() AND (coupon_code IS NULL OR EXISTS (SELECT 1 FROM promo_coupons c WHERE c.code=storefront_spotlight_offers.coupon_code AND c.active=TRUE AND (c.starts_at IS NULL OR c.starts_at<=UTC_TIMESTAMP()) AND (c.expires_at IS NULL OR c.expires_at>UTC_TIMESTAMP()))) ORDER BY priority DESC,starts_at ASC,id DESC LIMIT 6"
    );
    // O formulário atual de Gestão comercial grava em promo_offers, não em storefront_spotlight_offers.
    // Incluímos essas ofertas ativas na home; promoções editoriais com prioridade positiva continuam em primeiro lugar.
    const [commercialOffers] = await pool.execute(
      "SELECT id,name,target_type,product_id,category_id,discount_type,value,promo_price,starts_at,ends_at FROM promo_offers WHERE active=1 AND (starts_at IS NULL OR starts_at<=UTC_TIMESTAMP()) AND (ends_at IS NULL OR ends_at>=UTC_TIMESTAMP()) ORDER BY id DESC LIMIT 6"
    );
    const [activeCoupons] = await pool.execute(
      "SELECT c.id,c.code,c.type,c.value,c.min_order_value,c.starts_at,c.expires_at FROM promo_coupons c WHERE c.active=1 AND (c.starts_at IS NULL OR c.starts_at<=UTC_TIMESTAMP()) AND (c.expires_at IS NULL OR c.expires_at>=UTC_TIMESTAMP()) AND (c.total_limit IS NULL OR (SELECT COUNT(*) FROM promo_coupon_redemptions r WHERE r.coupon_id=c.id)<c.total_limit) ORDER BY (c.expires_at IS NULL) ASC,c.expires_at ASC,c.id DESC LIMIT 3"
    );
    const formatMoney = (value) => Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    const [catalogPrices] = await pool.execute(
      "SELECT id,preco,categoria_id FROM produtos WHERE disponivel=TRUE ORDER BY id LIMIT 500"
    );
    const priceByProduct = new Map(catalogPrices.map((product) => [Number(product.id), Number(product.preco)]));
    const [comboItems] = await pool.execute(
      "SELECT oi.offer_id,oi.product_id,oi.quantity FROM promo_offer_items oi INNER JOIN promo_offers o ON o.id=oi.offer_id WHERE o.active=1 AND o.target_type='combo' AND (o.starts_at IS NULL OR o.starts_at<=UTC_TIMESTAMP()) AND (o.ends_at IS NULL OR o.ends_at>=UTC_TIMESTAMP()) ORDER BY oi.offer_id,oi.product_id LIMIT 500"
    );
    const comboOriginalByOffer = new Map();
    for (const item of comboItems) {
      const original = priceByProduct.get(Number(item.product_id));
      if (!(original > 0)) continue;
      comboOriginalByOffer.set(Number(item.offer_id), (comboOriginalByOffer.get(Number(item.offer_id)) || 0) + original * Math.max(1, Number(item.quantity) || 1));
    }
    const mappedCommercialOffers = commercialOffers.map((offer) => {
      let discountRule = "Condição especial disponível no período da oferta.";
      if (offer.target_type === "combo") discountRule = "Combo por " + formatMoney(offer.promo_price) + ".";
      else if (offer.discount_type === "percent") discountRule = Number(offer.value).toLocaleString("pt-BR") + "% de desconto.";
      else if (offer.discount_type === "fixed") discountRule = formatMoney(offer.value) + " de desconto por unidade.";
      else if (offer.discount_type === "price") discountRule = "Preço promocional: " + formatMoney(offer.value) + ".";
      const target = offer.target_type === "all" ? "Válida para a loja" : offer.target_type === "product" ? "Oferta de produto" : offer.target_type === "category" ? "Oferta de categoria" : "Oferta especial";
      let originalPrice = null, currentPrice = null;
      if (offer.target_type === "combo") {
        const original = comboOriginalByOffer.get(Number(offer.id));
        const promotional = Number(offer.promo_price);
        if (Number.isFinite(original) && original > promotional && promotional > 0) { originalPrice = original; currentPrice = promotional; }
      } else {
        const eligible = catalogPrices.filter((product) =>
          offer.target_type === "all" ||
          (offer.target_type === "product" && Number(product.id) === Number(offer.product_id)) ||
          (offer.target_type === "category" && Number(product.categoria_id) === Number(offer.category_id))
        );
        for (const product of eligible) {
          const original = Number(product.preco);
          let promotional = original;
          if (offer.discount_type === "percent") promotional = original * (1 - Math.min(100, Math.max(0, Number(offer.value))) / 100);
          else if (offer.discount_type === "fixed") promotional = Math.max(0, original - Number(offer.value));
          else if (offer.discount_type === "price") promotional = Number(offer.value);
          promotional = Math.round((promotional + Number.EPSILON) * 100) / 100;
          if (original > 0 && promotional > 0 && promotional < original && (originalPrice === null || promotional < currentPrice)) {
            originalPrice = original; currentPrice = promotional;
          }
        }
      }
      const discountPercent = originalPrice !== null && currentPrice !== null
        ? Math.round((1 - currentPrice / originalPrice) * 100)
        : null;
      return {
        id: offer.id, title: offer.name, description: target, discount_rule: discountRule,
        coupon_code: null, starts_at: offer.starts_at, ends_at: offer.ends_at, source: "promo_offers",
        target_type: offer.target_type, discount_type: offer.discount_type, value: Number(offer.value || 0),
        promo_price: offer.promo_price === null ? null : Number(offer.promo_price),
        original_price: originalPrice, current_price: currentPrice, discount_percent: discountPercent
      };
    });
    const pricedCommercialOffers = mappedCommercialOffers.filter((offer) =>
      Number(offer.original_price) > Number(offer.current_price) && Number(offer.current_price) > 0
    );
    const unpricedCommercialOffers = mappedCommercialOffers.filter((offer) =>
      !(Number(offer.original_price) > Number(offer.current_price) && Number(offer.current_price) > 0)
    );
    const featuredEditorial = editorialOffers.filter((offer) => Number(offer.priority) > 0);
    const fallbackEditorial = editorialOffers.filter((offer) => Number(offer.priority) <= 0);
    // Ofertas comerciais com preços comparáveis vêm primeiro para que o banner e os cards
    // priorizem dados reais "De/Por"; ofertas editoriais sem campos de preço seguem como fallback.
    const offers = [...pricedCommercialOffers, ...featuredEditorial, ...unpricedCommercialOffers, ...fallbackEditorial].slice(0, 3);
    let reviewSummary = { total: 0, average: 0 };
    let reviews = [];
    try {
      const [[summary]] = await pool.execute("SELECT COUNT(*) AS total,ROUND(AVG(rating),1) AS average FROM storefront_reviews WHERE status='approved'");
      reviewSummary = { total: Number(summary?.total || 0), average: Number(summary?.average || 0) };
      const [featuredRows] = await pool.execute(
        "SELECT r.id,r.rating,r.comment,r.created_at,r.featured_order,p.codigo AS order_code,(SELECT LEFT(GROUP_CONCAT(DISTINCT pi.produto_nome ORDER BY pi.id SEPARATOR ', '),100) FROM pedido_itens pi WHERE pi.pedido_id=r.order_id) AS item_summary,CONCAT(LEFT(SUBSTRING_INDEX(c.nome,' ',1),1),'.') AS customer_initials FROM storefront_reviews r LEFT JOIN clientes c ON c.id=r.customer_id LEFT JOIN pedidos p ON p.id=r.order_id WHERE r.status='approved' AND r.featured_on_home=TRUE ORDER BY r.featured_order ASC,r.approved_at DESC,r.id DESC LIMIT ?",
        [reviewsHomeLimit]
      );
      reviews = featuredRows;
    } catch (error) {
      if (!isMissingReviewSchema(error)) throw error;
    }
    res.json({ offers, coupons: activeCoupons, reviews, review_summary: reviewSummary });
  }));

  app.get("/api/storefront/orders/:code/review", customerAuth, asyncRoute(async (req, res) => {
    const orderCode = cleanText(req.params.code, 40);
    if (!orderCode) return res.status(400).json({ erro: "Pedido inválido." });
    const [[order]] = await pool.execute(
      "SELECT id,codigo,delivery_status FROM pedidos WHERE codigo=? AND cliente_id=? AND origem='site' LIMIT 1",
      [orderCode, req.customer.id]
    );
    if (!order) return res.status(404).json({ erro: "Pedido não encontrado nesta conta." });
    if (order.delivery_status !== "delivered") return res.status(409).json({ erro: "A avaliação fica disponível depois da confirmação do recebimento." });
    const [[existing]] = await pool.execute("SELECT id,status FROM storefront_reviews WHERE order_id=? LIMIT 1", [order.id]);
    const [[items]] = await pool.execute(
      "SELECT LEFT(GROUP_CONCAT(DISTINCT produto_nome ORDER BY id SEPARATOR ', '),100) AS item_summary FROM pedido_itens WHERE pedido_id=?",
      [order.id]
    );
    res.setHeader("Cache-Control", "no-store");
    res.json({ eligible: true, already_submitted: Boolean(existing), review_status: existing?.status || null, order_code: order.codigo, item_summary: items?.item_summary || "Pedido da loja online" });
  }));

  app.post("/api/storefront/reviews", customerAuth, asyncRoute(async (req, res) => {
    const orderCode = cleanText(req.body?.order_code, 40);
    const rating = Number(req.body?.rating);
    const rawComment = cleanText(req.body?.comment, 501);
    if (!orderCode || !Number.isInteger(rating) || rating < 1 || rating > 5 || (rawComment && (rawComment.length < 8 || rawComment.length > 500))) {
      return res.status(400).json({ erro: "Informe o pedido, uma nota de 1 a 5 e, se desejar, um comentário de 8 a 500 caracteres." });
    }
    const comment = rawComment || null;
    const [[order]] = await pool.execute(
      "SELECT id FROM pedidos WHERE codigo=? AND cliente_id=? AND origem='site' AND delivery_status='delivered' LIMIT 1",
      [orderCode, req.customer.id]
    );
    if (!order) return res.status(409).json({ erro: "Só é possível avaliar um pedido após confirmar o recebimento." });
    try {
      await pool.execute(
        "INSERT INTO storefront_reviews (order_id,customer_id,rating,comment,status,featured_on_home,featured_order,created_at) VALUES (?,?,?,?,'pending',FALSE,0,UTC_TIMESTAMP())",
        [order.id, req.customer.id, rating, comment]
      );
    } catch (error) {
      if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ erro: "Este pedido já possui uma avaliação." });
      throw error;
    }
    res.setHeader("Cache-Control", "no-store");
    res.status(201).json({ status: "pending", featured_on_home: false, message: "Avaliação enviada para curadoria." });
  }));

  const adminNoStore = (_req, res, next) => { res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate"); res.setHeader("Pragma", "no-cache"); res.setHeader("Expires", "0"); res.setHeader("Surrogate-Control", "no-store"); next(); };

  app.get("/api/admin/reviews", adminNoStore, authenticate, asyncRoute(async (req, res) => {
    const requested = String(req.query.status || "");
    const status = ["pending", "approved", "rejected"].includes(requested) ? requested : "";
    const featuredFlag = req.query.featured_on_home ?? req.query.featured;
    const featuredOnly = requested === "featured_on_home" || featuredFlag === "true";
    const notFeaturedOnly = featuredFlag === "false";
    const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 50));
    const filters = [];
    const params = [];
    if (status) { filters.push("r.status=?"); params.push(status); }
    if (featuredOnly) filters.push("r.featured_on_home=TRUE");
    else if (notFeaturedOnly) filters.push("r.featured_on_home=FALSE");
    const where = filters.length ? "WHERE " + filters.join(" AND ") : "";
    params.push(limit);
    try {
      const [rows] = await pool.execute(
        `SELECT r.id,r.order_id,r.rating,r.comment,r.status,r.featured_on_home,r.featured_order,r.created_at,r.approved_at,c.nome AS customer_name,p.codigo AS order_code,(SELECT LEFT(GROUP_CONCAT(DISTINCT pi.produto_nome ORDER BY pi.id SEPARATOR ', '),100) FROM pedido_itens pi WHERE pi.pedido_id=r.order_id) AS item_summary FROM storefront_reviews r LEFT JOIN clientes c ON c.id=r.customer_id LEFT JOIN pedidos p ON p.id=r.order_id ${where} ORDER BY FIELD(r.status,'pending','approved','rejected'),r.created_at DESC LIMIT ?`,
        params
      );
      return res.json(rows);
    } catch (error) {
      if (!isMissingReviewSchema(error)) throw error;
      return res.json([]);
    }
  }));

  app.patch("/api/admin/reviews/:id/moderation", adminNoStore, authenticate, asyncRoute(async (req, res) => {
    const id = positiveId(req.params.id);
    const status = String(req.body?.status || "");
    if (!id || !["approved", "rejected"].includes(status)) return res.status(400).json({ erro: "Ação de moderação inválida." });
    await pool.execute(
      "UPDATE storefront_reviews SET status=?,featured_on_home=IF(?='approved',featured_on_home,FALSE),featured_order=IF(?='approved',featured_order,0),approved_at=IF(?='approved',COALESCE(approved_at,UTC_TIMESTAMP()),NULL),moderated_by=? WHERE id=?",
      [status, status, status, status, req.admin?.id || null, id]
    );
    res.json({ success: true });
  }));

  app.patch("/api/admin/reviews/:id/featured", adminNoStore, authenticate, asyncRoute(async (req, res) => {
    const id = positiveId(req.params.id);
    const featured = req.body?.featured_on_home === true;
    const featuredOrder = Math.max(1, Math.min(reviewsHomeLimit, Number(req.body?.featured_order) || 1));
    if (!id) return res.status(400).json({ erro: "Avaliação inválida." });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[review]] = await connection.execute(
        "SELECT id,status,featured_on_home FROM storefront_reviews WHERE id=? FOR UPDATE",
        [id]
      );
      if (!review || review.status !== "approved") {
        await connection.rollback();
        return res.status(409).json({ erro: "A avaliação precisa estar aprovada antes de ser destacada." });
      }
      if (featured && !review.featured_on_home) {
        await connection.execute("SELECT id FROM storefront_reviews WHERE status='approved' ORDER BY id LIMIT 1 FOR UPDATE");
        const [[count]] = await connection.execute("SELECT COUNT(*) AS total FROM storefront_reviews WHERE status='approved' AND featured_on_home=TRUE");
        if (Number(count?.total || 0) >= reviewsHomeLimit) {
          await connection.rollback();
          return res.status(409).json({ erro: "O limite de " + reviewsHomeLimit + " avaliações em destaque foi atingido. Remova uma antes de adicionar outra." });
        }
      }
      await connection.execute(
        "UPDATE storefront_reviews SET featured_on_home=?,featured_order=? WHERE id=? AND status='approved'",
        [featured, featured ? featuredOrder : 0, id]
      );
      await connection.commit();
      res.json({ success: true, featured_on_home: featured, featured_order: featured ? featuredOrder : 0 });
    } catch (error) {
      try { await connection.rollback(); } catch {}
      throw error;
    } finally {
      connection.release();
    }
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
      const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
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
