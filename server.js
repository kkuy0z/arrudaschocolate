require("dotenv").config();

const express = require("express");
const http = require("http");
const createRealtimeHub = require("./server/modules/realtime");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const mysql = require("mysql2/promise");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const path = require("path");
const { randomUUID, randomBytes, createHash, createHmac } = require("crypto");
const adminSecurity = require("./server/modules/admin-security");
const registerAdminAudit = require("./server/modules/audit-log");
const registerPushNotifications = require("./server/modules/push-notifications");
const fs = require("fs");
const multer = require("multer");

const app = express();

// Logs estruturados sem query string, corpo, cookies ou cabeçalhos de autenticação.
app.use((req, res, next) => {
  const requestId = randomUUID();
  const startedAt = process.hrtime.bigint();
  req.requestId = requestId;
  res.setHeader("X-Request-Id", requestId);
  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    if (durationMs >= 500 || res.statusCode >= 500) {
      console.log(JSON.stringify({ level: res.statusCode >= 500 ? "warn" : "info", event: "slow_http_request", requestId, method: req.method, path: req.path, status: res.statusCode, durationMs: Math.round(durationMs * 100) / 100 }));
    }
  });
  next();
});

// Consolida HTTP/domínio raiz no endereço público canônico da loja.
// A URL original (caminho e query string) é preservada no redirecionamento.
app.use((req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  const host = String(req.headers.host || "").toLowerCase().split(":")[0];
  const forwardedProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
  if (host === "arrudaschocolates.com.br") {
    return res.redirect(301, "https://www.arrudaschocolates.com.br" + req.originalUrl);
  }
  if (host === "www.arrudaschocolates.com.br" && forwardedProto === "http") {
    return res.redirect(301, "https://www.arrudaschocolates.com.br" + req.originalUrl);
  }
  if (req.path === "/cardapio.html" && req.query.checkout === "1") {
    res.setHeader("X-Robots-Tag", "noindex, follow");
  }
  next();
});

// Por padrão, não confia em cabeçalhos de encaminhamento enviados pelo cliente.
// Configure TRUST_PROXY_HOPS somente se a origem estiver protegida para aceitar
// conexões exclusivamente do proxy confiável correspondente.
const configuredProxyHops = String(process.env.TRUST_PROXY_HOPS || "").trim();
const trustProxyHops = /^[1-5]$/.test(configuredProxyHops) ? Number(configuredProxyHops) : 0;
app.set("trust proxy", trustProxyHops || false);
const port = Number(process.env.PORT || 3000);
const jwtSecret = process.env.JWT_SECRET;

if (!jwtSecret || jwtSecret.length < 32) {
  throw new Error(
    "Defina JWT_SECRET com pelo menos 32 caracteres no arquivo .env.",
  );
}

const pool = mysql.createPool({
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "arrudas_chocolates",
  waitForConnections: true,
  connectionLimit: Math.max(2, Math.min(4, Number(process.env.DB_POOL_LIMIT || 3))),
  maxIdle: 2,
  idleTimeout: 60000,
  connectTimeout: 8000,
  queueLimit: 20,
  charset: "utf8mb4",
  ssl: process.env.DB_SSL === "true"
    ? { minVersion: "TLSv1.2" }
    : undefined,
});

const normalizeOrigin = (value) => {
  try {
    return new URL(String(value || "").trim()).origin;
  } catch {
    return "";
  }
};
const createCsrfProtection = require("./server/modules/csrf-protection");
const allowedOrigins = new Set([
  ...String(process.env.CORS_ORIGIN || "")
    .split(",")
    .map(normalizeOrigin)
    .filter(Boolean),
  "https://www.arrudaschocolates.com.br",
  "https://arrudaschocolates.com.br",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:3001",
  "http://127.0.0.1:3001",
]);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net", "https://cdnjs.cloudflare.com", "https://www.googletagmanager.com"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
        imgSrc: ["'self'", "data:", "https:"],
        connectSrc: ["'self'", "wss://www.arrudaschocolates.com.br", "wss://arrudaschocolates.com.br", "ws://localhost:3000", "ws://127.0.0.1:3000", "https://www.google-analytics.com", "https://analytics.google.com", "https://region1.google-analytics.com"],
        frameSrc: ["'self'"],
      },
    },
  }),
);
app.use(
  cors({
    origin: (origin, callback) => {
      // Permite requisições sem origem, como ferramentas locais.
      if (!origin) {
        return callback(null, true);
      }

      const normalizedOrigin = normalizeOrigin(origin);
      if (normalizedOrigin && allowedOrigins.has(normalizedOrigin)) {
        return callback(null, true);
      }

      return callback(Object.assign(
        new Error("Origem não autorizada pelo CORS."),
        { status: 403, code: "CORS_ORIGIN_DENIED" },
      ));
    },
    credentials: true,
  }),
);

// Protege operações que alteram estado contra requisições iniciadas por outros sites.
// Webhooks de terceiros usam validação própria por assinatura.
app.use(createCsrfProtection(allowedOrigins));

