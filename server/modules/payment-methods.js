"use strict";

module.exports = function registerPaymentMethods(app, pool, authenticate) {
  // A tabela payment_methods é provisionada exclusivamente pelas migrations versionadas.
  // O processo da aplicação nunca cria, altera, semeia ou migra estruturas do banco.
  app.locals.paymentMethodsReady = Promise.resolve();

  const adminAllowed = (req, res, next) => {
    const allowed = new Set(String(process.env.ADMIN_EMAILS || "").split(",").map(value => value.trim().toLowerCase()).filter(Boolean));
    if (!allowed.size || !allowed.has(String(req.admin?.email || "").toLowerCase())) {
      return res.status(403).json({ erro: "Seu e-mail não está autorizado a consultar formas de pagamento." });
    }
    next();
  };

  const serialize = row => ({
    id: Number(row.id), name: row.name, category: row.category,
    paymentType: row.payment_type, provider: row.provider, active: Boolean(row.active),
    maxInstallments: 1, notes: row.notes || "",
  });

  app.get("/api/payment-methods/active", async (_req, res, next) => {
    try {
      const [rows] = await pool.execute("SELECT * FROM payment_methods WHERE active=1 AND payment_type='ONLINE' AND provider='nubank_pix' AND category='pix' ORDER BY id");
      res.setHeader("Cache-Control", "no-store");
      res.json(rows.map(serialize));
    } catch (error) { next(error); }
  });

  // Consulta administrativa somente leitura; o único método exposto é Pix Nubank PJ.
  app.get("/api/admin/payment-methods", authenticate, adminAllowed, async (_req, res, next) => {
    try {
      const [rows] = await pool.execute("SELECT * FROM payment_methods WHERE name='Pix Nubank PJ' AND provider='nubank_pix' AND category='pix' AND payment_type='ONLINE' ORDER BY id");
      res.setHeader("Cache-Control", "no-store");
      res.json(rows.map(serialize));
    } catch (error) { next(error); }
  });
};
