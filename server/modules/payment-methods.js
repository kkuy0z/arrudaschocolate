const allowedCategories = new Set(["pix", "credit", "debit"]);
const allowedTypes = new Set(["ONLINE"]);
const allowedProviders = new Set(["mercadopago", "manual"]);

module.exports = function registerPaymentMethods(app, pool, authenticate) {
  const ready = pool.query(`
    CREATE TABLE IF NOT EXISTS payment_methods (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      category ENUM('pix','credit','debit','cash') NOT NULL,
      payment_type ENUM('ONLINE','OFFLINE') NOT NULL,
      provider ENUM('mercadopago','manual') NOT NULL,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      max_installments TINYINT UNSIGNED NOT NULL DEFAULT 1,
      notes VARCHAR(500) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_payment_methods_name (name),
      KEY idx_payment_methods_active_type (active,payment_type)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `).then(async () => {
    const seeds = [
      ["Pix Online","pix","ONLINE","mercadopago",1,1],
      ["Cartão de Crédito Online","credit","ONLINE","mercadopago",1,6],
      ["Cartão de Débito Online","debit","ONLINE","mercadopago",1,1],
    ];
    for (const [name, category, type, provider, active, maxInstallments] of seeds) {
      await pool.execute(
        "INSERT INTO payment_methods(name,category,payment_type,provider,active,max_installments) VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE category=VALUES(category),payment_type=VALUES(payment_type),provider=VALUES(provider)",
        [name, category, type, provider, active, maxInstallments],
      );
    }
    await pool.execute("UPDATE payment_methods SET active=0 WHERE payment_type='OFFLINE' OR provider='manual'");
    await pool.execute("UPDATE payment_methods SET active=0 WHERE category='cash'");
  });

  const settingsReady = pool.query("CREATE TABLE IF NOT EXISTS payment_settings (id TINYINT UNSIGNED NOT NULL PRIMARY KEY, settings_json JSON NOT NULL, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB").then(async()=>{await pool.execute("INSERT INTO payment_settings(id,settings_json) VALUES(1,?) ON DUPLICATE KEY UPDATE id=id",[JSON.stringify({maxInstallments:6,passFeeToCustomer:false,installmentFeeTable:{}})]);});
  app.locals.paymentSettingsReady = settingsReady;
  app.locals.paymentMethodsReady = ready;

  const adminAllowed = (req, res, next) => {
    const allowed = new Set(String(process.env.ADMIN_EMAILS || "").split(",").map(v => v.trim().toLowerCase()).filter(Boolean));
    if (!allowed.size || !allowed.has(String(req.admin?.email || "").toLowerCase())) {
      return res.status(403).json({ erro: "Seu e-mail não está autorizado a gerenciar formas de pagamento." });
    }
    next();
  };
  const validate = body => {
    const name = String(body?.name || "").trim();
    const category = String(body?.category || "");
    const paymentType = String(body?.paymentType || "");
    const provider = String(body?.provider || "");
    const maxInstallments = Number(body?.maxInstallments || 1);
    if (!name || name.length > 120) return "Informe um nome de até 120 caracteres.";
    if (!allowedCategories.has(category) || !allowedTypes.has(paymentType) || !allowedProviders.has(provider)) return "Categoria, tipo ou provedor inválido.";
    if (paymentType !== "ONLINE" || provider !== "mercadopago") return "Somente pagamentos online pelo Mercado Pago são permitidos.";
    if (category === "pix" && maxInstallments !== 1) return "Pix não permite parcelamento.";
    if (!Number.isInteger(maxInstallments) || maxInstallments < 1 || maxInstallments > 12) return "Informe de 1 a 12 parcelas.";
    return null;
  };
  const serialize = row => ({
    id: Number(row.id), name: row.name, category: row.category,
    paymentType: row.payment_type, provider: row.provider,
    active: Boolean(row.active), maxInstallments: Number(row.max_installments || 1),
    notes: row.notes || "",
  });

  app.get("/api/admin/payment-settings", authenticate, adminAllowed, async (_req,res,next)=>{try{await settingsReady;const [[row]]=await pool.execute("SELECT settings_json FROM payment_settings WHERE id=1");res.json(typeof row.settings_json==="string"?JSON.parse(row.settings_json):row.settings_json);}catch(error){next(error);}});
  app.put("/api/admin/payment-settings", authenticate, adminAllowed, async(req,res,next)=>{try{await ready;await settingsReady;const maxInstallments=Number(req.body?.maxInstallments||1),passFeeToCustomer=req.body?.passFeeToCustomer===true,table=req.body?.installmentFeeTable||{};if(!Number.isInteger(maxInstallments)||maxInstallments<1||maxInstallments>12)return res.status(400).json({erro:"O máximo de parcelas deve ser de 1 a 12."});const safeTable={};for(let i=1;i<=maxInstallments;i++){const value=Number(table[String(i)]??0);if(!Number.isFinite(value)||value<0||value>100)return res.status(400).json({erro:"Informe taxas válidas entre 0% e 100%."});safeTable[String(i)]=value;}const settings={maxInstallments,passFeeToCustomer,installmentFeeTable:safeTable};await pool.execute("UPDATE payment_settings SET settings_json=? WHERE id=1",[JSON.stringify(settings)]);await pool.execute("UPDATE payment_methods SET max_installments=? WHERE category='credit' AND provider='mercadopago'",[maxInstallments]);res.json(settings);}catch(error){next(error);}});

  app.get("/api/payment-methods/active", async (_req, res, next) => {
    try {
      await ready;
      const [rows] = await pool.execute("SELECT * FROM payment_methods WHERE active=1 AND payment_type='ONLINE' AND provider='mercadopago' AND category IN ('pix','credit','debit') ORDER BY payment_type DESC, id");
      res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
      res.json(rows.map(serialize));
    } catch (error) { next(error); }
  });

  app.get("/api/admin/payment-methods", authenticate, adminAllowed, async (_req, res, next) => {
    try { await ready; const [rows] = await pool.execute("SELECT * FROM payment_methods ORDER BY payment_type DESC,id"); res.json(rows.map(serialize)); }
    catch (error) { next(error); }
  });
  app.post("/api/admin/payment-methods", authenticate, adminAllowed, async (req, res, next) => {
    try {
      await ready;
      const invalid = validate(req.body); if (invalid) return res.status(400).json({ erro: invalid });
      const b = req.body;
      const [result] = await pool.execute("INSERT INTO payment_methods(name,category,payment_type,provider,active,max_installments,notes) VALUES(?,?,?,?,?,?,?)", [String(b.name).trim(),b.category,b.paymentType,b.provider,b.active !== false, b.category === "credit" && b.paymentType === "ONLINE" ? Number(b.maxInstallments || 1) : 1,String(b.notes || "").trim().slice(0,500) || null]);
      res.status(201).json({ id: result.insertId, mensagem: "Forma de pagamento criada." });
    } catch (error) { next(error); }
  });
  app.put("/api/admin/payment-methods/:id", authenticate, adminAllowed, async (req, res, next) => {
    try {
      await ready;
      const invalid = validate(req.body); if (invalid) return res.status(400).json({ erro: invalid });
      const b = req.body;
      const [result] = await pool.execute("UPDATE payment_methods SET name=?,category=?,payment_type=?,provider=?,active=?,max_installments=?,notes=? WHERE id=?", [String(b.name).trim(),b.category,b.paymentType,b.provider,b.active !== false,b.category === "credit" && b.paymentType === "ONLINE" ? Number(b.maxInstallments || 1) : 1,String(b.notes || "").trim().slice(0,500) || null,Number(req.params.id)]);
      if (!result.affectedRows) return res.status(404).json({ erro: "Forma de pagamento não encontrada." });
      res.json({ mensagem: "Forma de pagamento atualizada." });
    } catch (error) { next(error); }
  });
  app.patch("/api/admin/payment-methods/:id/active", authenticate, adminAllowed, async (req, res, next) => {
    try {
      await ready;
      const id=Number(req.params.id);
      const [[method]]=await pool.execute("SELECT category,payment_type,provider FROM payment_methods WHERE id=?",[id]);
      if(!method)return res.status(404).json({erro:"Forma de pagamento não encontrada."});
      if(method.payment_type!=="ONLINE"||method.provider!=="mercadopago"||!["pix","credit","debit"].includes(method.category))return res.status(400).json({erro:"Somente métodos online do Mercado Pago podem ser ativados."});
      const [result] = await pool.execute("UPDATE payment_methods SET active=? WHERE id=?", [req.body?.active ? 1 : 0,id]);
      res.json({ active: Boolean(req.body.active) });
    } catch (error) { next(error); }
  });
  app.delete("/api/admin/payment-methods/:id", authenticate, adminAllowed, async (req, res, next) => {
    try {
      await ready;
      const id = Number(req.params.id);
      const [[used]] = await pool.execute("SELECT id FROM storefront_payment_attempts WHERE payment_method_id=? LIMIT 1", [id]);
      if (used) return res.status(409).json({ erro: "Esta forma já foi usada em um pedido. Para preservar o histórico, desative-a em vez de excluir." , canDeactivate: true });
      const [result] = await pool.execute("DELETE FROM payment_methods WHERE id=?", [id]);
      if (!result.affectedRows) return res.status(404).json({ erro: "Forma de pagamento não encontrada." });
      res.json({ removida: true });
    } catch (error) { next(error); }
  });
};
