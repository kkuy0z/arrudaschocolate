const crypto = require("crypto");
const { notifyOrderCreated, notifyPixConfirmed, notifyOrderStatus } = require("./email-notifications");
const { createNewOrderNotifier } = require("./new-order-notifications");
const newOrderNotifier = createNewOrderNotifier();
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const rateLimit = require("express-rate-limit");
const { lookupCep, validateAddress } = require("./address-validation");

const money = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const { priceCart } = require("./promotions-engine");
function validateCatalogSelection(options, selection) {
  const groups = Array.isArray(options?.groups) ? options.groups : [];
  const selected = String(selection || "").trim();
  if (!groups.length) {
    if (selected) throw Object.assign(new Error("Este produto não possui variações selecionáveis."), { status: 400 });
    return;
  }
  const labels = selected ? selected.split(" · ").map(value => value.trim()).filter(Boolean) : [];
  if (labels.length !== groups.length) throw Object.assign(new Error("Selecione todas as opções obrigatórias do produto."), { status: 400 });
  const valid = groups.every((group, index) => Array.isArray(group.options) && group.options.some(option => String(option.label ?? option.value) === labels[index]));
  if (!valid) throw Object.assign(new Error("Uma das opções selecionadas não pertence ao produto."), { status: 400 });
}
async function loadPromotionItems(conn, items, lock = false) {
  const result=[];
  for(const item of items){
    const id=Number(item.produto_id),quantity=Number(item.quantidade);
    if(!Number.isSafeInteger(id)||id<1||!Number.isInteger(quantity)||quantity<1||quantity>999)throw Object.assign(new Error("Item ou quantidade inválida."),{status:400});
    const [[product]]=await conn.execute("SELECT id,preco,disponivel,opcoes,categoria_id FROM produtos WHERE id=?"+(lock?" FOR UPDATE":""),[id]);
    if(!product||!product.disponivel)throw Object.assign(new Error("Um produto não está mais disponível."),{status:409});
    let options=product.opcoes;if(typeof options==="string"){try{options=JSON.parse(options)}catch{options={}}}
    validateCatalogSelection(options, item.selecao);
    const tiers=Array.isArray(options?.tiers)?options.tiers:[];
    const tier=tiers.filter(row=>Number(row.min)<=quantity).sort((a,b)=>Number(a.min)-Number(b.min)).pop();
    const unitPrice=Number(tier?tier.unitPrice:product.preco);
    if(!Number.isFinite(unitPrice)||unitPrice<0)throw Object.assign(new Error("Preço inválido no cadastro."),{status:500});
    result.push({productId:Number(product.id),categoryId:Number(product.categoria_id)||null,unitPrice,quantity});
  }
  return result;
}
const emailValid = value => { const email=String(value || "").trim(); return email.length >= 3 && email.length <= 190 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email); };
const normalizeCustomerName = value => String(value || "").normalize("NFC").trim().replace(/\s+/g, " ");
const customerNameValid = value => { const n=normalizeCustomerName(value); return n.length >= 2 && n.length <= 80 && /^[\p{L}\p{M}]+(?:[ '\u2019][\p{L}\p{M}]+)*$/u.test(n); };
const normalizeCustomerPhone = value => { const raw=String(value || "").trim(); if(!raw)return ""; if(!/^[+\d\s().-]+$/.test(raw))return null; const d=raw.replace(/\D/g,""); return [10,11].includes(d.length)?d:null; };

const { buildPixPayload, normalizePixCity } = require("./pix-utils");
const { confirmPixPayment } = require("./pix-manual-confirmation");
const { resolvePixTtlMinutes } = require("./pix-expiration");
const pixConfiguration=()=>{const missing=[];const key=String(process.env.NUBANK_PIX_KEY||"").trim();const name=String(process.env.PIX_MERCHANT_NAME||"").trim();const city=normalizePixCity(process.env.PIX_MERCHANT_CITY);if(!key||Buffer.byteLength(key,"utf8")>77)missing.push("NUBANK_PIX_KEY");if(!name||Buffer.byteLength(name,"utf8")>25)missing.push("PIX_MERCHANT_NAME (máximo 25 caracteres)");if(!city||city.length>15)missing.push("PIX_MERCHANT_CITY (máximo 15 caracteres EMV)");return{ready:missing.length===0,missing};};
const pixTtlMinutes=()=>resolvePixTtlMinutes(process.env.NUBANK_PIX_TTL_MINUTES);
const paymentSettings=async()=>({maxInstallments:1,passFeeToCustomer:false,installmentFeeTable:{}});
async function assertRequiredTables(pool, requiredTables, context) {
  if (!Array.isArray(requiredTables) || requiredTables.length === 0) {
    throw new TypeError("A validação do schema exige ao menos uma tabela.");
  }

  const placeholders = requiredTables.map(() => "?").join(", ");
  const [rows] = await pool.execute(
    `SELECT TABLE_NAME
       FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME IN (${placeholders})`,
    requiredTables,
  );

  const existingTables = new Set(rows.map((row) => String(row.TABLE_NAME)));
  const missingTables = requiredTables.filter((table) => !existingTables.has(table));

  if (missingTables.length > 0) {
    throw new Error(
      `[Storefront] Schema incompatível em ${context}: faltam as tabelas ${missingTables.join(", ")}. ` +
      "Aplique previamente os scripts SQL/migrations correspondentes de forma manual. " +
      "A inicialização não executa CREATE, ALTER, DROP ou qualquer outra instrução de alteração de schema.",
    );
  }
}

module.exports = function registerStorefront(app, pool, authenticate) {
  const secret = process.env.JWT_SECRET;
  const promotionsReady=async()=>{
    try{if(typeof app.locals.promotionsSchemaReady!=="function")return false;await app.locals.promotionsSchemaReady();return true;}
    catch(error){if(String(error.message||"").includes("[Promotions] Schema ausente"))return false;throw error;}
  };
  const applyPromotions=async(conn,items,customerId,code,options={})=>{
    const ready=await promotionsReady();
    if(!ready){if(String(code||"").trim())throw Object.assign(new Error("Cupons e ofertas ainda não estão disponíveis. O banco precisa receber o SQL manual de promoções."),{status:503});return {subtotal:money(items.reduce((sum,item)=>sum+item.unitPrice*item.quantity,0)),discount:0,coupon:null,offers:[],hasOffer:false};}
    return priceCart(conn,items,customerId,code,options);
  };
  const readCookie = (req, name) => {
    const prefix = name + "=";
    const item = String(req.headers.cookie || "").split(";").map(value => value.trim()).find(value => value.startsWith(prefix));
    if (!item) return "";
    try { return decodeURIComponent(item.slice(prefix.length)); } catch { return ""; }
  };
  const appendCookie = (res, value) => {
    const current = res.getHeader("Set-Cookie");
    res.setHeader("Set-Cookie", current ? [...(Array.isArray(current) ? current : [current]), value] : value);
  };
  const clearCustomerCookie = res => {
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    appendCookie(res, "arruda_customer_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0" + secure);
  };
  const setAdminCookie = (res, token) => {
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    appendCookie(res, "arruda_admin_session=" + encodeURIComponent(token) + "; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800" + secure);
  };
  const setCustomerSession = async (res, customer) => {
    await authTablesReady;
    const jti = crypto.randomUUID();
    const token = jwt.sign({ id: Number(customer.id), role: "customer", jti }, secret, { expiresIn: "30d" });
    await pool.execute(
      "INSERT INTO storefront_customer_sessions(jti,cliente_id,expires_at) VALUES(?,?,DATE_ADD(UTC_TIMESTAMP(), INTERVAL 30 DAY))",
      [jti, Number(customer.id)]
    );
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    appendCookie(res, "arruda_customer_session=" + encodeURIComponent(token) + "; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000" + secure);
  };

  const customerAuth = async (req, res, next) => {
    const token = readCookie(req, "arruda_customer_session");
    if (!token) {
      console.warn("[Auth 401] " + req.method + " " + req.path + " reason=missing_cookie");
      return res.status(401).json({ erro: "Entre ou crie sua conta para continuar." });
    }
    let payload;
    try {
      payload = jwt.verify(token, secret);
      if (payload.role !== "customer" || !Number.isSafeInteger(Number(payload.id)) || !payload.jti) throw new Error("invalid");
    } catch {
      console.warn("[Auth 401] " + req.method + " " + req.path + " reason=invalid_token");
      return res.status(401).json({ erro: "Sessão inválida ou expirada. Entre novamente." });
    }
    try {
      await authTablesReady;
      const [[session]] = await pool.execute(
        "SELECT jti FROM storefront_customer_sessions WHERE jti=? AND cliente_id=? AND revoked_at IS NULL AND expires_at>UTC_TIMESTAMP() LIMIT 1",
        [String(payload.jti), Number(payload.id)]
      );
      if (!session) {
        console.warn("[Auth 401] " + req.method + " " + req.path + " reason=session_missing_or_expired");
        return res.status(401).json({ erro: "Sessão encerrada ou expirada. Entre novamente." });
      }
      const [[customer]] = await pool.execute(
        "SELECT id,nome,email,telefone FROM clientes WHERE id=? AND ativo=TRUE LIMIT 1",
        [Number(payload.id)]
      );
      if (!customer) {
        console.warn("[Auth 401] " + req.method + " " + req.path + " reason=customer_inactive_or_missing");
        return res.status(401).json({ erro: "Sessão inválida. Entre novamente." });
      }
      req.customer = customer;
      req.customerSessionJti = String(payload.jti);
      return next();
    } catch (error) {
      return next(error);
    }
  };

  const customerLoginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: "draft-7", legacyHeaders: false, message: { erro: "Muitas tentativas. Aguarde alguns minutos." } });

  const authTablesReady = assertRequiredTables(
    pool,
    [
      "storefront_auth_codes",
      "storefront_oauth_codes",
      "storefront_customer_addresses",
      "storefront_account_deletion_codes",
      "storefront_customer_auth_methods",
      "storefront_customer_sessions",
      "storefront_customer_carts",
      "storefront_customer_payment_preferences",
    ],
    "autenticação e conta do cliente",
  );

  const emailChangeTablesReady = authTablesReady.then(() =>
    assertRequiredTables(pool, ["storefront_email_change_codes"], "alteração de e-mail"),
  );

  const baseUrl = () => {
    const configured = String(process.env.BASE_URL || "").trim().replace(/\/+$/, "");
    if (process.env.NODE_ENV !== "production") {
      return configured || "http://localhost:3000";
    }
    const canonical = "https://www.arrudaschocolates.com.br";
    if (!configured) return canonical;
    try {
      const parsed = new URL(configured);
      const hostname = parsed.hostname.toLowerCase();
      if (
        hostname === "localhost" ||
        hostname === "127.0.0.1" ||
        hostname.endsWith(".onrender.com") ||
        hostname === "arrudaschocolates.com.br" ||
        hostname === "www.arrudaschocolates.com.br"
      ) {
        return canonical;
      }
      return parsed.origin;
    } catch {
      return canonical;
    }
  };
  const googleCallbackUrl = () => baseUrl() + "/auth/google/callback";
  const hashCode = value => crypto.createHash("sha256").update(String(value)).digest("hex");

  const sendOtpEmail = async (email, code) => {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.RESEND_FROM || "Arruda's Chocolates <contato@arrudaschocolates.com.br>";
    const fromAddress = String(from.match(/<([^<>]+)>/)?.[1] || from).trim();
    if (!apiKey || !emailValid(fromAddress)) {
      throw Object.assign(new Error("O envio de e-mail está temporariamente indisponível."), { status: 503, code: "EMAIL_CONFIG_INVALID" });
    }

    const subject = "Seu código de acesso | Arruda's Chocolates";
    const text = [
      "Olá!",
      "",
      "Recebemos uma solicitação para acessar sua conta na Arruda's Chocolates.",
      "",
      "SEU CÓDIGO DE VERIFICAÇÃO: " + code,
      "",
      "Este código é válido por 10 minutos e só pode ser utilizado uma vez.",
      "Se você não solicitou este código, ignore esta mensagem. Sua conta continuará segura.",
      "",
      "Arruda's Chocolates",
      "Feito com carinho.",
    ].join("\n");

    const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>Seu código de acesso | Arruda's Chocolates</title>
  <style>
    :root { color-scheme: light dark; supported-color-schemes: light dark; }
    @media screen and (max-width: 560px) {
      .email-outer { padding: 18px 10px !important; }
      .email-card { width: 100% !important; }
      .email-content { padding-left: 22px !important; padding-right: 22px !important; }
      .email-code { font-size: 30px !important; letter-spacing: 6px !important; }
    }
    @media (prefers-color-scheme: dark) {
      body, .email-outer { background-color: #1e1410 !important; }
      .email-card { background-color: #1e1410 !important; border-color: #49372d !important; }
      .email-header { background-color: #1e1410 !important; }
      .email-heading, .email-copy, .email-brand { color: #faf6f2 !important; }
      .email-muted { color: #d5c5b9 !important; }
      .email-code-box { background-color: #2d1f18 !important; border-color: #9b795e !important; }
      .email-code-label, .email-code, .email-validity { color: #f5ebe2 !important; }
      .email-footer { background-color: #2d1f18 !important; border-color: #49372d !important; }
      .email-footer-brand { color: #faf6f2 !important; }
      .email-footer-note { color: #c5a991 !important; }
    }
    [data-ogsc] .email-outer { background-color: #1e1410 !important; }
    [data-ogsc] .email-card { background-color: #1e1410 !important; border-color: #49372d !important; }
    [data-ogsc] .email-heading, [data-ogsc] .email-copy, [data-ogsc] .email-brand { color: #faf6f2 !important; }
    [data-ogsc] .email-muted { color: #d5c5b9 !important; }
    [data-ogsc] .email-code-box { background-color: #2d1f18 !important; border-color: #9b795e !important; }
    [data-ogsc] .email-code-label, [data-ogsc] .email-code, [data-ogsc] .email-validity { color: #f5ebe2 !important; }
    [data-ogsc] .email-footer { background-color: #2d1f18 !important; border-color: #49372d !important; }
    [data-ogsc] .email-footer-brand { color: #faf6f2 !important; }
    [data-ogsc] .email-footer-note { color: #c5a991 !important; }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#faf6f2;font-family:Arial,Helvetica,sans-serif;color:#23140d;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">Seu código de acesso está pronto. Ele é válido por 10 minutos.</div>
  <table role="presentation" class="email-outer" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#faf6f2" style="width:100%;background-color:#faf6f2;padding:30px 12px;">
    <tr><td align="center" style="padding:0;">
      <table role="presentation" class="email-card" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#ffffff" style="width:100%;max-width:520px;background-color:#ffffff;border:1px solid #e8dfd5;border-radius:16px;overflow:hidden;">
        <tr>
          <td class="email-header" align="center" bgcolor="#23140d" style="padding:30px 22px 26px;background-color:#23140d;border-radius:15px 15px 0 0;">
            <img src="https://www.arrudaschocolates.com.br/inicio/favicon.svg" width="88" height="88" alt="Logo Arruda's Chocolates" style="display:block;width:88px;height:88px;max-width:100%;margin:0 auto 15px;border:0;border-radius:50%;outline:none;text-decoration:none;">
            <div class="email-brand" style="font-family:Georgia,'Times New Roman',serif;font-size:25px;line-height:1.25;font-weight:bold;letter-spacing:.2px;color:#ffffff;">Arruda's Chocolates</div>
            <div style="margin-top:8px;font-size:10px;line-height:1.5;letter-spacing:2.5px;text-transform:uppercase;color:#d9c5b2;">Um carinho em cada detalhe</div>
          </td>
        </tr>
        <tr><td class="email-content" style="padding:34px 30px 10px;">
          <p style="margin:0 0 12px;font-size:15px;line-height:1.6;font-weight:bold;color:#5e8b7e;">Olá!</p>
          <h1 class="email-heading" style="margin:0 0 14px;font-family:Georgia,'Times New Roman',serif;font-size:27px;line-height:1.25;font-weight:normal;color:#23140d;">Seu código de acesso</h1>
          <p class="email-copy" style="margin:0;font-size:15px;line-height:1.7;color:#23140d;">Recebemos uma solicitação para acessar sua conta na Arruda's Chocolates. Use o código abaixo para continuar:</p>
        </td></tr>
        <tr><td class="email-content" align="center" style="padding:25px 30px 22px;">
          <table role="presentation" class="email-code-box" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#f5ebe2" style="width:100%;max-width:370px;background-color:#f5ebe2;border:1px dashed #c4a484;border-radius:12px;">
            <tr><td align="center" style="padding:22px 12px 20px;">
              <div class="email-code-label" style="font-size:10px;line-height:1.5;font-weight:bold;letter-spacing:1.8px;color:#6b5344;">CÓDIGO DE VERIFICAÇÃO</div>
              <div class="email-code" style="padding-top:12px;font-family:Arial,Helvetica,sans-serif;font-size:34px;line-height:1.35;font-weight:bold;letter-spacing:6px;color:#23140d;white-space:nowrap;">${code}</div>
              <div class="email-validity" style="padding-top:10px;font-size:12px;line-height:1.5;color:#5c4d44;">Válido por 10 minutos</div>
            </td></tr>
          </table>
        </td></tr>
        <tr><td class="email-content" style="padding:4px 30px 30px;">
          <p class="email-muted" style="margin:0 0 12px;font-size:13px;line-height:1.7;color:#5c4d44;">Por segurança, não compartilhe este código com ninguém. Nossa equipe nunca solicitará seu código de verificação.</p>
          <p class="email-muted" style="margin:0;font-size:13px;line-height:1.7;color:#5c4d44;">Se você não solicitou este código, ignore esta mensagem. Sua conta continuará segura.</p>
        </td></tr>
        <tr><td class="email-footer" align="center" bgcolor="#f5ebe2" style="padding:22px 20px;background-color:#f5ebe2;border-top:1px solid #e8dfd5;border-radius:0 0 15px 15px;">
          <div class="email-footer-brand" style="font-family:Georgia,'Times New Roman',serif;font-size:16px;line-height:1.4;color:#23140d;">Arruda's Chocolates</div>
          <div class="email-footer-note" style="padding-top:5px;font-size:11px;line-height:1.5;color:#5e8b7e;">Feito com carinho.</div>
        </td></tr>
      </table>
      <div class="email-muted" style="padding:16px 10px 0;font-size:10px;line-height:1.5;color:#5c4d44;text-align:center;">Mensagem automática. Por favor, não responda a este e-mail.</div>
    </td></tr>
  </table>
</body>
</html>`;

    let response;
    try {
      response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from, to: [email], subject, text, html }),
      });
    } catch {
      throw Object.assign(new Error("Não foi possível conectar ao serviço de e-mail. Tente novamente."), { status: 502, code: "EMAIL_PROVIDER_UNREACHABLE" });
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw Object.assign(new Error("O serviço de e-mail recusou o envio. Tente novamente mais tarde."), {
        status: response.status === 429 || response.status >= 500 ? 503 : 502,
        code: "EMAIL_PROVIDER_REJECTED",
      });
    }
    return result;
  };

  const findOrCreateCustomer = async ({ email, nome, telefone, updateExistingName = false }) => {
    let [[customer]] = await pool.execute("SELECT id,nome,email,telefone,ativo FROM clientes WHERE email=? LIMIT 1", [email]);
    if (customer) {
      if (!customer.ativo) throw Object.assign(new Error("Esta conta está desativada. Entre em contato com a loja."), { status: 403 });
      if (updateExistingName && customerNameValid(nome)) {
        const displayName = normalizeCustomerName(nome).slice(0, 80);
        await pool.execute("UPDATE clientes SET nome=? WHERE id=?", [displayName, customer.id]);
        customer.nome = displayName;
      }
      return customer;
    }
    const displayName = String(nome || email.split("@")[0]).trim().slice(0, 160) || "Cliente";
    const randomPassword = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 12);
    try {
      const [created] = await pool.execute("INSERT INTO clientes(nome,email,telefone,senha_hash) VALUES(?,?,?,?)", [displayName, email, telefone || null, randomPassword]);
      return { id: created.insertId, nome: displayName, email, telefone: telefone || null, _created: true };
    } catch (error) {
      if (error.code !== "ER_DUP_ENTRY") throw error;
      [[customer]] = await pool.execute("SELECT id,nome,email,telefone,ativo FROM clientes WHERE email=? LIMIT 1", [email]);
      if (!customer || !customer.ativo) throw Object.assign(new Error("Não foi possível acessar esta conta."), { status: 403 });
      return customer;
    }
  };

  app.post("/api/storefront/auth/email/send", customerLoginLimiter, async (req, res, next) => {
    try {
      try {
        await authTablesReady;
      } catch (schemaError) {
        schemaError.status = 503;
        schemaError.code = schemaError.code || "AUTH_SCHEMA_UNAVAILABLE";
        throw schemaError;
      }
      const email = String(req.body?.email || "").trim().toLowerCase();
      const nome = normalizeCustomerName(req.body?.nome);
      const isSignup = Object.prototype.hasOwnProperty.call(req.body || {}, "nome");
      const telefoneDigits = normalizeCustomerPhone(req.body?.telefone);
      if (!emailValid(email) || email.length > 190) return res.status(400).json({ erro: "Informe um e-mail válido." });
      if (isSignup && !customerNameValid(nome)) return res.status(400).json({ erro: "Informe um nome válido, usando somente letras, espaços ou apóstrofo." });
      if (!isSignup && req.body?.telefone !== undefined) return res.status(400).json({ erro: "Dados de cadastro inválidos para este acesso." });
      if (telefoneDigits === null) return res.status(400).json({ erro: "Informe um telefone válido com DDD e 10 ou 11 números." });
      if (!isSignup) {
        const [[existingCustomer]] = await pool.execute("SELECT id,ativo FROM clientes WHERE email=? LIMIT 1", [email]);
        if (!existingCustomer) return res.status(404).json({ erro: "Não encontramos uma conta com este e-mail. Selecione Criar conta." });
        if (!existingCustomer.ativo) return res.status(403).json({ erro: "Esta conta está desativada. Entre em contato com a loja." });
      }
      const telefone = telefoneDigits || null;
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
      await pool.execute("DELETE FROM storefront_auth_codes WHERE email=?", [email]);
      await pool.execute("INSERT INTO storefront_auth_codes(email,code_hash,nome,telefone,expires_at) VALUES(?,?,?,?,DATE_ADD(UTC_TIMESTAMP(), INTERVAL 10 MINUTE))", [email, hashCode(code + secret), nome || null, telefone]);
      try { await sendOtpEmail(email, code); }
      catch (mailError) { await pool.execute("DELETE FROM storefront_auth_codes WHERE email=?", [email]); throw mailError; }
      res.json({ enviado: true, mensagem: "O código foi enviado. Confira sua caixa de entrada." });
    } catch (error) {
      const code = String(error?.code || "");
      const status = Number(error?.status) || (
        ["ER_NO_SUCH_TABLE","ER_BAD_FIELD_ERROR","ECONNREFUSED","ECONNRESET","ETIMEDOUT","PROTOCOL_CONNECTION_LOST","POOL_CLOSED","ENOTFOUND"].includes(code)
          ? 503 : 500
      );
      console.error("[Auth email send] failure", {
        code: code.slice(0, 48) || "UNCLASSIFIED",
        name: String(error?.name || "Error").slice(0, 48),
        status,
      });
      const message = status === 400 || status === 403 || status === 429
        ? String(error.message || "Não foi possível processar a solicitação.")
        : status === 502
          ? "O serviço de e-mail está indisponível no momento. Tente novamente."
          : status === 503
            ? "A autenticação por e-mail está temporariamente indisponível. Tente novamente."
            : "Não foi possível enviar o código agora. Tente novamente mais tarde.";
      return res.status(status).json({ erro: message });
    }
  });

  app.post("/api/storefront/auth/email/verify", customerLoginLimiter, async (req, res, next) => {
    try {
      await authTablesReady;
      const email = String(req.body?.email || "").trim().toLowerCase();
      const code = String(req.body?.codigo || "").replace(/\D/g, "").slice(0, 6);
      if (!emailValid(email) || !/^\d{6}$/.test(code)) return res.status(400).json({ erro: "Informe o e-mail e o código de 6 dígitos." });
      const [[challenge]] = await pool.execute("SELECT id,code_hash,nome,telefone,tentativas FROM storefront_auth_codes WHERE email=? AND expires_at>UTC_TIMESTAMP() ORDER BY id DESC LIMIT 1", [email]);
      if (!challenge || Number(challenge.tentativas) >= 5) return res.status(401).json({ erro: "Código inválido ou expirado. Solicite outro." });
      const submitted = Buffer.from(hashCode(code + secret), "hex");
      const expected = Buffer.from(challenge.code_hash, "hex");
      if (submitted.length !== expected.length || !crypto.timingSafeEqual(submitted, expected)) {
        await pool.execute("UPDATE storefront_auth_codes SET tentativas=tentativas+1 WHERE id=?", [challenge.id]);
        return res.status(401).json({ erro: "Código inválido ou expirado." });
      }
      const [consumed] = await pool.execute("DELETE FROM storefront_auth_codes WHERE id=? AND expires_at>UTC_TIMESTAMP() AND tentativas<5 AND code_hash=?", [challenge.id, challenge.code_hash]);
      if (Number(consumed.affectedRows) !== 1) return res.status(401).json({ erro: "Código inválido ou expirado. Solicite outro." });
      const adminEmails = new Set(String(process.env.ADMIN_EMAILS || "").split(",").map(value => value.trim().toLowerCase()).filter(Boolean));
      if (adminEmails.has(email)) {
        const [[admin]] = await pool.execute("SELECT id,nome,email,ativo,perfil FROM administradores WHERE email=? LIMIT 1", [email]);
        if (!admin || !admin.ativo) return res.status(403).json({ erro: "A conta administrativa não está cadastrada ou está desativada. Procure o Proprietário." });
        const jti = crypto.randomUUID();
        const expiresIn = process.env.JWT_EXPIRES_IN || "8h";
        const adminToken = jwt.sign({id:Number(admin.id),nome:admin.nome,email:admin.email,role:"admin",jti}, secret, {expiresIn});
        const decoded = jwt.decode(adminToken);
        const adminSessionConnection = await pool.getConnection();
        try {
          await adminSessionConnection.beginTransaction();
          await adminSessionConnection.execute("UPDATE admin_sessions SET revoked_at=UTC_TIMESTAMP(),revoked_reason='rotation' WHERE admin_id=? AND revoked_at IS NULL", [Number(admin.id)]);
          await adminSessionConnection.execute("INSERT INTO admin_sessions(admin_id,jti_hash,expires_at) VALUES(?,?,FROM_UNIXTIME(?))", [Number(admin.id),hashCode(jti),Number(decoded.exp)]);
          await adminSessionConnection.commit();
        } catch (sessionError) { try { await adminSessionConnection.rollback(); } catch {} throw sessionError; }
        finally { adminSessionConnection.release(); }
        setAdminCookie(res, adminToken);
        return res.json({token:adminToken,role:"admin",administrador:{id:admin.id,nome:admin.nome,email:admin.email,perfil:admin.perfil||"proprietario"}});
      }
      let customer;
      if (challenge.nome) {
        customer = await findOrCreateCustomer({ email, nome: challenge.nome, telefone: challenge.telefone, updateExistingName: true });
      } else {
        [[customer]] = await pool.execute("SELECT id,nome,email,telefone,ativo FROM clientes WHERE email=? LIMIT 1", [email]);
        if (!customer || !customer.ativo) return res.status(401).json({ erro: "Não foi possível validar esta conta. Confira o e-mail ou crie uma conta." });
      }
      await pool.execute("INSERT INTO storefront_customer_auth_methods(cliente_id,provider,provider_subject,email) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE email=VALUES(email)", [customer.id, "email", email, email]);
      await setCustomerSession(res, customer);
      res.json({ role:"customer", cliente: customer });
    } catch (error) { next(error); }
  });

  app.get("/auth/google", customerLoginLimiter, async (req, res) => {
    const canonicalOrigin = baseUrl();
    const requestHost = String(req.get("host") || "").toLowerCase();
    const canonicalHost = new URL(canonicalOrigin).host.toLowerCase();
    if (requestHost && requestHost !== canonicalHost) return res.redirect(308, canonicalOrigin + "/auth/google");
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId || !process.env.GOOGLE_CLIENT_SECRET) return res.redirect("/minha-conta.html?auth_error=google_config");
    const state = crypto.randomBytes(24).toString("hex");
    const signedState = jwt.sign({ state, purpose: "google-oauth" }, secret, { expiresIn: "10m" });
    const secure = baseUrl().startsWith("https://") ? "; Secure" : "";
    res.setHeader("Set-Cookie", "arruda_google_state=" + signedState + "; HttpOnly; SameSite=Lax; Path=/auth/google/callback; Max-Age=600" + secure);
    const params = new URLSearchParams({ client_id: clientId, redirect_uri: googleCallbackUrl(), response_type: "code", scope: "openid email profile", state, prompt: "select_account" });
    res.redirect("https://accounts.google.com/o/oauth2/v2/auth?" + params.toString());
  });

  app.get("/auth/google/callback", customerLoginLimiter, async (req, res) => {
    const redirectError = () => res.redirect(baseUrl() + "/minha-conta.html?auth_error=google");
    if (req.query.error) return redirectError();
    try {
      const cookies = String(req.headers.cookie || "").split(";").map(v => v.trim());
      const stateCookie = cookies.find(v => v.startsWith("arruda_google_state="))?.slice("arruda_google_state=".length);
      const signed = jwt.verify(stateCookie || "", secret);
      const providedState = String(req.query.state || "");
      const expectedState = String(signed.state || "");
      const providedStateBuffer = Buffer.from(providedState);
      const expectedStateBuffer = Buffer.from(expectedState);
      const stateMatches = providedStateBuffer.length === expectedStateBuffer.length && providedStateBuffer.length > 0 && crypto.timingSafeEqual(providedStateBuffer, expectedStateBuffer);
      if (signed.purpose !== "google-oauth" || !stateMatches || !req.query.code) return redirectError();
      const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code: String(req.query.code), client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, redirect_uri: googleCallbackUrl(), grant_type: "authorization_code" }),
      });
      const tokens = await tokenResponse.json();
      if (!tokenResponse.ok || !tokens.id_token) return redirectError();
      const verifyResponse = await fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(tokens.id_token));
      const identity = await verifyResponse.json();
      if (!verifyResponse.ok || identity.aud !== process.env.GOOGLE_CLIENT_ID || identity.email_verified !== "true" || !emailValid(identity.email || "")) return redirectError();
      const customer = await findOrCreateCustomer({ email: String(identity.email).toLowerCase(), nome: identity.name || identity.given_name || "" });
      await authTablesReady;
      if (!identity.sub) return redirectError();
      await pool.execute("INSERT INTO storefront_customer_auth_methods(cliente_id,provider,provider_subject,email) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE provider_subject=VALUES(provider_subject),email=VALUES(email)", [customer.id, "google", String(identity.sub), String(identity.email).toLowerCase()]);
      const exchangeCode = crypto.randomBytes(32).toString("hex");
      await pool.execute("INSERT INTO storefront_oauth_codes(code_hash,cliente_id,expires_at) VALUES(?,?,DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 MINUTE))", [hashCode(exchangeCode), customer.id]);
      const secure = baseUrl().startsWith("https://") ? "; Secure" : "";
      res.setHeader("Set-Cookie", "arruda_google_state=; HttpOnly; SameSite=Lax; Path=/auth/google/callback; Max-Age=0" + secure);
      res.redirect(baseUrl() + "/minha-conta.html?google_code=" + encodeURIComponent(exchangeCode) + (customer._created ? "&google_new=1" : ""));
    } catch (error) {
      console.error("[Google OAuth callback] failure", {
        code: String(error?.code || "OAUTH_CALLBACK_FAILED").slice(0, 48),
        name: String(error?.name || "Error").slice(0, 48),
      });
      redirectError();
    }
  });

  app.post("/api/storefront/auth/google/exchange", customerLoginLimiter, async (req, res, next) => {
    try {
      await authTablesReady;
      const code = String(req.body?.code || "");
      if (!/^[a-f0-9]{64}$/.test(code)) return res.status(400).json({ erro: "Código de autenticação inválido." });
      const [[exchange]] = await pool.execute("SELECT cliente_id FROM storefront_oauth_codes WHERE code_hash=? AND expires_at>UTC_TIMESTAMP() LIMIT 1", [hashCode(code)]);
      if (!exchange) return res.status(401).json({ erro: "A autenticação expirou. Tente novamente." });
      const [consumed] = await pool.execute("DELETE FROM storefront_oauth_codes WHERE code_hash=? AND expires_at>UTC_TIMESTAMP()", [hashCode(code)]);
      if (Number(consumed.affectedRows) !== 1) return res.status(401).json({ erro: "A autenticação expirou. Tente novamente." });
      const [[customer]] = await pool.execute("SELECT id,nome,email,telefone FROM clientes WHERE id=? AND ativo=TRUE LIMIT 1", [exchange.cliente_id]);
      if (!customer) return res.status(401).json({ erro: "Conta não encontrada." });
      await setCustomerSession(res, customer);
      res.json({ cliente: customer });
    } catch (error) { next(error); }
  });

  app.get("/api/storefront/auth-methods", customerAuth, async (req, res, next) => {
    try {
      await authTablesReady;
      await pool.execute("INSERT INTO storefront_customer_auth_methods(cliente_id,provider,provider_subject,email) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE email=VALUES(email)", [req.customer.id, "email", req.customer.email, req.customer.email]);
      const [rows] = await pool.execute("SELECT provider,email,linked_at FROM storefront_customer_auth_methods WHERE cliente_id=? ORDER BY provider", [req.customer.id]);
      res.json(rows.map(row => ({ provider: row.provider, email: row.email, linked_at: row.linked_at })));
    } catch (error) { next(error); }
  });

  app.delete("/api/storefront/auth-methods/:provider", customerAuth, async (req, res, next) => {
    try {
      if (req.params.provider !== "google") return res.status(400).json({ erro: "O acesso por e-mail é necessário para manter sua conta." });
      const [result] = await pool.execute("DELETE FROM storefront_customer_auth_methods WHERE cliente_id=? AND provider='google'", [req.customer.id]);
      res.json({ removido: Boolean(result.affectedRows) });
    } catch (error) { next(error); }
  });

  app.post("/api/storefront/account-deletion/send-code", customerLoginLimiter, customerAuth, async (req, res, next) => {
    try {
      await authTablesReady;
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
      await pool.execute("DELETE FROM storefront_account_deletion_codes WHERE cliente_id=?", [req.customer.id]);
      await pool.execute("INSERT INTO storefront_account_deletion_codes(cliente_id,code_hash,expires_at) VALUES(?,?,DATE_ADD(UTC_TIMESTAMP(), INTERVAL 10 MINUTE))", [req.customer.id, hashCode(code + secret)]);
      try { await sendOtpEmail(req.customer.email, code); }
      catch (mailError) { await pool.execute("DELETE FROM storefront_account_deletion_codes WHERE cliente_id=?", [req.customer.id]); throw mailError; }
      res.json({ enviado: true, mensagem: "Enviamos um código de confirmação para o e-mail da sua conta. Ele vale por 10 minutos." });
    } catch (error) { next(error); }
  });

  app.delete("/api/storefront/account", customerLoginLimiter, customerAuth, async (req, res, next) => {
    const connection = await pool.getConnection();
    let removedEmail;
    try {
      await authTablesReady;
      if (String(req.body?.confirmacao || "") !== "EXCLUIR") return res.status(400).json({ erro: "Digite EXCLUIR para confirmar a solicitação." });
      const code = String(req.body?.codigo || "").replace(/\D/g, "").slice(0, 6);
      if (!/^\d{6}$/.test(code)) return res.status(400).json({ erro: "Informe o código de confirmação de 6 dígitos." });
      await connection.beginTransaction();
      const [[customer]] = await connection.execute("SELECT id,email,ativo FROM clientes WHERE id=? FOR UPDATE", [req.customer.id]);
      if (!customer || !customer.ativo) throw Object.assign(new Error("Esta conta já está desativada."), { status: 401 });
      const [[challenge]] = await connection.execute("SELECT id,code_hash,tentativas FROM storefront_account_deletion_codes WHERE cliente_id=? AND expires_at>UTC_TIMESTAMP() ORDER BY id DESC LIMIT 1 FOR UPDATE", [req.customer.id]);
      if (!challenge || Number(challenge.tentativas) >= 5) throw Object.assign(new Error("Código inválido ou expirado. Solicite outro."), { status: 401 });
      const submitted = Buffer.from(hashCode(code + secret), "hex");
      const expected = Buffer.from(challenge.code_hash, "hex");
      if (submitted.length !== expected.length || !crypto.timingSafeEqual(submitted, expected)) {
        await connection.execute("UPDATE storefront_account_deletion_codes SET tentativas=tentativas+1 WHERE id=?", [challenge.id]);
        await connection.commit();
        return res.status(401).json({ erro: "Código inválido ou expirado." });
      }
      const [[openOrder]] = await connection.execute("SELECT codigo,status FROM pedidos WHERE cliente_id=? AND status NOT IN ('concluido','cancelado') LIMIT 1 FOR UPDATE", [req.customer.id]);
      if (openOrder) throw Object.assign(new Error("Sua conta ainda possui pedido em andamento (" + openOrder.codigo + "). Aguarde a conclusão ou o cancelamento para excluir a conta."), { status: 409 });
      const identifier = crypto.createHash("sha256").update(String(req.customer.id) + ":" + crypto.randomBytes(32).toString("hex")).digest("hex");
      removedEmail = "removido-" + identifier + "@deleted.invalid";
      const randomCredential = await bcrypt.hash(crypto.randomBytes(48).toString("hex"), 12);
      await connection.execute("UPDATE pedidos SET cliente_nome='Usuário removido',cliente_email=?,cliente_telefone=NULL,endereco=NULL,observacoes=NULL,cliente_id=NULL WHERE cliente_id=?", [removedEmail, req.customer.id]);
      await connection.execute("DELETE FROM storefront_customer_addresses WHERE cliente_id=?", [req.customer.id]);
      await connection.execute("DELETE FROM storefront_saved_cards WHERE cliente_id=?", [req.customer.id]);
      await connection.execute("DELETE FROM storefront_customer_auth_methods WHERE cliente_id=?", [req.customer.id]);
      await connection.execute("DELETE FROM storefront_customer_sessions WHERE cliente_id=?", [req.customer.id]);
      await connection.execute("DELETE FROM storefront_customer_carts WHERE cliente_id=?", [req.customer.id]);
      await connection.execute("DELETE FROM storefront_oauth_codes WHERE cliente_id=?", [req.customer.id]);
      await connection.execute("DELETE FROM storefront_auth_codes WHERE email=?", [customer.email]);
      await connection.execute("DELETE FROM storefront_account_deletion_codes WHERE cliente_id=?", [req.customer.id]);
      await connection.execute("UPDATE clientes SET nome='Usuário removido',email=?,telefone=NULL,senha_hash=?,ativo=FALSE WHERE id=?", [removedEmail, randomCredential, req.customer.id]);
      await connection.commit();
      const externalCleanupPending = false;
      clearCustomerCookie(res);
      res.json({ removida: true, mensagem: "Conta desativada e dados pessoais anonimizados. O histórico financeiro foi preservado.", externalCleanupPending });
    } catch (error) {
      try { await connection.rollback(); } catch {}
      next(error);
    } finally { connection.release(); }
  });


  app.post("/api/storefront/email-change/send-code", customerLoginLimiter, customerAuth, async (req,res,next) => {
    try {
      await emailChangeTablesReady;
      const email=String(req.body?.email||"").trim().toLowerCase();
      if(!emailValid(email)||email.length>190)return res.status(400).json({erro:"Informe um novo e-mail válido."});
      if(email===String(req.customer.email).toLowerCase())return res.status(400).json({erro:"Este já é o e-mail atual da sua conta."});
      const [[used]]=await pool.execute("SELECT id FROM clientes WHERE email=? AND id<>? LIMIT 1",[email,req.customer.id]);
      if(used)return res.status(409).json({erro:"Este e-mail já está vinculado a outra conta."});
      const code=String(crypto.randomInt(0,1000000)).padStart(6,"0");
      await pool.execute("DELETE FROM storefront_email_change_codes WHERE cliente_id=?",[req.customer.id]);
      await pool.execute("INSERT INTO storefront_email_change_codes(cliente_id,new_email,code_hash,expires_at) VALUES(?,?,?,DATE_ADD(UTC_TIMESTAMP(), INTERVAL 10 MINUTE))",[req.customer.id,email,hashCode(code+secret)]);
      try{await sendOtpEmail(email,code);}catch(mailError){await pool.execute("DELETE FROM storefront_email_change_codes WHERE cliente_id=?",[req.customer.id]);throw mailError;}
      res.json({enviado:true,mensagem:"Código enviado ao novo endereço."});
    }catch(error){next(error);}
  });

  app.post("/api/storefront/email-change/verify", customerLoginLimiter, customerAuth, async (req,res,next) => {
    const connection=await pool.getConnection();
    try{
      await emailChangeTablesReady;
      const email=String(req.body?.email||"").trim().toLowerCase();
      const code=String(req.body?.codigo||"").replace(/\D/g,"").slice(0,6);
      if(!emailValid(email)||!/^\d{6}$/.test(code))return res.status(400).json({erro:"Informe o novo e-mail e o código de 6 dígitos."});
      await connection.beginTransaction();
      const [[challenge]]=await connection.execute("SELECT id,new_email,code_hash,tentativas FROM storefront_email_change_codes WHERE cliente_id=? AND new_email=? AND expires_at>UTC_TIMESTAMP() ORDER BY id DESC LIMIT 1 FOR UPDATE",[req.customer.id,email]);
      if(!challenge||Number(challenge.tentativas)>=5){await connection.rollback();return res.status(401).json({erro:"Código inválido ou expirado. Solicite outro."});}
      const submitted=Buffer.from(hashCode(code+secret),"hex"),expected=Buffer.from(challenge.code_hash,"hex");
      if(submitted.length!==expected.length||!crypto.timingSafeEqual(submitted,expected)){
        await connection.execute("UPDATE storefront_email_change_codes SET tentativas=tentativas+1 WHERE id=?",[challenge.id]);
        await connection.commit();return res.status(401).json({erro:"Código inválido ou expirado."});
      }
      const [[existing]]=await connection.execute("SELECT id FROM clientes WHERE email=? AND id<>? LIMIT 1 FOR UPDATE",[email,req.customer.id]);
      if(existing){await connection.rollback();return res.status(409).json({erro:"Este e-mail já está vinculado a outra conta."});}
      await connection.execute("UPDATE clientes SET email=? WHERE id=?",[email,req.customer.id]);
      await connection.execute("INSERT INTO storefront_customer_auth_methods(cliente_id,provider,provider_subject,email) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE provider_subject=VALUES(provider_subject),email=VALUES(email)",[req.customer.id,"email",email,email]);
      await connection.execute("DELETE FROM storefront_email_change_codes WHERE cliente_id=?",[req.customer.id]);
      await connection.commit();
      const customer={...req.customer,email};
      await pool.execute("UPDATE storefront_customer_sessions SET revoked_at=UTC_TIMESTAMP() WHERE jti=? AND revoked_at IS NULL", [req.customerSessionJti]);
      await setCustomerSession(res, customer);
      res.json({cliente:customer});
    }catch(error){try{await connection.rollback();}catch{}next(error);}
    finally{connection.release();}
  });

  app.post("/api/storefront/auth/logout", async (req, res, next) => {
    try {
      const token = readCookie(req, "arruda_customer_session");
      if (token) {
        try {
          const payload = jwt.verify(token, secret);
          if (payload.role === "customer" && payload.jti) {
            await authTablesReady;
            await pool.execute("UPDATE storefront_customer_sessions SET revoked_at=UTC_TIMESTAMP() WHERE jti=? AND revoked_at IS NULL", [String(payload.jti)]);
          }
        } catch {}
      }
      clearCustomerCookie(res);
      res.json({ encerrada: true });
    } catch (error) { next(error); }
  });

  app.get("/api/storefront/me", customerAuth, (req, res) => res.json({ cliente: req.customer }));
  app.put("/api/storefront/me", customerAuth, async (req, res, next) => {
    try {
      const nome = normalizeCustomerName(req.body?.nome);
      const telefone = normalizeCustomerPhone(req.body?.telefone);
      if (!customerNameValid(nome)) return res.status(400).json({ erro: "Informe um nome válido, usando somente letras, espaços ou apóstrofo." });
      if (telefone === null) return res.status(400).json({ erro: "Informe um telefone válido com DDD e 10 ou 11 números." });
      await pool.execute("UPDATE clientes SET nome=?,telefone=? WHERE id=?", [nome, telefone || null, req.customer.id]);
      const [[cliente]] = await pool.execute("SELECT id,nome,email,telefone FROM clientes WHERE id=? LIMIT 1", [req.customer.id]);
      res.json({ cliente });
    } catch (error) { next(error); }
  });

  app.get("/api/storefront/cep/:cep", customerAuth, async (req, res, next) => {
    try {
      const result = await lookupCep(req.params.cep);
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.json(result);
    } catch (error) { next(error); }
  });

  app.get("/api/storefront/addresses", customerAuth, async (req, res, next) => {
    try {
      await authTablesReady;
      const [rows] = await pool.execute("SELECT id,cep,rua,numero,complemento,bairro,cidade,uf,principal FROM storefront_customer_addresses WHERE cliente_id=? ORDER BY principal DESC,id DESC", [req.customer.id]);
      res.json(rows);
    } catch (error) { next(error); }
  });

  app.post("/api/storefront/addresses", customerAuth, async (req, res, next) => {
    let connection;
    try {
      await authTablesReady;
      const values = await validateAddress(req.body || {});
      connection = await pool.getConnection();
      await connection.beginTransaction();
      await connection.execute("SELECT id FROM clientes WHERE id=? FOR UPDATE", [req.customer.id]);
      const [[duplicate]] = await connection.execute(
        "SELECT id FROM storefront_customer_addresses WHERE cliente_id=? AND cep=? AND LOWER(rua)=LOWER(?) AND LOWER(numero)=LOWER(?) LIMIT 1 FOR UPDATE",
        [req.customer.id, values.cep, values.rua, values.numero]
      );
      if (duplicate) throw Object.assign(new Error("Este endereço já está cadastrado na sua conta."), { status: 409 });
      const [[countRow]] = await connection.execute(
        "SELECT COUNT(*) AS total, COALESCE(SUM(principal),0) AS hasPrimary FROM storefront_customer_addresses WHERE cliente_id=? FOR UPDATE",
        [req.customer.id]
      );
      const principal = Boolean(req.body?.principal) || Number(countRow.total) === 0 || Number(countRow.hasPrimary) === 0;
      if (principal) await connection.execute("UPDATE storefront_customer_addresses SET principal=0 WHERE cliente_id=?", [req.customer.id]);
      const [created] = await connection.execute(
        "INSERT INTO storefront_customer_addresses(cliente_id,cep,rua,numero,complemento,bairro,cidade,uf,principal) VALUES(?,?,?,?,?,?,?,?,?)",
        [req.customer.id, values.cep, values.rua, values.numero, values.complemento || null, values.bairro, values.cidade, values.uf, principal ? 1 : 0]
      );
      await connection.commit();
      res.status(201).json({ id: created.insertId, criado: true, principal, geocodificado: values.geocodificado });
    } catch (error) {
      try { await connection.rollback(); } catch {}
      next(error);
    } finally { connection?.release(); }
  });

  app.put("/api/storefront/addresses/:id", customerAuth, async (req, res, next) => {
    let connection;
    try {
      await authTablesReady;
      const values = await validateAddress(req.body || {});
      const id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ erro: "Endereço inválido." });
      connection = await pool.getConnection();
      await connection.beginTransaction();
      await connection.execute("SELECT id FROM clientes WHERE id=? FOR UPDATE", [req.customer.id]);
      const [[owned]] = await connection.execute(
        "SELECT id,principal FROM storefront_customer_addresses WHERE id=? AND cliente_id=? FOR UPDATE",
        [id, req.customer.id]
      );
      if (!owned) throw Object.assign(new Error("Endereço não encontrado."), { status: 404 });
      const [[duplicate]] = await connection.execute(
        "SELECT id FROM storefront_customer_addresses WHERE cliente_id=? AND id<>? AND cep=? AND LOWER(rua)=LOWER(?) AND LOWER(numero)=LOWER(?) LIMIT 1",
        [req.customer.id, id, values.cep, values.rua, values.numero]
      );
      if (duplicate) throw Object.assign(new Error("Este endereço já está cadastrado na sua conta."), { status: 409 });
      const [[primaryCount]] = await connection.execute("SELECT COALESCE(SUM(principal),0) AS total FROM storefront_customer_addresses WHERE cliente_id=? AND id<>?", [req.customer.id, id]);
      const principal = Boolean(req.body?.principal) || Boolean(owned.principal) || Number(primaryCount.total) === 0;
      if (principal) await connection.execute("UPDATE storefront_customer_addresses SET principal=0 WHERE cliente_id=?", [req.customer.id]);
      await connection.execute(
        "UPDATE storefront_customer_addresses SET cep=?,rua=?,numero=?,complemento=?,bairro=?,cidade=?,uf=?,principal=? WHERE id=? AND cliente_id=?",
        [values.cep, values.rua, values.numero, values.complemento || null, values.bairro, values.cidade, values.uf, principal ? 1 : 0, id, req.customer.id]
      );
      await connection.commit();
      res.json({ atualizado: true, principal, geocodificado: values.geocodificado });
    } catch (error) {
      try { await connection.rollback(); } catch {}
      next(error);
    } finally { connection?.release(); }
  });

  app.delete("/api/storefront/addresses/:id", customerAuth, async (req, res, next) => {
    const connection = await pool.getConnection();
    try {
      await authTablesReady;
      const id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ erro: "Endereço inválido." });
      await connection.beginTransaction();
      const [[owned]] = await connection.execute(
        "SELECT id,principal FROM storefront_customer_addresses WHERE id=? AND cliente_id=? FOR UPDATE",
        [id, req.customer.id]
      );
      if (!owned) throw Object.assign(new Error("Endereço não encontrado."), { status: 404 });
      await connection.execute("DELETE FROM storefront_customer_addresses WHERE id=? AND cliente_id=?", [id, req.customer.id]);
      if (owned.principal) {
        const [[nextAddress]] = await connection.execute(
          "SELECT id FROM storefront_customer_addresses WHERE cliente_id=? ORDER BY id DESC LIMIT 1 FOR UPDATE",
          [req.customer.id]
        );
        if (nextAddress) await connection.execute(
          "UPDATE storefront_customer_addresses SET principal=1 WHERE id=? AND cliente_id=?",
          [nextAddress.id, req.customer.id]
        );
      }
      await connection.commit();
      res.json({ removido: true });
    } catch (error) {
      try { await connection.rollback(); } catch {}
      next(error);
    } finally { connection.release(); }
  });

  app.patch("/api/storefront/addresses/:id/primary", customerAuth, async (req, res, next) => {
    const connection = await pool.getConnection();
    try {
      await authTablesReady;
      const id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ erro: "Endereço inválido." });
      await connection.beginTransaction();
      const [[owned]] = await connection.execute(
        "SELECT id FROM storefront_customer_addresses WHERE id=? AND cliente_id=? FOR UPDATE",
        [id, req.customer.id]
      );
      if (!owned) throw Object.assign(new Error("Endereço não encontrado."), { status: 404 });
      await connection.execute("UPDATE storefront_customer_addresses SET principal=0 WHERE cliente_id=?", [req.customer.id]);
      await connection.execute("UPDATE storefront_customer_addresses SET principal=1 WHERE id=? AND cliente_id=?", [id, req.customer.id]);
      await connection.commit();
      res.json({ principal: true });
    } catch (error) {
      try { await connection.rollback(); } catch {}
      next(error);
    } finally { connection.release(); }
  });

  app.get("/api/storefront/payments", customerAuth, async (req,res,next)=>{
    try{await pixSchemaReady;}catch(error){return next(error);}
    try{
      const [rows]=await pool.execute("SELECT a.id,a.pedido_id,a.external_reference,a.metodo,a.amount,a.status,a.status_detail,a.qr_code,a.expires_at,a.payment_id,a.payment_recorded_at,a.confirmed_by,a.confirmed_at,a.confirmed_amount,a.installments,a.fee_amount,a.gross_amount,a.net_amount,a.payment_method_type,a.criado_em,pm.provider AS payment_provider,p.codigo,p.criado_em AS pedido_criado_em FROM storefront_payment_attempts a INNER JOIN pedidos p ON p.id=a.pedido_id AND p.cliente_id=a.cliente_id LEFT JOIN payment_methods pm ON pm.id=a.payment_method_id WHERE a.cliente_id=? ORDER BY a.criado_em DESC,a.id DESC LIMIT 100",[req.customer.id]);
      res.json(rows);
    }catch(error){next(error);}
  });


  app.get("/api/storefront/payment-preference",customerAuth,(_req,res)=>res.json({metodo:"pix"}));
  app.put("/api/storefront/payment-preference",customerAuth,(_req,res)=>res.status(410).json({erro:"A loja aceita exclusivamente Pix Nubank PJ."}));

  app.get("/api/storefront/orders", customerAuth, async (req, res, next) => {
    try {
      const promotionSelect=await promotionsReady()?"p.discount_amount,p.coupon_code,p.discount_snapshot,p.offer_snapshot":"0 AS discount_amount,NULL AS coupon_code,NULL AS discount_snapshot,NULL AS offer_snapshot";
      const [orders] = await pool.execute(
        `SELECT p.id,p.codigo,p.status,COALESCE(p.fulfillment_status,CASE WHEN p.status='pronto' THEN 'pronto' WHEN p.status='saiu_entrega' THEN 'saiu_para_entrega' WHEN p.status='concluido' THEN 'entregue' WHEN p.status='cancelado' THEN 'cancelado' ELSE 'em_preparo' END) AS fulfillment_status,DATE_FORMAT(p.fulfillment_updated_at,'%Y-%m-%dT%H:%i:%sZ') AS fulfillment_updated_at,p.total,p.subtotal,${promotionSelect},p.taxa_entrega,p.tipo_entrega,p.delivery_status,p.criado_em,
          latest.pagamento_status,latest.metodo,latest.confirmed_by,latest.confirmed_at,latest.confirmed_amount,latest.payment_recorded_at
         FROM pedidos p
         LEFT JOIN (
           SELECT ranked.pedido_id,ranked.cliente_id,ranked.pagamento_status,ranked.metodo,ranked.confirmed_by,ranked.confirmed_at,ranked.confirmed_amount,ranked.payment_recorded_at
           FROM (
             SELECT a.pedido_id,a.cliente_id,a.status AS pagamento_status,a.metodo,a.confirmed_by,a.confirmed_at,a.confirmed_amount,a.payment_recorded_at,
               ROW_NUMBER() OVER (
                 PARTITION BY a.pedido_id,a.cliente_id
                 ORDER BY a.criado_em DESC,a.id DESC
               ) AS rn
             FROM storefront_payment_attempts a
             WHERE a.cliente_id=?
           ) ranked
           WHERE ranked.rn=1
         ) latest ON latest.pedido_id=p.id AND latest.cliente_id=p.cliente_id
         WHERE p.cliente_id=? AND p.origem='site'
         ORDER BY p.criado_em DESC LIMIT 50`,
        [req.customer.id,req.customer.id]
      );
      res.json(orders);
    } catch (error) { next(error); }
  });


  app.get("/api/storefront/config",async(_req,res)=>{const config=pixConfiguration();const deliveryFeeConfigured=process.env.DELIVERY_FEE!==undefined&&Number.isFinite(Number(process.env.DELIVERY_FEE))&&Number(process.env.DELIVERY_FEE)>=0;res.json({provider:"nubank_pix",pixReady:config.ready,paymentsReady:config.ready,missingPixConfiguration:config.missing,configurationError:config.ready?null:"Configure as variáveis privadas: "+config.missing.join(", ")+".",deliveryFee:deliveryFeeConfigured?Number(process.env.DELIVERY_FEE):null,deliveryFeeConfigured,paymentMethods:["pix"]});});


  app.get("/api/storefront/cards",customerAuth,(_req,res)=>res.json([]));
  app.post("/api/storefront/cards",customerAuth,(_req,res)=>res.status(410).json({erro:"Cartões foram desativados. A loja aceita somente Pix."}));
  app.patch("/api/storefront/cards/:id/primary",customerAuth,(_req,res)=>res.status(410).json({erro:"Cartões foram desativados."}));
  app.delete("/api/storefront/cards/:id",customerAuth,(_req,res)=>res.status(410).json({erro:"Cartões foram desativados; o histórico foi preservado."}));

  app.get("/api/storefront/cart", customerAuth, async (req, res, next) => {
    try {
      await authTablesReady;
      const [[row]] = await pool.execute("SELECT itens FROM storefront_customer_carts WHERE cliente_id=? LIMIT 1", [req.customer.id]);
      let itens = row?.itens || [];
      if (typeof itens === "string") { try { itens = JSON.parse(itens); } catch { itens = []; } }
      res.json({ itens: Array.isArray(itens) ? itens : [] });
    } catch (error) { next(error); }
  });

  app.put("/api/storefront/cart", customerAuth, async (req, res, next) => {
    try {
      await authTablesReady;
      const incoming = Array.isArray(req.body?.itens) ? req.body.itens : [];
      if (incoming.length > 100) return res.status(400).json({ erro: "O carrinho excede o limite de itens." });
      const itens = incoming.map(item => ({
        produto_id: Number(item.produto_id),
        quantidade: Number(item.quantidade),
        selecao: String(item.selecao || "").trim().slice(0, 300)
      }));
      if (itens.some(item => !Number.isSafeInteger(item.produto_id) || item.produto_id < 1 || !Number.isInteger(item.quantidade) || item.quantidade < 1 || item.quantidade > 999)) {
        return res.status(400).json({ erro: "Há itens ou quantidades inválidas no carrinho." });
      }
      await pool.execute(
        "INSERT INTO storefront_customer_carts(cliente_id,itens) VALUES(?,?) ON DUPLICATE KEY UPDATE itens=VALUES(itens),updated_at=CURRENT_TIMESTAMP",
        [req.customer.id, JSON.stringify(itens)]
      );
      res.json({ sincronizado: true, quantidade: itens.length });
    } catch (error) { next(error); }
  });


  app.post("/api/storefront/coupons/validate",customerAuth,async(req,res,next)=>{try{const items=await loadPromotionItems(pool,Array.isArray(req.body?.itens)?req.body.itens:[]);if(!items.length||items.length>50)return res.status(400).json({erro:"Informe de 1 a 50 itens válidos."});const pricing=await applyPromotions(pool,items,req.customer.id,String(req.body?.code||""),{});res.set("Cache-Control","no-store");res.json({valid:true,code:pricing.coupon?.code||null,subtotal:pricing.subtotal,discount:pricing.discount,total:pricing.totalBeforeDelivery,offers:pricing.offers});}catch(error){if(error.status)return res.status(error.status).json({erro:error.message});next(error);}});
  app.post("/api/storefront/quote",customerAuth,async(req,res,next)=>{try{await app.locals.paymentMethodsReady;const cfg=pixConfiguration();if(!cfg.ready)return res.status(503).json({erro:"Pix Nubank não está configurado.",missing:cfg.missing});const items=Array.isArray(req.body?.itens)?req.body.itens:[];if(!items.length||items.length>50)return res.status(400).json({erro:"Informe de 1 a 50 itens válidos."});const [[method]]=await pool.execute("SELECT id FROM payment_methods WHERE active=1 AND category='pix' AND payment_type='ONLINE' AND provider='nubank_pix' LIMIT 1");if(!method)return res.status(409).json({erro:"Pix Nubank não está ativo."});const pricingItems=await loadPromotionItems(pool,items);const pricing=await applyPromotions(pool,pricingItems,req.customer.id,String(req.body?.cupom||""));const deliveryFee=req.body?.tipo_entrega==="retirada"?0:money(Math.max(0,Number(process.env.DELIVERY_FEE||0)));const total=money(pricing.subtotal-pricing.discount+deliveryFee);res.set("Cache-Control","no-store");res.json({metodo:"pix",provider:"nubank_pix",subtotal:pricing.subtotal,discount:pricing.discount,discountAmount:pricing.discount,coupon:pricing.coupon,offers:pricing.offers,deliveryFee,total,installments:1,feeAmount:0});}catch(error){if(error.status)return res.status(error.status).json({erro:error.message});next(error);}});


  app.post("/api/storefront/orders",customerAuth,async(req,res,next)=>{const connection=await pool.getConnection();try{await app.locals.paymentMethodsReady;const cfg=pixConfiguration();if(!cfg.ready)return res.status(503).json({erro:"Pix Nubank não está configurado.",missing:cfg.missing});const [[method]]=await pool.execute("SELECT id FROM payment_methods WHERE active=1 AND category='pix' AND payment_type='ONLINE' AND provider='nubank_pix' LIMIT 1");if(!method)return res.status(409).json({erro:"Pix Nubank não está ativo."});const body=req.body||{},items=Array.isArray(body.itens)?body.itens:[];if(!items.length||items.length>50)return res.status(400).json({erro:"Informe de 1 a 50 itens válidos."});const delivery=body.tipo_entrega==="retirada"?"retirada":"entrega";let address=String(body.endereco||"").trim().slice(0,500);let addressParts=null;await authTablesReady;const savedAddressId=Number(body.endereco_id||0);if(delivery==="entrega"&&Number.isSafeInteger(savedAddressId)&&savedAddressId>0){const [[saved]]=await pool.execute("SELECT cep,rua,numero,complemento,bairro,cidade,uf FROM storefront_customer_addresses WHERE id=? AND cliente_id=? LIMIT 1",[savedAddressId,req.customer.id]);if(!saved)return res.status(400).json({erro:"Endereço não pertence à sua conta."});await validateAddress({...saved,confirmar_endereco:true});address=[saved.rua,saved.numero,saved.complemento,saved.bairro,saved.cidade+"/"+saved.uf,saved.cep].filter(Boolean).join(", ");addressParts={...saved,referencia:String(body.endereco_dados?.referencia||"").trim().slice(0,255)};}else if(delivery==="entrega"){if(!body.endereco_dados||typeof body.endereco_dados!=="object")return res.status(400).json({erro:"Informe o endereço completo para entrega."});const validated=await validateAddress({...body.endereco_dados,confirmar_endereco:true});address=[validated.rua,validated.numero,validated.complemento,validated.bairro,validated.cidade+"/"+validated.uf,validated.cep].filter(Boolean).join(", ");addressParts={...validated,referencia:String(body.endereco_dados.referencia||"").trim().slice(0,255)};}if(delivery==="entrega"&&(address.length<12||!/\d/.test(address)))return res.status(400).json({erro:"Informe rua, número, bairro, cidade e CEP."});await connection.beginTransaction();let subtotal=0;const snapshot=[];for(const item of items){const id=Number(item.produto_id),quantity=Number(item.quantidade);if(!Number.isSafeInteger(id)||id<1||!Number.isInteger(quantity)||quantity<1||quantity>999)throw Object.assign(new Error("Item ou quantidade inválida."),{status:400});const [[product]]=await connection.execute("SELECT id,nome,preco,disponivel,opcoes,categoria_id FROM produtos WHERE id=? FOR UPDATE",[id]);if(!product||!product.disponivel)throw Object.assign(new Error("Produto indisponível."),{status:409});const [[foodInfo]]=await connection.execute("SELECT ingredients,allergens,cross_contact,contains_gluten,contains_lactose,net_weight,quantity_description,storage_instructions,shelf_life_description FROM product_food_information WHERE product_id=? LIMIT 1",[id]);let options=product.opcoes;if(typeof options==="string"){try{options=JSON.parse(options)}catch{options={}}}validateCatalogSelection(options,item.selecao);const tiers=Array.isArray(options?.tiers)?options.tiers:[];const tier=tiers.filter(row=>Number(row.min)<=quantity).sort((a,b)=>Number(a.min)-Number(b.min)).pop();const unitPrice=Number(tier?tier.unitPrice:product.preco);if(!Number.isFinite(unitPrice)||unitPrice<0)throw Object.assign(new Error("Preço inválido no cadastro."),{status:500});const lineTotal=money(unitPrice*quantity);subtotal=money(subtotal+lineTotal);const selection=String(item.selecao||"").trim().slice(0,300);snapshot.push({id:product.id,productId:Number(product.id),categoryId:Number(product.categoria_id)||null,name:product.nome,displayName:product.nome+(selection?" — "+selection:""),variation:selection||null,observations:String(item.observacoes||"").trim().slice(0,500)||null,quantity,unitPrice,total:lineTotal,food:{ingredients:foodInfo?.ingredients||null,allergens:foodInfo?.allergens||null,crossContact:foodInfo?.cross_contact||null,gluten:foodInfo?.contains_gluten??null,lactose:foodInfo?.contains_lactose??null,weight:foodInfo?.net_weight??null,quantityDescription:foodInfo?.quantity_description||null,storage:foodInfo?.storage_instructions||null,shelfLife:foodInfo?.shelf_life_description||null}});}const deliveryFee=delivery==="entrega"?money(Math.max(0,Number(process.env.DELIVERY_FEE||0))):0;const promotionsAvailable=await promotionsReady();const pricing=await applyPromotions(connection,snapshot.map(item=>({productId:item.productId,categoryId:item.categoryId,unitPrice:item.unitPrice,quantity:item.quantity})),req.customer.id,String(body.coupon_code||""),{lockCoupon:true});const discount=pricing.discount;const total=money(subtotal-discount+deliveryFee);if(total<=0)throw Object.assign(new Error("Total do pedido inválido."),{status:400});const code="AC-"+crypto.randomUUID().replace(/-/g,"").slice(0,20).toUpperCase();const pixCode=buildPixPayload({key:process.env.NUBANK_PIX_KEY,merchantName:process.env.PIX_MERCHANT_NAME,merchantCity:process.env.PIX_MERCHANT_CITY,amount:total,txid:code});let created;
if(promotionsAvailable){
 [created]=await connection.execute("INSERT INTO pedidos(cliente_id,codigo,cliente_nome,cliente_telefone,cliente_email,tipo_entrega,endereco,endereco_rua,endereco_numero,endereco_complemento,endereco_bairro,endereco_cep,endereco_referencia,fulfillment_status,fulfillment_updated_at,plataforma,origem,status,subtotal,discount_amount,coupon_code,discount_snapshot,offer_snapshot,taxa_entrega,total,observacoes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'em_preparo',UTC_TIMESTAMP(),?,?,?,?,?,?,?,?,?,?,?)",[req.customer.id,code,req.customer.nome,req.customer.telefone,req.customer.email,delivery,delivery==="entrega"?address:null,addressParts?.rua||null,addressParts?.numero||null,addressParts?.complemento||null,addressParts?.bairro||null,addressParts?.cep||null,addressParts?.referencia||null,"site","site","pendente",subtotal,discount,pricing.coupon?.code||null,pricing.coupon?JSON.stringify({code:pricing.coupon.code,type:pricing.coupon.type,value:pricing.coupon.value,discount}):null,pricing.offers.length?JSON.stringify(pricing.offers):null,deliveryFee,total,String(body.observacoes||"").trim().slice(0,1000)||null]);
}else{
 [created]=await connection.execute("INSERT INTO pedidos(cliente_id,codigo,cliente_nome,cliente_telefone,cliente_email,tipo_entrega,endereco,endereco_rua,endereco_numero,endereco_complemento,endereco_bairro,endereco_cep,endereco_referencia,fulfillment_status,fulfillment_updated_at,plataforma,origem,status,subtotal,taxa_entrega,total,observacoes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'em_preparo',UTC_TIMESTAMP(),?,?,?,?,?,?,?)",[req.customer.id,code,req.customer.nome,req.customer.telefone,req.customer.email,delivery,delivery==="entrega"?address:null,addressParts?.rua||null,addressParts?.numero||null,addressParts?.complemento||null,addressParts?.bairro||null,addressParts?.cep||null,addressParts?.referencia||null,"site","site","pendente",subtotal,deliveryFee,total,String(body.observacoes||"").trim().slice(0,1000)||null]);
}
const orderId=created.insertId;
if(promotionsAvailable&&pricing.coupon)await connection.execute("INSERT INTO promo_coupon_redemptions(coupon_id,order_id,customer_id,code_snapshot,discount_amount) VALUES(?,?,?,?,?)",[pricing.coupon.id,orderId,req.customer.id,pricing.coupon.code,discount]);for(const item of snapshot){const [orderItem]=await connection.execute("INSERT INTO pedido_itens(pedido_id,produto_id,produto_nome,quantidade,preco_unitario,total,variacao,observacoes) VALUES(?,?,?,?,?,?,?,?)",[orderId,item.id,item.name,item.quantity,item.unitPrice,item.total,item.variation,item.observations]);const food=item.food||{};await connection.execute("INSERT INTO order_item_food_snapshots(pedido_id,pedido_item_id,product_id,product_name,ingredients,allergens,cross_contact,contains_gluten,contains_lactose,net_weight,quantity_description,storage_instructions,shelf_life_description) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",[orderId,orderItem.insertId,item.id,item.name,food.ingredients,food.allergens,food.crossContact,food.gluten,food.lactose,food.weight,food.quantityDescription,food.storage,food.shelfLife]);}const ttl=pixTtlMinutes();await connection.execute("INSERT INTO storefront_payment_attempts(pedido_id,cliente_id,payment_method_id,external_reference,metodo,amount,installments,fee_amount,gross_amount,net_amount,payment_method_type,status,qr_code,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,DATE_ADD(UTC_TIMESTAMP(), INTERVAL "+ttl+" MINUTE))",[orderId,req.customer.id,method.id,code,"pix",total,1,0,total,total,"pix","pending",pixCode]);const [[expiryRow]]=await connection.execute("SELECT DATE_FORMAT(expires_at,'%Y-%m-%dT%H:%i:%sZ') AS pix_expires_at FROM storefront_payment_attempts WHERE pedido_id=? ORDER BY id DESC LIMIT 1",[orderId]);const pixExpiresAt=expiryRow?.pix_expires_at||null;await connection.commit();app.locals.publishOrderUpdate?.({type:"order:created",customerId:req.customer.id,order:{id:orderId,codigo:code,fulfillment_status:"em_preparo"}});notifyOrderCreated({to:req.customer.email,customerName:req.customer.nome,orderCode:code,total,items:snapshot.map(item=>({name:item.displayName,quantity:item.quantity,total:item.total})),accountUrl:baseUrl()+"/minha-conta.html"});void newOrderNotifier.notify({orderId,orderCode:code,customerName:req.customer.nome,phone:req.customer.telefone,total,deliveryType:delivery,address:delivery==="entrega"?address:null,observations:String(body.observacoes||"").trim().slice(0,1000)||null,items:snapshot.map(item=>({name:item.name,variation:item.variation,quantity:item.quantity,total:item.total,observations:item.observations}))}).catch(error=>console.error("[NewOrder] dispatch_failed order="+code+" error="+String(error.message||"unknown").slice(0,180)));res.status(201).json({pedido:{id:orderId,codigo:code,total,subtotal,discount_amount:discount,coupon_code:pricing.coupon?.code||null,status:"pendente",pix_expires_at:pixExpiresAt,is_pix_expired:false,seconds_remaining:ttl*60},pagamento:{metodo:"pix",provider:"nubank_pix",status:"pending",qr_code:pixCode,qr_code_base64:null,expires_at:pixExpiresAt,pix_expires_at:pixExpiresAt,is_pix_expired:false,seconds_remaining:ttl*60,installments:1,fee_amount:0,subtotal,delivery_fee:deliveryFee,total,confirmation:"manual",discount_amount:discount,coupon_code:pricing.coupon?.code||null,offers:pricing.offers}});}catch(error){try{await connection.rollback()}catch{}next(error)}finally{connection.release()}});

  const adminAllowed=(req,res,next)=>{if(!["proprietario","gerente"].includes(String(req.admin?.perfil||"")))return res.status(403).json({erro:"Somente Proprietário ou Gerente pode acessar esta operação financeira."});next();};
  const pixRequiredColumns = ["confirmed_by", "confirmed_at", "confirmed_amount", "expires_at"];
  const pixSchemaReady = pool.execute(
    "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME IN (?,?,?,?)",
    ["storefront_payment_attempts", ...pixRequiredColumns],
  ).then(([rows]) => {
    const existingColumns = new Set(rows.map(row => String(row.COLUMN_NAME)));
    const missingColumns = pixRequiredColumns.filter(column => !existingColumns.has(column));
    if (missingColumns.length) {
      throw new Error(
        "[Pix Nubank] Schema incompatível: faltam as colunas " +
        missingColumns.join(", ") +
        " em storefront_payment_attempts. Execute manualmente a migration SQL " +
        "database/migrations/20261224_nubank_pix_manual_confirmation.sql e database/migrations/20261224_nubank_pix_expiration.sql conforme as colunas listadas. " +
        "Nenhuma alteração automática foi executada.",
      );
    }
  });

  app.locals.storefrontSchemaReady = Promise.all([authTablesReady, emailChangeTablesReady, pixSchemaReady]);

  // Expira tentativas Pix vencidas em background, usando apenas colunas existentes.
  let expirySweepRunning = false;
  const sweepExpiredPix = async () => {
    if (expirySweepRunning) return;
    expirySweepRunning = true;
    try {
      await pixSchemaReady;
      const [expired] = await pool.execute(
        "SELECT a.id,p.codigo,p.cliente_nome,p.cliente_email,p.total FROM storefront_payment_attempts a INNER JOIN pedidos p ON p.id=a.pedido_id WHERE a.status='pending' AND p.status='pendente' AND a.expires_at IS NOT NULL AND a.expires_at<=UTC_TIMESTAMP() AND a.confirmed_at IS NULL AND a.payment_recorded_at IS NULL ORDER BY a.expires_at ASC LIMIT 100"
      );
      for (const attempt of expired) {
        const [changed] = await pool.execute(
          "UPDATE storefront_payment_attempts SET status='expired',status_detail='pix_expired' WHERE id=? AND status='pending' AND expires_at<=UTC_TIMESTAMP() AND confirmed_at IS NULL AND payment_recorded_at IS NULL",
          [attempt.id]
        );
        if (changed.affectedRows === 1 && attempt.cliente_email) {
          notifyOrderStatus({to:attempt.cliente_email,customerName:attempt.cliente_nome,orderCode:attempt.codigo,total:attempt.total,status:"expired",accountUrl:baseUrl()+"/minha-conta.html"});
        }
      }
    } catch (error) {
      console.error("[Pix expiry] sweep_failed", String(error.message || "unknown").slice(0, 180));
    } finally {
      expirySweepRunning = false;
    }
  };
  const expirySweepTimer = setInterval(() => { void sweepExpiredPix(); }, 60 * 1000);
  if (typeof expirySweepTimer.unref === "function") expirySweepTimer.unref();
  void sweepExpiredPix();
  app.get("/api/admin/storefront/payments/pending",authenticate,adminAllowed,async(req,res,next)=>{
    try {
      await pixSchemaReady;
      const query=String(req.query?.q||"").trim().slice(0,120);
      const like="%"+query+"%";
      let normalizedAmount=query.replace(/R\$\s*/i,"").replace(/\s/g,"");normalizedAmount=normalizedAmount.includes(",")?normalizedAmount.replace(/\./g,"").replace(",","."):normalizedAmount;
      const amount=/^\d+(?:\.\d{1,2})?$/.test(normalizedAmount)?Number(normalizedAmount):null;
      const [rows]=await pool.execute(
        "SELECT a.id,a.external_reference,a.amount,a.status,a.qr_code,a.criado_em,a.expires_at,CASE WHEN a.status='expired' OR (a.expires_at IS NOT NULL AND a.expires_at<=UTC_TIMESTAMP()) THEN 1 ELSE 0 END AS is_expired,CASE WHEN a.expires_at IS NULL THEN NULL ELSE GREATEST(0,TIMESTAMPDIFF(SECOND,UTC_TIMESTAMP(),a.expires_at)) END AS seconds_remaining,p.codigo,p.cliente_nome,p.cliente_email,p.status AS order_status FROM storefront_payment_attempts a INNER JOIN payment_methods pm ON pm.id=a.payment_method_id AND pm.provider='nubank_pix' INNER JOIN pedidos p ON p.id=a.pedido_id WHERE a.metodo='pix' AND a.status IN ('pending','expired') AND a.confirmed_at IS NULL AND a.payment_recorded_at IS NULL AND (?='' OR p.codigo LIKE ? OR p.cliente_nome LIKE ? OR p.cliente_email LIKE ? OR (? IS NOT NULL AND a.amount=?)) ORDER BY CASE WHEN a.expires_at IS NULL THEN 1 ELSE 0 END ASC,a.expires_at ASC,a.criado_em ASC LIMIT 200",
        [query,like,like,like,amount,amount],
      );
      res.json(rows);
    } catch(error) { next(error); }
  });
  app.post("/api/admin/storefront/payments/:reference/confirm",authenticate,adminAllowed,async(req,res,next)=>{
    const connection=await pool.getConnection();
    try {
      await pixSchemaReady;
      const result=await confirmPixPayment({connection,reference:req.params.reference,confirmedAmount:req.body?.confirmed_amount,adminEmail:req.admin?.email,adminProfile:req.admin?.perfil,observation:req.body?.observation,statementReviewed:req.body?.statement_reviewed===true,reviewExpired:req.body?.review_expired===true});
      if(result.confirmed){
        const [[confirmedOrder]]=await pool.execute("SELECT p.id AS pedido_id,p.codigo,p.cliente_id,p.cliente_nome,p.cliente_email,p.total,p.fulfillment_status,a.confirmed_by,a.confirmed_at,a.confirmed_amount FROM pedidos p INNER JOIN storefront_payment_attempts a ON a.pedido_id=p.id WHERE a.external_reference=? ORDER BY a.id DESC LIMIT 1",[req.params.reference]);
        if(confirmedOrder){
          app.locals.publishOrderUpdate?.({
            type:"order:updated",
            customerId:confirmedOrder.cliente_id,
            order:{
              id:confirmedOrder.pedido_id,
              codigo:confirmedOrder.codigo,
              status:"confirmado",
              pagamento_status:"confirmed",
              fulfillment_status:confirmedOrder.fulfillment_status||"em_preparo",
              confirmed_at:confirmedOrder.confirmed_at
            }
          });
        }
        if(confirmedOrder?.cliente_email){
          void (async()=>{
            const [items]=await pool.execute("SELECT produto_nome,quantidade,total FROM pedido_itens WHERE pedido_id=? ORDER BY id",[confirmedOrder.pedido_id]);
            notifyPixConfirmed({to:confirmedOrder.cliente_email,customerName:confirmedOrder.cliente_nome,orderCode:confirmedOrder.codigo,total:confirmedOrder.confirmed_amount||result.confirmed_amount||confirmedOrder.total,items:items.map(item=>({name:item.produto_nome,quantity:item.quantidade,total:item.total})),accountUrl:baseUrl()+"/minha-conta.html",confirmedBy:confirmedOrder.confirmed_by,confirmedAt:confirmedOrder.confirmed_at});
          })().catch(error=>console.error("[Email] pix_confirmation_lookup_failed",String(error.message||"unknown").slice(0,160)));
        }
      }
      res.json(result);
    } catch(error) {
      if(error.status) return res.status(error.status).json({erro:error.message,...(error.expected_amount!==undefined?{expected_amount:error.expected_amount}:{})});
      next(error);
    } finally { connection.release(); }
  });
  
  app.post("/api/storefront/orders/:code/pix/renew", customerAuth, async (req,res,next) => {
    const connection=await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[order]]=await connection.execute("SELECT id,codigo,status,total FROM pedidos WHERE codigo=? AND cliente_id=? FOR UPDATE",[String(req.params.code),req.customer.id]);
      if(!order){await connection.rollback();return res.status(404).json({erro:"Pedido não encontrado."});}
      if(String(order.status)!=="pendente"){await connection.rollback();return res.status(409).json({erro:"Somente pedidos ainda pendentes podem receber um novo Pix."});}
      const [[attempt]]=await connection.execute("SELECT id,status,expires_at,confirmed_at,payment_recorded_at,amount FROM storefront_payment_attempts WHERE pedido_id=? AND cliente_id=? ORDER BY id DESC LIMIT 1 FOR UPDATE",[order.id,req.customer.id]);
      const [[paymentCount]]=await connection.execute("SELECT COUNT(*) AS total FROM pagamentos WHERE pedido_id=?",[order.id]);
      if(!attempt||attempt.confirmed_at||attempt.payment_recorded_at||Number(paymentCount.total)>0||Math.abs(Number(attempt.amount)-Number(order.total))>0.009){await connection.rollback();return res.status(409).json({erro:"Este pedido já possui confirmação ou registro financeiro e não pode receber outro Pix."});}
      const [[expiry]]=await connection.execute("SELECT CASE WHEN ? IS NOT NULL AND ?<=UTC_TIMESTAMP() THEN 1 ELSE 0 END AS expired",[attempt.expires_at,attempt.expires_at]);
      if(String(attempt.status)==="pending"&&Number(expiry.expired)!==1){await connection.rollback();return res.status(409).json({erro:"O Pix atual ainda está válido. Aguarde a expiração antes de solicitar outro."});}
      if(!["pending","expired"].includes(String(attempt.status))){await connection.rollback();return res.status(409).json({erro:"A tentativa Pix anterior não permite renovação."});}
      const [[method]]=await connection.execute("SELECT id FROM payment_methods WHERE active=1 AND category='pix' AND payment_type='ONLINE' AND provider='nubank_pix' LIMIT 1");
      if(!method){await connection.rollback();return res.status(409).json({erro:"Pix Nubank PJ não está ativo."});}
      const ttl=pixTtlMinutes(),txid=crypto.randomBytes(10).toString("hex").toUpperCase(),reference=String(order.codigo)+"-"+txid;
      const pixCode=buildPixPayload({key:process.env.NUBANK_PIX_KEY,merchantName:process.env.PIX_MERCHANT_NAME,merchantCity:process.env.PIX_MERCHANT_CITY,amount:Number(order.total),txid});
      if(String(attempt.status)==="pending")await connection.execute("UPDATE storefront_payment_attempts SET status='expired',status_detail='pix_expired' WHERE id=? AND status='pending'",[attempt.id]);
      await connection.execute("INSERT INTO storefront_payment_attempts(pedido_id,cliente_id,payment_method_id,external_reference,metodo,amount,installments,fee_amount,gross_amount,net_amount,payment_method_type,status,qr_code,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,DATE_ADD(UTC_TIMESTAMP(), INTERVAL "+ttl+" MINUTE))",[order.id,req.customer.id,method.id,reference,"pix",Number(order.total),1,0,Number(order.total),Number(order.total),"pix","pending",pixCode]);
      const [[newExpiry]]=await connection.execute("SELECT DATE_FORMAT(expires_at,'%Y-%m-%dT%H:%i:%sZ') AS pix_expires_at FROM storefront_payment_attempts WHERE pedido_id=? ORDER BY id DESC LIMIT 1",[order.id]);
      await connection.commit();
      return res.status(201).json({pedido:{id:order.id,codigo:order.codigo,total:Number(order.total),status:"pendente",pix_expires_at:newExpiry.pix_expires_at,is_pix_expired:false,seconds_remaining:ttl*60},pagamento:{metodo:"pix",provider:"nubank_pix",status:"pending",qr_code:pixCode,qr_code_base64:null,expires_at:newExpiry.pix_expires_at,pix_expires_at:newExpiry.pix_expires_at,is_pix_expired:false,seconds_remaining:ttl*60,confirmation:"manual"}});
    } catch(error){try{await connection.rollback()}catch{}next(error);} finally {connection.release();}
  });

  app.post("/api/storefront/orders/:code/cancel", customerAuth, async (req, res, next) => {
    let connection;
    try {
      // A rota depende dos metadados de confirmação manual do Pix.
      // Falha de schema deve ser reportada como indisponibilidade, nunca como 500 genérico.
      try {
        await pixSchemaReady;
      } catch (schemaError) {
        console.error("[OrderCancel] pix_schema_unavailable", {
          code: String(schemaError?.code || "SCHEMA_ERROR").slice(0, 48),
          message: String(schemaError?.message || "schema unavailable").slice(0, 240),
        });
        return res.status(503).json({ erro: "O cancelamento está temporariamente indisponível porque o banco precisa ser atualizado. Entre em contato com a loja." });
      }
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const [[order]] = await connection.execute(
        "SELECT id,codigo,cliente_nome,cliente_email,total,status AS order_status FROM pedidos WHERE codigo=? AND cliente_id=? LIMIT 1 FOR UPDATE",
        [String(req.params.code), req.customer.id]
      );
      if (!order) {
        await connection.rollback();
        return res.status(404).json({ erro: "Pedido não encontrado." });
      }
      if (String(order.order_status) !== "pendente") {
        await connection.rollback();
        return res.status(409).json({ erro: "Este pedido não pode mais ser cancelado pelo site. Entre em contato com a loja." });
      }
      const [[attempt]] = await connection.execute(
        "SELECT id,status,confirmed_by,confirmed_at,confirmed_amount,payment_recorded_at FROM storefront_payment_attempts WHERE pedido_id=? AND cliente_id=? ORDER BY id DESC LIMIT 1 FOR UPDATE",
        [order.id, req.customer.id]
      );
      const [[paymentCount]] = await connection.execute(
        "SELECT COUNT(*) AS total FROM pagamentos WHERE pedido_id=?",
        [order.id]
      );
      const attemptStatus = String(attempt?.status || "");
      const hasConfirmation = Boolean(attempt?.confirmed_by || attempt?.confirmed_at ||
        attempt?.confirmed_amount !== null && attempt?.confirmed_amount !== undefined ||
        attempt?.payment_recorded_at);
      if (!attempt || !["pending", "expired"].includes(attemptStatus) ||
          hasConfirmation || Number(paymentCount.total) > 0) {
        await connection.rollback();
        return res.status(409).json({ erro: "O pagamento não está comprovadamente pendente ou já possui registro financeiro. Entre em contato com a loja." });
      }
      const [paymentUpdate] = await connection.execute(
        "UPDATE storefront_payment_attempts SET status='cancelled',status_detail='customer_cancelled' WHERE id=? AND status IN ('pending','expired') AND confirmed_by IS NULL AND confirmed_at IS NULL AND confirmed_amount IS NULL AND payment_recorded_at IS NULL",
        [attempt.id]
      );
      if (paymentUpdate.affectedRows !== 1) {
        await connection.rollback();
        return res.status(409).json({ erro: "O pagamento mudou de situação. Atualize o pedido e tente novamente." });
      }
      const [orderUpdate] = await connection.execute(
        "UPDATE pedidos SET status='cancelado',fulfillment_status='cancelado',fulfillment_updated_at=UTC_TIMESTAMP() WHERE id=? AND status='pendente'",
        [order.id]
      );
      if (orderUpdate.affectedRows !== 1) {
        await connection.rollback();
        return res.status(409).json({ erro: "O pedido mudou de situação. Atualize a página." });
      }
      await connection.commit();
      try {
        app.locals.publishOrderUpdate?.({type:"order:updated",customerId:req.customer.id,order:{id:order.id,codigo:order.codigo,fulfillment_status:"cancelado"}});
      } catch (pushError) {
        console.error("[OrderCancel] realtime_dispatch_failed", String(pushError.message || "unknown").slice(0, 160));
      }
      if (order.cliente_email) {
        void Promise.resolve().then(() => notifyOrderStatus({
          to:order.cliente_email,customerName:order.cliente_nome,orderCode:order.codigo,
          total:order.total,status:"cancelado",accountUrl:baseUrl()+"/minha-conta.html"
        })).catch(error => console.error("[OrderCancel] email_dispatch_failed", String(error.message || "unknown").slice(0, 160)));
      }
      return res.json({ cancelled: true, codigo: String(req.params.code), status: "cancelado" });
    } catch (error) {
      try { await connection?.rollback(); } catch {}
      console.error("[OrderCancel] transaction_failed", {
        code: String(error?.code || "UNCLASSIFIED").slice(0, 48),
        errno: Number(error?.errno) || null,
        sqlState: String(error?.sqlState || "").slice(0, 8) || null,
        message: String(error?.message || "unknown").slice(0, 300),
      });
      if (Number.isInteger(error.status) && error.status >= 400 && error.status < 500) {
        return res.status(error.status).json({ erro: error.message || "Não foi possível cancelar o pedido." });
      }
      if (["ER_NO_SUCH_TABLE", "ER_BAD_FIELD_ERROR", "ER_BAD_NULL_ERROR"].includes(String(error?.code || ""))) {
        return res.status(503).json({ erro: "O banco de dados ainda não está compatível com o cancelamento. Entre em contato com a loja." });
      }
      return next(error);
    } finally {
      connection?.release();
    }
  });
  app.get("/api/storefront/orders/:code", customerAuth, async (req, res, next) => {
    try{await pixSchemaReady}catch(error){return next(error)}
    try {
      const promotionSelect=await promotionsReady()?"p.discount_amount,p.coupon_code,p.discount_snapshot,p.offer_snapshot":"0 AS discount_amount,NULL AS coupon_code,NULL AS discount_snapshot,NULL AS offer_snapshot";
      const [[order]] = await pool.execute(
        `SELECT p.id,p.codigo,p.status,COALESCE(p.fulfillment_status,CASE WHEN p.status='pronto' THEN 'pronto' WHEN p.status='saiu_entrega' THEN 'saiu_para_entrega' WHEN p.status='concluido' THEN 'entregue' ELSE 'em_preparo' END) AS fulfillment_status,DATE_FORMAT(p.fulfillment_updated_at,'%Y-%m-%dT%H:%i:%sZ') AS fulfillment_updated_at,p.subtotal,${promotionSelect},p.taxa_entrega,p.total,p.tipo_entrega,p.delivery_status,p.endereco,p.criado_em,
          (SELECT a.status FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS pagamento_status,
          (SELECT a.metodo FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS metodo,
          NULL AS ticket_url,
          (SELECT a.qr_code FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS qr_code,
          (SELECT a.qr_code_base64 FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS qr_code_base64,
          (SELECT DATE_FORMAT(a.expires_at,'%Y-%m-%dT%H:%i:%sZ') FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS expires_at,
          (SELECT DATE_FORMAT(a.expires_at,'%Y-%m-%dT%H:%i:%sZ') FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS pix_expires_at,
          CASE WHEN (SELECT a.status FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1)='confirmed' AND (SELECT a.confirmed_at FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) IS NOT NULL AND (SELECT a.confirmed_by FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) IS NOT NULL AND (SELECT a.confirmed_by FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1)<>'' AND (SELECT a.confirmed_amount FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) > 0 AND (SELECT a.payment_recorded_at FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) IS NOT NULL THEN NULL ELSE (SELECT GREATEST(0,TIMESTAMPDIFF(SECOND,UTC_TIMESTAMP(),a.expires_at)) FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) END AS seconds_remaining,
          CASE WHEN (SELECT a.status FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1)='confirmed' AND (SELECT a.confirmed_at FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) IS NOT NULL AND (SELECT a.confirmed_by FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) IS NOT NULL AND (SELECT a.confirmed_by FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1)<>'' AND (SELECT a.confirmed_amount FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) > 0 AND (SELECT a.payment_recorded_at FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) IS NOT NULL THEN 0 WHEN (SELECT a.expires_at FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) IS NOT NULL AND (SELECT a.expires_at FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1)<=UTC_TIMESTAMP() THEN 1 ELSE 0 END AS is_pix_expired,
          (SELECT a.confirmed_by FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS confirmed_by,\n          (SELECT a.confirmed_at FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS confirmed_at,
          (SELECT a.payment_recorded_at FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS payment_recorded_at,\n          (SELECT a.confirmed_amount FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS confirmed_amount,
          (SELECT a.fee_amount FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS fee_amount,
          (SELECT a.installments FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS installments,
          (SELECT a.payment_method_type FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS payment_method_type,
          (SELECT a.fee_amount FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS fee_amount,
          (SELECT a.installments FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS installments,
          (SELECT a.payment_method_type FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS payment_method_type
         FROM pedidos p
         WHERE p.codigo=? AND p.cliente_id=? LIMIT 1`,
        [String(req.params.code),req.customer.id]
      );
      if (!order) return res.status(404).json({ erro: "Pedido não encontrado." });
      const [itens]=await pool.execute("SELECT produto_nome AS nome,quantidade,preco_unitario,total FROM pedido_itens WHERE pedido_id=? ORDER BY id",[order.id]);
      const [pagamentos]=await pool.execute("SELECT id,valor,metodo,status,referencia,criado_em FROM pagamentos WHERE pedido_id=? ORDER BY id DESC",[order.id]);
      res.json({pedido:order,itens,pagamentos});
    } catch (error) { next(error); }
  });


};

module.exports.assertRequiredTables = assertRequiredTables;