app.use(express.json({
  limit: "10mb",
  // Atribui o buffer já recebido pelo body-parser sem duplicá-lo na RAM.
  // A assinatura HMAC dos webhooks usa estes bytes exatamente como chegaram.
  verify: (req, _res, buffer) => {
    if (req.path.startsWith("/api/webhooks/") || req.path.startsWith("/api/channels/")) req.rawBody = buffer;
  },
}));
// Pedidos, pagamentos e sessões são sempre dinâmicos: bloquear cache em qualquer camada.
app.use((req, res, next) => {
  if (req.path.startsWith("/api/")) {
    const originalSetHeader = res.setHeader.bind(res);
    res.setHeader = (name, value) => {
      if (String(name).toLowerCase() === "cache-control") {
        value = "no-store, no-cache, must-revalidate, proxy-revalidate";
      }
      return originalSetHeader(name, value);
    };
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.setHeader("Surrogate-Control", "no-store");
  }
  next();
});
// Recursos com query de versão podem ser armazenados por longo prazo.
// HTML e arquivos sem versão continuam revalidáveis para evitar conteúdo obsoleto.
app.use((req, res, next) => {
  res.locals.acVersionedAsset = Boolean(
    req.query?.v && /^[a-zA-Z0-9._-]{6,80}$/.test(String(req.query.v)),
  );
  next();
});
// /uploads permanece somente para compatibilidade com arquivos antigos.
const uploadDir = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, "uploads"));
const staticOptions = {
  etag: true,
  lastModified: true,
  setHeaders(res, filePath) {
    const extension = path.extname(filePath).toLowerCase();
    const versionedAsset = res.locals.acVersionedAsset &&
      [".js", ".mjs", ".css", ".svg", ".woff", ".woff2"].includes(extension);
    const uploadedOrBrandImage =
      filePath.includes(path.join("src", "assets")) ||
      filePath.includes(path.join("uploads"));
    if (versionedAsset) {
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    } else if (uploadedOrBrandImage && /\.(?:avif|webp|png|jpe?g|svg)$/i.test(filePath)) {
      res.setHeader("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800");
    } else {
      res.setHeader("Cache-Control", "no-cache, must-revalidate");
    }
  },
};
app.use("/assets", express.static(path.join(__dirname, "src", "assets"), staticOptions));
app.use("/uploads", express.static(uploadDir, {
  ...staticOptions,
  setHeaders(res) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", "inline");
    res.setHeader("Cache-Control", "public, max-age=86400");
  },
}));

// Documentos HTML nunca podem ser armazenados pelo navegador, proxy ou CDN.
// O wrapper impede que sendFile ou outra rota sobrescreva a política no-store.
app.use((req, res, next) => {
  const acceptsHtml = String(req.headers.accept || "").toLowerCase().includes("text/html");
  const isDocument = (req.method === "GET" || req.method === "HEAD") &&
    (acceptsHtml || req.path === "/" || /\.html?$/i.test(req.path) || req.path.startsWith("/admin"));
  if (!isDocument) return next();

  const originalSetHeader = res.setHeader.bind(res);
  const documentHeaders = {
    "cache-control": "no-store, no-cache, must-revalidate, proxy-revalidate",
    "pragma": "no-cache",
    "expires": "0",
    "surrogate-control": "no-store",
    "cdn-cache-control": "no-store"
  };
  res.setHeader = (name, value) => {
    const key = String(name).toLowerCase();
    return originalSetHeader(name, Object.prototype.hasOwnProperty.call(documentHeaders, key) ? documentHeaders[key] : value);
  };
  for (const [name, value] of Object.entries(documentHeaders)) originalSetHeader(name, value);
  next();
});

// Página inicial original da loja.
app.get("/", (_req, res) => res.sendFile(path.join(__dirname, "src", "public", "inicio", "index.html")));

// URL antiga do cardápio: consolida o endereço legado no caminho público canônico.
app.get("/inicio/cardapio.html", (_req, res) => res.redirect(301, "/cardapio.html"));

// Cardápio com conteúdo inicial renderizado no servidor para rastreadores e clientes sem JS.
app.get("/cardapio.html", async (_req, res) => {
  try {
    const [products] = await pool.execute(
      "SELECT p.id, p.nome, p.slug, p.descricao, p.preco, p.imagem, p.destaque, p.ordem, p.unitario, p.opcoes, p.preco_promocional, p.quantidade_minima_promocional, c.nome AS categoria_nome, fi.ingredients, fi.allergens, fi.cross_contact, fi.contains_gluten, fi.contains_lactose, fi.net_weight, fi.quantity_description, fi.storage_instructions, fi.shelf_life_description, fi.reviewed_at AS food_information_reviewed_at FROM produtos p LEFT JOIN categorias c ON c.id = p.categoria_id LEFT JOIN product_food_information fi ON fi.product_id=p.id WHERE p.disponivel = TRUE ORDER BY p.destaque DESC, p.ordem, p.nome",
    );
    const file = await fs.promises.readFile(
      path.join(__dirname, "src", "public", "cardapio.html"),
      "utf8",
    );
    const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[char]);
    const formatPrice = (value) => Number(value || 0).toLocaleString("pt-BR", {
      style: "currency", currency: "BRL",
    });
    const markup = products.map((product, index) => {
      const name = escapeHtml(product.nome);
      const description = escapeHtml(product.descricao || "Preparado artesanalmente para você.");
      const category = escapeHtml(product.categoria_nome || "Especialidade");
      const imagePath = String(product.imagem || "").trim();
      const image = /^(?:\/assets\/|\/uploads\/|\/api\/images\/[0-9a-f-]{36}$|https:\/\/)/i.test(imagePath)
        ? '<img src="' + escapeHtml(imagePath) + '" width="640" height="736" alt="' + name + '" loading="' + (index < 3 ? "eager" : "lazy") + '" decoding="async">'
        : '<span class="no-photo">Arruda\'s Chocolates</span>';
      const hasPrice = Number(product.preco) > 0;
      const price = hasPrice
        ? formatPrice(product.preco) + (product.unitario ? "<small>por unidade</small>" : "")
        : "Preço a confirmar";
      const promotion = Number(product.preco_promocional) > 0 &&
        Number(product.quantidade_minima_promocional) > 0
        ? "<small>" + formatPrice(product.preco_promocional) + " cada a partir de " + Number(product.quantidade_minima_promocional) + " unidades</small>"
        : "";
      const foodDisclosure = product.food_information_reviewed_at ? [
        product.ingredients ? "<small><strong>Ingredientes:</strong> " + escapeHtml(product.ingredients) + "</small>" : "",
        product.allergens ? "<small><strong>Alergênicos:</strong> contém " + escapeHtml(product.allergens) + "</small>" : "",
        product.cross_contact ? "<small><strong>Pode conter por contato cruzado:</strong> " + escapeHtml(product.cross_contact) + "</small>" : "",
        product.contains_gluten === 1 ? "<small><strong>Glúten:</strong> contém</small>" : product.contains_gluten === 0 ? "<small><strong>Glúten:</strong> não identificado na composição declarada</small>" : "",
        product.contains_lactose === 1 ? "<small><strong>Lactose:</strong> contém</small>" : product.contains_lactose === 0 ? "<small><strong>Lactose:</strong> não identificada na composição declarada</small>" : "",
        product.net_weight ? "<small><strong>Quantidade:</strong> " + escapeHtml(product.net_weight) + " g</small>" : product.quantity_description ? "<small><strong>Quantidade:</strong> " + escapeHtml(product.quantity_description) + "</small>" : "",
        product.storage_instructions ? "<small><strong>Conservação:</strong> " + escapeHtml(product.storage_instructions) + "</small>" : "",
        product.shelf_life_description ? "<small><strong>Validade:</strong> " + escapeHtml(product.shelf_life_description) + "</small>" : "",
      ].filter(Boolean).join("") : "";
      let hasOptions = false;
      try {
        const options = typeof product.opcoes === "string" ? JSON.parse(product.opcoes) : product.opcoes;
        hasOptions = (Array.isArray(options?.groups) && options.groups.length > 0) ||
          (Array.isArray(options?.packages) && options.packages.length > 0);
      } catch {}
      return '<article class="card"><div class="photo">' + image +
        (product.destaque ? '<span class="product-badge">Destaque da casa</span>' : "") +
        '</div><div class="card-body"><div class="product-category">' + category +
        '</div><h3>' + name + '</h3><p class="description">' + description +
        '</p><div class="product-bottom"><div class="price">' + price + promotion +
        (hasOptions ? "<small>Escolha uma opção ao adicionar</small>" : "") +
        foodDisclosure +
        "</div></div></div></article>";
    }).join("");
    const emptyMarkup = '<div class="empty"><strong>Nosso cardápio está sendo atualizado.</strong>Volte em breve para conhecer nossos produtos.</div>';
    let html = file.replace(
      /<section class="grid" id="products">[\s\S]*?<\/section>/,
      '<section class="grid" id="products" data-server-rendered-catalog="true">' + (markup || emptyMarkup) + "</section>",
    );
    html = html.replace(
      /(<div class="results-count" id="resultCount"[^>]*>)[\s\S]*?(<\/div>)/,
      "$1<strong>" + products.length + "</strong> " +
        (products.length === 1 ? "produto disponível" : "produtos disponíveis") + "$2",
    );
    const itemList = {
      "@context": "https://schema.org",
      "@type": "ItemList",
      "name": "Cardápio Arruda's Chocolates",
      "numberOfItems": products.length,
      "itemListElement": products.map((product, index) => ({
        "@type": "ListItem",
        "position": index + 1,
        "name": String(product.nome || ""),
      })),
    };
    const jsonLd = JSON.stringify(itemList).replace(/</g, "\\u003c");
    html = html.replace("</head>", '<script type="application/ld+json">' + jsonLd + "</script>\n</head>");
    res.setHeader("Cache-Control", "no-cache, must-revalidate");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.send(html);
  } catch (error) {
    console.warn("[SEO] Renderização inicial do cardápio indisponível:", error.message);
    return res.sendFile(path.join(__dirname, "src", "public", "cardapio.html"));
  }
});

