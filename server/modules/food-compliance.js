"use strict";

module.exports = function registerFoodCompliance(app, pool, authenticate) {
  const route = fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);
  const clean = (value, max) => value == null || value === "" ? null : String(value).trim().slice(0,max);
  const nullableBoolean = value => value === null || value === undefined || value === "" ? null : (value === true || value === 1 || value === "1" ? 1 : value === false || value === 0 || value === "0" ? 0 : undefined);

  app.get("/api/admin/produtos/:id/alimentacao", authenticate, route(async (req,res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ erro: "Produto inválido." });
    const [[row]] = await pool.execute("SELECT * FROM product_food_information WHERE product_id=? LIMIT 1", [id]);
    res.json(row || { product_id:id, ingredients:"", allergens:"", cross_contact:"", contains_gluten:null, contains_lactose:null, net_weight:null, quantity_description:"", storage_instructions:"", shelf_life_description:"" });
  }));

  app.put("/api/admin/produtos/:id/alimentacao", authenticate, route(async (req,res) => {
    const id = Number(req.params.id), b = req.body || {};
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ erro: "Produto inválido." });
    if (b.review_confirmed !== true) return res.status(400).json({ erro: "Confirme que ingredientes, alergênicos, contato cruzado e conservação foram revisados antes de salvar." });
    const [[product]] = await pool.execute("SELECT id FROM produtos WHERE id=? LIMIT 1", [id]);
    if (!product) return res.status(404).json({ erro: "Produto não encontrado." });
    const gluten = nullableBoolean(b.contains_gluten), lactose = nullableBoolean(b.contains_lactose);
    const weight = b.net_weight == null || b.net_weight === "" ? null : Number(b.net_weight);
    if (gluten === undefined || lactose === undefined || (weight !== null && (!Number.isFinite(weight) || weight < 0 || weight > 1000000))) return res.status(400).json({ erro: "Revise glúten, lactose e peso/quantidade." });
    const values = [clean(b.ingredients,8000),clean(b.allergens,2000),clean(b.cross_contact,2000),gluten,lactose,weight,clean(b.quantity_description,160),clean(b.storage_instructions,500),clean(b.shelf_life_description,240),req.admin.id,id];
    await pool.execute("INSERT INTO product_food_information (product_id,ingredients,allergens,cross_contact,contains_gluten,contains_lactose,net_weight,quantity_description,storage_instructions,shelf_life_description,reviewed_by,reviewed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE ingredients=VALUES(ingredients),allergens=VALUES(allergens),cross_contact=VALUES(cross_contact),contains_gluten=VALUES(contains_gluten),contains_lactose=VALUES(contains_lactose),net_weight=VALUES(net_weight),quantity_description=VALUES(quantity_description),storage_instructions=VALUES(storage_instructions),shelf_life_description=VALUES(shelf_life_description),reviewed_by=VALUES(reviewed_by),reviewed_at=UTC_TIMESTAMP()",values);
    res.json({ salvo:true, revisado_por:req.admin.id });
  }));

  app.get("/api/admin/lotes", authenticate, route(async (req,res) => {
    const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit,10) || 100));
    const [rows] = await pool.execute("SELECT id,product_id,batch_code,produced_at,expires_at,quantity_produced,quantity_unit,storage_instructions,created_by,created_at FROM product_batches ORDER BY expires_at IS NULL,expires_at ASC,id DESC LIMIT ?",[limit]);
    res.json(rows);
  }));

  app.post("/api/admin/lotes", authenticate, route(async (req,res) => {
    const b=req.body||{}, productId=Number(b.product_id), quantity=Number(b.quantity_produced);
    const code=clean(b.batch_code,80), unit=clean(b.quantity_unit,20)||"un";
    if(!Number.isSafeInteger(productId)||productId<1||!code||!Number.isFinite(quantity)||quantity<=0||quantity>10000000) return res.status(400).json({erro:"Informe produto, código do lote e quantidade válidos."});
    const produced=b.produced_at?new Date(b.produced_at):null, expires=b.expires_at?new Date(b.expires_at):null;
    if(!produced||!expires||!Number.isFinite(produced.getTime())||!Number.isFinite(expires.getTime())||expires<=produced)return res.status(400).json({erro:"Informe datas válidas de produção e validade; a validade deve ser posterior à produção."});
    const [[product]]=await pool.execute("SELECT id FROM produtos WHERE id=? LIMIT 1",[productId]);
    if(!product)return res.status(404).json({erro:"Produto não encontrado."});
    if(!["g","kg","ml","L","un"].includes(unit))return res.status(400).json({erro:"Unidade de lote inválida."});
    const [[food]]=await pool.execute("SELECT ingredients,allergens,cross_contact FROM product_food_information WHERE product_id=? LIMIT 1",[productId]);
    const [result]=await pool.execute("INSERT INTO product_batches(product_id,batch_code,produced_at,expires_at,quantity_produced,quantity_unit,storage_instructions,ingredients_snapshot,allergens_snapshot,cross_contact_snapshot,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?)",[productId,code,produced,expires,quantity,unit,clean(b.storage_instructions,500),food?.ingredients||null,food?.allergens||null,food?.cross_contact||null,req.admin.id]);
    res.status(201).json({id:Number(result.insertId),criado:true});
  }));
};
