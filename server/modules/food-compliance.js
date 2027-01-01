"use strict";

module.exports = function registerFoodCompliance(app, pool, authenticate) {
  const route = fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);
  const clean = (value, max) => value == null || value === "" ? null : String(value).trim().slice(0,max);
  const nullableBoolean = value => value === null || value === undefined || value === "" ? null : (value === true || value === 1 || value === "1" ? 1 : value === false || value === 0 || value === "0" ? 0 : undefined);
  const validId = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
  const validDate = value => { const d = new Date(value); return value && Number.isFinite(d.getTime()) ? d : null; };
  const validStatus = new Set(["disponivel","reservado","vendido","vencido","descartado"]);
  const units = new Set(["g","kg","ml","L","un"]);
  const dateStatus = (expiresAt, status) => { if (status === "descartado" || status === "vendido" || status === "reservado" || !expiresAt) return status; const expiry = new Date(expiresAt); const today = new Date(); expiry.setUTCHours(0,0,0,0); today.setUTCHours(0,0,0,0); return expiry < today ? "vencido" : status; };

  app.get("/api/admin/produtos/:id/alimentacao", authenticate, route(async (req,res) => {
    const id = Number(req.params.id);
    if (!validId(id)) return res.status(400).json({ erro: "Produto inválido." });
    const [[row]] = await pool.execute("SELECT * FROM product_food_information WHERE product_id=? LIMIT 1", [id]);
    res.json(row || { product_id:id, ingredients:"", allergens:"", cross_contact:"", contains_gluten:null, contains_lactose:null, net_weight:null, quantity_description:"", storage_instructions:"", shelf_life_description:"" });
  }));

  app.put("/api/admin/produtos/:id/alimentacao", authenticate, route(async (req,res) => {
    const id = Number(req.params.id), b = req.body || {};
    if (!validId(id)) return res.status(400).json({ erro: "Produto inválido." });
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

  // Consultas enxutas: não selecionam imagem, BLOB ou payloads de produto.
  app.get("/api/admin/lotes", authenticate, route(async (req,res) => {
    const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit,10) || 100));
    const status = clean(req.query.status,20);
    const params = [];
    let where = "";
    if (status && status !== "todos" && validStatus.has(status)) { where = " WHERE b.status=?"; params.push(status); }
    const [rows] = await pool.execute(
      "SELECT b.id,b.product_id,p.nome AS product_name,b.batch_code,b.produced_at AS data_producao,b.expires_at AS data_validade,b.quantity_produced,b.quantity_available AS quantidade_disponivel,b.quantity_unit,b.storage_instructions AS conservacao,b.responsible AS responsavel,b.status,b.created_by,b.created_at FROM product_batches b INNER JOIN produtos p ON p.id=b.product_id"+where+" ORDER BY b.expires_at IS NULL,b.expires_at ASC,b.id DESC LIMIT ?",
      [...params,limit]
    );
    const result = rows.map(row => ({...row,status_exibicao:dateStatus(row.data_validade,row.status)}));
    res.set("Cache-Control","no-store");
    res.json(result);
  }));

  app.get("/api/admin/lotes/alertas", authenticate, route(async (req,res) => {
    const days = Math.min(90,Math.max(1,Number.parseInt(req.query.dias,10)||7));
    const [rows] = await pool.execute(
      "SELECT b.id,b.product_id,p.nome AS product_name,b.batch_code,b.produced_at AS data_producao,b.expires_at AS data_validade,b.quantity_available AS quantidade_disponivel,b.quantity_unit,b.storage_instructions AS conservacao,b.responsible AS responsavel,b.status FROM product_batches b INNER JOIN produtos p ON p.id=b.product_id WHERE b.status IN ('disponivel','reservado','vencido') AND b.quantity_available>0 AND b.expires_at IS NOT NULL AND b.expires_at < DATE_ADD(UTC_DATE(),INTERVAL ? DAY) ORDER BY b.expires_at ASC,b.id ASC LIMIT 200",
      [days]
    );
    const today = new Date(); today.setUTCHours(0,0,0,0);
    const result = rows.map(row => ({...row,status_alerta:row.status==="vencido"||new Date(row.data_validade).getTime()<today.getTime()?"vencido":"proximo"}));
    res.set("Cache-Control","no-store");
    res.json({janela_dias:days,vencidos:result.filter(x=>x.status_alerta==="vencido"),proximos:result.filter(x=>x.status_alerta==="proximo"),total:result.length});
  }));

  app.post("/api/admin/lotes", authenticate, route(async (req,res) => {
    const b=req.body||{}, productId=Number(b.product_id), quantity=Number(b.quantity_produced);
    const code=clean(b.batch_code,80), unit=clean(b.quantity_unit,20)||"un";
    const produced=validDate(b.data_producao||b.produced_at), expires=validDate(b.data_validade||b.expires_at);
    const responsible=clean(b.responsavel||b.responsible,120);
    const storage=clean(b.conservacao||b.storage_instructions,500);
    if(!validId(productId)||!code||!Number.isFinite(quantity)||quantity<=0||quantity>10000000) return res.status(400).json({erro:"Informe produto, código do lote e quantidade válidos."});
    if(!produced||!expires||expires<=produced) return res.status(400).json({erro:"Informe datas válidas de produção e validade; a validade deve ser posterior à produção."});
    if(!units.has(unit)) return res.status(400).json({erro:"Unidade de lote inválida."});
    if(!responsible) return res.status(400).json({erro:"Informe a pessoa responsável pelo lote."});
    const [[product]]=await pool.execute("SELECT id FROM produtos WHERE id=? LIMIT 1",[productId]);
    if(!product)return res.status(404).json({erro:"Produto não encontrado."});
    const [[food]]=await pool.execute("SELECT ingredients,allergens,cross_contact FROM product_food_information WHERE product_id=? LIMIT 1",[productId]);
    const conn=await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [result]=await conn.execute("INSERT INTO product_batches(product_id,batch_code,produced_at,expires_at,quantity_produced,quantity_available,quantity_unit,storage_instructions,responsible,status,ingredients_snapshot,allergens_snapshot,cross_contact_snapshot,created_by) VALUES(?,?,?,?,?,?,?,?,?,'disponivel',?,?,?,?)",[productId,code,produced,expires,quantity,quantity,unit,storage,responsible,food?.ingredients||null,food?.allergens||null,food?.cross_contact||null,req.admin.id]);
      await conn.execute("INSERT INTO product_batch_movements(batch_id,product_id,movement_type,quantity,quantity_before,quantity_after,reason,responsible,created_by) VALUES(?,?,'entrada',?,0,?,?,?,?)",[result.insertId,productId,quantity,quantity,"Cadastro inicial do lote",responsible,req.admin.id]);
      await conn.commit();
      res.status(201).json({id:Number(result.insertId),criado:true,quantidade_disponivel:quantity});
    } catch(error) { await conn.rollback(); if(error.code==="ER_DUP_ENTRY") return res.status(409).json({erro:"Já existe um lote com esse código."}); throw error; }
    finally { conn.release(); }
  }));

  app.post("/api/admin/lotes/:id/movimentacoes", authenticate, route(async (req,res) => {
    const id=Number(req.params.id), b=req.body||{}, type=clean(b.tipo,16), quantity=Number(b.quantidade);
    if(!validId(id)||!["entrada","saida","perda","ajuste"].includes(type)||!Number.isFinite(quantity)||quantity<0||quantity>10000000||(type!=="ajuste"&&quantity<=0)) return res.status(400).json({erro:"Informe uma movimentação e quantidade válidas."});
    const reason=clean(b.motivo,240), responsible=clean(b.responsavel,120);
    if(!reason) return res.status(400).json({erro:"Informe o motivo da movimentação."});
    const conn=await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [[batch]]=await conn.execute("SELECT id,product_id,quantity_available,quantity_unit,expires_at,status FROM product_batches WHERE id=? FOR UPDATE",[id]);
      if(!batch) throw Object.assign(new Error("Lote não encontrado."),{status:404});
      const before=Number(batch.quantity_available);
      let after=type==="ajuste"?quantity:type==="entrada"?before+quantity:before-quantity;
      if(after<0) throw Object.assign(new Error("Quantidade disponível insuficiente para essa saída."),{status:409});
      if(type==="entrada" && batch.status!=="disponivel") throw Object.assign(new Error("Só é possível adicionar quantidade a um lote disponível."),{status:409});
      if(type!=="ajuste" && type!=="entrada" && batch.status!=="disponivel" && batch.status!=="reservado") throw Object.assign(new Error("Este lote não aceita saídas nesse status."),{status:409});
      const expired=batch.expires_at && new Date(batch.expires_at).getTime()<Date.now();
      if(type==="entrada" && expired) throw Object.assign(new Error("Não é possível adicionar quantidade a um lote vencido."),{status:409});
      const nextStatus=after===0?(type==="perda"?"descartado":type==="saida"?"vendido":batch.status):batch.status;
      await conn.execute("UPDATE product_batches SET quantity_available=?,status=? WHERE id=?",[after,nextStatus,id]);
      await conn.execute("INSERT INTO product_batch_movements(batch_id,product_id,movement_type,quantity,quantity_before,quantity_after,reason,responsible,created_by) VALUES(?,?,?,?,?,?,?,?,?)",[id,batch.product_id,type,quantity,before,after,reason,responsible,req.admin.id]);
      await conn.commit();
      res.status(201).json({id,quantidade_anterior:before,quantidade_disponivel:after,status:nextStatus,unidade:batch.quantity_unit});
    } catch(error) { await conn.rollback(); throw error; }
    finally { conn.release(); }
  }));

  app.patch("/api/admin/lotes/:id/status", authenticate, route(async (req,res) => {
    const id=Number(req.params.id), status=clean(req.body?.status,20), reason=clean(req.body?.motivo,240);
    if(!validId(id)||!validStatus.has(status)||!reason) return res.status(400).json({erro:"Informe um status e um motivo válidos."});
    const conn=await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [[batch]]=await conn.execute("SELECT id,product_id,quantity_available,status,expires_at FROM product_batches WHERE id=? FOR UPDATE",[id]);
      if(!batch) throw Object.assign(new Error("Lote não encontrado."),{status:404});
      if(status==="disponivel" && Number(batch.quantity_available)<=0) throw Object.assign(new Error("Um lote sem quantidade não pode voltar a disponível."),{status:409});
      if(status==="disponivel" && batch.expires_at && new Date(batch.expires_at).setUTCHours(0,0,0,0) < new Date().setUTCHours(0,0,0,0)) throw Object.assign(new Error("Um lote vencido não pode voltar a disponível."),{status:409});
      if((status==="vendido"||status==="descartado") && Number(batch.quantity_available)>0) throw Object.assign(new Error("Registre a saída ou perda de toda a quantidade antes de marcar o lote como vendido ou descartado."),{status:409});
      await conn.execute("UPDATE product_batches SET status=? WHERE id=?",[status,id]);
      await conn.execute("INSERT INTO product_batch_movements(batch_id,product_id,movement_type,quantity,quantity_before,quantity_after,reason,responsible,created_by) VALUES(?,?,'ajuste',0,?,?,?, ?,?)",[id,batch.product_id,Number(batch.quantity_available),Number(batch.quantity_available),"Alteração de status: "+reason,clean(req.body?.responsavel,120),req.admin.id]);
      await conn.commit();
      res.json({id,status});
    } catch(error) { await conn.rollback(); throw error; }
    finally { conn.release(); }
  }));

  app.get("/api/admin/lotes/:id/movimentacoes", authenticate, route(async (req,res) => {
    const id=Number(req.params.id);
    if(!validId(id)) return res.status(400).json({erro:"Lote inválido."});
    const limit=Math.min(200,Math.max(1,Number.parseInt(req.query.limit,10)||100));
    const [rows]=await pool.execute("SELECT id,batch_id,product_id,movement_type,quantity,quantity_before,quantity_after,reason,responsible,created_by,created_at FROM product_batch_movements WHERE batch_id=? ORDER BY created_at DESC,id DESC LIMIT ?",[id,limit]);
    res.json(rows);
  }));
};
