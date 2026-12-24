'use strict';
const crypto=require('crypto');
const adapters={ifood:require('../../src/services/channels/ifood'), '99food':require('../../src/services/channels/99food'),keeta:require('../../src/services/channels/keeta')};
const channels=['ifood','99food','keeta'];
const statuses=['new','confirmed','preparing','ready','dispatched','completed','cancelled'];
const asyncRoute=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
module.exports=function registerChannelOrders(app,pool,autenticar){
 let ready;
 const ensure=()=>ready||(ready=(async()=>{
  await pool.execute(`CREATE TABLE IF NOT EXISTS channel_orders(
   id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, channel ENUM('ifood','99food','keeta','direct','manual') NOT NULL,
   external_order_id VARCHAR(190) NULL, customer_name VARCHAR(190) NOT NULL, items JSON NOT NULL,
   delivery_type VARCHAR(40) NULL, total DECIMAL(12,2) NOT NULL DEFAULT 0, notes TEXT NULL,
   status ENUM('new','confirmed','preparing','ready','dispatched','completed','cancelled') NOT NULL DEFAULT 'new',
   raw_payload JSON NULL, source_params JSON NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
   updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
   PRIMARY KEY(id), UNIQUE KEY uq_channel_external(channel,external_order_id), KEY idx_channel_status(status,created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await pool.execute(`CREATE TABLE IF NOT EXISTS channel_redirect_events(
   id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, channel ENUM('ifood','99food','keeta') NOT NULL,
   source_params JSON NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
   PRIMARY KEY(id), KEY idx_redirect_channel(channel,created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 })());
 const safeUrl=value=>{const s=String(value||'').trim();if(!s)return null;const u=new URL(s);if(!['https:','http:'].includes(u.protocol))throw Object.assign(new Error('URL de loja inválida.'),{status:400});return u.toString()};
 const insert=async(order,sourceParams=null)=>{
  if(!order.externalOrderId||String(order.externalOrderId).length>190)throw Object.assign(new Error('Webhook sem identificador externo válido.'),{status:400});
  const total=Number(order.total);
  if(!Number.isFinite(total)||total<0||total>10000000)throw Object.assign(new Error('Total do pedido inválido.'),{status:400});
  if(!Array.isArray(order.items)||order.items.length>100)throw Object.assign(new Error('Itens do pedido inválidos.'),{status:400});
  for(const item of order.items){
   const quantity=Number(item?.quantity),unitPrice=Number(item?.unitPrice);
   if(!String(item?.name||'').trim()||String(item.name).length>190||!Number.isInteger(quantity)||quantity<1||quantity>1000||!Number.isFinite(unitPrice)||unitPrice<0||unitPrice>10000000)throw Object.assign(new Error('Item ou quantidade inválida no pedido.'),{status:400});
  }
  const [result]=await pool.execute('INSERT IGNORE INTO channel_orders(channel,external_order_id,customer_name,items,delivery_type,total,notes,status,raw_payload,source_params) VALUES(?,?,?,?,?,?,?,?,?,?)',[order.channel,order.externalOrderId,String(order.customerName||'Cliente').slice(0,190),JSON.stringify(order.items),String(order.deliveryType||'delivery').slice(0,40),total,String(order.notes||'').slice(0,2000)||null,'new',JSON.stringify(order.rawPayload||{}),sourceParams?JSON.stringify(sourceParams):null]);
  const [[row]]=await pool.execute('SELECT * FROM channel_orders WHERE channel=? AND external_order_id=?',[order.channel,order.externalOrderId]);
  return {created:result.affectedRows===1,order:row};
 };
 const webhookAuth=(req,channel)=>{
  const expected=process.env[{ifood:'IFOOD_WEBHOOK_SECRET','99food':'FOOD99_WEBHOOK_SECRET',keeta:'KEETA_WEBHOOK_SECRET'}[channel]];
  if(!expected)return false;
  if(process.env.NODE_ENV==='production'){
   const timestamp=String(req.headers['x-webhook-timestamp']||'');
   const signature=String(req.headers['x-webhook-signature']||'').replace(/^sha256=/i,'').toLowerCase();
   const seconds=Number(timestamp);
   if(!/^\d{10}$/.test(timestamp)||!Number.isFinite(seconds)||Math.abs(Math.floor(Date.now()/1000)-seconds)>300||!/^[a-f0-9]{64}$/.test(signature)||!req.rawBody)return false;
   const digest=crypto.createHmac('sha256',expected).update(timestamp+'.').update(req.rawBody).digest('hex');
   const a=Buffer.from(signature,'hex'),b=Buffer.from(digest,'hex');
   return a.length===b.length&&crypto.timingSafeEqual(a,b);
  }
  const supplied=String(req.headers['x-webhook-token']||req.headers['x-webhook-secret']||'').trim();
  const suppliedBuffer=Buffer.from(supplied),expectedBuffer=Buffer.from(expected);
  return suppliedBuffer.length===expectedBuffer.length&&crypto.timingSafeEqual(suppliedBuffer,expectedBuffer);
 };
 channels.forEach(channel=>app.post('/api/webhooks/'+channel,asyncRoute(async(req,res)=>{
  await ensure();if(!webhookAuth(req,channel))return res.status(401).json({erro:'Webhook não autorizado.'});
  const normalized=adapters[channel].normalize(req.body||{});const result=await insert(normalized);
  res.status(result.created?201:200).json({received:true,duplicate:!result.created,id:result.order.id});
 })));
 app.post('/api/webhooks/simulate',autenticar,asyncRoute(async(req,res)=>{
  await ensure();if(process.env.NODE_ENV==='production')return res.status(403).json({erro:'A simulação está disponível somente fora de produção.'});const channel=String(req.body.channel||'ifood').toLowerCase();if(!channels.includes(channel))return res.status(400).json({erro:'Canal de simulação inválido.'});
  const id='TEST-'+channel.toUpperCase()+'-'+crypto.randomUUID();
  const result=await insert({channel,externalOrderId:id,customerName:'Pedido de teste — Arruda',items:[{name:'Brigadeiro de teste',quantity:2,unitPrice:5,notes:'Sem observações'}],deliveryType:'delivery',total:10,notes:'Pedido fictício criado pelo painel.',status:'new',rawPayload:{simulation:true,createdAt:new Date().toISOString()}});
  res.status(201).json({simulated:true,order:result.order});
 }));
 app.post('/api/tracking/redirect',asyncRoute(async(req,res)=>{
  await ensure();const channel=String(req.body.channel||'');if(!channels.includes(channel))return res.status(400).json({erro:'Canal inválido.'});
  const incoming=req.body.sourceParams&&typeof req.body.sourceParams==='object'?req.body.sourceParams:{};const params=Object.fromEntries(Object.entries(incoming).slice(0,20).filter(([key,value])=>/^[a-zA-Z0-9_]{1,50}$/.test(key)&&['string','number','boolean'].includes(typeof value)).map(([key,value])=>[key,String(value).slice(0,200)]));
  const [[settings]]=await pool.execute('SELECT link_ifood,link_99,link_keeta FROM empresa_config WHERE id=1');
  const url=settings?.[{ifood:'link_ifood','99food':'link_99',keeta:'link_keeta'}[channel]]||'';
  if(!url)return res.status(404).json({erro:'Link desta loja ainda não foi configurado.'});
  if(req.body.analyticsConsent===true)await pool.execute('INSERT INTO channel_redirect_events(channel,source_params) VALUES(?,?)',[channel,JSON.stringify(params)]);
  res.json({url});
 }));

 app.get('/api/admin/storefront-payments/pending-pix',autenticar,asyncRoute(async(req,res)=>{
  const [rows]=await pool.execute("SELECT a.id,a.external_reference,a.amount,a.status,a.criado_em,p.cliente_nome,p.codigo FROM storefront_payment_attempts a INNER JOIN pedidos p ON p.id=a.pedido_id WHERE a.metodo='pix' AND a.payment_recorded_at IS NULL AND a.status IN ('pending','created') ORDER BY a.criado_em ASC LIMIT 100");
  res.json(rows.map(row=>({...row,id:Number(row.id),amount:Number(row.amount)})));
 }));
 app.post('/api/admin/storefront-payments/:id/confirm',autenticar,asyncRoute(async(req,res)=>{
  const id=Number(req.params.id);
  if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({erro:'Pagamento inválido.'});
  const connection=await pool.getConnection();
  try{
   await connection.beginTransaction();
   const [[attempt]]=await connection.execute("SELECT a.id,a.pedido_id,a.external_reference,a.metodo,a.amount,a.status,a.payment_recorded_at,m.category,m.provider FROM storefront_payment_attempts a LEFT JOIN payment_methods m ON m.id=a.payment_method_id WHERE a.id=? FOR UPDATE",[id]);
   if(!attempt||attempt.metodo!=='pix'||attempt.category!=='pix'||attempt.provider!=='manual'){await connection.rollback();return res.status(404).json({erro:'Pagamento Pix Nubank não encontrado.'});}
   if(attempt.payment_recorded_at){await connection.commit();return res.json({confirmed:true,alreadyConfirmed:true});}
   if(!['pending','created'].includes(String(attempt.status))){await connection.rollback();return res.status(409).json({erro:'Este pagamento não está aguardando confirmação.'});}
   await connection.execute("INSERT INTO pagamentos(pedido_id,valor,metodo,status,referencia) VALUES(?,?,?,?,?)",[attempt.pedido_id,attempt.amount,'pix','recebido','NUBANK-PIX-'+attempt.external_reference]);
   await connection.execute("UPDATE storefront_payment_attempts SET payment_recorded_at=NOW(),status='processed',status_detail='confirmed_manually_by_admin' WHERE id=? AND payment_recorded_at IS NULL",[id]);
   await connection.execute("UPDATE pedidos SET status='confirmado' WHERE id=? AND status='pendente'",[attempt.pedido_id]);
   await connection.commit();
   res.json({confirmed:true,orderReference:attempt.external_reference});
  }catch(error){try{await connection.rollback()}catch{}throw error;}
  finally{connection.release();}
 }));
\n app.get('/api/channels/public',asyncRoute(async(req,res)=>{await ensure();const [[s]]=await pool.execute('SELECT link_ifood,link_99,link_keeta FROM empresa_config WHERE id=1');res.json({ifood:s?.link_ifood||'', '99food':s?.link_99||'',keeta:s?.link_keeta||''})}));
 app.post('/api/admin/channel-orders/manual',autenticar,asyncRoute(async(req,res)=>{await ensure();const sourceId=Number(req.body?.sourceOrderId);if(!Number.isSafeInteger(sourceId)||sourceId<1)return res.status(400).json({erro:'Pedido de origem inválido.'});const [[source]]=await pool.execute('SELECT id,codigo,cliente_nome,tipo_entrega,total,observacoes FROM pedidos WHERE id=?',[sourceId]);if(!source)return res.status(404).json({erro:'Pedido de origem não encontrado.'});const [rows]=await pool.execute('SELECT produto_id,produto_nome,quantidade,preco_unitario,total FROM pedido_itens WHERE pedido_id=? ORDER BY id',[sourceId]);if(!rows.length)return res.status(400).json({erro:'O pedido de origem não possui itens.'});const items=rows.map(it=>({productId:Number(it.produto_id),name:it.produto_nome,quantity:Number(it.quantidade),unitPrice:Number(it.preco_unitario),total:Number(it.total)}));const order={channel:'manual',externalOrderId:'MANUAL-'+source.id,customerName:source.cliente_nome,items,deliveryType:source.tipo_entrega||'delivery',total:Number(source.total),notes:String(source.observacoes||'Pedido interno/manual.').slice(0,2000),rawPayload:{legacyOrderId:source.id}};const result=await insert(order);res.status(result.created?201:200).json({created:result.created,id:result.order.id,total:order.total});}));
 app.get('/api/admin/channel-orders',autenticar,asyncRoute(async(req,res)=>{
  await ensure();
  const bucket=String(req.query.bucket||'all').toLowerCase();
  if(!['all','active','history'].includes(bucket))return res.status(400).json({erro:'Filtro de fila inválido.'});
  const limit=Math.min(500,Math.max(1,Number.parseInt(req.query.limit,10)||100));
  const offset=Math.max(0,Number.parseInt(req.query.offset,10)||0);
  const where=["channel<>'direct'"],args=[];
  if(bucket==='active')where.push("status NOT IN ('completed','cancelled')");
  if(bucket==='history')where.push("status IN ('completed','cancelled')");
  const clause=where.join(' AND ');
  const [[count]]=await pool.execute('SELECT COUNT(*) total FROM channel_orders WHERE '+clause,args);
  const [rows]=await pool.execute('SELECT * FROM channel_orders WHERE '+clause+' ORDER BY created_at DESC LIMIT '+limit+' OFFSET '+offset,args);
  res.set('X-Total-Count',String(count.total));
  res.set('X-Limit',String(limit));res.set('X-Offset',String(offset));
  res.json(rows.map(r=>({...r,items:typeof r.items==='string'?JSON.parse(r.items):r.items,raw_payload:undefined,source_params:undefined})));
 }));
 app.get('/api/admin/channel-settings',autenticar,asyncRoute(async(req,res)=>{await ensure();const [[s]]=await pool.execute('SELECT link_ifood,link_99,link_keeta FROM empresa_config WHERE id=1');res.json({ifood:s?.link_ifood||'','99food':s?.link_99||'',keeta:s?.link_keeta||'',development:process.env.NODE_ENV!=='production'})}));
 app.put('/api/admin/channel-settings',autenticar,asyncRoute(async(req,res)=>{await ensure();const b=req.body||{};const ifood=safeUrl(b.ifood),food99=safeUrl(b['99food']),keeta=safeUrl(b.keeta);await pool.execute('INSERT INTO empresa_config(id,link_ifood,link_99,link_keeta) VALUES(1,?,?,?) ON DUPLICATE KEY UPDATE link_ifood=VALUES(link_ifood),link_99=VALUES(link_99),link_keeta=VALUES(link_keeta)',[ifood,food99,keeta]);res.json({mensagem:'Links dos marketplaces atualizados.'})}));
 app.patch('/api/admin/channel-orders/:id/status',autenticar,asyncRoute(async(req,res)=>{
  await ensure();const status=String(req.body.status||'');if(!statuses.includes(status))return res.status(400).json({erro:'Status inválido.'});
  const connection=await pool.getConnection();let order,changed=false;
  try{
   await connection.beginTransaction();
   const [[current]]=await connection.execute('SELECT * FROM channel_orders WHERE id=? FOR UPDATE',[req.params.id]);
   if(!current){await connection.rollback();return res.status(404).json({erro:'Pedido não encontrado.'})}
   const terminal=['completed','cancelled'];
   if(current.status===status){order=current}
   else if(terminal.includes(current.status)){await connection.rollback();return res.status(409).json({erro:'Pedido encerrado; o status não pode ser reaberto.'})}
   else{
    await connection.execute('UPDATE channel_orders SET status=? WHERE id=?',[status,req.params.id]);
    order={...current,status};changed=true;
   }
   await connection.commit();
  }catch(error){await connection.rollback();throw error}finally{connection.release()}
  let sync={skipped:true};
  if(changed&&adapters[order.channel]&&order.external_order_id&&!String(order.external_order_id).startsWith('TEST-')){try{sync=await adapters[order.channel].syncStatus(order,status)}catch(error){sync={configured:true,error:error.message};}}
  res.json({mensagem:changed?'Status atualizado.':'Pedido já estava neste status.',unchanged:!changed,sync});
 }));
};
