"use strict";

module.exports = function registerPaymentMethods(app, pool, authenticate) {
  const ready = pool.query(`
    CREATE TABLE IF NOT EXISTS payment_methods (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      category ENUM('pix') NOT NULL,
      payment_type ENUM('ONLINE') NOT NULL,
      provider ENUM('nubank_pix') NOT NULL,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      max_installments TINYINT UNSIGNED NOT NULL DEFAULT 1,
      notes VARCHAR(500) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id), UNIQUE KEY uq_payment_methods_name (name),
      KEY idx_payment_methods_active_type (active,payment_type)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `).then(async () => {
    await pool.execute(
      "INSERT INTO payment_methods(name,category,payment_type,provider,active,max_installments,notes) VALUES('Pix Nubank PJ','pix','ONLINE','nubank_pix',1,1,'Pix com confirmação manual no extrato Nubank PJ') ON DUPLICATE KEY UPDATE category='pix',payment_type='ONLINE',provider='nubank_pix',max_installments=1,notes=VALUES(notes)"
    );
    // Métodos antigos permanecem no banco para preservar referências históricas.
    await pool.execute("UPDATE payment_methods SET active=0 WHERE name<>'Pix Nubank PJ' OR provider<>'nubank_pix' OR payment_type<>'ONLINE' OR category<>'pix'");
    await pool.execute("UPDATE payment_methods SET active=1 WHERE name='Pix Nubank PJ' AND provider='nubank_pix' AND category='pix' AND payment_type='ONLINE'");
  });

  app.locals.paymentMethodsReady = ready;
  const adminAllowed = (req,res,next) => {
    const allowed = new Set(String(process.env.ADMIN_EMAILS || "").split(",").map(v=>v.trim().toLowerCase()).filter(Boolean));
    if (!allowed.size || !allowed.has(String(req.admin?.email || "").toLowerCase())) return res.status(403).json({ erro: "Seu e-mail não está autorizado a gerenciar formas de pagamento." });
    next();
  };
  const serialize = row => ({id:Number(row.id),name:row.name,category:"pix",paymentType:"ONLINE",provider:"nubank_pix",active:Boolean(row.active),maxInstallments:1,notes:row.notes||""});

  app.get("/api/admin/payment-settings", authenticate, adminAllowed, async (_req,res)=>res.json({maxInstallments:1,passFeeToCustomer:false,installmentFeeTable:{}}));
  app.put("/api/admin/payment-settings", authenticate, adminAllowed, async (_req,res)=>res.status(410).json({erro:"Parcelamento e taxas foram removidos. A loja aceita exclusivamente Pix Nubank PJ."}));

  app.get("/api/payment-methods/active", async (_req,res,next)=>{
    try{await ready;const [rows]=await pool.execute("SELECT * FROM payment_methods WHERE active=1 AND payment_type='ONLINE' AND provider='nubank_pix' AND category='pix' ORDER BY id");res.setHeader("Cache-Control","no-store");res.json(rows.map(serialize));}
    catch(error){next(error);}
  });
  app.get("/api/admin/payment-methods", authenticate, adminAllowed, async (_req,res,next)=>{
    try{await ready;const [rows]=await pool.execute("SELECT * FROM payment_methods WHERE name='Pix Nubank PJ' AND provider='nubank_pix' AND category='pix' AND payment_type='ONLINE' ORDER BY id");res.json(rows.map(serialize));}
    catch(error){next(error);}
  });
  app.post("/api/admin/payment-methods", authenticate, adminAllowed, async (_req,res)=>res.status(409).json({erro:"Pix Nubank PJ é o único método de pagamento; não é permitido criar duplicatas."}));
  app.put("/api/admin/payment-methods/:id", authenticate, adminAllowed, async (req,res,next)=>{
    try{
      await ready;
      const id=Number(req.params.id),notes=String(req.body?.notes||"").trim().slice(0,500)||null;
      const [[row]]=await pool.execute("SELECT id FROM payment_methods WHERE id=? AND name='Pix Nubank PJ' AND provider='nubank_pix' AND category='pix' AND payment_type='ONLINE'",[id]);
      if(!row)return res.status(404).json({erro:"Método Pix não encontrado."});
      await pool.execute("UPDATE payment_methods SET active=1,max_installments=1,notes=? WHERE id=?",[notes,id]);
      res.json({mensagem:"Pix Nubank PJ atualizado."});
    }catch(error){next(error);}
  });
  app.patch("/api/admin/payment-methods/:id/active", authenticate, adminAllowed, async (req,res,next)=>{
    try{
      await ready;
      const id=Number(req.params.id);
      if(req.body?.active!==true)return res.status(409).json({erro:"O Pix Nubank PJ é o único método de pagamento e não pode ser desativado pelo painel."});
      const [result]=await pool.execute("UPDATE payment_methods SET active=1 WHERE id=? AND name='Pix Nubank PJ' AND provider='nubank_pix' AND category='pix' AND payment_type='ONLINE'",[id]);
      if(result.affectedRows!==1)return res.status(404).json({erro:"Método Pix não encontrado."});
      res.json({active:true});
    }catch(error){next(error);}
  });
  app.delete("/api/admin/payment-methods/:id", authenticate, adminAllowed, async (_req,res)=>res.status(410).json({erro:"O método Pix é preservado para manter o histórico financeiro."}));
};
