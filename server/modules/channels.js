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
  await pool.execute(`CREATE TABLE IF NOT EXISTS channel_settings(
   id TINYINT UNSIGNED NOT NULL PRIMARY KEY DEFAULT 1, ifood_url VARCHAR(1000) NULL,
   food99_url VARCHAR(1000) NULL, keeta_url VARCHAR(1000) NULL,
   updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await pool.execute('INSERT IGNORE INTO channel_settings(id) VALUES(1)');
  await pool.execute(`CREATE TABLE IF NOT EXISTS channel_redirect_events(
   id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, channel ENUM('ifood','99food','keeta') NOT NULL,
   source_params JSON NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
   PRIMARY KEY(id), KEY idx_redirect_channel(channel,created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 })());
 const safeUrl=value=>{const s=String(value||'').trim();if(!s)return null;const u=new URL(s);if(!['https:','http:'].includes(u.protocol))throw Object.assign(new Error('URL de loja inválida.'),{status:400});return u.toString()};
 const insert=async(order,sourceParams=null)=>{
  if(!order.externalOrderId)throw Object.assign(new Error('Webhook sem identificador externo do pedido.'),{status:400});
  const [result]=await pool.execute('INSERT IGNORE INTO channel_orders(channel,external_order_id,customer_name,items,delivery_type,total,notes,status,raw_payload,source_params) VALUES(?,?,?,?,?,?,?,?,?,?)',[order.channel,order.externalOrderId,String(order.customerName||'Cliente').slice(0,190),JSON.stringify(Array.isArray(order.items)?order.items:[]),order.deliveryType||'delivery',Number(order.total)||0,order.notes||null,'new',JSON.stringify(order.rawPayload||{}),sourceParams?JSON.stringify(sourceParams):null]);
  const [[row]]=await pool.execute('SELECT * FROM channel_orders WHERE channel=? AND external_order_id=?',[order.channel,order.externalOrderId]);
  return {created:result.affectedRows===1,order:row};
 };
 const webhookAuth=(req,channel)=>{
  const expected=process.env[{ifood:'IFOOD_WEBHOOK_SECRET','99food':'FOOD99_WEBHOOK_SECRET',keeta:'KEETA_WEBHOOK_SECRET'}[channel]];
  if(!expected)return process.env.NODE_ENV!=='production';
  const supplied=String(req.headers['x-webhook-token']||req.headers['x-webhook-secret']||'').trim();
  const suppliedBuffer=Buffer.from(supplied),expectedBuffer=Buffer.from(expected);return suppliedBuffer.length===expectedBuffer.length&&crypto.timingSafeEqual(suppliedBuffer,expectedBuffer);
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
  const [[settings]]=await pool.execute('SELECT ifood_url,food99_url,keeta_url FROM channel_settings WHERE id=1');
  const url=settings?.[{ifood:'ifood_url','99food':'food99_url',keeta:'keeta_url'}[channel]]||'';
  if(!url)return res.status(404).json({erro:'Link desta loja ainda não foi configurado.'});
  await pool.execute('INSERT INTO channel_redirect_events(channel,source_params) VALUES(?,?)',[channel,JSON.stringify(params)]);
  res.json({url});
 }));
 app.get('/api/channels/public',asyncRoute(async(req,res)=>{await ensure();const [[s]]=await pool.execute('SELECT ifood_url,food99_url,keeta_url FROM channel_settings WHERE id=1');res.json({ifood:s?.ifood_url||'', '99food':s?.food99_url||'',keeta:s?.keeta_url||''})}));
 app.post('/api/admin/channel-orders/manual',autenticar,asyncRoute(async(req,res)=>{await ensure();const b=req.body||{};if(!b.sourceOrderId||!String(b.customerName||'').trim()||!Array.isArray(b.items)||!b.items.length)return res.status(400).json({erro:'Pedido manual incompleto.'});const order={channel:'manual',externalOrderId:'MANUAL-'+String(b.sourceOrderId),customerName:String(b.customerName),items:b.items,deliveryType:b.deliveryType||'delivery',total:Number(b.total)||0,notes:b.notes||'Pedido interno/manual.',rawPayload:{legacyOrderId:b.sourceOrderId}};const result=await insert(order);res.status(result.created?201:200).json({created:result.created,id:result.order.id});}));
 app.get('/api/admin/channel-orders',autenticar,asyncRoute(async(req,res)=>{await ensure();const [rows]=await pool.execute("SELECT * FROM channel_orders WHERE channel<>'direct' ORDER BY created_at DESC LIMIT 500");res.json(rows.map(r=>({...r,items:typeof r.items==='string'?JSON.parse(r.items):r.items,raw_payload:undefined,source_params:undefined})));}));
 app.get('/api/admin/channel-settings',autenticar,asyncRoute(async(req,res)=>{await ensure();const [[s]]=await pool.execute('SELECT ifood_url,food99_url,keeta_url FROM channel_settings WHERE id=1');res.json({ifood:s?.ifood_url||'','99food':s?.food99_url||'',keeta:s?.keeta_url||'',development:process.env.NODE_ENV!=='production'})}));
 app.put('/api/admin/channel-settings',autenticar,asyncRoute(async(req,res)=>{await ensure();const b=req.body||{};const ifood=safeUrl(b.ifood),food99=safeUrl(b['99food']),keeta=safeUrl(b.keeta);await pool.execute('UPDATE channel_settings SET ifood_url=?,food99_url=?,keeta_url=? WHERE id=1',[ifood,food99,keeta]);res.json({mensagem:'Links dos marketplaces atualizados.'})}));
 app.patch('/api/admin/channel-orders/:id/status',autenticar,asyncRoute(async(req,res)=>{
  await ensure();const status=String(req.body.status||'');if(!statuses.includes(status))return res.status(400).json({erro:'Status inválido.'});
  const [[order]]=await pool.execute('SELECT * FROM channel_orders WHERE id=?',[req.params.id]);if(!order)return res.status(404).json({erro:'Pedido não encontrado.'});
  await pool.execute('UPDATE channel_orders SET status=? WHERE id=?',[status,req.params.id]);
  let sync={skipped:true};if(adapters[order.channel]&&order.external_order_id&&!String(order.external_order_id).startsWith('TEST-')){try{sync=await adapters[order.channel].syncStatus(order,status)}catch(error){sync={configured:true,error:error.message};}}
  res.json({mensagem:'Status atualizado.',sync});
 }));
};