// Sessões de painel são verificadas antes de servir qualquer HTML privado.
function readSessionCookie(req, name) {
  const prefix = name + "=";
  const item = String(req.headers.cookie || "").split(";").map(value => value.trim()).find(value => value.startsWith(prefix));
  if (!item) return "";
  try { return decodeURIComponent(item.slice(prefix.length)); } catch { return ""; }
}
function setNoStore(res) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  res.setHeader("Surrogate-Control", "no-store");
}
function appendSessionCookie(res, value) {
  const current = res.getHeader("Set-Cookie");
  res.setHeader("Set-Cookie", current ? [...(Array.isArray(current) ? current : [current]), value] : value);
}
function setAdminSessionCookie(res, token) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  appendSessionCookie(res, "arruda_admin_session=" + encodeURIComponent(token) + "; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800" + secure);
}
function clearAdminSessionCookie(res) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  appendSessionCookie(res, "arruda_admin_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0" + secure);
}
async function readAdminSession(req) {
  const token = readSessionCookie(req, "arruda_admin_session");
  if (!token) return null;
  try {
    const payload = jwt.verify(token, jwtSecret);
    if (payload.role !== "admin" || !Number.isSafeInteger(Number(payload.id)) || !payload.jti) return null;
    const jtiHash = createHash("sha256").update(String(payload.jti)).digest("hex");
    const [[session]] = await pool.execute("SELECT id FROM admin_sessions WHERE jti_hash=? AND admin_id=? AND revoked_at IS NULL AND expires_at>UTC_TIMESTAMP() LIMIT 1", [jtiHash, Number(payload.id)]);
    if (!session) return null;
    const [rows] = await pool.execute("SELECT id,nome,email,perfil FROM administradores WHERE id=? AND ativo=TRUE LIMIT 1", [Number(payload.id)]);
    return rows[0] ? { ...payload, id: Number(payload.id), email: rows[0].email, nome: rows[0].nome, perfil: rows[0].perfil || "proprietario" } : null;
  } catch { return null; }
}
async function readCustomerSession(req) {
  const token = readSessionCookie(req, "arruda_customer_session");
  if (!token) return null;
  try {
    const payload = jwt.verify(token, jwtSecret);
    if (payload.role !== "customer" || !Number.isSafeInteger(Number(payload.id)) || !payload.jti) return null;
    const [[session]] = await pool.execute(
      "SELECT jti FROM storefront_customer_sessions WHERE jti=? AND cliente_id=? AND revoked_at IS NULL AND expires_at>UTC_TIMESTAMP() LIMIT 1",
      [String(payload.jti), Number(payload.id)],
    );
    if (!session) return null;
    const [[customer]] = await pool.execute(
      "SELECT id,nome,email FROM clientes WHERE id=? AND ativo=TRUE LIMIT 1",
      [Number(payload.id)],
    );
    return customer ? { ...customer, role: "customer" } : null;
  } catch { return null; }
}

registerPushNotifications(app, pool, readAdminSession, readCustomerSession);

