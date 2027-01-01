const crypto = require('crypto');
const { notifyOrderStatus } = require('./email-notifications');

module.exports = function registerManagement(app, pool, autenticar) {
 const asyncRoute = fn => (req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
 const promotionsReady=async()=>{try{if(typeof app.locals.promotionsSchemaReady!=="function")return false;await app.locals.promotionsSchemaReady();return true;}catch(error){if(String(error.message||"").includes("[Promotions] Schema ausente"))return false;throw error;}};
 const n = v => { const x=Number(v); return Number.isFinite(x)?x:0; };
 const round = v => Math.round((n(v)+Number.EPSILON)*10000)/10000;
 const units = {g:1,kg:1000,ml:1,L:1000,un:1,min:1};
 const baseUnit = u => ['kg','g'].includes(u)?'g':['L','ml'].includes(u)?'ml':'un';
 const qtyBase = (q,u) => n(q)*(units[u]||1);
 const costItem = (q,unitCost,loss=0) => { if(loss<0||loss>=100) throw Object.assign(new Error('Perda deve ser entre 0 e 99,99%.'),{status:400}); return round(n(q)*n(unitCost)*(1+n(loss)/100)); };
 const operationalCost = async (key, conn=pool) => {
  const electric={batedeira_planetaria:'potencia_batedeira',forno_eletrico:'potencia_forno_eletrico',liquidificador:'potencia_liquidificador',microondas:'potencia_microondas',fritadeira_eletrica:'potencia_fritadeira_eletrica',panela_brigadeiro:'potencia_panela_brigadeiro',geladeira:'potencia_geladeira',equipamento_extra:'potencia_equipamento_extra'};
  const gas={fogao_gas:'vazao_boca_fogao',forno_gas:'vazao_forno_gas',fritadeira_gas:'vazao_fritadeira_gas'};
  const sourceKey=electric[key]||gas[key]||key;
  const [[source]]=await conn.execute('SELECT valor FROM quadro_dados WHERE chave=?',[sourceKey]);
  const rate=n(source?.valor);
  if(electric[key]){
   const [[energy]]=await conn.execute('SELECT valor FROM quadro_dados WHERE chave=?',['energia_eletrica']);
   return key==='geladeira'?rate*n(energy?.valor)/43200:rate*n(energy?.valor)/1000/60;
  }
  if(gas[key]){
   const [[price]]=await conn.execute('SELECT valor FROM quadro_dados WHERE chave=?',['gas_cozinha']);
   const [[weight]]=await conn.execute('SELECT valor FROM quadro_dados WHERE chave=?',['peso_gas_cozinha']);
   return rate*n(price?.valor)/Math.max(n(weight?.valor),0.000001)/60;
  }
  const factor=key==='salario_forneira'?2.2:['salario_confeiteira','salario_salgadeira','salario_masseira'].includes(key)?1.8:1;
  return rate*factor/13200;
 };
 const calculatePricing = async (kind,id,conn=pool) => {
  const isRecipe=kind==='receita';
  const tableName=isRecipe?'receitas':'produtos';
  const [[entity]]=await conn.execute('SELECT * FROM '+tableName+' WHERE id=?',[id]);
  if(!entity)throw Object.assign(new Error(isRecipe?'Receita não encontrada.':'Produto não encontrado.'),{status:404});
  const [items]=isRecipe
   ?await conn.execute('SELECT * FROM receita_itens WHERE receita_id=?',[id])
   :await conn.execute('SELECT * FROM produto_composicoes WHERE produto_id=?',[id]);
  let direct=0;
  for(const item of items){
   let unit=0,quantity=n(item.quantidade);
   if(item.tipo_item==='insumo'){
    const refId=item.insumo_id;
    const [[source]]=await conn.execute('SELECT custo_unitario FROM insumos WHERE id=?',[refId]);
    if(!source)throw Object.assign(new Error('Insumo da composição não encontrado ou inativo.'),{status:400});
    unit=n(source.custo_unitario);
    quantity=qtyBase(quantity,item.unidade);
   }else if(item.tipo_item==='receita'){
    const refId=isRecipe?item.receita_componente_id:item.receita_id;
    const [[source]]=await conn.execute('SELECT custo_total,rendimento,unidade_rendimento FROM receitas WHERE id=?',[refId]);
    if(!source)throw Object.assign(new Error('Massa ou recheio vinculado não encontrado.'),{status:400});
    unit=n(source.custo_total)/Math.max(n(source.rendimento),0.0001);
    quantity=qtyBase(quantity,item.unidade);
   }else if(item.tipo_item==='operacional'){
    unit=await operationalCost(item.quadro_chave,conn);
    quantity*=item.unidade==='h'?60:item.unidade==='mês'?13200:1;
   }else{quantity=qtyBase(quantity,item.unidade);}
   direct+=costItem(quantity,unit,n(item.perda_percentual));
  }
  direct=round(direct);
  const [settingRows]=await conn.execute("SELECT chave,valor FROM quadro_dados WHERE chave IN ('aliquota_cif','taxa_maquineta_credito','aliquota_imposto','taxa_ifood')");
  const rawCfg=Object.fromEntries(settingRows.map(x=>[x.chave,n(x.valor)]));
  const cfg={aliquota_cif:rawCfg.aliquota_cif/100,taxa_maquineta_credito:rawCfg.taxa_maquineta_credito/100,aliquota_imposto:rawCfg.aliquota_imposto/100,taxa_ifood:rawCfg.taxa_ifood/100};
  const cif=round(direct*cfg.aliquota_cif);
  const total=round(direct+cif);
  const margin=n(entity.fator_margem_lucro);
  const yieldCount=Math.max(n(entity.rendimento_precificacao)||1,0.0001);
  const weight=n(entity.peso_bruto_gramas);
  const priceWithoutFees=round(total*(1+margin)/yieldCount);
  const priceWithFees=round(priceWithoutFees*(1+cfg.taxa_maquineta_credito+cfg.aliquota_imposto));
  const ifoodPrice=cfg.taxa_ifood<1?round(priceWithFees/(1-cfg.taxa_ifood)):0;
  const contribution=round(priceWithFees-total/yieldCount);
  return {id:Number(id),tipo:isRecipe?'receita':'produto',custo_direto:direct,custos_indiretos:cif,custo_total:total,fator_margem_lucro:margin,peso_bruto_gramas:weight,rendimento:yieldCount,preco_sem_taxas:priceWithoutFees,preco_com_maquineta_imposto:priceWithFees,preco_sugerido_ifood:ifoodPrice,preco_kg:weight>0?round(priceWithFees*yieldCount/weight*1000):0,margem_contribuicao:contribution,margem_contribuicao_percentual:priceWithFees>0?round(contribution/priceWithFees*100):0,componentes:items.length};
 };
 const refreshRecipe = async (id, conn=pool) => { const [items]=await conn.execute('SELECT * FROM receita_itens WHERE receita_id=?',[id]);let total=0;for(const it of items){let unit=0;if(it.tipo_item==='insumo'){const [[s]]=await conn.execute('SELECT custo_unitario,unidade_base FROM insumos WHERE id=?',[it.insumo_id]);if(!s)throw new Error('Insumo da receita não encontrado.');unit=n(s.custo_unitario);}else if(it.tipo_item==='receita'){const [[r]]=await conn.execute('SELECT custo_total,rendimento FROM receitas WHERE id=?',[it.receita_componente_id]);if(!r)throw new Error('Receita componente não encontrada.');unit=n(r.custo_total)/Math.max(n(r.rendimento),0.0001);}else{unit=await operationalCost(it.quadro_chave,conn);}const q=it.tipo_item==='operacional'?n(it.quantidade)*(it.unidade==='h'?60:it.unidade==='mês'?13200:1):qtyBase(it.quantidade,it.unidade);const c=costItem(q,unit,it.perda_percentual);total+=c;await conn.execute('UPDATE receita_itens SET custo_unitario=?,custo_total=? WHERE id=?',[unit,c,it.id]);}await conn.execute('UPDATE receitas SET custo_total=? WHERE id=?',[round(total),id]);return round(total);};
 app.get('/api/admin/quadro-dados',autenticar,asyncRoute(async(req,res)=>{const [rows]=await pool.execute('SELECT chave,valor FROM quadro_dados');res.json(Object.fromEntries(rows.map(x=>[x.chave,x.valor===null?null:Number(x.valor)])))}));
 app.get('/api/admin/insumos',autenticar,asyncRoute(async(req,res)=>{const [r]=await pool.execute('SELECT i.*,f.nome fornecedor_nome FROM insumos i LEFT JOIN fornecedores f ON f.id=i.fornecedor_id WHERE i.ativo=1 ORDER BY i.nome');res.json(r)}));
 app.post('/api/admin/insumos',autenticar,asyncRoute(async(req,res)=>{const b=req.body;const q=n(b.quantidade_compra),price=n(b.preco_compra),u=b.unidade_compra,loss=n(b.fator_perda);if(!String(b.nome||'').trim()||q<=0||price<0||!units[u]||loss<0||loss>=100)return res.status(400).json({erro:'Informe nome, quantidade, unidade e preço válidos.'});const base=baseUnit(u);if(b.unidade_base&&b.unidade_base!==base)return res.status(400).json({erro:'A unidade base deve corresponder à categoria da unidade comprada.'});const factor=units[u];const unitCost=price/(q*factor);const [r]=await pool.execute('INSERT INTO insumos(nome,categoria,quantidade_compra,unidade_compra,preco_compra,unidade_base,custo_unitario,fator_perda,densidade,fornecedor_id,estoque_atual,estoque_minimo) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',[String(b.nome).trim(),b.categoria||null,q,u,price,base,unitCost,loss,b.densidade||null,b.fornecedor_id||null,n(b.estoque_atual),n(b.estoque_minimo)]);res.status(201).json({id:r.insertId,mensagem:'Insumo cadastrado.'})}));
 app.put('/api/admin/insumos/:id',autenticar,asyncRoute(async(req,res)=>{const b=req.body,q=n(b.quantidade_compra),price=n(b.preco_compra),u=b.unidade_compra,loss=n(b.fator_perda);if(!String(b.nome||'').trim()||q<=0||price<0||!units[u]||loss<0||loss>=100)return res.status(400).json({erro:'Dados inválidos.'});await pool.execute('UPDATE insumos SET nome=?,categoria=?,quantidade_compra=?,unidade_compra=?,preco_compra=?,unidade_base=?,custo_unitario=?,fator_perda=?,densidade=?,fornecedor_id=?,estoque_minimo=?,ativo=? WHERE id=?',[String(b.nome).trim(),b.categoria||null,q,u,price,baseUnit(u),price/(q*units[u]),loss,b.densidade||null,b.fornecedor_id||null,n(b.estoque_minimo),b.ativo!==false,req.params.id]);res.json({mensagem:'Insumo atualizado.'})}));
 app.delete('/api/admin/insumos/:id',autenticar,asyncRoute(async(req,res)=>{const [r]=await pool.execute('UPDATE insumos SET ativo=0 WHERE id=?',[req.params.id]);if(!r.affectedRows)return res.status(404).json({erro:'Insumo não encontrado.'});res.json({mensagem:'Insumo excluído.'})}));
 app.post('/api/admin/insumos/:id/movimentacoes',autenticar,asyncRoute(async(req,res)=>{const b=req.body,q=n(b.quantidade),type=b.tipo;if(!Number.isFinite(q)||q<=0||q>1000000||!['entrada','saida','ajuste','perda'].includes(type))return res.status(400).json({erro:'Movimentação inválida.'});const c=await pool.getConnection();try{await c.beginTransaction();const [[s]]=await c.execute('SELECT estoque_atual FROM insumos WHERE id=? FOR UPDATE',[req.params.id]);if(!s)throw Object.assign(new Error('Insumo não encontrado.'),{status:404});let next=type==='ajuste'?q:n(s.estoque_atual)+(type==='entrada'?q:-q);if(next<0)throw Object.assign(new Error('Estoque insuficiente para essa saída.'),{status:400});await c.execute('UPDATE insumos SET estoque_atual=? WHERE id=?',[next,req.params.id]);await c.execute('INSERT INTO movimentacoes_estoque(insumo_id,tipo,quantidade,custo_unitario,motivo) VALUES(?,?,?,?,?)',[req.params.id,type,q,b.custo_unitario||null,b.motivo||null]);await c.commit();res.status(201).json({estoque_atual:next})}catch(e){await c.rollback();throw e}finally{c.release()}}));
 app.get('/api/admin/insumos/:id/movimentacoes',autenticar,asyncRoute(async(req,res)=>{const [r]=await pool.execute('SELECT * FROM movimentacoes_estoque WHERE insumo_id=? ORDER BY criado_em DESC LIMIT 200',[req.params.id]);res.json(r)}));
 app.get('/api/admin/receitas',autenticar,asyncRoute(async(req,res)=>{const [r]=await pool.execute('SELECT * FROM receitas ORDER BY tipo,nome');res.json(r)}));
 app.get('/api/admin/receitas/:id/itens',autenticar,asyncRoute(async(req,res)=>{const [r]=await pool.execute('SELECT ri.*,i.nome insumo_nome,i.categoria insumo_categoria,rc.nome receita_nome,rc.categoria receita_categoria FROM receita_itens ri LEFT JOIN insumos i ON i.id=ri.insumo_id LEFT JOIN receitas rc ON rc.id=ri.receita_componente_id WHERE ri.receita_id=?',[req.params.id]);res.json(r)}));
 app.post('/api/admin/receitas',autenticar,asyncRoute(async(req,res)=>{const b=req.body;if(!String(b.nome||'').trim()||!['massa','recheio'].includes(b.tipo)||n(b.rendimento)<=0)return res.status(400).json({erro:'Informe nome, tipo e rendimento válido.'});const [r]=await pool.execute('INSERT INTO receitas(nome,tipo,categoria,rendimento,unidade_rendimento,observacoes) VALUES(?,?,?,?,?,?)',[b.nome.trim(),b.tipo,b.categoria||null,n(b.rendimento),b.unidade_rendimento||'g',b.observacoes||null]);res.status(201).json({id:r.insertId})}));
 app.put('/api/admin/receitas/:id',autenticar,asyncRoute(async(req,res)=>{const b=req.body;if(!String(b.nome||'').trim()||n(b.rendimento)<=0)return res.status(400).json({erro:'Dados inválidos.'});await pool.execute('UPDATE receitas SET nome=?,categoria=?,rendimento=?,unidade_rendimento=?,observacoes=?,ativo=? WHERE id=?',[b.nome.trim(),b.categoria||null,n(b.rendimento),b.unidade_rendimento||'g',b.observacoes||null,b.ativo!==false,req.params.id]);res.json({mensagem:'Receita atualizada.'})}));
 app.post('/api/admin/receitas/:id/itens',autenticar,asyncRoute(async(req,res)=>{const b=req.body;if(!['insumo','receita','operacional'].includes(b.tipo_item)||n(b.quantidade)<=0||n(b.perda_percentual)<0||n(b.perda_percentual)>=100)return res.status(400).json({erro:'Composição inválida.'});if(b.tipo_item==='insumo'&&!b.insumo_id||b.tipo_item==='receita'&&!b.receita_componente_id||b.tipo_item==='operacional'&&!/^(batedeira_planetaria|fogao_gas|forno_gas|forno_eletrico|fritadeira_gas|liquidificador|microondas|fritadeira_eletrica|panela_brigadeiro|geladeira|equipamento_extra|pro_labore|salario_confeiteira|salario_forneira|salario_masseira|salario_salgadeira)$/.test(String(b.quadro_chave||'')))return res.status(400).json({erro:'Selecione um componente válido.'});const [r]=await pool.execute('INSERT INTO receita_itens(receita_id,tipo_item,insumo_id,receita_componente_id,quadro_chave,quantidade,unidade,perda_percentual) VALUES(?,?,?,?,?,?,?,?)',[req.params.id,b.tipo_item,b.insumo_id||null,b.receita_componente_id||null,b.quadro_chave||null,n(b.quantidade),b.unidade,n(b.perda_percentual)]);const cost=await refreshRecipe(req.params.id);res.status(201).json({id:r.insertId,custo_total:cost})}));
 app.delete('/api/admin/receitas/itens/:itemId',autenticar,asyncRoute(async(req,res)=>{const [[it]]=await pool.execute('SELECT receita_id FROM receita_itens WHERE id=?',[req.params.itemId]);if(!it)return res.status(404).json({erro:'Componente não encontrado.'});await pool.execute('DELETE FROM receita_itens WHERE id=?',[req.params.itemId]);const cost=await refreshRecipe(it.receita_id);res.json({custo_total:cost})}));
 app.get('/api/admin/produtos/:id/historico-precos',autenticar,asyncRoute(async(req,res)=>{
  const productId=Number(req.params.id);
  if(!Number.isSafeInteger(productId)||productId<=0)return res.status(400).json({erro:'Produto inválido.'});
  const limit=Math.min(100,Math.max(1,Number.parseInt(req.query.limit,10)||50));
  const [[product]]=await pool.execute('SELECT id,nome,preco FROM produtos WHERE id=?',[productId]);
  if(!product)return res.status(404).json({erro:'Produto não encontrado.'});
  const [history]=await pool.execute(
   'SELECT id,old_price,new_price,changed_by_name,changed_by_email,source,created_at FROM product_price_history WHERE product_id=? ORDER BY created_at DESC,id DESC LIMIT '+limit,
   [productId]
  );
  res.set('Cache-Control','no-store');
  res.json({produto:{id:product.id,nome:product.nome,preco:product.preco},historico:history});
 }));
 app.get('/api/admin/produtos/:id/precificacao',autenticar,asyncRoute(async(req,res)=>{res.json(await calculatePricing('produto',req.params.id))}));
 app.put('/api/admin/produtos/:id/precificacao',autenticar,asyncRoute(async(req,res)=>{const b=req.body;if(n(b.fator_margem_lucro)<0||n(b.fator_margem_lucro)>10||n(b.peso_bruto_gramas)<0||n(b.rendimento)<=0)return res.status(400).json({erro:'Margem, peso ou rendimento inválido.'});await pool.execute('UPDATE produtos SET fator_margem_lucro=?,peso_bruto_gramas=?,rendimento_precificacao=? WHERE id=?',[n(b.fator_margem_lucro),n(b.peso_bruto_gramas),n(b.rendimento),req.params.id]);const result=await calculatePricing('produto',req.params.id);await pool.execute('UPDATE produtos SET custo_producao=?,preco_sugerido=? WHERE id=?',[result.custo_total/Math.max(result.rendimento,0.0001),result.preco_com_maquineta_imposto,req.params.id]);res.json(result)}));
 app.get('/api/admin/produtos/:id/composicao',autenticar,asyncRoute(async(req,res)=>{const [r]=await pool.execute('SELECT pc.*,i.nome insumo_nome,i.categoria insumo_categoria,i.custo_unitario insumo_custo_unitario,rc.nome receita_nome,rc.categoria receita_categoria,rc.custo_total receita_custo_total,rc.rendimento receita_rendimento FROM produto_composicoes pc LEFT JOIN insumos i ON i.id=pc.insumo_id LEFT JOIN receitas rc ON rc.id=pc.receita_id WHERE produto_id=?',[req.params.id]);res.json(r)}));
 app.post('/api/admin/produtos/:id/composicao',autenticar,asyncRoute(async(req,res)=>{const b=req.body;if(!['insumo','receita','operacional'].includes(b.tipo_item)||n(b.quantidade)<=0)return res.status(400).json({erro:'Composição inválida.'});if(b.tipo_item==='operacional'&&!['batedeira_planetaria','fogao_gas','forno_gas','forno_eletrico','fritadeira_gas','liquidificador','microondas','fritadeira_eletrica','panela_brigadeiro','geladeira','equipamento_extra','pro_labore','salario_confeiteira','salario_forneira','salario_masseira','salario_salgadeira'].includes(b.quadro_chave))return res.status(400).json({erro:'Custo operacional inválido.'});const [r]=await pool.execute('INSERT INTO produto_composicoes(produto_id,tipo_item,insumo_id,receita_id,quadro_chave,quantidade,unidade,perda_percentual) VALUES(?,?,?,?,?,?,?,?)',[req.params.id,b.tipo_item,b.insumo_id||null,b.receita_id||null,b.quadro_chave||null,n(b.quantidade),b.unidade,n(b.perda_percentual)]);res.status(201).json({id:r.insertId})}));
 app.delete('/api/admin/produtos/composicao/:itemId',autenticar,asyncRoute(async(req,res)=>{await pool.execute('DELETE FROM produto_composicoes WHERE id=?',[req.params.itemId]);res.json({mensagem:'Componente removido.'})}));

 // API operacional independente do estado financeiro.
 const fulfillmentStatuses=['em_preparo','pronto','saiu_para_entrega','entregue','cancelado'];
 const fulfillmentExpression="COALESCE(p.fulfillment_status,CASE WHEN p.status='pronto' THEN 'pronto' WHEN p.status='saiu_entrega' THEN 'saiu_para_entrega' WHEN p.status='concluido' THEN 'entregue' WHEN p.status='cancelado' THEN 'cancelado' ELSE 'em_preparo' END)";
 app.get('/api/admin/orders',autenticar,asyncRoute(async(req,res)=>{
  const search=String(req.query.busca||'').trim().slice(0,100);
  const requestedStatus=String(req.query.status||'').trim();
  if(requestedStatus&&!fulfillmentStatuses.includes(requestedStatus))return res.status(400).json({erro:'Filtro operacional inválido.'});
  const where=[],args=[];
  if(search){where.push('(p.codigo LIKE ? OR p.cliente_nome LIKE ?)');args.push('%'+search+'%','%'+search+'%');}
  if(requestedStatus){where.push(fulfillmentExpression+'=?');args.push(requestedStatus);}
  const clause=where.length?' WHERE '+where.join(' AND '):'';
  const limit=Math.min(100,Math.max(1,Number.parseInt(req.query.limit,10)||50));
  const offset=Math.min(1000000,Math.max(0,Number.parseInt(req.query.offset,10)||0));
  const promotionSelect=await promotionsReady()?"p.discount_amount,p.coupon_code,p.discount_snapshot,p.offer_snapshot":"0 AS discount_amount,NULL AS coupon_code,NULL AS discount_snapshot,NULL AS offer_snapshot";
  const [rows]=await pool.execute(
   "SELECT p.id,p.codigo,p.criado_em,p.total,p.subtotal,"+promotionSelect+",p.taxa_entrega,p.status AS order_status,p.fulfillment_status,"+
   fulfillmentExpression+" AS operational_status,p.fulfillment_updated_at,p.cliente_nome,p.cliente_telefone,p.cliente_email,"+
   "p.tipo_entrega,p.endereco,p.endereco_rua,p.endereco_numero,p.endereco_complemento,p.endereco_bairro,p.endereco_cep,p.endereco_referencia,p.observacoes,"+
   "CASE WHEN EXISTS(SELECT 1 FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.status='confirmed' AND a.confirmed_by IS NOT NULL AND TRIM(a.confirmed_by)<>'' AND a.confirmed_at IS NOT NULL AND a.confirmed_amount>0 AND a.payment_recorded_at IS NOT NULL) THEN 'confirmed' ELSE 'pending' END AS pagamento_status,"+
   "(SELECT a.confirmed_by FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.status='confirmed' AND a.confirmed_by IS NOT NULL AND TRIM(a.confirmed_by)<>'' AND a.confirmed_at IS NOT NULL AND a.confirmed_amount>0 AND a.payment_recorded_at IS NOT NULL ORDER BY a.id DESC LIMIT 1) AS confirmed_by,"+
   "(SELECT a.confirmed_at FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.status='confirmed' AND a.confirmed_by IS NOT NULL AND TRIM(a.confirmed_by)<>'' AND a.confirmed_at IS NOT NULL AND a.confirmed_amount>0 AND a.payment_recorded_at IS NOT NULL ORDER BY a.id DESC LIMIT 1) AS confirmed_at,"+
   "(SELECT a.confirmed_amount FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.status='confirmed' AND a.confirmed_by IS NOT NULL AND TRIM(a.confirmed_by)<>'' AND a.confirmed_at IS NOT NULL AND a.confirmed_amount>0 AND a.payment_recorded_at IS NOT NULL ORDER BY a.id DESC LIMIT 1) AS confirmed_amount,"+
   "(SELECT a.payment_recorded_at FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.status='confirmed' AND a.confirmed_by IS NOT NULL AND TRIM(a.confirmed_by)<>'' AND a.confirmed_at IS NOT NULL AND a.confirmed_amount>0 AND a.payment_recorded_at IS NOT NULL ORDER BY a.id DESC LIMIT 1) AS payment_recorded_at,"+
   "(SELECT CASE WHEN pm.provider='nubank_pix' THEN 'Pix Nubank PJ' ELSE a.metodo END FROM storefront_payment_attempts a LEFT JOIN payment_methods pm ON pm.id=a.payment_method_id WHERE a.pedido_id=p.id ORDER BY a.id DESC LIMIT 1) AS metodo_pagamento,"+
   "COALESCE((SELECT a.confirmed_amount FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.status='confirmed' AND a.confirmed_by IS NOT NULL AND TRIM(a.confirmed_by)<>'' AND a.confirmed_at IS NOT NULL AND a.confirmed_amount>0 AND a.payment_recorded_at IS NOT NULL ORDER BY a.id DESC LIMIT 1),0) AS valor_recebido,"+
   "COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('produto_nome',pi.produto_nome,'variacao',pi.variacao,'quantidade',pi.quantidade,'preco_unitario',pi.preco_unitario,'total',pi.total,'observacoes',pi.observacoes)) FROM pedido_itens pi WHERE pi.pedido_id=p.id),JSON_ARRAY()) AS itens "+
   "FROM pedidos p"+clause+" ORDER BY p.criado_em DESC LIMIT "+limit+" OFFSET "+offset,args
  );
  res.set('X-Total-Count',String(rows.length));
  res.json(rows);
 }));
 app.patch('/api/admin/orders/:id/status',autenticar,asyncRoute(async(req,res)=>{
  const statusAliases={em_preparo:'em_producao',saiu_para_entrega:'saiu_entrega',entregue:'concluido'};
  const requestedStatus=String(req.body?.status||'');
  const status=statusAliases[requestedStatus]||requestedStatus;
  const valid=['pendente','confirmado','em_producao','pronto','saiu_entrega','concluido','cancelado'];
  if(!valid.includes(status))return res.status(400).json({erro:'Status inválido.'});
  const connection=await pool.getConnection();
  try{
   await connection.beginTransaction();
   const [[current]]=await connection.execute('SELECT id,codigo,cliente_id,cliente_nome,cliente_email,total,status,tipo_entrega,fulfillment_status,delivery_status,origem FROM pedidos WHERE id=? FOR UPDATE',[req.params.id]);
   if(!current){await connection.rollback();return res.status(404).json({erro:'Pedido não encontrado.'})}
   const terminal=['concluido','cancelado'];
   if(current.status===status){await connection.commit();return res.json({mensagem:'Pedido já estava neste status.',unchanged:true})}
   if(current.tipo_entrega==='retirada'&&status==='saiu_entrega'){await connection.rollback();return res.status(409).json({erro:'Pedidos para retirada não possuem etapa de saída para entrega. O último status da loja é Pronto.'})}
   if(current.tipo_entrega==='retirada'&&(current.fulfillment_status==='pronto'||current.status==='pronto')&&status!=='pronto'){await connection.rollback();return res.status(409).json({erro:'O pedido para retirada já está pronto. Aguarde a confirmação de recebimento do cliente.'})}
   if(terminal.includes(current.status)){await connection.rollback();return res.status(409).json({erro:'Pedido encerrado; o status não pode ser reaberto.'})}
   if(current.origem==='site'){
    const [[attempt]]=await connection.execute("SELECT id,status,confirmed_by,confirmed_at,confirmed_amount,payment_recorded_at FROM storefront_payment_attempts WHERE pedido_id=? ORDER BY id DESC LIMIT 1 FOR UPDATE",[current.id]);
    const [[paymentRows]]=await connection.execute("SELECT COUNT(*) AS total FROM pagamentos WHERE pedido_id=?",[current.id]);
    const confirmed=Boolean(attempt&&attempt.status==='confirmed'&&attempt.confirmed_by&&String(attempt.confirmed_by).trim()&&attempt.confirmed_at&&attempt.confirmed_amount!==null&&attempt.confirmed_amount!==undefined&&attempt.payment_recorded_at);
    if(status==='cancelado'){
     if(confirmed||Number(paymentRows.total)>0||!attempt||!['pending','expired'].includes(String(attempt.status))||attempt.confirmed_by||attempt.confirmed_at||attempt.confirmed_amount!==null&&attempt.confirmed_amount!==undefined||attempt.payment_recorded_at){await connection.rollback();return res.status(409).json({erro:'O pedido não pode ser cancelado sem comprovação de pagamento pendente.'})}
     const [changed]=await connection.execute("UPDATE storefront_payment_attempts SET status='cancelled',status_detail='admin_cancelled' WHERE id=? AND status IN ('pending','expired') AND confirmed_by IS NULL AND confirmed_at IS NULL AND confirmed_amount IS NULL AND payment_recorded_at IS NULL",[attempt.id]);
     if(changed.affectedRows!==1){await connection.rollback();return res.status(409).json({erro:'O pagamento mudou de situação. Atualize a fila.'})}
    }else if(status!=='pendente'&&!confirmed){await connection.rollback();return res.status(409).json({erro:'Confirme manualmente o recebimento do Pix antes de avançar o andamento deste pedido.'})}
   }else if(status==='cancelado'){
    const [[paymentRows]]=await connection.execute("SELECT COUNT(*) AS total FROM pagamentos WHERE pedido_id=?",[current.id]);
    if(Number(paymentRows.total)>0){await connection.rollback();return res.status(409).json({erro:'Pedido com registro financeiro não pode ser cancelado por esta ação.'})}
   }
   const fulfillmentStatus=({pendente:'em_preparo',confirmado:'em_preparo',em_producao:'em_preparo',pronto:'pronto',saiu_entrega:'saiu_para_entrega',concluido:'entregue',cancelado:'cancelado'})[status];
   const [orderUpdate]=await connection.execute("UPDATE pedidos SET status=?,fulfillment_status=?,fulfillment_updated_at=UTC_TIMESTAMP(),delivery_status=CASE WHEN tipo_entrega='entrega' AND ?='saiu_entrega' AND delivery_status IN ('not_applicable','out_for_delivery') THEN 'out_for_delivery' WHEN tipo_entrega='entrega' AND ?='concluido' AND delivery_status<>'delivery_issue' THEN 'delivered' ELSE delivery_status END,delivered_at=CASE WHEN tipo_entrega='entrega' AND ?='concluido' THEN COALESCE(delivered_at,UTC_TIMESTAMP()) ELSE delivered_at END WHERE id=? AND status=?",[status,fulfillmentStatus,status,status,status,req.params.id,current.status]);
   if(orderUpdate.affectedRows!==1){await connection.rollback();return res.status(409).json({erro:'O pedido mudou de situação. Atualize a fila.'})}
   await connection.commit();
   try{app.locals.publishOrderUpdate?.({type:'order:updated',customerId:current.cliente_id,order:{id:current.id,codigo:current.codigo,fulfillment_status:fulfillmentStatus}})}catch(error){console.error('[AdminOrder] realtime_dispatch_failed',String(error.message||'unknown').slice(0,160))}
   if(current.cliente_email){const base=String(process.env.BASE_URL||'https://arrudaschocolates.com.br').replace(/\/+$/,'');void Promise.resolve().then(()=>notifyOrderStatus({to:current.cliente_email,customerName:current.cliente_nome,orderCode:current.codigo,total:current.total,status,accountUrl:base+'/minha-conta.html'})).catch(error=>console.error('[AdminOrder] email_dispatch_failed',String(error.message||'unknown').slice(0,160)))}
   res.json({mensagem:'Status atualizado.',unchanged:false,fulfillment_status:fulfillmentStatus});
  }catch(error){try{await connection.rollback()}catch{}throw error}finally{connection.release()}
 })); app.get('/api/admin/pedidos',autenticar,asyncRoute(async(req,res)=>{
  const bucket=String(req.query.bucket||'all').toLowerCase();
  if(!['all','active','history'].includes(bucket))return res.status(400).json({erro:'Filtro de fila inválido.'});
  const limit=Math.min(500,Math.max(1,Number.parseInt(req.query.limit,10)||100));
  const offset=Math.max(0,Number.parseInt(req.query.offset,10)||0);
  let where='1=1',args=[];
  if(bucket==='active')where+=' AND p.status NOT IN ("concluido","cancelado")';
  if(bucket==='history')where+=' AND p.status IN ("concluido","cancelado")';
  if(req.query.status){where+=' AND p.status=?';args.push(String(req.query.status).slice(0,30))}
  if(req.query.busca){where+=' AND (p.cliente_nome LIKE ? OR p.codigo LIKE ?)';args.push('%'+String(req.query.busca).slice(0,100)+'%','%'+String(req.query.busca).slice(0,100)+'%')}
  if(req.query.de){where+=' AND DATE(p.criado_em)>=?';args.push(req.query.de)}
  if(req.query.ate){where+=' AND DATE(p.criado_em)<=?';args.push(req.query.ate)}
  const [[count]]=await pool.execute('SELECT COUNT(*) total FROM pedidos p WHERE '+where,args);
  const [rows]=await pool.execute('SELECT p.*,COALESCE((SELECT SUM(pg.valor) FROM pagamentos pg WHERE pg.pedido_id=p.id AND pg.status="recebido"),0) recebido,CASE WHEN EXISTS(SELECT 1 FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.status="confirmed" AND a.confirmed_by IS NOT NULL AND TRIM(a.confirmed_by)<>"" AND a.confirmed_at IS NOT NULL AND a.confirmed_amount>0 AND a.payment_recorded_at IS NOT NULL) THEN "confirmed" ELSE "pending" END AS pagamento_status,(SELECT a.confirmed_by FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.status="confirmed" AND a.confirmed_by IS NOT NULL AND TRIM(a.confirmed_by)<>"" AND a.confirmed_at IS NOT NULL AND a.confirmed_amount>0 AND a.payment_recorded_at IS NOT NULL ORDER BY a.id DESC LIMIT 1) AS confirmed_by,(SELECT a.confirmed_at FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.status="confirmed" AND a.confirmed_by IS NOT NULL AND TRIM(a.confirmed_by)<>"" AND a.confirmed_at IS NOT NULL AND a.confirmed_amount>0 AND a.payment_recorded_at IS NOT NULL ORDER BY a.id DESC LIMIT 1) AS confirmed_at,(SELECT a.confirmed_amount FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.status="confirmed" AND a.confirmed_by IS NOT NULL AND TRIM(a.confirmed_by)<>"" AND a.confirmed_at IS NOT NULL AND a.confirmed_amount>0 AND a.payment_recorded_at IS NOT NULL ORDER BY a.id DESC LIMIT 1) AS confirmed_amount,(SELECT a.payment_recorded_at FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.status="confirmed" AND a.confirmed_by IS NOT NULL AND TRIM(a.confirmed_by)<>"" AND a.confirmed_at IS NOT NULL AND a.confirmed_amount>0 AND a.payment_recorded_at IS NOT NULL ORDER BY a.id DESC LIMIT 1) AS payment_recorded_at,(SELECT CASE WHEN pm.provider="nubank_pix" THEN "Pix Nubank PJ" ELSE a.metodo END FROM storefront_payment_attempts a LEFT JOIN payment_methods pm ON pm.id=a.payment_method_id WHERE a.pedido_id=p.id ORDER BY a.id DESC LIMIT 1) AS metodo_pagamento,COALESCE((SELECT a.confirmed_amount FROM storefront_payment_attempts a WHERE a.pedido_id=p.id AND a.status="confirmed" AND a.confirmed_by IS NOT NULL AND TRIM(a.confirmed_by)<>"" AND a.confirmed_at IS NOT NULL AND a.confirmed_amount>0 AND a.payment_recorded_at IS NOT NULL ORDER BY a.id DESC LIMIT 1),0) AS valor_recebido,COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT("produto_nome",pi.produto_nome,"quantidade",pi.quantidade,"preco_unitario",pi.preco_unitario,"total",pi.total)) FROM pedido_itens pi WHERE pi.pedido_id=p.id),JSON_ARRAY()) itens_snapshot FROM pedidos p WHERE '+where+' ORDER BY p.criado_em DESC LIMIT '+limit+' OFFSET '+offset,args);
  res.set('X-Total-Count',String(count.total));res.set('X-Limit',String(limit));res.set('X-Offset',String(offset));
  res.json(rows);
 }));
 app.get('/api/admin/pedidos/:id',autenticar,asyncRoute(async(req,res)=>{const [[p]]=await pool.execute('SELECT * FROM pedidos WHERE id=?',[req.params.id]);if(!p)return res.status(404).json({erro:'Pedido não encontrado.'});const [itens]=await pool.execute('SELECT * FROM pedido_itens WHERE pedido_id=?',[p.id]);const [pagamentos]=await pool.execute('SELECT * FROM pagamentos WHERE pedido_id=? ORDER BY recebido_em DESC',[p.id]);res.json({...p,itens,pagamentos})}));
  app.post('/api/admin/pedidos',autenticar,asyncRoute(async(req,res)=>{const b=req.body||{};if(!String(b.cliente_nome||'').trim()||String(b.cliente_nome).length>190||!Array.isArray(b.itens)||!b.itens.length||b.itens.length>50)return res.status(400).json({erro:'Informe cliente e uma lista válida de até 50 itens.'});const fee=Number(b.taxa_entrega??0);if(!Number.isFinite(fee)||fee<0||fee>100000)return res.status(400).json({erro:'Taxa de entrega inválida.'});const c=await pool.getConnection();try{await c.beginTransaction();let subtotal=0;const items=[];for(const it of b.itens){const productId=Number(it.produto_id),q=Number(it.quantidade);if(!Number.isSafeInteger(productId)||productId<1)throw Object.assign(new Error('Produto inválido.'),{status:400});if(!Number.isInteger(q)||q<1||q>99)throw Object.assign(new Error('Quantidade deve ser um número inteiro entre 1 e 99.'),{status:400});const [[p]]=await c.execute('SELECT id,nome,preco FROM produtos WHERE id=? AND disponivel=TRUE',[productId]);if(!p)throw Object.assign(new Error('Produto indisponível ou inválido.'),{status:400});const lineTotal=round(q*Number(p.preco));subtotal=round(subtotal+lineTotal);items.push({id:p.id,nome:p.nome,q,price:Number(p.preco),total:lineTotal})}const code='AC-'+Date.now().toString(36).toUpperCase();const total=round(subtotal+fee);const [r]=await c.execute('INSERT INTO pedidos(codigo,cliente_nome,cliente_telefone,cliente_email,tipo_entrega,endereco,plataforma,data_entrega,status,subtotal,taxa_entrega,total,observacoes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',[code,b.cliente_nome.trim(),b.cliente_telefone||null,b.cliente_email||null,b.tipo_entrega||'entrega',b.endereco||null,b.plataforma||null,b.data_entrega||null,'pendente',subtotal,fee,total,String(b.observacoes||'').slice(0,4000)||null]);for(const it of items)await c.execute('INSERT INTO pedido_itens(pedido_id,produto_id,produto_nome,quantidade,preco_unitario,total) VALUES(?,?,?,?,?,?)',[r.insertId,it.id,it.nome,it.q,it.price,it.total]);await c.commit();res.status(201).json({id:r.insertId,codigo:code,total})}catch(e){await c.rollback();throw e}finally{c.release()}}));
 app.patch('/api/admin/pedidos/:id/status',autenticar,asyncRoute(async(req,res)=>{
  const valid=['pendente','confirmado','em_producao','pronto','saiu_entrega','concluido','cancelado'],status=String(req.body?.status||'');
  if(!valid.includes(status))return res.status(400).json({erro:'Status inválido.'});
  const connection=await pool.getConnection();
  try{
   await connection.beginTransaction();
   const [[current]]=await connection.execute('SELECT id,codigo,cliente_id,cliente_nome,cliente_email,total,status,tipo_entrega,delivery_status,origem FROM pedidos WHERE id=? FOR UPDATE',[req.params.id]);
   if(!current){await connection.rollback();return res.status(404).json({erro:'Pedido não encontrado.'})}
   if(current.status===status){await connection.commit();return res.json({mensagem:'Pedido já estava neste status.',unchanged:true})}
   if(['concluido','cancelado'].includes(current.status)){await connection.rollback();return res.status(409).json({erro:'Pedido encerrado; o status não pode ser reaberto.'})}
   if(current.origem==='site'){
    const [[attempt]]=await connection.execute("SELECT id,status,confirmed_by,confirmed_at,confirmed_amount,payment_recorded_at FROM storefront_payment_attempts WHERE pedido_id=? ORDER BY id DESC LIMIT 1 FOR UPDATE",[current.id]);
    const [[paymentRows]]=await connection.execute("SELECT COUNT(*) AS total FROM pagamentos WHERE pedido_id=?",[current.id]);
    const confirmed=Boolean(attempt&&attempt.status==='confirmed'&&attempt.confirmed_by&&String(attempt.confirmed_by).trim()&&attempt.confirmed_at&&attempt.confirmed_amount!==null&&attempt.confirmed_amount!==undefined&&attempt.payment_recorded_at);
    if(status==='cancelado'){
     if(confirmed||Number(paymentRows.total)>0||!attempt||!['pending','expired'].includes(String(attempt.status))||attempt.confirmed_by||attempt.confirmed_at||attempt.confirmed_amount!==null&&attempt.confirmed_amount!==undefined||attempt.payment_recorded_at){await connection.rollback();return res.status(409).json({erro:'O pedido não pode ser cancelado sem comprovação de pagamento pendente.'})}
     const [changed]=await connection.execute("UPDATE storefront_payment_attempts SET status='cancelled',status_detail='admin_cancelled' WHERE id=? AND status IN ('pending','expired') AND confirmed_by IS NULL AND confirmed_at IS NULL AND confirmed_amount IS NULL AND payment_recorded_at IS NULL",[attempt.id]);
     if(changed.affectedRows!==1){await connection.rollback();return res.status(409).json({erro:'O pagamento mudou de situação. Atualize a fila.'})}
    }else if(status!=='pendente'&&!confirmed){await connection.rollback();return res.status(409).json({erro:'Confirme manualmente o recebimento do Pix antes de avançar o andamento deste pedido.'})}
   }else if(status==='cancelado'){
    const [[paymentRows]]=await connection.execute("SELECT COUNT(*) AS total FROM pagamentos WHERE pedido_id=?",[current.id]);
    if(Number(paymentRows.total)>0){await connection.rollback();return res.status(409).json({erro:'Pedido com registro financeiro não pode ser cancelado por esta ação.'})}
   }
   const fulfillmentStatus=({pendente:'em_preparo',confirmado:'em_preparo',em_producao:'em_preparo',pronto:'pronto',saiu_entrega:'saiu_para_entrega',concluido:'entregue',cancelado:'cancelado'})[status];
   const [updated]=await connection.execute("UPDATE pedidos SET status=?,fulfillment_status=?,fulfillment_updated_at=UTC_TIMESTAMP(),delivery_status=CASE WHEN tipo_entrega='entrega' AND ?='saiu_entrega' AND delivery_status IN ('not_applicable','out_for_delivery') THEN 'out_for_delivery' WHEN tipo_entrega='entrega' AND ?='concluido' AND delivery_status<>'delivery_issue' THEN 'delivered' ELSE delivery_status END,delivered_at=CASE WHEN tipo_entrega='entrega' AND ?='concluido' THEN COALESCE(delivered_at,UTC_TIMESTAMP()) ELSE delivered_at END WHERE id=? AND status=?",[status,fulfillmentStatus,status,status,status,req.params.id,current.status]);
   if(updated.affectedRows!==1){await connection.rollback();return res.status(409).json({erro:'O pedido mudou de situação. Atualize a fila.'})}
   await connection.commit();
   try{app.locals.publishOrderUpdate?.({type:'order:updated',customerId:current.cliente_id,order:{id:current.id,codigo:current.codigo,fulfillment_status:fulfillmentStatus}})}catch(error){console.error('[AdminOrderLegacy] realtime_dispatch_failed',String(error.message||'unknown').slice(0,160))}
   if(current.cliente_email){const base=String(process.env.BASE_URL||'https://arrudaschocolates.com.br').replace(/\/+$/,'');void Promise.resolve().then(()=>notifyOrderStatus({to:current.cliente_email,customerName:current.cliente_nome,orderCode:current.codigo,total:current.total,status,accountUrl:base+'/minha-conta.html'})).catch(error=>console.error('[AdminOrderLegacy] email_dispatch_failed',String(error.message||'unknown').slice(0,160)))}
   res.json({mensagem:'Status atualizado.',unchanged:false,fulfillment_status:fulfillmentStatus});
  }catch(error){try{await connection.rollback()}catch{}throw error}finally{connection.release()}
 }));
  app.post('/api/admin/pedidos/:id/pagamentos',autenticar,asyncRoute(async(req,res)=>{const b=req.body||{},value=Number(b.valor);if(!Number.isFinite(value)||value<=0||value>10000000)return res.status(400).json({erro:'Valor do pagamento inválido.'});const c=await pool.getConnection();try{await c.beginTransaction();const [[order]]=await c.execute('SELECT id,total FROM pedidos WHERE id=? FOR UPDATE',[req.params.id]);if(!order)throw Object.assign(new Error('Pedido não encontrado.'),{status:404});const [[paid]]=await c.execute('SELECT COALESCE(SUM(valor),0) total FROM pagamentos WHERE pedido_id=? AND status="recebido"',[req.params.id]);if(value>Number(order.total)-Number(paid.total)+0.009)throw Object.assign(new Error('O valor informado excede o saldo do pedido.'),{status:400});const [r]=await c.execute('INSERT INTO pagamentos(pedido_id,valor,metodo,referencia) VALUES(?,?,?,?)',[req.params.id,round(value),String(b.metodo||'pix').slice(0,40),String(b.referencia||'').slice(0,190)||null]);await c.commit();res.status(201).json({id:r.insertId})}catch(e){await c.rollback();throw e}finally{c.release()}}));
 app.put('/api/admin/produtos/:id/custo',autenticar,asyncRoute(async(req,res)=>{const custo=n(req.body.custo_producao),preco=n(req.body.preco_sugerido);if(custo<0||preco<0)return res.status(400).json({erro:'Custos e preço devem ser valores válidos.'});const [r]=await pool.execute('UPDATE produtos SET custo_producao=?,preco_sugerido=? WHERE id=?',[round(custo),round(preco),req.params.id]);if(!r.affectedRows)return res.status(404).json({erro:'Produto não encontrado.'});res.json({mensagem:'Custo do produto atualizado.'})}));
 app.get('/api/admin/dashboard',autenticar,asyncRoute(async(req,res)=>{const [[orders]]=await pool.execute('SELECT COUNT(*) pedidos,SUM(status NOT IN("concluido","cancelado")) pendentes,COALESCE(SUM(CASE WHEN status<>"cancelado" THEN total ELSE 0 END),0) faturamento FROM pedidos');const [[payments]]=await pool.execute('SELECT COALESCE(SUM(valor),0) recebido FROM pagamentos WHERE status="recebido"');const [[receivable]]=await pool.execute('SELECT COALESCE(SUM(p.total-COALESCE(x.recebido,0)),0) a_receber FROM pedidos p LEFT JOIN (SELECT pedido_id,SUM(valor) recebido FROM pagamentos WHERE status="recebido" GROUP BY pedido_id)x ON x.pedido_id=p.id WHERE p.status<>"cancelado"');const [upcoming]=await pool.execute('SELECT id,codigo,cliente_nome,data_entrega,status,total FROM pedidos WHERE data_entrega BETWEEN NOW() AND DATE_ADD(NOW(),INTERVAL 7 DAY) AND status<>"cancelado" ORDER BY data_entrega LIMIT 8');const [low]=await pool.execute('SELECT id,nome,estoque_atual,estoque_minimo,unidade_base FROM insumos WHERE ativo=1 AND estoque_atual<=estoque_minimo ORDER BY nome');const [top]=await pool.execute('SELECT pi.produto_nome nome,SUM(pi.quantidade) quantidade FROM pedido_itens pi JOIN pedidos p ON p.id=pi.pedido_id WHERE p.status<>"cancelado" GROUP BY pi.produto_nome ORDER BY quantidade DESC LIMIT 5');const [[costs]]=await pool.execute('SELECT COALESCE(SUM(pi.quantidade*COALESCE(pr.custo_producao,0)),0) custo_estimado FROM pedido_itens pi JOIN pedidos p ON p.id=pi.pedido_id LEFT JOIN produtos pr ON pr.id=pi.produto_id WHERE p.status<>"cancelado"');const custo=n(costs.custo_estimado),lucro=n(orders.faturamento)-custo;const [faturamento_diario]=await pool.execute('SELECT DATE_FORMAT(criado_em,"%Y-%m-%d") data,COALESCE(SUM(CASE WHEN status<>"cancelado" THEN total ELSE 0 END),0) valor FROM pedidos WHERE criado_em>=DATE_SUB(CURDATE(),INTERVAL 29 DAY) GROUP BY DATE_FORMAT(criado_em,"%Y-%m-%d") ORDER BY data');res.json({faturamento_diario,pedidos:n(orders.pedidos),pendentes:n(orders.pendentes),faturamento:n(orders.faturamento),recebido:n(payments.recebido),a_receber:n(receivable.a_receber),custo_estimado:custo,lucro_estimado:lucro,proximas:upcoming,estoque_baixo:low,mais_vendidos:top})}));
 app.get('/api/empresa/publica',asyncRoute(async(req,res)=>{const [[r]]=await pool.execute('SELECT nome_fantasia,razao_social,cnpj,cidade_uf,telefone,whatsapp,email FROM empresa_config WHERE id=1');res.set('Cache-Control','public, max-age=300');res.json(r||{nome_fantasia:"Arruda's Chocolates"})}));
 app.get('/api/admin/empresa',autenticar,asyncRoute(async(req,res)=>{const [[r]]=await pool.execute('SELECT * FROM empresa_config WHERE id=1');res.json(r||{})}));
 app.put('/api/admin/empresa',autenticar,asyncRoute(async(req,res)=>{const b=req.body;const fields=['nome_fantasia','razao_social','cnpj','cidade_uf','logotipo','telefone','whatsapp','email','endereco','horario_funcionamento','chave_pix','dados_retirada','regioes_entrega','link_ifood','link_99','link_keeta','instagram'];const values=fields.map(k=>b[k]??null);await pool.execute('INSERT INTO empresa_config(id,'+fields.join(',')+') VALUES(1,'+fields.map(()=>'?').join(',')+') ON DUPLICATE KEY UPDATE '+fields.map(k=>k+'=VALUES('+k+')').join(','),values);res.json({mensagem:'Dados da empresa salvos.'})}));
 app.post('/api/admin/importar/:tipo',autenticar,asyncRoute(async(req,res)=>{const tipo=req.params.tipo,rows=req.body.registros;if(!['insumos'].includes(tipo))return res.status(400).json({erro:'Importação disponível para insumos nesta versão; receitas e produtos exigem composição vinculada.'});if(!Array.isArray(rows)||rows.length>1000)return res.status(400).json({erro:'Envie uma lista válida de até 1000 registros.'});const errors=[],created=[];for(let i=0;i<rows.length;i++){const b=rows[i],loss=n(b.fator_perda);if(!b.nome||n(b.quantidade_compra)<=0||!units[b.unidade_compra]||n(b.preco_compra)<0||loss<0||loss>=100){errors.push({linha:i+2,erro:'Nome, quantidade, unidade, preço e fator de perda devem ser válidos.'});continue;}try{const [r]=await pool.execute('INSERT INTO insumos(nome,categoria,quantidade_compra,unidade_compra,preco_compra,unidade_base,custo_unitario,fator_perda,estoque_atual,estoque_minimo) VALUES(?,?,?,?,?,?,?,?,?,?)',[String(b.nome).trim(),b.categoria||null,n(b.quantidade_compra),b.unidade_compra,n(b.preco_compra),baseUnit(b.unidade_compra),n(b.preco_compra)/(n(b.quantidade_compra)*units[b.unidade_compra]),loss,n(b.estoque_atual),n(b.estoque_minimo)]);created.push(r.insertId)}catch(e){errors.push({linha:i+2,erro:e.code==='ER_DUP_ENTRY'?'Registro duplicado.':e.message})}}res.json({importados:created.length,erros:errors})}));
 app.get('/api/admin/fornecedores',autenticar,asyncRoute(async(req,res)=>{const [r]=await pool.execute('SELECT * FROM fornecedores WHERE ativo=1 ORDER BY nome');res.json(r)}));
 app.post('/api/admin/fornecedores',autenticar,asyncRoute(async(req,res)=>{if(!String(req.body.nome||'').trim())return res.status(400).json({erro:'Informe o nome.'});const [r]=await pool.execute('INSERT INTO fornecedores(nome,contato,telefone,observacoes) VALUES(?,?,?,?)',[req.body.nome.trim(),req.body.contato||null,req.body.telefone||null,req.body.observacoes||null]);res.status(201).json({id:r.insertId})}));

 app.post('/api/admin/alteracoes',autenticar,asyncRoute(async(req,res)=>{
  const ops=req.body?.operacoes;
  if(!Array.isArray(ops)||!ops.length||ops.length>200)return res.status(400).json({erro:'Lista de alterações inválida.'});
  const needsRecalculation=ops.some(op=>{const url=String(op.url||'');return url==='/api/admin/quadro-dados'||url==='/api/admin/insumos'||url.startsWith('/api/admin/insumos/')||url==='/api/admin/receitas'||url.startsWith('/api/admin/receitas/')||url==='/api/admin/importar/insumos'||url==='/api/admin/importar/precofacil'||(/^\/api\/admin\/produtos\/\d+\/(?:composicao|precificacao|custo)$/.test(url))||(/^\/api\/admin\/produtos\/composicao\/\d+$/.test(url))});
  const c=await pool.getConnection();const results=[];const validarProdutoBatch=b=>{const nome=String(b.nome||'').trim(),preco=Number(b.preco);return !nome||nome.length>160?'Informe um nome válido (até 160 caracteres).':!Number.isFinite(preco)||preco<0?'Informe um preço válido.':null};const validarCategoriaBatch=b=>{const nome=String(b.nome||'').trim();return !nome||nome.length>100?'Informe um nome válido (até 100 caracteres).':null};const batchSlug=value=>String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  try{
   await c.beginTransaction();
   for(const op of ops){
    const b=op.body||{},url=String(op.url||''),method=String(op.method||'').toUpperCase();let m;
    if((m=url.match(/^\/api\/admin\/produtos(?:\/(\d+))?$/))&&['POST','PUT','DELETE'].includes(method)){
     if(method==='DELETE'){const [r]=await c.execute('DELETE FROM produtos WHERE id=?',[Number(m[1])]);if(!r.affectedRows)throw Object.assign(new Error('Produto não encontrado.'),{status:404});}
     else{const invalid=validarProdutoBatch(b);if(invalid)throw Object.assign(new Error(invalid),{status:400});const cat=b.categoria_id?Number(b.categoria_id):null;
      if(method==='POST'){const slug=batchSlug(b.nome)+'-'+Date.now().toString(36)+crypto.randomBytes(3).toString('hex');await c.execute('INSERT INTO produtos(categoria_id,nome,slug,descricao,preco,imagem,disponivel,destaque,ordem,aceita_encomenda,unitario) VALUES(?,?,?,?,?,?,?,?,?,?,?)',[cat,b.nome.trim(),slug,b.descricao||null,n(b.preco),b.imagem||null,b.disponivel!==false,!!b.destaque,0,!!b.aceita_encomenda,!!b.unitario]);}
      else{const productId=Number(m[1]);const [[current]]=await c.execute('SELECT id,preco FROM produtos WHERE id=? FOR UPDATE',[productId]);if(!current)throw Object.assign(new Error('Produto não encontrado.'),{status:404});const nextPrice=n(b.preco);await c.execute('UPDATE produtos SET categoria_id=?,nome=?,descricao=?,preco=?,imagem=?,disponivel=?,destaque=?,aceita_encomenda=?,unitario=? WHERE id=?',[cat,b.nome.trim(),b.descricao||null,nextPrice,b.imagem||null,b.disponivel!==false,!!b.destaque,!!b.aceita_encomenda,!!b.unitario,productId]);if(Math.round(n(current.preco)*100)!==Math.round(nextPrice*100)){await c.execute('INSERT INTO product_price_history(product_id,old_price,new_price,changed_by,changed_by_name,changed_by_email,source) VALUES(?,?,?,?,?,?,?)',[productId,n(current.preco),nextPrice,req.admin?.id||null,req.admin?.nome||null,req.admin?.email||null,'produto']);}}}
    }else if(url==='/api/admin/produtos/lote'&&method==='PATCH'){
     const ids=Array.isArray(b.ids)?[...new Set(b.ids.map(Number))]:[];
     if(!ids.length||ids.length>200||ids.some(id=>!Number.isSafeInteger(id)||id<=0))throw Object.assign(new Error('Selecione de 1 a 200 produtos válidos.'),{status:400});
     const placeholders=ids.map(()=>'?').join(',');
     const [existing]=await c.execute('SELECT id FROM produtos WHERE id IN ('+placeholders+')',ids);
     if(existing.length!==ids.length)throw Object.assign(new Error('Um ou mais produtos não foram encontrados. Atualize a lista e tente novamente.'),{status:404});
     if(b.action==='delete'){await c.execute('DELETE FROM produtos WHERE id IN ('+placeholders+')',ids);}
     else if(b.action==='category'){
      const categoryId=b.category_id===null||b.category_id===''?null:Number(b.category_id);
      if(categoryId!==null){if(!Number.isSafeInteger(categoryId)||categoryId<=0)throw Object.assign(new Error('Categoria inválida.'),{status:400});const [[category]]=await c.execute('SELECT id FROM categorias WHERE id=? AND ativa=TRUE LIMIT 1',[categoryId]);if(!category)throw Object.assign(new Error('Categoria não encontrada ou inativa.'),{status:404});}
      await c.execute('UPDATE produtos SET categoria_id=? WHERE id IN ('+placeholders+')',[categoryId,...ids]);
     }else if(b.action==='status'){
      if(!['available','hidden'].includes(b.status))throw Object.assign(new Error('Status inválido.'),{status:400});
      await c.execute('UPDATE produtos SET disponivel=? WHERE id IN ('+placeholders+')',[b.status==='available',...ids]);
     }else throw Object.assign(new Error('Ação em lote inválida.'),{status:400});
     results.push({url,method,updated:ids.length,action:b.action});
    }else if((m=url.match(/^\/api\/admin\/categorias(?:\/(\d+))?$/))&&['POST','PUT','DELETE'].includes(method)){
     if(method==='DELETE'){const [r]=await c.execute('DELETE FROM categorias WHERE id=?',[Number(m[1])]);if(!r.affectedRows)throw Object.assign(new Error('Categoria não encontrada.'),{status:404});}
     else{const invalid=validarCategoriaBatch(b);if(invalid)throw Object.assign(new Error(invalid),{status:400});if(method==='POST'){const slug=batchSlug(b.nome)+'-'+Date.now().toString(36);await c.execute('INSERT INTO categorias(nome,slug,descricao,imagem,ativa,ordem) VALUES(?,?,?,?,?,?)',[b.nome.trim(),slug,b.descricao||null,null,b.ativa!==false,n(b.ordem)]);}else{const [r]=await c.execute('UPDATE categorias SET nome=?,descricao=?,ativa=? WHERE id=?',[b.nome.trim(),b.descricao||null,b.ativa!==false,Number(m[1])]);if(!r.affectedRows)throw Object.assign(new Error('Categoria não encontrada.'),{status:404});}}
    }else if(url==='/api/admin/categorias/ordem'&&method==='PUT'){
     if(!Array.isArray(b.ids))throw Object.assign(new Error('Ordem de categorias inválida.'),{status:400});for(let i=0;i<b.ids.length;i++)await c.execute('UPDATE categorias SET ordem=? WHERE id=?',[i,Number(b.ids[i])]);
    }else if(url==='/api/admin/quadro-dados'&&method==='POST'){
     if(!Array.isArray(b.registros)||b.registros.length>100)throw Object.assign(new Error('Lista de parâmetros inválida.'),{status:400});for(const x of b.registros){if(!/^[a-z0-9_]+$/.test(String(x.chave||''))||x.valor!==null&&!Number.isFinite(Number(x.valor)))throw Object.assign(new Error('Parâmetro inválido.'),{status:400});await c.execute('INSERT INTO quadro_dados(chave,valor) VALUES(?,?) ON DUPLICATE KEY UPDATE valor=VALUES(valor)',[x.chave,x.valor===null?null:Number(x.valor)]);}/* Recálculo consolidado ao final do lote. */
    }else if((m=url.match(/^\/api\/admin\/insumos\/(\d+)$/))&&method==='DELETE'){
     const [r]=await c.execute('UPDATE insumos SET ativo=0 WHERE id=?',[Number(m[1])]);if(!r.affectedRows)throw Object.assign(new Error('Insumo não encontrado.'),{status:404});
    }else if(url==='/api/admin/insumos'&&method==='POST'){
     const q=n(b.quantidade_compra),price=n(b.preco_compra),u=b.unidade_compra,loss=n(b.fator_perda);if(!String(b.nome||'').trim()||q<=0||price<0||!units[u]||loss<0||loss>=100)throw Object.assign(new Error('Dados de insumo inválidos.'),{status:400});await c.execute('INSERT INTO insumos(nome,categoria,quantidade_compra,unidade_compra,preco_compra,unidade_base,custo_unitario,fator_perda,densidade,estoque_atual,estoque_minimo) VALUES(?,?,?,?,?,?,?,?,?,?,?)',[b.nome.trim(),b.categoria||null,q,u,price,baseUnit(u),price/(q*units[u]),loss,b.densidade||null,n(b.estoque_atual),n(b.estoque_minimo)]);
    }else if((m=url.match(/^\/api\/admin\/insumos\/(\d+)$/))&&method==='PUT'){
     const q=n(b.quantidade_compra),price=n(b.preco_compra),u=b.unidade_compra,loss=n(b.fator_perda);if(!String(b.nome||'').trim()||q<=0||price<0||!units[u]||loss<0||loss>=100)throw Object.assign(new Error('Dados de insumo inválidos.'),{status:400});const [r]=await c.execute('UPDATE insumos SET nome=?,categoria=?,quantidade_compra=?,unidade_compra=?,preco_compra=?,unidade_base=?,custo_unitario=?,fator_perda=?,densidade=?,fornecedor_id=?,estoque_atual=?,estoque_minimo=?,ativo=? WHERE id=?',[b.nome.trim(),b.categoria||null,q,u,price,baseUnit(u),price/(q*units[u]),loss,b.densidade||null,b.fornecedor_id||null,n(b.estoque_atual),n(b.estoque_minimo),b.ativo!==false,Number(m[1])]);if(!r.affectedRows)throw Object.assign(new Error('Insumo não encontrado.'),{status:404});
    }else if((m=url.match(/^\/api\/admin\/insumos\/(\d+)\/movimentacoes$/))&&method==='POST'){
     const q=n(b.quantidade);if(q<=0||!['entrada','saida','ajuste','perda'].includes(b.tipo))throw Object.assign(new Error('Movimentação inválida.'),{status:400});const [[s]]=await c.execute('SELECT estoque_atual FROM insumos WHERE id=? FOR UPDATE',[Number(m[1])]);if(!s)throw Object.assign(new Error('Insumo não encontrado.'),{status:404});const next=b.tipo==='ajuste'?q:n(s.estoque_atual)+(b.tipo==='entrada'?q:-q);if(next<0)throw Object.assign(new Error('Estoque insuficiente.'),{status:400});await c.execute('UPDATE insumos SET estoque_atual=? WHERE id=?',[next,Number(m[1])]);await c.execute('INSERT INTO movimentacoes_estoque(insumo_id,tipo,quantidade,custo_unitario,motivo) VALUES(?,?,?,?,?)',[Number(m[1]),b.tipo,q,b.custo_unitario||null,b.motivo||null]);
    }else if(url==='/api/admin/receitas'&&method==='POST'){
     if(!String(b.nome||'').trim()||!['massa','recheio'].includes(b.tipo)||n(b.rendimento)<=0)throw Object.assign(new Error('Dados de receita inválidos.'),{status:400});await c.execute('INSERT INTO receitas(nome,tipo,categoria,rendimento,unidade_rendimento,observacoes) VALUES(?,?,?,?,?,?)',[b.nome.trim(),b.tipo,b.categoria||null,n(b.rendimento),b.unidade_rendimento||'g',b.observacoes||null]);
    }else if((m=url.match(/^\/api\/admin\/receitas\/(\d+)$/))&&method==='PUT'){
     await c.execute('UPDATE receitas SET nome=?,tipo=?,categoria=?,rendimento=?,unidade_rendimento=?,observacoes=?,ativo=? WHERE id=?',[b.nome.trim(),b.tipo||'massa',b.categoria||null,n(b.rendimento),b.unidade_rendimento||'g',b.observacoes||null,b.ativo!==false,Number(m[1])]);
    }else if((m=url.match(/^\/api\/admin\/receitas\/(\d+)\/itens$/))&&method==='POST'){
     if(!['insumo','receita','operacional'].includes(b.tipo_item)||n(b.quantidade)<=0||n(b.perda_percentual)<0||n(b.perda_percentual)>=100)throw Object.assign(new Error('Composição inválida.'),{status:400});await c.execute('INSERT INTO receita_itens(receita_id,tipo_item,insumo_id,receita_componente_id,quadro_chave,quantidade,unidade,perda_percentual) VALUES(?,?,?,?,?,?,?,?)',[Number(m[1]),b.tipo_item,b.insumo_id||null,b.receita_componente_id||null,b.quadro_chave||null,n(b.quantidade),b.unidade,n(b.perda_percentual)]);/* Recálculo consolidado ao final do lote. */
    }else if((m=url.match(/^\/api\/admin\/receitas\/itens\/(\d+)$/))&&method==='DELETE'){
     const [[item]]=await c.execute('SELECT receita_id FROM receita_itens WHERE id=?',[Number(m[1])]);if(item){await c.execute('DELETE FROM receita_itens WHERE id=?',[Number(m[1])]);}
    }else if((m=url.match(/^\/api\/admin\/pedidos\/(\d+)\/status$/))&&method==='PATCH'){
     const valid=['pendente','confirmado','em_producao','pronto','saiu_entrega','concluido','cancelado'];if(!valid.includes(b.status))throw Object.assign(new Error('Status inválido.'),{status:400});const orderId=Number(m[1]);const [[order]]=await c.execute('SELECT id,origem,status FROM pedidos WHERE id=? FOR UPDATE',[orderId]);if(!order)throw Object.assign(new Error('Pedido não encontrado.'),{status:404});if(order.origem==='site'){const [[attempt]]=await c.execute('SELECT id,status,confirmed_by,confirmed_at,confirmed_amount,payment_recorded_at FROM storefront_payment_attempts WHERE pedido_id=? ORDER BY id DESC LIMIT 1 FOR UPDATE',[orderId]);const [[paymentRows]]=await c.execute('SELECT COUNT(*) AS total FROM pagamentos WHERE pedido_id=?',[orderId]);const confirmed=Boolean(attempt&&attempt.status==='confirmed'&&attempt.confirmed_by&&String(attempt.confirmed_by).trim()&&attempt.confirmed_at&&attempt.confirmed_amount!==null&&attempt.confirmed_amount!==undefined&&attempt.payment_recorded_at);if(b.status==='cancelado'){if(confirmed||Number(paymentRows.total)>0||!attempt||!['pending','expired'].includes(String(attempt.status))||attempt.confirmed_by||attempt.confirmed_at||attempt.confirmed_amount!==null&&attempt.confirmed_amount!==undefined||attempt.payment_recorded_at)throw Object.assign(new Error('O pedido não pode ser cancelado sem comprovação de pagamento pendente.'),{status:409});const [changed]=await c.execute("UPDATE storefront_payment_attempts SET status='cancelled',status_detail='admin_cancelled' WHERE id=? AND status IN ('pending','expired') AND confirmed_by IS NULL AND confirmed_at IS NULL AND confirmed_amount IS NULL AND payment_recorded_at IS NULL",[attempt.id]);if(changed.affectedRows!==1)throw Object.assign(new Error('O pagamento mudou de situação. Atualize a fila.'),{status:409});}else if(b.status!=='pendente'&&!confirmed)throw Object.assign(new Error('Confirme manualmente o recebimento do Pix antes de avançar o pedido.'),{status:409});}else if(b.status==='cancelado'){const [[paymentRows]]=await c.execute('SELECT COUNT(*) AS total FROM pagamentos WHERE pedido_id=?',[orderId]);if(Number(paymentRows.total)>0)throw Object.assign(new Error('Pedido com registro financeiro não pode ser cancelado.'),{status:409});}await c.execute('UPDATE pedidos SET status=? WHERE id=? AND status=?',[b.status,orderId,order.status]);
    }else if((m=url.match(/^\/api\/admin\/pedidos\/(\d+)\/pagamentos$/))&&method==='POST'){
     if(n(b.valor)<=0)throw Object.assign(new Error('Valor do pagamento inválido.'),{status:400});await c.execute('INSERT INTO pagamentos(pedido_id,valor,metodo,referencia) VALUES(?,?,?,?)',[Number(m[1]),n(b.valor),b.metodo||'pix',b.referencia||null]);
    }else if((m=url.match(/^\/api\/admin\/produtos\/(\d+)\/precificacao$/))&&method==='PUT'){
     if(n(b.fator_margem_lucro)<0||n(b.fator_margem_lucro)>10||n(b.peso_bruto_gramas)<0||n(b.rendimento)<=0)throw Object.assign(new Error('Parâmetros de precificação inválidos.'),{status:400});await c.execute('UPDATE produtos SET fator_margem_lucro=?,peso_bruto_gramas=?,rendimento_precificacao=? WHERE id=?',[n(b.fator_margem_lucro),n(b.peso_bruto_gramas),n(b.rendimento),Number(m[1])]);
    }else if((m=url.match(/^\/api\/admin\/produtos\/(\d+)\/custo$/))&&method==='PUT'){
     if(n(b.custo_producao)<0||n(b.preco_sugerido)<0)throw Object.assign(new Error('Valores de custo inválidos.'),{status:400});await c.execute('UPDATE produtos SET custo_producao=?,preco_sugerido=? WHERE id=?',[n(b.custo_producao),n(b.preco_sugerido),Number(m[1])]);
    }else if(url==='/api/admin/empresa'&&method==='PUT'){
     const fields=['nome_fantasia','razao_social','cnpj','logotipo','telefone','whatsapp','email','endereco','horario_funcionamento','chave_pix','dados_retirada','regioes_entrega','link_ifood','link_99','link_keeta','instagram'];const vals=fields.map(k=>b[k]??null);await c.execute('INSERT INTO empresa_config(id,'+fields.join(',')+') VALUES(1,'+fields.map(()=>'?').join(',')+') ON DUPLICATE KEY UPDATE '+fields.map(k=>k+'=VALUES('+k+')').join(','),vals);
    }else if(url==='/api/admin/fornecedores'&&method==='POST'){
     if(!String(b.nome||'').trim())throw Object.assign(new Error('Informe o nome do fornecedor.'),{status:400});await c.execute('INSERT INTO fornecedores(nome,contato,telefone,observacoes) VALUES(?,?,?,?)',[b.nome.trim(),b.contato||null,b.telefone||null,b.observacoes||null]);
    }else if(url==='/api/admin/pedidos'&&method==='POST'){
     if(!String(b.cliente_nome||'').trim()||!Array.isArray(b.itens)||!b.itens.length)throw Object.assign(new Error('Informe cliente e ao menos um item.'),{status:400});
     let subtotal=0;const items=[];for(const it of b.itens){const [[p]]=await c.execute('SELECT id,nome,preco FROM produtos WHERE id=?',[Number(it.produto_id)]);if(!p)throw Object.assign(new Error('Produto inválido.'),{status:400});const q=n(it.quantidade);if(q<=0)throw Object.assign(new Error('Quantidade inválida.'),{status:400});const total=round(q*n(p.preco));subtotal+=total;items.push({id:p.id,nome:p.nome,q,price:n(p.preco),total});}
     const code='AC-'+Date.now().toString(36).toUpperCase(),fee=n(b.taxa_entrega),total=round(subtotal+fee);const [r]=await c.execute('INSERT INTO pedidos(codigo,cliente_nome,cliente_telefone,cliente_email,tipo_entrega,endereco,plataforma,data_entrega,status,subtotal,taxa_entrega,total,observacoes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',[code,b.cliente_nome.trim(),b.cliente_telefone||null,b.cliente_email||null,b.tipo_entrega||'entrega',b.endereco||null,b.plataforma||null,b.data_entrega||null,b.status||'pendente',subtotal,fee,total,b.observacoes||null]);for(const it of items)await c.execute('INSERT INTO pedido_itens(pedido_id,produto_id,produto_nome,quantidade,preco_unitario,total) VALUES(?,?,?,?,?,?)',[r.insertId,it.id,it.nome,it.q,it.price,it.total]);
    }else if((m=url.match(/^\/api\/admin\/produtos\/(\d+)\/composicao$/))&&method==='POST'){
     if(!['insumo','receita','operacional'].includes(b.tipo_item)||n(b.quantidade)<=0)throw Object.assign(new Error('Composição inválida.'),{status:400});await c.execute('INSERT INTO produto_composicoes(produto_id,tipo_item,insumo_id,receita_id,quadro_chave,quantidade,unidade,perda_percentual) VALUES(?,?,?,?,?,?,?,?)',[Number(m[1]),b.tipo_item,b.insumo_id||null,b.receita_id||null,b.quadro_chave||null,n(b.quantidade),b.unidade,n(b.perda_percentual)]);
    }else if((m=url.match(/^\/api\/admin\/produtos\/composicao\/(\d+)$/))&&method==='DELETE'){
     await c.execute('DELETE FROM produto_composicoes WHERE id=?',[Number(m[1])]);
    }else if(url==='/api/admin/importar/insumos'&&method==='POST'){
     if(!Array.isArray(b.registros)||b.registros.length>1000)throw Object.assign(new Error('Lista de insumos inválida.'),{status:400});for(const x of b.registros){const q=n(x.quantidade_compra),price=n(x.preco_compra),u=x.unidade_compra,loss=n(x.fator_perda);if(!String(x.nome||'').trim()||q<=0||price<0||!units[u]||loss<0||loss>=100)throw Object.assign(new Error('Existe um insumo inválido na importação.'),{status:400});await c.execute('INSERT INTO insumos(nome,categoria,quantidade_compra,unidade_compra,preco_compra,unidade_base,custo_unitario,fator_perda,estoque_atual,estoque_minimo) VALUES(?,?,?,?,?,?,?,?,?,?)',[x.nome.trim(),x.categoria||null,q,u,price,baseUnit(u),price/(q*units[u]),loss,n(x.estoque_atual),n(x.estoque_minimo)]);}
    }else{
     throw Object.assign(new Error('Operação não suportada no salvamento em lote: '+method+' '+url),{status:400});
    }
    results.push({url,method});
   }
   if(needsRecalculation){const [allRecipes]=await c.execute('SELECT id FROM receitas ORDER BY id');for(const recipe of allRecipes)await refreshRecipe(recipe.id,c);
    const [allProducts]=await c.execute('SELECT id FROM produtos');for(const product of allProducts){const pricing=await calculatePricing('produto',product.id,c);await c.execute('UPDATE produtos SET custo_producao=?,preco_sugerido=? WHERE id=?',[pricing.custo_total/Math.max(pricing.rendimento,0.0001),pricing.preco_com_maquineta_imposto,product.id]);}}
   await c.commit();res.json({mensagem:needsRecalculation?'Alterações salvas e custos recalculados.':'Alterações salvas.',total:results.length,resultados:results});
  }catch(error){await c.rollback();throw error}finally{c.release()}
 }));


 app.get('/api/admin/financeiro/conciliacao',autenticar,asyncRoute(async(req,res)=>{
  res.set('Cache-Control','no-store, no-cache, must-revalidate, proxy-revalidate');
  const from=String(req.query.de||'').trim(),to=String(req.query.ate||'').trim();
  const validDate=value=>/^\\d{4}-\\d{2}-\\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value+'T00:00:00Z'));
  if((from&&!validDate(from))||(to&&!validDate(to))||(from&&to&&from>to))return res.status(400).json({erro:'Informe um período válido no formato AAAA-MM-DD.'});
  const filters=["p.origem='site'"],args=[];
  if(from){filters.push('p.criado_em>=?');args.push(from+' 00:00:00');}
  if(to){filters.push('p.criado_em<DATE_ADD(?,INTERVAL 1 DAY)');args.push(to+' 00:00:00');}
  const sql="SELECT p.id,p.codigo,p.criado_em,p.total,p.status AS pedido_status,"+
   "(SELECT a.status FROM storefront_payment_attempts a WHERE a.pedido_id=p.id ORDER BY a.id DESC LIMIT 1) AS tentativa_status,"+
   "(SELECT a.confirmed_by FROM storefront_payment_attempts a WHERE a.pedido_id=p.id ORDER BY a.id DESC LIMIT 1) AS confirmed_by,"+
   "(SELECT a.confirmed_at FROM storefront_payment_attempts a WHERE a.pedido_id=p.id ORDER BY a.id DESC LIMIT 1) AS confirmed_at,"+
   "(SELECT a.confirmed_amount FROM storefront_payment_attempts a WHERE a.pedido_id=p.id ORDER BY a.id DESC LIMIT 1) AS confirmed_amount,"+
   "(SELECT a.payment_recorded_at FROM storefront_payment_attempts a WHERE a.pedido_id=p.id ORDER BY a.id DESC LIMIT 1) AS payment_recorded_at "+
   "FROM pedidos p WHERE "+filters.join(' AND ')+" ORDER BY p.criado_em DESC LIMIT 1000";
  const [rows]=await pool.execute(sql,args);
  const summary={pedidos:rows.length,confirmados:0,pendentes:0,totalConfirmado:0,totalPendente:0,divergencias:0};
  for(const row of rows){
   const total=Number(row.total)||0;
   const confirmed=row.tentativa_status==='confirmed'&&Boolean(String(row.confirmed_by||'').trim())&&Boolean(row.confirmed_at)&&Number(row.confirmed_amount)>0&&Boolean(row.payment_recorded_at);
   if(confirmed){
    summary.confirmados++;summary.totalConfirmado+=Number(row.confirmed_amount)||0;
    if(Math.abs((Number(row.confirmed_amount)||0)-total)>0.009)summary.divergencias++;
   }else{summary.pendentes++;summary.totalPendente+=total;}
  }
  summary.totalConfirmado=round(summary.totalConfirmado);
  summary.totalPendente=round(summary.totalPendente);
  res.json({periodo:{de:from||null,ate:to||null},limite:1000,limitado:rows.length===1000,resumo:summary,pedidos:rows});
 }));
 app.post('/api/admin/importar/precofacil',autenticar,asyncRoute(async(req,res)=>{
  const payload=req.body||{},stock=Array.isArray(payload.insumos)?payload.insumos:[],settings=Array.isArray(payload.quadro)?payload.quadro:[],recipeGroups=Array.isArray(payload.receitas)?payload.receitas:[],productGroups=Array.isArray(payload.produtos)?payload.produtos:[];
  if(stock.length>1000||settings.length>100||recipeGroups.length>300||productGroups.length>300) return res.status(400).json({erro:'A planilha excede os limites de importação.'});
  const clean=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const operational=new Map([
   ['batedeira planetaria','batedeira_planetaria'],['fogao a gas','fogao_gas'],['forno a gas','forno_gas'],['forno gas','forno_gas'],['forno eletrico','forno_eletrico'],['fritadeira a gas','fritadeira_gas'],['fritadeira gas','fritadeira_gas'],['liquidificador','liquidificador'],['microondas','microondas'],['micro ondas','microondas'],['fritadeira eletrica','fritadeira_eletrica'],['panela brigadeiro','panela_brigadeiro'],['panela de brigadeiro','panela_brigadeiro'],['geladeira','geladeira'],['equipamento extra','equipamento_extra'],['pro labore','pro_labore'],['mao de obra confeiteira','salario_confeiteira'],['mao de obra forneira','salario_forneira'],['mao de obra masseira','salario_masseira'],['mao de obra salgadeira','salario_salgadeira']
  ]);
  const c=await pool.getConnection();let createdStock=0,createdRecipes=0,createdProducts=0,createdComponents=0,skipped=0;const warnings=[];
  try{
   await c.beginTransaction();
   const [existingStock]=await c.execute('SELECT id,nome FROM insumos WHERE ativo=1');
   const stockMap=new Map(existingStock.map(x=>[clean(x.nome),Number(x.id)]));
   for(const x of stock){
    const name=String(x.nome||'').trim(),key=clean(name),q=n(x.quantidade_compra),price=n(x.preco_compra),u=x.unidade_compra,loss=n(x.fator_perda);
    if(!name||!key||stockMap.has(key)){skipped++;continue}
    if(q<=0||price<0||!units[u]||!['g','kg','ml','L','un'].includes(u)||loss<0||loss>=100){warnings.push('Insumo ignorado por dados inválidos: '+name);continue}
    const [r]=await c.execute('INSERT INTO insumos(nome,categoria,quantidade_compra,unidade_compra,preco_compra,unidade_base,custo_unitario,fator_perda,densidade,estoque_atual,estoque_minimo) VALUES(?,?,?,?,?,?,?,?,?,?,?)',[name,x.categoria||'c. Matéria-prima',q,u,price,baseUnit(u),price/(q*units[u]),loss,x.densidade||null,n(x.estoque_atual),n(x.estoque_minimo)]);
    stockMap.set(key,Number(r.insertId));createdStock++;
   }
   for(const x of settings){
    if(!/^[a-z0-9_]+$/.test(String(x.chave||''))||!Number.isFinite(Number(x.valor))){warnings.push('Parâmetro ignorado: '+String(x.chave||''));continue}
    await c.execute('INSERT INTO quadro_dados(chave,valor) VALUES(?,?) ON DUPLICATE KEY UPDATE valor=VALUES(valor)',[x.chave,Number(x.valor)]);
   }
   const [existingRecipes]=await c.execute('SELECT id,nome,tipo FROM receitas');
   const recipeMap=new Map(existingRecipes.map(x=>[x.tipo+':'+clean(x.nome),Number(x.id)]));
   const newRecipes=[];
   for(const x of recipeGroups){
    const name=String(x.nome||'').trim(),type=x.tipo==='recheio'?'recheio':'massa',key=type+':'+clean(name);
    if(!name||!clean(name)||recipeMap.has(key)){skipped++;continue}
    const yieldValue=Math.max(n(x.rendimento)||1,0.0001),yieldUnit=['g','ml','un'].includes(x.unidade_rendimento)?x.unidade_rendimento:'un';
    const [r]=await c.execute('INSERT INTO receitas(nome,tipo,categoria,rendimento,unidade_rendimento,observacoes) VALUES(?,?,?,?,?,?)',[name,type,x.categoria||null,yieldValue,yieldUnit,x.observacoes||null]);
    const id=Number(r.insertId);recipeMap.set(key,id);newRecipes.push({id,...x,tipo:type});createdRecipes++;
   }
   const resolveComponent=async item=>{
    const name=String(item.nome||'').trim(),key=clean(name),unit=item.unidade;
    if(!name||!key||!Number.isFinite(Number(item.quantidade))||n(item.quantidade)<=0) return null;
    const loss=Math.max(0,Math.min(99.99,n(item.perda_percentual)));
    const op=operational.get(key);
    if(op)return {tipo_item:'operacional',insumo_id:null,receita_id:null,quadro_chave:op,quantidade:n(item.quantidade),unidade:['h','min','mês'].includes(unit)?unit:'min',perda_percentual:loss};
    const rid=recipeMap.get('massa:'+key)||recipeMap.get('recheio:'+key);
    if(rid)return {tipo_item:'receita',insumo_id:null,receita_id:rid,quadro_chave:null,quantidade:n(item.quantidade),unidade:['g','kg','ml','L','un'].includes(unit)?unit:'g',perda_percentual:loss};
    const iid=stockMap.get(key);
    if(iid)return {tipo_item:'insumo',insumo_id:iid,receita_id:null,quadro_chave:null,quantidade:n(item.quantidade),unidade:['g','kg','ml','L','un'].includes(unit)?unit:'g',perda_percentual:loss};
    warnings.push('Componente não encontrado e não importado: '+name);return null;
   };
   for(const recipe of newRecipes){
    for(const item of (Array.isArray(recipe.componentes)?recipe.componentes:[])){
     const v=await resolveComponent(item);if(!v)continue;
     await c.execute('INSERT INTO receita_itens(receita_id,tipo_item,insumo_id,receita_componente_id,quadro_chave,quantidade,unidade,perda_percentual) VALUES(?,?,?,?,?,?,?,?)',[recipe.id,v.tipo_item,v.insumo_id,v.receita_id,v.quadro_chave,v.quantidade,v.unidade,v.perda_percentual]);createdComponents++;
    }
   }
   const [existingProducts]=await c.execute('SELECT id,nome FROM produtos');
   const productMap=new Map(existingProducts.map(x=>[clean(x.nome),Number(x.id)]));
   const newProducts=[];
   for(const x of productGroups){
    const name=String(x.nome||'').trim(),key=clean(name);
    if(!name||!key||productMap.has(key)){skipped++;continue}
    const slug=key.replace(/\s+/g,'-')+'-'+Date.now().toString(36)+crypto.randomBytes(3).toString('hex');
    const [r]=await c.execute('INSERT INTO produtos(categoria_id,nome,slug,descricao,preco,imagem,disponivel,destaque,ordem,aceita_encomenda,custo_producao,preco_sugerido,fator_margem_lucro,peso_bruto_gramas,rendimento_precificacao) VALUES(NULL,?,?,NULL,0,NULL,0,0,0,0,0,NULL,?,?,?)',[name,slug,n(x.fator_margem_lucro),n(x.peso_bruto_gramas),Math.max(n(x.rendimento)||1,0.0001)]);
    const id=Number(r.insertId);productMap.set(key,id);newProducts.push({id,...x});createdProducts++;
   }
   for(const product of newProducts){
    for(const item of (Array.isArray(product.componentes)?product.componentes:[])){
     const v=await resolveComponent(item);if(!v)continue;
     await c.execute('INSERT INTO produto_composicoes(produto_id,tipo_item,insumo_id,receita_id,quadro_chave,quantidade,unidade,perda_percentual,custo_total) VALUES(?,?,?,?,?,?,?,?,0)',[product.id,v.tipo_item,v.insumo_id,v.receita_id,v.quadro_chave,v.quantidade,v.unidade,v.perda_percentual]);createdComponents++;
    }
   }
   for(const recipe of newRecipes)await refreshRecipe(recipe.id,c);
   for(const product of newProducts){
    const pricing=await calculatePricing('produto',product.id,c);
    await c.execute('UPDATE produtos SET custo_producao=?,preco_sugerido=?,preco=? WHERE id=?',[round(pricing.custo_total/Math.max(pricing.rendimento,0.0001)),pricing.preco_com_maquineta_imposto,pricing.preco_com_maquineta_imposto,product.id]);
   }
   await c.commit();
   res.status(200).json({mensagem:'Integração PreçoFácil concluída.',importados:{insumos:createdStock,receitas:createdRecipes,produtos:createdProducts,componentes:createdComponents,parametros:settings.length},ignorados:skipped,avisos:warnings});
  }catch(error){await c.rollback();throw error}finally{c.release()}
 }));

 require('./delivery-issues')(app,pool,autenticar);

 app.use((err,req,res,next)=>{if(err.status)return res.status(err.status).json({erro:err.message});next(err)});
};