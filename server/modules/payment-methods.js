"use strict";

const allowedCategories = new Set(["pix"]);
const allowedProviders = new Set(["nubank_pix"]);

module.exports = function registerPaymentMethods(app, pool, authenticate) {
  const ready = pool.query(`
    CREATE TABLE IF NOT EXISTS payment_methods (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      category ENUM('pix','credit','debit','cash') NOT NULL,
      payment_type ENUM('ONLINE','OFFLINE') NOT NULL,
      provider ENUM('mercadopago','manual','nubank_pix') NOT NULL,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      max_installments TINYINT UNSIGNED NOT NULL DEFAULT 1,
      notes VARCHAR(500) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id), UNIQUE KEY uq_payment_methods_name (name),
      KEY idx_payment_methods_active_type (active,payment_type)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `).then(async () => {
    await pool.query("ALTER TABLE payment_methods MODIFY COLUMN provider ENUM('mercadopago','manual','nubank_pix') NOT NULL");
    await pool.execute(
      "INSERT INTO payment_methods(name,category,payment_type,provider,active,max_installments,notes) VALUES('Pix Nubank PJ','pix','ONLINE','nubank_pix',1,1,'Pix com confirmação manual no extrato Nubank PJ') ON DUPLICATE KEY UPDATE category='pix',payment_type='ONLINE',provider='nubank_pix',max_installments=1,notes=VALUES(notes)"
    );
    // Não remove registros: apenas impede métodos legados de participarem do checkout.
    await pool.execute("UPDATE payment_methods SET active=0 WHERE name<>'Pix Nubank PJ' OR provider<>'nubank_pix' OR payment_type<>'ONLINE' OR category<>'pix'");
    await pool.execute("UPDATE payment_methods SET active=1 WHERE name='Pix Nubank PJ' AND provider='nubank_pix' AND category='pix' AND payment_type='ONLINE'");
  });

  const settingsReady = pool.query("CREATE TABLE IF NOT EXISTS payment_settings (id TINYINT UNSIGNED NOT NULL PRIMARY KEY, settings_json JSON NOT NULL, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB")
    .then(async () => pool.execute("INSERT INTO payment_settings(id,settings_json) VALUES(1,?) ON DUPLICATE KEY UPDATE id=id", [JSON.stringify({ maxInstallments: 1, passFeeToCustomer: false, installmentFeeTable: {} })]));
  app.locals.paymentSettingsReady = settingsReady;
  app.locals.paymentMethodsReady = ready;

  const adminAllowed = (req,res,next) => {
    const allowed = new Set(String(process.env.ADMIN_EMAILS || "").split(",").map(v=>v.trim().toLowerCase()).filter(Boolean));
    if (!allowed.size || !allowed.has(String(req.admin?.email || "").toLowerCase())) return res.status(403).json({ erro: "Seu e-mail não está autorizado a gerenciar formas de pagamento." });
    next();
  };
  const validate = body => {
    const name=String(body?.name||"").trim();
    if (!name || name.length>120) return "Informe um nome de até 120 caracteres.";
    if (body?.category!=="pix" || body?.paymentType!=="ONLINE" || body?.provider!=="nubank_pix") return "A loja aceita exclusivamente Pix Nubank PJ online.";
    if (Number(body?.maxInstallments||1)!==1) return "Pix não permite parcelamento.";
    return null;
  };
  const serialize = row => ({id:Number(row.id),name:row.name,category:row.category,paymentType:row.payment_type,provider:row.provider,active:Boolean(row.active),maxInstallments:1,notes:row.notes||""});

  app.get("/api/admin/payment-settings", authenticate, adminAllowed, async (_req,res,next)=>{try{await settingsReady;const [[row]]=await pool.execute("SELECT settings_json FROM payment_settings WHERE id=1");res.json(typeof row.settings_json==="string"?JSON.parse(row.settings_json):row.settings_json);}catch(error){next(error);}});
  app.put("/api/admin/payment-settings", authenticate, adminAllowed, async (_req,res)=>res.status(410).json({erro:"Parcelamento e taxas foram desativados. A loja aceita somente Pix."}));

  app.get("/api/payment-methods/active", async (_req,res,next)=>{
    try{await ready;const [rows]=await pool.execute("SELECT * FROM payment_methods WHERE active=1 AND payment_type='ONLINE' AND provider='nubank_pix' AND category='pix' ORDER BY id");res.setHeader("Cache-Control","no-store");res.json(rows.map(serialize));}
    catch(error){next(error);}
  });
  app.get("/api/admin/payment-methods", authenticate, adminAllowed, async (_req,res,next)=>{try{await ready;const [rows]=await pool.execute("SELECT * FROM payment_methods ORDER BY payment_type DESC,id");res.json(rows.map(serialize));}catch(error){next(error);}});
  app.post("/api/admin/payment-methods", authenticate, adminAllowed, async (_req,res)=>res.status(409).json({erro:"O método Pix Nubank PJ já é único; não é permitido criar duplicatas."}));
  app.put("/api/admin/payment-methods/:id", authenticate, adminAllowed, async (req,res,next)=>{try{await ready;const invalid=validate(req.body);if(invalid)return res.status(400).json({erro:invalid});const b=req.body;const [[existing]]=await pool.execute("SELECT id,name,provider FROM payment_methods WHERE id=?",[Number(req.params.id)]);if(!existing)return res.status(404).json({erro:"Método não encontrado."});if(existing.provider!=="nubank_pix"||existing.name!=="Pix Nubank PJ")return res.status(403).json({erro:"Métodos legados são somente históricos e não podem ser convertidos."});await pool.execute("UPDATE payment_methods SET name='Pix Nubank PJ',category='pix',payment_type='ONLINE',provider='nubank_pix',active=1,max_installments=1,notes=? WHERE id=?",[String(b.notes||"").trim().slice(0,500)||null,Number(req.params.id)]);res.json({mensagem:"Método Pix atualizado."});}catch(error){next(error);}});
  app.patch("/api/admin/payment-methods/:id/active", authenticate, adminAllowed, async (req,res,next)=>{try{await ready;const id=Number(req.params.id);const [[method]]=await pool.execute("SELECT name,provider,category,payment_type FROM payment_methods WHERE id=?",[id]);if(!method)return res.status(404).json({erro:"Método não encontrado."});if(method.name!=="Pix Nubank PJ"||method.provider!=="nubank_pix"||method.category!=="pix"||method.payment_type!=="ONLINE")return res.status(400).json({erro:"Métodos legados ou duplicados não podem ser ativados."});if(req.body?.active!==true)return res.status(409).json({erro:"O Pix Nubank é o único método de pagamento e não pode ser desativado pelo painel."});await pool.execute("UPDATE payment_methods SET active=0 WHERE id<>?",[id]);await pool.execute("UPDATE payment_methods SET active=1 WHERE id=?",[id]);res.json({active:true});}catch(error){next(error);}});
  app.delete("/api/admin/payment-methods/:id", authenticate, adminAllowed, async (_req,res)=>res.status(410).json({erro:"Métodos de pagamento são preservados para manter o histórico financeiro."}));
};