app.get("/minha-conta.html", async (req, res, next) => {
  setNoStore(res);
  // O retorno do OAuth precisa trocar o código de uso único antes de existir cookie.
  if (req.query.google_code || req.query.auth_error) {
    return res.sendFile(path.join(__dirname, "src", "public", "minha-conta.html"));
  }
  try {
    const customer = await readCustomerSession(req);
    const params = new URLSearchParams(req.query);
    const expectedState = customer ? "customer" : "login";
    if (params.get("auth") !== expectedState) {
      params.set("auth", expectedState);
      return res.redirect(302, "/minha-conta.html?" + params.toString());
    }
    return res.sendFile(path.join(__dirname, "src", "public", "minha-conta.html"));
  } catch (error) { next(error); }
});

app.get(["/admin", "/admin/", "/admin/index.html", "/admin/login"], async (req, res, next) => {
  setNoStore(res);
  try {
    const admin = await readAdminSession(req);
    const loginPath = req.path === "/admin/login";
    if (admin && loginPath) return res.redirect(302, "/admin/");
    if (!admin && !loginPath) return res.redirect(302, "/admin/login");
    return res.sendFile(path.join(__dirname, "src", "public", "admin", "index.html"));
  } catch (error) { next(error); }
});

app.get(["/admin/promocoes.html", "/admin/avaliacoes.html"], async (req, res, next) => {
  setNoStore(res);
  try {
    if (!await readAdminSession(req)) return res.redirect(302, "/admin/login");
    return res.redirect(302, "/admin/gestao.html?tab=" + (req.path === "/admin/avaliacoes.html" ? "reviews" : "coupons"));
  } catch (error) { next(error); }
});
app.get(["/admin/pedidos.html", "/admin/pix-confirmacao.html", "/admin/gestao.html"], async (req, res, next) => {
  setNoStore(res);
  try {
    if (!await readAdminSession(req)) return res.redirect(302, "/admin/login");
    const file = req.path === "/admin/gestao.html" ? "admin/gestao.html" : req.path.slice(1);
    return res.sendFile(path.join(__dirname, "src", "public", file));
  } catch (error) { next(error); }
});


const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { erro: "Muitas tentativas. Aguarde alguns minutos." },
});

async function autenticar(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : readSessionCookie(req, "arruda_admin_session");
  if (!token) return res.status(401).json({ erro: "Autenticação necessária." });
  try {
    const payload = jwt.verify(token, jwtSecret);
    if (payload.role !== "admin" || !Number.isSafeInteger(Number(payload.id))) {
      return res.status(403).json({ erro: "Permissão insuficiente." });
    }
    if (!payload.jti) return res.status(401).json({ erro: "Sessão antiga. Entre novamente." });
    const jtiHash = createHash("sha256").update(String(payload.jti)).digest("hex");
    const [[session]] = await pool.execute("SELECT id FROM admin_sessions WHERE jti_hash=? AND admin_id=? AND revoked_at IS NULL AND expires_at>UTC_TIMESTAMP() LIMIT 1", [jtiHash, Number(payload.id)]);
    if (!session) return res.status(401).json({ erro: "Sessão encerrada ou expirada. Entre novamente." });
    const [rows] = await pool.execute("SELECT id,nome,email,perfil FROM administradores WHERE id = ? AND ativo = TRUE LIMIT 1", [Number(payload.id)]);
    if (!rows.length) return res.status(401).json({ erro: "Sessão inválida ou expirada." });
    req.admin = { ...payload, id: Number(payload.id), email: rows[0].email, nome: rows[0].nome, perfil: rows[0].perfil || "proprietario" };
    if (!adminSecurity.hasPermission(req.admin.perfil, req.method, req.path)) return res.status(403).json({ erro: "Seu perfil não tem permissão para esta operação." });
    next();
  } catch {
    return res.status(401).json({ erro: "Sessão inválida ou expirada." });
  }
}

registerAdminAudit(app, pool);

function slugify(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function validarProduto(body) {
  const nome = String(body.nome || "").trim();
  const preco = Number(body.preco);
  if (!nome || nome.length > 160) return "Informe um nome válido (até 160 caracteres).";
  if (!Number.isFinite(preco) || preco < 0) return "Informe um preço válido.";
  if (body.opcoes !== undefined && body.opcoes !== null) {
    let options = body.opcoes;
    if (typeof options === "string") { try { options = JSON.parse(options); } catch { return "As opções do produto devem conter JSON válido."; } }
    if (!options || typeof options !== "object" || Array.isArray(options)) return "As opções do produto devem ser um objeto JSON.";
    if (Buffer.byteLength(JSON.stringify(options), "utf8") > 16000) return "As opções do produto excedem o limite permitido.";
    if (options.groups !== undefined && (!Array.isArray(options.groups) || options.groups.length > 8)) return "Informe até 8 grupos de opções.";
    for (const group of options.groups || []) {
      if (!group || typeof group.key !== "string" || !group.key.trim() || !Array.isArray(group.options) || !group.options.length || group.options.length > 40) return "Cada grupo precisa de uma chave e de 1 a 40 opções.";
      const values = new Set();
      for (const option of group.options) {
        const value = String(option?.value ?? option?.label ?? "").trim();
        const label = String(option?.label ?? option?.value ?? "").trim();
        if (!value || !label || value.length > 120 || label.length > 120 || values.has(value)) return "Há opções inválidas ou duplicadas em um grupo.";
        values.add(value);
      }
    }
    if (options.tiers !== undefined && (!Array.isArray(options.tiers) || options.tiers.length > 12)) return "Informe até 12 faixas de preço.";
    let previousMin = 0;
    for (const tier of [...(options.tiers || [])].sort((a,b)=>Number(a?.min)-Number(b?.min))) {
      const min = Number(tier?.min), unitPrice = Number(tier?.unitPrice);
      if (!Number.isInteger(min) || min < 1 || min <= previousMin || !Number.isFinite(unitPrice) || unitPrice < 0) return "As faixas de preço precisam ter quantidades inteiras crescentes e preços válidos.";
      previousMin = min;
    }
    if (options.packages !== undefined && (!Array.isArray(options.packages) || options.packages.length > 20)) return "Informe até 20 opções de pacote.";
  }
  return null;
}

function validarCategoria(body) {
  const nome = String(body.nome || "").trim();
  if (!nome || nome.length > 100)
    return "Informe um nome válido (até 100 caracteres).";
  return null;
}

app.get(["/health", "/api/health"], async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", banco: "conectado" });
  } catch {
    res.status(503).json({ status: "erro", banco: "indisponível" });
  }
});


const adminCodeLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 8, standardHeaders: "draft-7", legacyHeaders: false, message: { erro: "Muitas tentativas de código. Aguarde alguns minutos." } });
function maskAdminEmail(value) { const [name, domain] = String(value || "").split("@"); return (name ? name.slice(0, 1) + "***" : "***") + "@" + (domain || ""); }
async function sendAdminLoginCode(to, code) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error("O envio de e-mails não está configurado. Configure RESEND_API_KEY.");
  const from = process.env.RESEND_FROM || "Arruda's Chocolates <contato@arrudaschocolates.com.br>";
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject: "Código de acesso administrativo | Arruda's Chocolates",
      text: "Seu código de acesso é " + code + ". Ele expira em 5 minutos e só pode ser usado uma vez.",
      html: '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><body style="margin:0;padding:28px;background:#faf6f2;font-family:Arial,sans-serif;color:#23140d"><main style="max-width:480px;margin:auto;padding:28px;background:#fff;border:1px solid #eadfd5"><h1>Confirme seu acesso</h1><p>Seu código de segurança:</p><p style="font-size:32px;letter-spacing:9px;font-weight:bold;color:#5e8b7e">' + code + '</p><p>O código expira em 5 minutos e só pode ser usado uma vez.</p><p>Se você não tentou entrar, ignore esta mensagem.</p><p>Arruda&#39;s Chocolates</p></main></body></html>' }),
    signal: AbortSignal.timeout(10000)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(String(result.message || "Não foi possível enviar o código pelo e-mail.").slice(0, 200));
}
app.post("/api/admin/login", loginLimiter, async (req, res, next) => {
  setNoStore(res);
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const email = String(body.email || "").trim().toLowerCase();
    const senha = String(body.senha || "");
    if (!email || !senha) return res.status(400).json({ erro: "Informe e-mail e senha." });
    const [rows] = await pool.execute("SELECT id, nome, email, senha_hash, ativo FROM administradores WHERE email = ? LIMIT 1", [email]);
    const admin = rows[0];
    if (!admin || !admin.ativo || !(await bcrypt.compare(senha, admin.senha_hash))) return res.status(401).json({ erro: "E-mail ou senha inválidos." });
    const code = String(randomBytes(4).readUInt32BE(0) % 1000000).padStart(6, "0");
    await pool.execute("DELETE FROM admin_login_challenges WHERE (expires_at < UTC_TIMESTAMP() - INTERVAL 30 DAY) OR (consumed_at IS NOT NULL AND consumed_at < UTC_TIMESTAMP() - INTERVAL 30 DAY)");
    await pool.execute("DELETE FROM admin_sessions WHERE (revoked_at IS NOT NULL AND revoked_at < UTC_TIMESTAMP() - INTERVAL 90 DAY) OR expires_at < UTC_TIMESTAMP() - INTERVAL 90 DAY");
    const challengeId = randomUUID();
    const salt = randomBytes(16).toString("hex");
    const codeHash = createHmac("sha256", jwtSecret).update(salt + ":" + code).digest("hex");
    await pool.execute("DELETE FROM admin_login_challenges WHERE admin_id=? AND consumed_at IS NULL", [Number(admin.id)]);
    await pool.execute("INSERT INTO admin_login_challenges (challenge_id,admin_id,admin_email,salt,code_hash,attempts,expires_at) VALUES (?,?,?,?,?,0,DATE_ADD(UTC_TIMESTAMP(), INTERVAL 5 MINUTE))", [challengeId, Number(admin.id), admin.email, salt, codeHash]);
    try { await sendAdminLoginCode(admin.email, code); } catch (error) { await pool.execute("DELETE FROM admin_login_challenges WHERE challenge_id=?", [challengeId]); throw error; }
    res.json({ requiresCode: true, challengeId, emailMasked: maskAdminEmail(admin.email), expiresIn: 300 });
  } catch (error) { error.operation = "admin_login_code_send"; next(error); }
});
app.post("/api/admin/login/verify", adminCodeLimiter, async (req, res, next) => {
  setNoStore(res);
  try {
    const challengeId = String(req.body?.challengeId || "");
    const code = String(req.body?.code || "").trim();
    if (!/^[0-9a-f-]{36}$/.test(challengeId) || !/^\d{6}$/.test(code)) return res.status(400).json({ erro: "Informe o código de 6 dígitos enviado ao seu e-mail." });
    const connection = await pool.getConnection();
    let challenge;
    try {
      await connection.beginTransaction();
      const [[row]] = await connection.execute("SELECT challenge_id,admin_id,admin_email,salt,code_hash,attempts FROM admin_login_challenges WHERE challenge_id=? AND consumed_at IS NULL AND expires_at>UTC_TIMESTAMP() LIMIT 1 FOR UPDATE", [challengeId]);
      challenge = row;
      if (!challenge || Number(challenge.attempts) >= 5) { await connection.rollback(); return res.status(401).json({ erro: "Código expirado. Entre novamente para receber outro." }); }
      const suppliedHash = createHmac("sha256", jwtSecret).update(challenge.salt + ":" + code).digest("hex");
      const submitted = Buffer.from(suppliedHash, "hex"), expected = Buffer.from(challenge.code_hash, "hex");
      if (submitted.length !== expected.length || !require("crypto").timingSafeEqual(submitted, expected)) {
        await connection.execute("UPDATE admin_login_challenges SET attempts=attempts+1 WHERE challenge_id=?", [challengeId]);
        await connection.commit();
        return res.status(401).json({ erro: "Código inválido ou expirado." });
      }
      await connection.execute("UPDATE admin_login_challenges SET consumed_at=UTC_TIMESTAMP() WHERE challenge_id=? AND consumed_at IS NULL", [challengeId]);
      await connection.commit();
    } catch (error) { try { await connection.rollback(); } catch {} throw error; }
    finally { connection.release(); }
    const [rows] = await pool.execute("SELECT id, nome, email, ativo, perfil FROM administradores WHERE id = ? LIMIT 1", [challenge.admin_id]);
    const admin = rows[0];
    if (!admin || !admin.ativo || admin.email !== challenge.admin_email) return res.status(401).json({ erro: "Conta administrativa indisponível." });
    const jti = randomUUID();
    const expiresIn = process.env.JWT_EXPIRES_IN || "8h";
    const token = jwt.sign({ id: admin.id, nome: admin.nome, email: admin.email, role: "admin", jti }, jwtSecret, { expiresIn });
    const decoded = jwt.decode(token);
    const sessionConnection = await pool.getConnection();
    try {
      await sessionConnection.beginTransaction();
      await sessionConnection.execute("UPDATE admin_sessions SET revoked_at=UTC_TIMESTAMP(),revoked_reason='rotation' WHERE admin_id=? AND revoked_at IS NULL", [Number(admin.id)]);
      await sessionConnection.execute("INSERT INTO admin_sessions (admin_id,jti_hash,expires_at) VALUES (?,?,FROM_UNIXTIME(?))", [Number(admin.id), createHash("sha256").update(jti).digest("hex"), Number(decoded.exp)]);
      await sessionConnection.commit();
    } catch (sessionError) { try { await sessionConnection.rollback(); } catch {} throw sessionError; }
    finally { sessionConnection.release(); }
    setAdminSessionCookie(res, token);
    res.json({ token, administrador: { id: admin.id, nome: admin.nome, email: admin.email, perfil: admin.perfil || "proprietario" } });
  } catch (error) { error.operation = "admin_login_code_verify"; next(error); }
});
app.get("/api/admin/administradores", autenticar, async (req,res,next) => {
  setNoStore(res);
  try {
    const [rows]=await pool.execute("SELECT id,nome,email,perfil,ativo FROM administradores ORDER BY nome,email");
    res.json(rows);
  } catch(error) { next(error); }
});
app.post("/api/admin/administradores", autenticar, async (req, res, next) => {
  setNoStore(res);
  try {
    const nome = String(req.body?.nome || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const senha = String(req.body?.senha || "");
    const perfil = String(req.body?.perfil || "atendimento").trim().toLowerCase();
    if (!["proprietario","gerente","atendimento"].includes(perfil)) return res.status(400).json({ erro: "Selecione um perfil administrativo válido." });
    if (!nome || nome.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 190 || senha.length < 12 || senha.length > 128) return res.status(400).json({ erro: "Informe nome, e-mail válido e senha com pelo menos 12 caracteres." });
    const hash = await bcrypt.hash(senha, 12);
    try {
      const [result] = await pool.execute("INSERT INTO administradores (nome, email, senha_hash, ativo, perfil) VALUES (?, ?, ?, TRUE, ?)", [nome, email, hash, perfil]);
      return res.status(201).json({ administrador: { id: Number(result.insertId), nome, email, perfil } });
    } catch (error) {
      if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ erro: "Já existe um administrador com esse e-mail." });
      throw error;
    }
  } catch (error) { error.operation = "admin_create_administrator"; next(error); }
});
app.put("/api/admin/administradores/:id/perfil", autenticar, async (req,res,next) => {
  setNoStore(res);
  try {
    const id=Number(req.params.id), perfil=String(req.body?.perfil||"").trim().toLowerCase();
    if(!Number.isSafeInteger(id)||id<1||!["proprietario","gerente","atendimento"].includes(perfil)) return res.status(400).json({erro:"Administrador ou perfil inválido."});
    if(id===Number(req.admin.id)&&perfil!=="proprietario") return res.status(409).json({erro:"Não é permitido retirar o próprio perfil de Proprietário nesta operação."});
    const [updated]=await pool.execute("UPDATE administradores SET perfil=? WHERE id=? AND ativo=TRUE",[perfil,id]);
    if(!updated.affectedRows) return res.status(404).json({erro:"Administrador não encontrado ou inativo."});
    await pool.execute("UPDATE admin_sessions SET revoked_at=UTC_TIMESTAMP(),revoked_reason='permission_change' WHERE admin_id=? AND revoked_at IS NULL",[id]);
    const [[admin]]=await pool.execute("SELECT id,nome,email,perfil FROM administradores WHERE id=? LIMIT 1",[id]);
    return res.json({administrador:admin,sessoes_revogadas:true});
  } catch(error) { next(error); }
});

