const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const rateLimit = require("express-rate-limit");
const { lookupCep, validateAddress } = require("./address-validation");

const money = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const emailValid = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const mpBase = "https://api.mercadopago.com";

module.exports = function registerStorefront(app, pool) {
  const secret = process.env.JWT_SECRET;
  const accessToken = () => process.env.MERCADOPAGO_ACCESS_TOKEN || process.env.MERCADO_PAGO_ACCESS_TOKEN || "";
  const publicKey = () => process.env.MERCADO_PAGO_PUBLIC_KEY || "";
  const webhookSecret = () => process.env.MERCADOPAGO_WEBHOOK_SECRET || process.env.MERCADO_PAGO_WEBHOOK_SECRET || "";
  const mockPaymentMode = process.env.PAYMENT_MODE === "mock" && process.env.NODE_ENV !== "production";
  const paymentSettings = async () => {
    const defaults = { maxInstallments: Math.min(12, Math.max(1, Number(process.env.MAX_INSTALLMENTS || 6))), passFeeToCustomer: String(process.env.PASS_FEE_TO_CUSTOMER || "false").toLowerCase() === "true", installmentFeeTable: {} };
    try {
      if (app.locals.paymentSettingsReady) await app.locals.paymentSettingsReady;
      const [[row]] = await pool.execute("SELECT settings_json FROM payment_settings WHERE id=1");
      const saved = row?.settings_json ? (typeof row.settings_json === "string" ? JSON.parse(row.settings_json) : row.settings_json) : {};
      return { ...defaults, ...saved, installmentFeeTable: { ...defaults.installmentFeeTable, ...(saved.installmentFeeTable || {}) } };
    } catch { return defaults; }
  };
  const feePercentFor = (settings, installments, method) => {
    if (method !== "credito" || Number(installments) <= 1) return 0;
    const value = settings.installmentFeeTable?.[String(installments)];
    return Math.max(0, Math.min(100, Number(value === undefined ? process.env.INSTALLMENT_FEE_PERCENT || 0 : value) || 0));
  };

  if (process.env.PAYMENT_MODE === "mock" && process.env.NODE_ENV === "production") throw new Error("PAYMENT_MODE=mock é proibido em NODE_ENV=production.");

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
      console.warn("[Auth 401] " + req.method + " " + req.originalUrl + " reason=missing_cookie");
      return res.status(401).json({ erro: "Entre ou crie sua conta para continuar." });
    }
    let payload;
    try {
      payload = jwt.verify(token, secret);
      if (payload.role !== "customer" || !Number.isSafeInteger(Number(payload.id)) || !payload.jti) throw new Error("invalid");
    } catch {
      console.warn("[Auth 401] " + req.method + " " + req.originalUrl + " reason=invalid_token");
      return res.status(401).json({ erro: "Sessão inválida ou expirada. Entre novamente." });
    }
    try {
      await authTablesReady;
      const [[session]] = await pool.execute(
        "SELECT jti FROM storefront_customer_sessions WHERE jti=? AND cliente_id=? AND revoked_at IS NULL AND expires_at>UTC_TIMESTAMP() LIMIT 1",
        [String(payload.jti), Number(payload.id)]
      );
      if (!session) {
        console.warn("[Auth 401] " + req.method + " " + req.originalUrl + " reason=session_missing_or_expired");
        return res.status(401).json({ erro: "Sessão encerrada ou expirada. Entre novamente." });
      }
      const [[customer]] = await pool.execute(
        "SELECT id,nome,email,telefone,mercado_pago_customer_id FROM clientes WHERE id=? AND ativo=TRUE LIMIT 1",
        [Number(payload.id)]
      );
      if (!customer) {
        console.warn("[Auth 401] " + req.method + " " + req.originalUrl + " reason=customer_inactive_or_missing");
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

  const ensureMpCustomer = async (customer) => {
    if (customer.mercado_pago_customer_id) return customer.mercado_pago_customer_id;
    const created = await mpRequest("/v1/customers", {
      method: "POST",
      body: JSON.stringify({ email: customer.email, first_name: customer.nome }),
    });
    await pool.execute("UPDATE clientes SET mercado_pago_customer_id=? WHERE id=?", [created.id, customer.id]);
    return created.id;
  };


  const authTablesReady = pool.query("CREATE TABLE IF NOT EXISTS storefront_auth_codes (id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,email VARCHAR(190) NOT NULL,code_hash CHAR(64) NOT NULL,nome VARCHAR(160) NULL,telefone VARCHAR(40) NULL,tentativas TINYINT UNSIGNED NOT NULL DEFAULT 0,expires_at DATETIME NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY (id),KEY idx_storefront_auth_email (email, created_at)) ENGINE=InnoDB")
    .then(() => pool.query("CREATE TABLE IF NOT EXISTS storefront_oauth_codes (code_hash CHAR(64) NOT NULL,cliente_id BIGINT UNSIGNED NOT NULL,expires_at DATETIME NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY (code_hash),KEY idx_storefront_oauth_expiry (expires_at),CONSTRAINT fk_storefront_oauth_customer FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE CASCADE) ENGINE=InnoDB"))
    .then(() => pool.query("CREATE TABLE IF NOT EXISTS storefront_customer_addresses (id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,cliente_id BIGINT UNSIGNED NOT NULL,cep CHAR(8) NOT NULL,rua VARCHAR(180) NOT NULL,numero VARCHAR(20) NOT NULL,complemento VARCHAR(100) NULL,bairro VARCHAR(100) NOT NULL,cidade VARCHAR(100) NOT NULL,uf CHAR(2) NOT NULL,principal TINYINT(1) NOT NULL DEFAULT 0,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,PRIMARY KEY(id),KEY idx_storefront_address_customer(cliente_id),CONSTRAINT fk_storefront_address_customer FOREIGN KEY(cliente_id) REFERENCES clientes(id) ON DELETE CASCADE) ENGINE=InnoDB"))
    .then(() => pool.query("CREATE TABLE IF NOT EXISTS storefront_account_deletion_codes (id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,cliente_id BIGINT UNSIGNED NOT NULL,code_hash CHAR(64) NOT NULL,tentativas TINYINT UNSIGNED NOT NULL DEFAULT 0,expires_at DATETIME NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(id),KEY idx_deletion_customer(cliente_id,created_at),CONSTRAINT fk_deletion_customer FOREIGN KEY(cliente_id) REFERENCES clientes(id) ON DELETE CASCADE) ENGINE=InnoDB"))
    .then(() => pool.query("CREATE TABLE IF NOT EXISTS storefront_customer_auth_methods (id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,cliente_id BIGINT UNSIGNED NOT NULL,provider ENUM('email','google') NOT NULL,provider_subject VARCHAR(255) NOT NULL,email VARCHAR(190) NOT NULL,linked_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(id),UNIQUE KEY uq_auth_provider_subject(provider,provider_subject),UNIQUE KEY uq_customer_auth_provider(cliente_id,provider),CONSTRAINT fk_customer_auth_methods FOREIGN KEY(cliente_id) REFERENCES clientes(id) ON DELETE CASCADE) ENGINE=InnoDB"))
    .then(() => pool.query("CREATE TABLE IF NOT EXISTS storefront_customer_sessions (jti CHAR(36) NOT NULL,cliente_id BIGINT UNSIGNED NOT NULL,expires_at DATETIME NOT NULL,revoked_at DATETIME NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(jti),KEY idx_customer_sessions_owner(cliente_id,expires_at),CONSTRAINT fk_customer_sessions_customer FOREIGN KEY(cliente_id) REFERENCES clientes(id) ON DELETE CASCADE) ENGINE=InnoDB"))
    .then(() => pool.query("CREATE TABLE IF NOT EXISTS storefront_customer_carts (cliente_id BIGINT UNSIGNED NOT NULL,itens JSON NOT NULL,updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,PRIMARY KEY(cliente_id),CONSTRAINT fk_customer_carts_customer FOREIGN KEY(cliente_id) REFERENCES clientes(id) ON DELETE CASCADE) ENGINE=InnoDB")).then(() => pool.query("CREATE TABLE IF NOT EXISTS storefront_customer_payment_preferences (cliente_id BIGINT UNSIGNED NOT NULL,preferred_method VARCHAR(10) NOT NULL DEFAULT 'pix',updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,PRIMARY KEY(cliente_id),CONSTRAINT fk_payment_preferences_customer FOREIGN KEY(cliente_id) REFERENCES clientes(id) ON DELETE CASCADE) ENGINE=InnoDB")).then(async () => {
      const [cardColumns] = await pool.execute("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?", ["storefront_saved_cards", "principal"]);
      if (!cardColumns.length) await pool.query("ALTER TABLE storefront_saved_cards ADD COLUMN principal TINYINT(1) NOT NULL DEFAULT 0");
      const [expiryColumns] = await pool.execute("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?", ["storefront_saved_cards", "validade"]);
      if (!expiryColumns.length) await pool.query("ALTER TABLE storefront_saved_cards ADD COLUMN validade VARCHAR(10) NULL");
      const [paymentColumns] = await pool.execute("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?", ["storefront_payment_attempts", "card_last_four"]);
      if (!paymentColumns.length) await pool.query("ALTER TABLE storefront_payment_attempts ADD COLUMN card_last_four CHAR(4) NULL");
    });

  const emailChangeTablesReady = authTablesReady.then(() => pool.query("CREATE TABLE IF NOT EXISTS storefront_email_change_codes (id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,cliente_id BIGINT UNSIGNED NOT NULL,new_email VARCHAR(190) NOT NULL,code_hash CHAR(64) NOT NULL,tentativas TINYINT UNSIGNED NOT NULL DEFAULT 0,expires_at DATETIME NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(id),KEY idx_email_change_customer(cliente_id,created_at),KEY idx_email_change_address(new_email),CONSTRAINT fk_email_change_customer FOREIGN KEY(cliente_id) REFERENCES clientes(id) ON DELETE CASCADE) ENGINE=InnoDB"));

  const baseUrl = () => String(process.env.BASE_URL || "").trim().replace(/\/+$/, "");
  const googleCallbackUrl = () => baseUrl() + "/auth/google/callback";
  const hashCode = value => crypto.createHash("sha256").update(String(value)).digest("hex");

  const sendOtpEmail = async (email, code) => {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.RESEND_FROM || "Arruda's Chocolates <contato@arrudaschocolates.com.br>";
    if (!apiKey) throw Object.assign(new Error("O envio de e-mail ainda não está configurado pela loja."), { status: 503 });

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
            <img src="https://arrudaschocolates.com.br/inicio/favicon.svg" width="88" height="88" alt="Logo Arruda's Chocolates" style="display:block;width:88px;height:88px;max-width:100%;margin:0 auto 15px;border:0;border-radius:50%;outline:none;text-decoration:none;">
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

    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to: [email], subject, text, html }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = result.message || result.name || "Falha ao enviar e-mail pelo Resend.";
      throw Object.assign(new Error(String(detail).slice(0, 300)), { status: response.status === 429 ? 503 : 502 });
    }
    return result;
  };

  const findOrCreateCustomer = async ({ email, nome, telefone }) => {
    let [[customer]] = await pool.execute("SELECT id,nome,email,telefone,mercado_pago_customer_id,ativo FROM clientes WHERE email=? LIMIT 1", [email]);
    if (customer) {
      if (!customer.ativo) throw Object.assign(new Error("Esta conta está desativada. Entre em contato com a loja."), { status: 403 });
      return customer;
    }
    const displayName = String(nome || email.split("@")[0]).trim().slice(0, 160) || "Cliente";
    const randomPassword = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 12);
    try {
      const [created] = await pool.execute("INSERT INTO clientes(nome,email,telefone,senha_hash) VALUES(?,?,?,?)", [displayName, email, telefone || null, randomPassword]);
      return { id: created.insertId, nome: displayName, email, telefone: telefone || null, mercado_pago_customer_id: null, _created: true };
    } catch (error) {
      if (error.code !== "ER_DUP_ENTRY") throw error;
      [[customer]] = await pool.execute("SELECT id,nome,email,telefone,mercado_pago_customer_id,ativo FROM clientes WHERE email=? LIMIT 1", [email]);
      if (!customer || !customer.ativo) throw Object.assign(new Error("Não foi possível acessar esta conta."), { status: 403 });
      return customer;
    }
  };

  app.post("/api/storefront/auth/email/send", customerLoginLimiter, async (req, res, next) => {
    try {
      await authTablesReady;
      const email = String(req.body?.email || "").trim().toLowerCase();
      const nome = String(req.body?.nome || "").trim().slice(0, 160);
      const telefone = String(req.body?.telefone || "").trim().slice(0, 40) || null;
      if (!emailValid(email) || email.length > 190) return res.status(400).json({ erro: "Informe um e-mail válido." });
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
      await pool.execute("DELETE FROM storefront_auth_codes WHERE email=?", [email]);
      await pool.execute("INSERT INTO storefront_auth_codes(email,code_hash,nome,telefone,expires_at) VALUES(?,?,?,?,DATE_ADD(UTC_TIMESTAMP(), INTERVAL 10 MINUTE))", [email, hashCode(code + secret), nome || null, telefone]);
      try { await sendOtpEmail(email, code); }
      catch (mailError) { await pool.execute("DELETE FROM storefront_auth_codes WHERE email=?", [email]); throw mailError; }
      res.json({ enviado: true, mensagem: "O código foi enviado. Confira sua caixa de entrada." });
    } catch (error) { next(error); }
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
      await pool.execute("DELETE FROM storefront_auth_codes WHERE id=?", [challenge.id]);
      const adminEmails = new Set(String(process.env.ADMIN_EMAILS || "").split(",").map(value => value.trim().toLowerCase()).filter(Boolean));
      if (adminEmails.has(email)) {
        let [[admin]] = await pool.execute("SELECT id,nome,email,ativo FROM administradores WHERE email=? LIMIT 1", [email]);
        if (!admin) {
          const passwordHash = await bcrypt.hash(crypto.randomBytes(48).toString("hex"), 12);
          try {
            const [created] = await pool.execute("INSERT INTO administradores(nome,email,senha_hash,ativo) VALUES(?,?,?,TRUE)", [String(challenge.nome || email.split("@")[0]).slice(0,120), email, passwordHash]);
            admin = {id:created.insertId,nome:String(challenge.nome || email.split("@")[0]).slice(0,120),email,ativo:1};
          } catch (error) {
            if (error.code !== "ER_DUP_ENTRY") throw error;
            [[admin]] = await pool.execute("SELECT id,nome,email,ativo FROM administradores WHERE email=? LIMIT 1", [email]);
          }
        }
        if (!admin || !admin.ativo) return res.status(403).json({ erro: "A conta administrativa está desativada. Procure o responsável pelo sistema." });
        const adminToken = jwt.sign({id:Number(admin.id),nome:admin.nome,email:admin.email,role:"admin"}, secret, {expiresIn:process.env.JWT_EXPIRES_IN || "8h"});
        return res.json({token:adminToken,role:"admin",administrador:{id:admin.id,nome:admin.nome,email:admin.email}});
      }
      const customer = await findOrCreateCustomer({ email, nome: challenge.nome, telefone: challenge.telefone });
      await pool.execute("INSERT INTO storefront_customer_auth_methods(cliente_id,provider,provider_subject,email) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE email=VALUES(email)", [customer.id, "email", email, email]);
      await setCustomerSession(res, customer);
      res.json({ role:"customer", cliente: customer });
    } catch (error) { next(error); }
  });

  app.get("/auth/google", customerLoginLimiter, async (req, res) => {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId || !process.env.GOOGLE_CLIENT_SECRET || !baseUrl()) return res.status(503).send("Login com Google ainda não configurado.");
    const state = crypto.randomBytes(24).toString("hex");
    const signedState = jwt.sign({ state, purpose: "google-oauth" }, secret, { expiresIn: "10m" });
    const secure = baseUrl().startsWith("https://") ? "; Secure" : "";
    res.setHeader("Set-Cookie", "arruda_google_state=" + signedState + "; HttpOnly; SameSite=Lax; Path=/auth/google/callback; Max-Age=600" + secure);
    const params = new URLSearchParams({ client_id: clientId, redirect_uri: googleCallbackUrl(), response_type: "code", scope: "openid email profile", state, prompt: "select_account" });
    res.redirect("https://accounts.google.com/o/oauth2/v2/auth?" + params.toString());
  });

  app.get("/auth/google/callback", customerLoginLimiter, async (req, res) => {
    const redirectError = () => res.redirect(baseUrl() + "/minha-conta.html?auth_error=google");
    try {
      const cookies = String(req.headers.cookie || "").split(";").map(v => v.trim());
      const stateCookie = cookies.find(v => v.startsWith("arruda_google_state="))?.slice("arruda_google_state=".length);
      const signed = jwt.verify(stateCookie || "", secret);
      if (signed.purpose !== "google-oauth" || !req.query.state || signed.state !== String(req.query.state) || !req.query.code) return redirectError();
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
    } catch { redirectError(); }
  });

  app.post("/api/storefront/auth/google/exchange", customerLoginLimiter, async (req, res, next) => {
    try {
      await authTablesReady;
      const code = String(req.body?.code || "");
      if (!/^[a-f0-9]{64}$/.test(code)) return res.status(400).json({ erro: "Código de autenticação inválido." });
      const [[exchange]] = await pool.execute("SELECT cliente_id FROM storefront_oauth_codes WHERE code_hash=? AND expires_at>UTC_TIMESTAMP() LIMIT 1", [hashCode(code)]);
      if (!exchange) return res.status(401).json({ erro: "A autenticação expirou. Tente novamente." });
      await pool.execute("DELETE FROM storefront_oauth_codes WHERE code_hash=?", [hashCode(code)]);
      const [[customer]] = await pool.execute("SELECT id,nome,email,telefone,mercado_pago_customer_id FROM clientes WHERE id=? AND ativo=TRUE LIMIT 1", [exchange.cliente_id]);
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
    let remoteCards = [];
    const remoteCustomerId = req.customer.mercado_pago_customer_id;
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
      const [cards] = await connection.execute("SELECT mercado_pago_card_id FROM storefront_saved_cards WHERE cliente_id=?", [req.customer.id]);
      remoteCards = cards.map(row => String(row.mercado_pago_card_id));
      const identifier = crypto.createHash("sha256").update(String(req.customer.id) + ":" + crypto.randomBytes(32).toString("hex")).digest("hex");
      removedEmail = "removido-" + identifier + "@deleted.invalid";
      const randomCredential = await bcrypt.hash(crypto.randomBytes(48).toString("hex"), 12);
      await connection.execute("UPDATE pedidos SET cliente_nome='Usuário removido',cliente_email=?,cliente_telefone=NULL,endereco=NULL,observacoes=NULL,cliente_id=NULL WHERE cliente_id=?", [removedEmail, req.customer.id]);
      await connection.execute("UPDATE storefront_payment_attempts SET qr_code=NULL,qr_code_base64=NULL,ticket_url=NULL,raw_response=NULL WHERE cliente_id=?", [req.customer.id]);
      await connection.execute("DELETE FROM storefront_customer_addresses WHERE cliente_id=?", [req.customer.id]);
      await connection.execute("DELETE FROM storefront_saved_cards WHERE cliente_id=?", [req.customer.id]);
      await connection.execute("DELETE FROM storefront_customer_auth_methods WHERE cliente_id=?", [req.customer.id]);
      await connection.execute("DELETE FROM storefront_customer_sessions WHERE cliente_id=?", [req.customer.id]);
      await connection.execute("DELETE FROM storefront_customer_carts WHERE cliente_id=?", [req.customer.id]);
      await connection.execute("DELETE FROM storefront_oauth_codes WHERE cliente_id=?", [req.customer.id]);
      await connection.execute("DELETE FROM storefront_auth_codes WHERE email=?", [customer.email]);
      await connection.execute("DELETE FROM storefront_account_deletion_codes WHERE cliente_id=?", [req.customer.id]);
      await connection.execute("UPDATE clientes SET nome='Usuário removido',email=?,telefone=NULL,senha_hash=?,mercado_pago_customer_id=NULL,ativo=FALSE WHERE id=?", [removedEmail, randomCredential, req.customer.id]);
      await connection.commit();
      let externalCleanupPending = false;
      if (remoteCustomerId && accessToken()) {
        for (const cardId of remoteCards) {
          try { await mpRequest("/v1/customers/" + encodeURIComponent(remoteCustomerId) + "/cards/" + encodeURIComponent(cardId), { method: "DELETE" }); }
          catch { externalCleanupPending = true; }
        }
        try { await mpRequest("/v1/customers/" + encodeURIComponent(remoteCustomerId), { method: "DELETE" }); }
        catch { externalCleanupPending = true; }
      }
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
      const nome = String(req.body?.nome || "").trim().slice(0,160);
      const telefone = String(req.body?.telefone || "").trim().slice(0,40);
      if (nome.length < 2) return res.status(400).json({ erro: "Informe seu nome completo." });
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
    try{
      const [rows]=await pool.execute("SELECT a.id,a.pedido_id,a.external_reference,a.metodo,a.amount,a.status,a.status_detail,a.ticket_url,a.qr_code,a.card_last_four,a.payment_id,a.payment_recorded_at,a.installments,a.fee_amount,a.gross_amount,a.net_amount,a.payment_method_type,a.criado_em,p.codigo,p.criado_em AS pedido_criado_em FROM storefront_payment_attempts a INNER JOIN pedidos p ON p.id=a.pedido_id AND p.cliente_id=a.cliente_id WHERE a.cliente_id=? ORDER BY a.criado_em DESC,a.id DESC LIMIT 100",[req.customer.id]);
      res.json(rows);
    }catch(error){next(error);}
  });

  app.get("/api/storefront/payment-preference", customerAuth, async (req,res,next)=>{
    try{
      const [[row]]=await pool.execute("SELECT preferred_method FROM storefront_customer_payment_preferences WHERE cliente_id=? LIMIT 1",[req.customer.id]);
      res.json({metodo:["credito","debito"].includes(row?.preferred_method)?row.preferred_method:"pix"});
    }catch(error){next(error);}
  });

  app.put("/api/storefront/payment-preference", customerAuth, async (req,res,next)=>{
    try{
      const method=String(req.body?.metodo||"");
      if(!["pix","credito","debito"].includes(method))return res.status(400).json({erro:"Escolha Pix, crédito ou débito online."});
      await pool.execute("INSERT INTO storefront_customer_payment_preferences(cliente_id,preferred_method) VALUES(?,?) ON DUPLICATE KEY UPDATE preferred_method=VALUES(preferred_method)",[req.customer.id,method]);
      res.json({metodo:method,salvo:true});
    }catch(error){next(error);}
  });


  app.get("/api/storefront/orders", customerAuth, async (req, res, next) => {
    try {
      const [orders] = await pool.execute(
        `SELECT p.id,p.codigo,p.status,p.total,p.subtotal,p.taxa_entrega,p.tipo_entrega,p.criado_em,
          (SELECT a.status FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS pagamento_status,
          (SELECT a.metodo FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS metodo
         FROM pedidos p
         WHERE p.cliente_id=? AND p.origem='site'
         ORDER BY p.criado_em DESC LIMIT 50`,
        [req.customer.id]
      );
      res.json(orders);
    } catch (error) { next(error); }
  });

  app.get("/api/storefront/config", async (_req, res) => {
    const configuredDeliveryFee = process.env.DELIVERY_FEE !== undefined && Number.isFinite(Number(process.env.DELIVERY_FEE)) && Number(process.env.DELIVERY_FEE) >= 0;
    const settings = await paymentSettings();
    res.json({ publicKey: publicKey(), paymentsReady: Boolean(accessToken() && publicKey()), pixReady: false, testMode: mockPaymentMode, deliveryFee: configuredDeliveryFee ? Number(process.env.DELIVERY_FEE) : null, deliveryFeeConfigured: configuredDeliveryFee, maxInstallments: settings.maxInstallments, passFeeToCustomer: settings.passFeeToCustomer, installmentFeeTable: settings.installmentFeeTable });
  });

  app.get("/api/storefront/cards", customerAuth, async (req, res, next) => {
    try {
      if (!req.customer.mercado_pago_customer_id) return res.json([]);
      const [ownedRows] = await pool.execute("SELECT mercado_pago_card_id,principal,validade FROM storefront_saved_cards WHERE cliente_id=?",[req.customer.id]);
      const owned = new Map(ownedRows.map(row => [String(row.mercado_pago_card_id),{principal:Boolean(row.principal),validade:row.validade||""}]));
      if (!owned.size) return res.json([]);
      const cards = await mpRequest("/v1/customers/" + encodeURIComponent(req.customer.mercado_pago_customer_id) + "/cards");
      res.json((Array.isArray(cards) ? cards : []).filter(card => owned.has(String(card.id))).map(card => ({
        id: String(card.id),
        bandeira: card.payment_method?.name || card.payment_method?.id || "Cartão",
        payment_method_id: card.payment_method?.id || "",
        ultimos_quatro: card.last_four_digits || "",
        validade: owned.get(String(card.id))?.validade || (card.expiration_month && card.expiration_year ? String(card.expiration_month).padStart(2, "0") + "/" + card.expiration_year : ""),
        principal: owned.get(String(card.id)).principal,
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
      const [[primaryCount]]=await pool.execute("SELECT COUNT(*) AS total FROM storefront_saved_cards WHERE cliente_id=? AND principal=1",[req.customer.id]);
      const makePrimary=Boolean(req.body?.principal)||Number(primaryCount.total)===0;
      if(makePrimary)await pool.execute("UPDATE storefront_saved_cards SET principal=0 WHERE cliente_id=?",[req.customer.id]);
      await pool.execute("INSERT INTO storefront_saved_cards(cliente_id,mercado_pago_card_id,bandeira,ultimos_quatro,validade,principal) VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE bandeira=VALUES(bandeira),ultimos_quatro=VALUES(ultimos_quatro),validade=VALUES(validade),principal=IF(VALUES(principal)=1,1,principal)",[req.customer.id,card.id,card.payment_method?.name||card.payment_method?.id||null,card.last_four_digits||null,card.expiration_month&&card.expiration_year?String(card.expiration_month).padStart(2,"0")+"/"+card.expiration_year:null,makePrimary?1:0]);
      res.status(201).json({id:card.id,bandeira:card.payment_method?.name||"Cartão",ultimos_quatro:card.last_four_digits||"",principal:makePrimary});
    } catch (error) { next(error); }
  });

  app.patch("/api/storefront/cards/:id/primary", customerAuth, async (req,res,next)=>{
    try{
      const id=String(req.params.id||"").trim();
      const [[owned]]=await pool.execute("SELECT mercado_pago_card_id FROM storefront_saved_cards WHERE cliente_id=? AND mercado_pago_card_id=? LIMIT 1",[req.customer.id,id]);
      if(!owned)return res.status(404).json({erro:"Cartão não encontrado."});
      await pool.execute("UPDATE storefront_saved_cards SET principal=(mercado_pago_card_id=?) WHERE cliente_id=?",[id,req.customer.id]);
      res.json({principal:id});
    }catch(error){next(error);}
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
      const [[primary]]=await pool.execute("SELECT mercado_pago_card_id FROM storefront_saved_cards WHERE cliente_id=? AND principal=1 LIMIT 1",[req.customer.id]);
      if(!primary){const [[nextCard]]=await pool.execute("SELECT mercado_pago_card_id FROM storefront_saved_cards WHERE cliente_id=? ORDER BY criado_em DESC,id DESC LIMIT 1",[req.customer.id]);if(nextCard)await pool.execute("UPDATE storefront_saved_cards SET principal=1 WHERE cliente_id=? AND mercado_pago_card_id=?",[req.customer.id,nextCard.mercado_pago_card_id]);}
      res.json({ removido: true });
    } catch (error) { next(error); }
  });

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

  app.post("/api/storefront/quote", customerAuth, async (req,res,next)=>{
    try{
      const body=req.body||{},items=Array.isArray(body.itens)?body.itens:[],method=["pix","credito","debito"].includes(String(body.metodo||""))?String(body.metodo):"";
      if(!items.length||items.length>50||!method)return res.status(400).json({erro:"Itens ou método de pagamento inválidos."});
      const category=({pix:"pix",credito:"credit",debito:"debit"})[method];
      const [[configured]]=await pool.execute("SELECT id,max_installments FROM payment_methods WHERE category=? AND payment_type='ONLINE' AND provider='mercadopago' AND active=1 LIMIT 1",[category]);
      if(!configured)return res.status(409).json({erro:"Esta forma de pagamento não está disponível."});
      let subtotal=0;
      for(const item of items){
        const id=Number(item.produto_id),quantity=Number(item.quantidade);
        if(!Number.isSafeInteger(id)||id<1||!Number.isInteger(quantity)||quantity<1||quantity>999)return res.status(400).json({erro:"Item ou quantidade inválida."});
        const [[product]]=await pool.execute("SELECT id,preco,disponivel,opcoes FROM produtos WHERE id=?",[id]);
        if(!product||!product.disponivel)return res.status(409).json({erro:"Um produto não está mais disponível."});
        let options=product.opcoes;if(typeof options==="string"){try{options=JSON.parse(options)}catch{options={}}}
        const tiers=Array.isArray(options?.tiers)?options.tiers:[];
        const tier=tiers.filter(row=>Number(row.min)<=quantity).sort((a,b)=>Number(a.min)-Number(b.min)).pop();
        subtotal=money(subtotal+Number(tier?tier.unitPrice:product.preco)*quantity);
      }
      const deliveryFee=String(body.tipo_entrega)==="retirada"?0:money(Math.max(0,Number(process.env.DELIVERY_FEE||0)));
      const settings=await paymentSettings(),installments=method==="credito"?Number(body.installments||1):1;
      const maxInstallments=Math.min(12,Number(configured.max_installments||settings.maxInstallments||1));
      if(!Number.isInteger(installments)||installments<1||installments>maxInstallments)return res.status(400).json({erro:"Quantidade de parcelas indisponível. Escolha outra opção.",maxInstallments});
      const feePercent=method==="credito"?Math.max(0,Math.min(100,Number(settings.installmentFeeTable?.[String(installments)]??process.env.INSTALLMENT_FEE_PERCENT??0))):0;
      const feeAmount=settings.passFeeToCustomer?money((subtotal+deliveryFee)*feePercent/100):0;
      res.json({subtotal,deliveryFee,installments,feePercent,feeAmount,total:money(subtotal+deliveryFee+feeAmount),passFeeToCustomer:settings.passFeeToCustomer,maxInstallments});
    }catch(error){next(error);}
  });

  app.post("/api/storefront/orders", customerAuth, async (req, res, next) => {
    const connection = await pool.getConnection();
    let orderId;
    let orderCode;
    try {
      const body = req.body || {};
      await app.locals.paymentMethodsReady;
      const items = Array.isArray(body.itens) ? body.itens : [];
      const delivery = body.tipo_entrega === "retirada" ? "retirada" : "entrega";
      let address = String(body.endereco || "").trim().slice(0, 500);
      await authTablesReady;
      const savedAddressId = Number(body.endereco_id || 0);
      if (delivery === "entrega" && Number.isSafeInteger(savedAddressId) && savedAddressId > 0) {
        const [[savedAddress]] = await pool.execute(
          "SELECT cep,rua,numero,complemento,bairro,cidade,uf FROM storefront_customer_addresses WHERE id=? AND cliente_id=? LIMIT 1",
          [savedAddressId, req.customer.id]
        );
        if (!savedAddress) return res.status(400).json({ erro: "O endereço selecionado não pertence à sua conta." });
        await validateAddress({ ...savedAddress, confirmar_endereco: true });
        address = [savedAddress.rua, savedAddress.numero, savedAddress.complemento, savedAddress.bairro, savedAddress.cidade + "/" + savedAddress.uf, savedAddress.cep].filter(Boolean).join(", ");
      } else if (delivery === "entrega") {
        const addressData=body.endereco_dados;
        if(!addressData||typeof addressData!=="object")return res.status(400).json({erro:"Informe CEP, rua, número, bairro, cidade e UF para entrega."});
        const validatedAddress=await validateAddress({...addressData,confirmar_endereco:true});
        address=[validatedAddress.rua,validatedAddress.numero,validatedAddress.complemento,validatedAddress.bairro,validatedAddress.cidade+"/"+validatedAddress.uf,validatedAddress.cep].filter(Boolean).join(", ");
      }
      const method = ["pix","credito","debito"].includes(String(body.metodo || "")) ? String(body.metodo) : "";
      if (!items.length || items.length > 50 || !method) return res.status(400).json({ erro: "Confira os itens e escolha uma forma de pagamento ativa." });
      const categoryForMethod = ({ pix: "pix", credito: "credit", debito: "debit" })[method];
      const requestedMethodId = Number(body.paymentMethodId || 0);
      const [[configuredMethod]] = await pool.execute(
        "SELECT id,category,payment_type,provider,max_installments FROM payment_methods WHERE " + (requestedMethodId > 0 ? "id=?" : "category=?") + " AND active=1 LIMIT 1",
        [requestedMethodId > 0 ? requestedMethodId : categoryForMethod]
      );
      if (!configuredMethod || configuredMethod.category !== categoryForMethod) return res.status(409).json({ erro: "Esta forma de pagamento não está mais disponível. Atualize o checkout." });
      if (configuredMethod.payment_type !== "ONLINE" || configuredMethod.provider !== "mercadopago") return res.status(400).json({ erro: "A loja aceita somente pagamentos online pelo Mercado Pago." });
      if (delivery === "entrega" && (address.length < 12 || !/\d/.test(address))) return res.status(400).json({ erro: "Informe rua, número, bairro, cidade e CEP para a entrega." });
      if (!accessToken() || !publicKey()) return res.status(503).json({ erro: "Pagamentos online indisponíveis no momento." });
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
          "SELECT id,nome,preco,disponivel,opcoes FROM produtos WHERE id=? FOR UPDATE",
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
      const settings = await paymentSettings();
      const installments = method === "credito" ? Number(body.installments || 1) : 1;
      const maxInstallments = Math.min(12, Number(configuredMethod.max_installments || settings.maxInstallments || 1));
      if (!Number.isInteger(installments) || installments < 1 || installments > maxInstallments) throw Object.assign(new Error("Quantidade de parcelas indisponível. Escolha outra opção."), { status: 400 });
      const feePercent = method === "credito" ? Math.max(0, Math.min(100, Number(settings.installmentFeeTable?.[String(installments)] ?? process.env.INSTALLMENT_FEE_PERCENT ?? 0))) : 0;
      const feeAmount = settings.passFeeToCustomer ? money((subtotal + fee) * feePercent / 100) : 0;
      const total = money(subtotal + fee + feeAmount);
      if (total <= 0) throw Object.assign(new Error("O total do pedido é inválido."), { status: 400 });
      orderCode = "AC-" + crypto.randomUUID().replace(/-/g, "").slice(0, 20).toUpperCase();
      const [created] = await connection.execute(
        "INSERT INTO pedidos(cliente_id,codigo,cliente_nome,cliente_telefone,cliente_email,tipo_entrega,endereco,plataforma,origem,status,subtotal,taxa_entrega,total,observacoes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        [req.customer.id, orderCode, req.customer.nome, req.customer.telefone, req.customer.email, delivery, delivery === "entrega" ? address : null, "site", "site", "pendente", subtotal, fee, total, [String(body.observacoes || "").trim(), method === "dinheiro" && body.troco_para ? "Troco para R$ " + String(body.troco_para).slice(0,20) : ""].filter(Boolean).join(" · ").slice(0,1000) || null]
      );
      orderId = created.insertId;
      for (const item of snapshot) {
        await connection.execute(
          "INSERT INTO pedido_itens(pedido_id,produto_id,produto_nome,quantidade,preco_unitario,total) VALUES(?,?,?,?,?,?)",
          [orderId, item.id, item.name, item.quantity, item.unitPrice, item.total]
        );
      }
      await connection.execute(
        "INSERT INTO storefront_payment_attempts(pedido_id,cliente_id,payment_method_id,external_reference,metodo,amount,installments,fee_amount,gross_amount,net_amount,payment_method_type) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        [orderId, req.customer.id, configuredMethod.id, orderCode, method, total, installments, feeAmount, total, money(total - feeAmount), method === "pix" ? "pix" : method === "debito" ? "debit_card" : "credit_card"]
      );
      await connection.commit();

      const payer = { email: req.customer.email, entity_type: "individual", first_name: req.customer.nome, ...(savedCardId ? { id: req.customer.mercado_pago_customer_id } : {}), ...(body.identificationType && body.identificationNumber ? { identification: { type: String(body.identificationType).slice(0,10), number: String(body.identificationNumber).replace(/\D/g, "").slice(0,20) } } : {}) };
      const paymentMethod = method === "pix"
        ? { id: "pix", type: "bank_transfer" }
        : { id: String(body.paymentMethodId || ""), type: method === "debito" ? "debit_card" : "credit_card", token: String(body.cardToken || ""), installments, ...(Number(body.issuerId) ? { issuer_id: Number(body.issuerId) } : {}) };
      if (method !== "pix" && (!paymentMethod.id || paymentMethod.token.length < 20)) throw Object.assign(new Error("Não foi possível tokenizar o cartão. Confira os dados e tente novamente."), { status: 400 });

      let mpOrder;
      let payment;
      let expiresAt = null;
      if (mockPaymentMode) {
        if (method !== "pix") throw Object.assign(new Error("O ambiente de teste aceita apenas Pix simulado."), { status: 400 });
        mpOrder = { id: "mock_" + crypto.randomUUID(), status: "created", status_detail: "mock_waiting_payment", transactions: { payments: [{ id: "mockpay_" + crypto.randomUUID(), status: "pending", status_detail: "mock_waiting_payment", payment_method: { id: "pix", type: "bank_transfer" } }] } };
        payment = mpOrder.transactions.payments[0];
      } else {
        let mpPayment;
        try { mpPayment = await mpRequest("/v1/payments", {
          method: "POST",
          headers: { "X-Idempotency-Key": "arruda-" + method + "-" + String(orderId) },
          body: JSON.stringify({
            transaction_amount: total,
            description: "Pedido " + orderCode + " - Arruda's Chocolates",
            payment_method_id: method === "pix" ? "pix" : paymentMethod.id,
            ...(method === "pix" ? {} : { token: paymentMethod.token }),
            installments: method === "credito" ? installments : 1,
            ...(paymentMethod.issuer_id ? { issuer_id: paymentMethod.issuer_id } : {}),
            external_reference: orderCode,
            payer,
            notification_url: (baseUrl() || "https://arrudaschocolates.com.br") + "/api/webhooks/mercadopago"
          })
        }); } catch (error) {
          if (method === "credito" && installments > 1 && /installment|parcel/i.test(JSON.stringify(error.provider || error.message || ""))) throw Object.assign(new Error("O Mercado Pago não aceitou essa quantidade de parcelas. Volte ao checkout e escolha outra opção de parcelamento."), { status: 422 });
          throw error;
        }
        const actualCardType=String(mpPayment.payment_type_id||"");
        if(method!=="pix"&&actualCardType&&actualCardType!==paymentMethod.type)throw Object.assign(new Error(actualCardType==="debit_card"?"O cartão informado é de débito. Selecione Débito online.":"O cartão informado é de crédito. Selecione Crédito online."),{status:400});
        payment = mpPayment;
        mpOrder = { id: mpPayment.id, status: mpPayment.status, status_detail: mpPayment.status_detail, transactions: { payments: [mpPayment] }, date_of_expiration: mpPayment.date_of_expiration };
        expiresAt = mpPayment.date_of_expiration || null;
      }
      await pool.execute(
        "UPDATE storefront_payment_attempts SET provider_order_id=?,status=?,status_detail=?,payment_id=?,qr_code=?,qr_code_base64=?,ticket_url=?,card_last_four=?,raw_response=?,expires_at=?,gross_amount=?,net_amount=?,payment_method_type=? WHERE external_reference=?",
        [String(mpOrder.id), mpOrder.status || "created", mpOrder.status_detail || payment.status_detail || null, payment.id || null, payment.point_of_interaction?.transaction_data?.qr_code || payment.payment_method?.qr_code || null, payment.point_of_interaction?.transaction_data?.qr_code_base64 || payment.payment_method?.qr_code_base64 || null, payment.point_of_interaction?.transaction_data?.ticket_url || payment.payment_method?.ticket_url || null, String(payment.card?.last_four_digits || payment.payment_method?.last_four_digits || "").replace(/\\D/g,"").slice(-4) || null, JSON.stringify(mpOrder), expiresAt ? new Date(expiresAt) : null, Number(payment.transaction_amount||total), Number(payment.transaction_details?.net_received_amount||total), String(payment.payment_type_id||(method==="pix"?"pix":method==="debito"?"debit_card":"credit_card")), orderCode]
      );
      if (mpOrder.status === "processed" || payment.status === "processed" || mpOrder.status === "approved" || payment.status === "approved") {
        await settlePayment(orderId, orderCode, method, payment.id || mpOrder.id, total);
      }
      res.status(201).json({
        pedido: { id: orderId, codigo: orderCode, total, status: mpOrder.status || "created" },
        pagamento: {
          metodo: method,
          status: payment.status || mpOrder.status || "created",
          status_detail: payment.status_detail || mpOrder.status_detail || null,
          qr_code: payment.point_of_interaction?.transaction_data?.qr_code || payment.payment_method?.qr_code || null,
          qr_code_base64: payment.point_of_interaction?.transaction_data?.qr_code_base64 || payment.payment_method?.qr_code_base64 || null,
          expires_at: expiresAt,
          ticket_url: payment.point_of_interaction?.transaction_data?.ticket_url || payment.payment_method?.ticket_url || null,
          installments, fee_amount: feeAmount, fee_percent: feePercent, subtotal, delivery_fee: fee, total,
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

  app.post("/api/storefront/testing/payments/:code/status", customerAuth, async (req, res, next) => {
    try {
      if (!mockPaymentMode) return res.status(404).json({ erro: "Rota disponível somente no ambiente de teste." });
      const status = String(req.body?.status || "");
      if (!["processed", "rejected"].includes(status)) return res.status(400).json({ erro: "Use processed ou rejected." });
      const [[attempt]] = await pool.execute("SELECT a.pedido_id,a.metodo,a.amount,a.payment_id,a.external_reference,a.status,a.payment_recorded_at FROM storefront_payment_attempts a WHERE a.external_reference=? AND a.cliente_id=? AND a.provider_order_id LIKE 'mock_%' LIMIT 1", [String(req.params.code), req.customer.id]);
      if (!attempt) return res.status(404).json({ erro: "Pedido de teste não encontrado." });
      if (attempt.payment_recorded_at || !["created", "pending"].includes(String(attempt.status))) return res.status(409).json({ erro: "Este pagamento simulado já recebeu um estado final." });
      if (status === "processed") {
        await settlePayment(attempt.pedido_id, attempt.external_reference, attempt.metodo, attempt.payment_id || "mock-" + attempt.external_reference, Number(attempt.amount));
        await pool.execute("UPDATE storefront_payment_attempts SET status='processed',status_detail='mock_approved' WHERE external_reference=? AND cliente_id=?", [attempt.external_reference, req.customer.id]);
      } else {
        await pool.execute("UPDATE storefront_payment_attempts SET status='rejected',status_detail='mock_rejected' WHERE external_reference=? AND cliente_id=? AND payment_recorded_at IS NULL", [attempt.external_reference, req.customer.id]);
      }
      res.json({ simulated: true, status });
    } catch (error) { next(error); }
  });

  app.post("/api/webhooks/mercadopago", async (req, res, next) => {
    try {
      if (!validWebhookSignature(req)) return res.status(401).json({ erro: "Assinatura de webhook inválida." });
      const paymentId = String(req.query["data.id"] || req.body?.data?.id || "");
      if (!/^\\d{5,30}$/.test(paymentId)) return res.status(200).json({ received: true, ignored: true });
      const payment = await mpRequest("/v1/payments/" + encodeURIComponent(paymentId));
      const reference = String(payment.external_reference || "");
      const [[attempt]] = await pool.execute(
        "SELECT pedido_id,metodo,amount,external_reference FROM storefront_payment_attempts WHERE external_reference=? LIMIT 1",
        [reference]
      );
      if (!attempt) return res.status(200).json({ received: true, ignored: true });
      const status = String(payment.status || "unknown");
      const receivedAmount = Number(payment.transaction_amount);
      if (String(payment.external_reference || "") !== reference || !Number.isFinite(receivedAmount) || Math.abs(receivedAmount - Number(attempt.amount)) > 0.009 || String(payment.currency_id || "BRL") !== "BRL") return res.status(200).json({ received: true, ignored: true, reason: "payment_mismatch" });
      if (status === "approved") {
        await pool.execute("UPDATE storefront_payment_attempts SET status=?,status_detail=?,payment_id=?,raw_response=? WHERE external_reference=? AND payment_recorded_at IS NULL", [status, payment.status_detail || null, paymentId, JSON.stringify(payment), reference]);
        await settlePayment(attempt.pedido_id, reference, attempt.metodo, paymentId, Number(attempt.amount));
      } else if (["cancelled","rejected","expired"].includes(status)) {
        await pool.execute("UPDATE storefront_payment_attempts SET status=?,status_detail=?,payment_id=?,raw_response=? WHERE external_reference=? AND payment_recorded_at IS NULL AND status NOT IN ('processed','approved')", [status, payment.status_detail || null, paymentId, JSON.stringify(payment), reference]);
      } else {
        await pool.execute("UPDATE storefront_payment_attempts SET status=?,status_detail=?,payment_id=?,raw_response=? WHERE external_reference=? AND payment_recorded_at IS NULL", [status, payment.status_detail || null, paymentId, JSON.stringify(payment), reference]);
      }
      return res.status(200).json({ received: true });
    } catch (error) {
      // O Mercado Pago recebe 200 apenas após consulta e persistência; erros ficam disponíveis para retry.
      next(error);
    }
  });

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
        `SELECT p.id,p.codigo,p.status,p.subtotal,p.taxa_entrega,p.total,p.tipo_entrega,p.endereco,p.criado_em,
          (SELECT a.status FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS pagamento_status,
          (SELECT a.metodo FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS metodo,
          (SELECT a.ticket_url FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS ticket_url,
          (SELECT a.qr_code FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS qr_code,
          (SELECT a.qr_code_base64 FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS qr_code_base64,
          (SELECT a.expires_at FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS expires_at,
          (SELECT a.payment_id FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.cliente_id=p.cliente_id ORDER BY a.criado_em DESC,a.id DESC LIMIT 1) AS mp_payment_id,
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