app.post("/api/admin/logout", autenticar, async (req, res, next) => {
  setNoStore(res);
  try {
    const jtiHash = createHash("sha256").update(String(req.admin.jti)).digest("hex");
    await pool.execute("UPDATE admin_sessions SET revoked_at=UTC_TIMESTAMP(),revoked_reason='logout' WHERE jti_hash=? AND admin_id=? AND revoked_at IS NULL", [jtiHash, req.admin.id]);
    clearAdminSessionCookie(res);
    res.json({ encerrada: true });
  } catch (error) { next(error); }
});

app.post("/api/privacy/consent", rateLimit({ windowMs: 60 * 60 * 1000, limit: 20, standardHeaders: "draft-7", legacyHeaders: false }), async (req,res,next) => {
  try {
    const clientRef=String(req.body?.client_ref||"");
    const choice=String(req.body?.choice||"");
    if(!/^[0-9a-f-]{36}$/i.test(clientRef)||!["granted","denied","withdrawn"].includes(choice)) return res.status(400).json({erro:"Preferência de privacidade inválida."});
    const subjectRef=createHash("sha256").update(clientRef+":"+jwtSecret).digest("hex");
    await pool.execute("INSERT INTO privacy_consent_records(subject_ref,purpose,choice,policy_version,source) VALUES(?,?,?,?,?)", [subjectRef,"analytics",choice,"2027-01-v1","cookie-banner"]);
    return res.status(201).json({recorded:true});
  } catch(error) { next(error); }
});

app.get("/api/categorias", async (_req, res, next) => {
  try {
    const [rows] = await pool.execute(
      "SELECT id, nome, slug, descricao, imagem, ordem FROM categorias WHERE ativa = TRUE ORDER BY ordem, nome",
    );
    res.json(rows);
  } catch (error) {
    next(error);
  }
});

app.get("/api/produtos", async (req, res, next) => {
  try {
    const params = [];
    let sql = `SELECT p.id, p.nome, p.slug, p.descricao, p.preco, p.imagem,
      p.destaque, p.ordem, p.unitario, p.opcoes, p.preco_promocional, p.quantidade_minima_promocional, c.id AS categoria_id, c.nome AS categoria_nome, c.slug AS categoria_slug,
      fi.ingredients,fi.allergens,fi.cross_contact,fi.contains_gluten,fi.contains_lactose,fi.net_weight,fi.quantity_description,fi.storage_instructions,fi.shelf_life_description,fi.reviewed_at AS food_information_reviewed_at
      FROM produtos p LEFT JOIN categorias c ON c.id = p.categoria_id
      LEFT JOIN product_food_information fi ON fi.product_id=p.id
      WHERE p.disponivel = TRUE`;
    if (req.query.categoria) {
      sql += " AND c.slug = ?";
      params.push(String(req.query.categoria));
    }
    if (req.query.busca) {
      sql += " AND (p.nome LIKE ? OR p.descricao LIKE ?)";
      const term = `%${String(req.query.busca).slice(0, 100)}%`;
      params.push(term, term);
    }
    sql += " ORDER BY p.destaque DESC, p.ordem, p.nome";
    const [rows] = await pool.execute(sql, params);
    res.json(rows);
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/categorias", autenticar, async (_req, res, next) => {
  try {
    const [rows] = await pool.execute(
      "SELECT * FROM categorias ORDER BY ordem, nome",
    );
    res.json(rows);
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/categorias", autenticar, async (req, res, next) => {
  try {
    const invalid = validarCategoria(req.body);
    if (invalid) return res.status(400).json({ erro: invalid });
    const nome = String(req.body.nome).trim();
    const slug = slugify(req.body.slug || nome) + "-" + randomBytes(4).toString("hex");
    const [result] = await pool.execute(
      "INSERT INTO categorias (nome, slug, descricao, imagem, ativa, ordem) VALUES (?, ?, ?, ?, ?, ?)",
      [
        nome,
        slug,
        String(req.body.descricao || "").trim() || null,
        req.body.imagem || null,
        req.body.ativa !== false,
        Number(req.body.ordem || 0),
      ],
    );
    res
      .status(201)
      .json({ id: result.insertId, mensagem: "Categoria cadastrada." });
  } catch (error) {
    next(error);
  }
});

app.put("/api/admin/categorias/:id", autenticar, async (req, res, next) => {
  try {
    const invalid = validarCategoria(req.body);
    if (invalid) return res.status(400).json({ erro: invalid });
    const [result] = await pool.execute(
      "UPDATE categorias SET nome = ?, descricao = ?, imagem = ?, ativa = ?, ordem = ? WHERE id = ?",
      [
        String(req.body.nome).trim(),
        String(req.body.descricao || "").trim() || null,
        req.body.imagem || null,
        req.body.ativa !== false,
        Number(req.body.ordem || 0),
        Number(req.params.id),
      ],
    );
    if (!result.affectedRows)
      return res.status(404).json({ erro: "Categoria não encontrada." });
    res.json({ mensagem: "Categoria atualizada." });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/admin/categorias/:id", autenticar, async (req, res, next) => {
  try {
    const [result] = await pool.execute("DELETE FROM categorias WHERE id = ?", [
      Number(req.params.id),
    ]);
    if (!result.affectedRows)
      return res.status(404).json({ erro: "Categoria não encontrada." });
    res.json({ mensagem: "Categoria excluída." });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/produtos", autenticar, async (_req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT p.*, c.nome AS categoria_nome FROM produtos p
       LEFT JOIN categorias c ON c.id = p.categoria_id ORDER BY p.criado_em DESC`,
    );
    res.json(rows);
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/produtos", autenticar, async (req, res, next) => {
  try {
    const invalid = validarProduto(req.body);
    if (invalid) return res.status(400).json({ erro: invalid });
    const nome = String(req.body.nome).trim();
    const slug = slugify(req.body.slug || nome) + "-" + randomBytes(4).toString("hex");
    const categoriaId = req.body.categoria_id
      ? Number(req.body.categoria_id)
      : null;
    const [result] = await pool.execute(
      `INSERT INTO produtos (categoria_id, nome, slug, descricao, preco, imagem, disponivel, destaque, ordem, aceita_encomenda, unitario, opcoes)\n       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        categoriaId,
        nome,
        slug,
        String(req.body.descricao || "").trim() || null,
        Number(req.body.preco),
        req.body.imagem || null,
        req.body.disponivel !== false,
        Boolean(req.body.destaque),
        Number(req.body.ordem || 0),
        Boolean(req.body.aceita_encomenda),
        req.body.unitario !== false,
        req.body.opcoes ? JSON.stringify(typeof req.body.opcoes === "string" ? JSON.parse(req.body.opcoes) : req.body.opcoes) : null,
      ],
    );
    res
      .status(201)
      .json({ id: result.insertId, mensagem: "Produto cadastrado." });
  } catch (error) {
    next(error);
  }
});

app.put("/api/admin/produtos/:id", autenticar, async (req, res, next) => {
  const invalid = validarProduto(req.body);
  if (invalid) return res.status(400).json({ erro: invalid });
  let connection;
  try {
    connection = await pool.getConnection();
    const productId = Number(req.params.id);
    const nextPrice = Number(req.body.preco);
    await connection.beginTransaction();
    const [[current]] = await connection.execute(
      "SELECT id, preco FROM produtos WHERE id = ? FOR UPDATE",
      [productId],
    );
    if (!current) {
      await connection.rollback();
      return res.status(404).json({ erro: "Produto não encontrado." });
    }
    const categoriaId = req.body.categoria_id ? Number(req.body.categoria_id) : null;
    await connection.execute(
      `UPDATE produtos SET categoria_id = ?, nome = ?, descricao = ?, preco = ?, imagem = ?,
       disponivel = ?, destaque = ?, ordem = ?, aceita_encomenda = ?, unitario = ?, opcoes = ? WHERE id = ?`,
      [
        categoriaId,
        String(req.body.nome).trim(),
        String(req.body.descricao || "").trim() || null,
        nextPrice,
        req.body.imagem || null,
        req.body.disponivel !== false,
        Boolean(req.body.destaque),
        Number(req.body.ordem || 0),
        Boolean(req.body.aceita_encomenda),
        req.body.unitario !== false,
        req.body.opcoes ? JSON.stringify(typeof req.body.opcoes === "string" ? JSON.parse(req.body.opcoes) : req.body.opcoes) : null,
        productId,
      ],
    );
    const previousPrice = Number(current.preco);
    if (Math.round(previousPrice * 100) !== Math.round(nextPrice * 100)) {
      await connection.execute(
        "INSERT INTO product_price_history (product_id, old_price, new_price, changed_by, changed_by_name, changed_by_email, source) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [productId, previousPrice, nextPrice, req.admin?.id || null, req.admin?.nome || null, req.admin?.email || null, "produto"],
      );
    }
    await connection.commit();
    res.json({ mensagem: "Produto atualizado." });
  } catch (error) {
    try { await connection.rollback(); } catch {}
    next(error);
  } finally {
    connection?.release();
  }
});

app.delete("/api/admin/produtos/:id", autenticar, async (req, res, next) => {
  try {
    const [result] = await pool.execute("DELETE FROM produtos WHERE id = ?", [
      Number(req.params.id),
    ]);
    if (!result.affectedRows)
      return res.status(404).json({ erro: "Produto não encontrado." });
    res.json({ mensagem: "Produto excluído." });
  } catch (error) {
    next(error);
  }
});

require("./server/modules/food-compliance")(app, pool, autenticar);
require("./server/modules/product-images")(app, pool, autenticar);

require("./server/modules/management")(app, pool, autenticar);
require("./server/modules/channels")(app, pool, autenticar);
require("./server/modules/payment-methods")(app, pool, autenticar);
require("./server/modules/storefront")(app, pool, autenticar);
require("./server/modules/promotions")(app, pool, autenticar);
require("./server/modules/reviews-offers")(app, pool, autenticar);
require("./server/modules/pix-email-webhook").registerPixEmailWebhook(app, pool);
require("./server/modules/gmail-pix-integration").registerGmailIntegration(app, pool, autenticar);
require("./server/modules/whatsapp-meta-webhook").registerWhatsAppMetaWebhook(app);

// Arquivos públicos só são servidos depois dos guards de páginas privadas e das rotas da API.
app.use(express.static(path.join(__dirname, "src", "public"), staticOptions));

// Rotas inexistentes: API responde JSON; páginas web recebem uma tela amigável.
app.use((req, res, next) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ erro: "Endpoint não encontrado.", requestId: req.requestId });
  }
  if (req.accepts("html")) {
    return res.status(404).sendFile(path.join(__dirname, "src", "public", "404.html"));
  }
  return res.status(404).json({ erro: "Página não encontrada.", requestId: req.requestId });
});

app.use((error, req, res, _next) => {
  const status = Number.isInteger(error.status) ? error.status : 500;
  console.error(JSON.stringify({
    level: status >= 500 ? "error" : "warn",
    event: "request_error",
    requestId: req.requestId,
    method: req.method,
    path: req.path,
    status,
    code: error.code || "UNHANDLED_ERROR",
    operation: error.operation || null,
    errno: error.errno || null,
    sqlState: error.sqlState || null,
    name: error.name || "Error",
    message: String(error.message || "Erro sem mensagem").slice(0, 500),
    stack: String(error.stack || "").slice(0, 4000),
  }));
  if (error.code === "ER_DUP_ENTRY")
    return res
      .status(409)
      .json({ erro: "Já existe um registro com esses dados." });
  if (error instanceof multer.MulterError)
    return res.status(400).json({ erro: "Não foi possível enviar a imagem." });
  if (Number.isInteger(error.status) && error.status >= 400 && error.status < 500)
    return res.status(error.status).json({ erro: error.message || "Requisição inválida." });
  if (req.path.startsWith("/api/")) return res.status(500).json({ erro: "Erro interno do servidor.", requestId: req.requestId });
  if (req.accepts("html")) return res.status(500).sendFile(path.join(__dirname, "src", "public", "500.html"));
  return res.status(500).json({ erro: "Erro interno do servidor.", requestId: req.requestId });
});

function startHttpListener(listenerPort) {
  const server = http.createServer(app);
  const realtimeHub = app.locals.realtimeHub || (app.locals.realtimeHub = createRealtimeHub(pool, jwtSecret));
  app.locals.publishOrderUpdate = event => {
    realtimeHub.publishOrderUpdate(event);
    app.locals.pushOrderEvent?.(event);
  };
  realtimeHub.attach(server);
  server.listen(listenerPort, "0.0.0.0", () => {
    console.log(
      `API Arruda's Chocolates ouvindo em 0.0.0.0:${listenerPort}.`,
    );
  });
  server.on("error", (error) => {
    console.error(`Falha ao iniciar listener na porta ${listenerPort}:`, error.message);
  });
}

async function startApplication() {
  try {
    // Não aceita tráfego antes de validar o schema Pix em modo somente leitura.
    await app.locals.storefrontSchemaReady;
    await pool.query("SELECT 1");

    startHttpListener(port);
    const gatewayPort = Number(process.env.GATEWAY_PORT || 0);
    if (gatewayPort > 0 && gatewayPort !== port) startHttpListener(gatewayPort);
  } catch (error) {
    console.error("[Startup] Falha na inicialização do backend:", error.message);
    try { await pool.end(); } catch {}
    process.exitCode = 1;
  }
}

startApplication();
