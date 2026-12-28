'use strict';
const {getSeason,fail}=require('./promotions-engine');

module.exports=function registerPromotions(app,pool,authenticate){
 const route=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
 const admin=authenticate;
 const optionalLimit=value=>{if(value===null||value===undefined||value==='')return null;const parsed=Number(value);if(!Number.isSafeInteger(parsed)||parsed<1)throw fail('Limites de uso devem ser inteiros positivos.');return parsed;};
 const validateDateRange=(start,end)=>{if(!start||!end)return;const parse=value=>new Date(String(value).replace(' ','T')+'Z').getTime();const a=parse(start),b=parse(end);if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a)throw fail('A data final deve ser posterior à data inicial.');};
 const seasonReady=pool.execute("SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('promo_coupons','promo_coupon_redemptions','promo_offers','promo_offer_items','seasonal_settings','seasonal_windows')").then(async ([rows])=>{
  const names=new Set(rows.map(row=>String(row.TABLE_NAME)));
  const required=['promo_coupons','promo_coupon_redemptions','promo_offers','promo_offer_items','seasonal_settings','seasonal_windows'];
  const missing=required.filter(name=>!names.has(name));
  const [columns]=await pool.execute("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='pedidos' AND COLUMN_NAME IN ('discount_amount','coupon_code','discount_snapshot','offer_snapshot')");
  const existingColumns=new Set(columns.map(row=>String(row.COLUMN_NAME)));
  const missingColumns=['discount_amount','coupon_code','discount_snapshot','offer_snapshot'].filter(name=>!existingColumns.has(name));
  if(missing.length||missingColumns.length)throw new Error('[Promotions] Schema ausente: '+missing.concat(missingColumns.map(name=>'pedidos.'+name)).join(', ')+'. Aplique manualmente database/proposals/2026-12-26-promotions.sql. Nenhuma alteração automática foi executada.');
  return true;
 }).catch(error=>({error}));
 const requireSchema=async()=>{const state=await seasonReady;if(state?.error)throw state.error;};
 app.locals.promotionsSchemaReady=requireSchema;

 app.get('/api/storefront/season',route(async(req,res)=>{
  res.set({ 'Cache-Control':'no-store, no-cache, must-revalidate, proxy-revalidate', Pragma:'no-cache', Expires:'0', 'Surrogate-Control':'no-store' });
  await requireSchema();
  const season=await getSeason(pool,new Date(),req.query.season);
  res.json(season);
 }));

 app.get('/api/admin/promotions/coupons',admin,route(async(req,res)=>{
  await requireSchema();
  const [rows]=await pool.execute("SELECT id,code,type,value,min_order_value,starts_at,expires_at,total_limit,per_customer_limit,active,created_at FROM promo_coupons WHERE active=1 ORDER BY id DESC LIMIT 200");
  res.json(rows);
 }));
 app.post('/api/admin/promotions/coupons',admin,route(async(req,res)=>{
  await requireSchema();const b=req.body||{},code=String(b.code||'').trim().toUpperCase(),type=String(b.type||'');
  const value=Number(b.value),minimum=Number(b.min_order_value||0);validateDateRange(b.starts_at,b.expires_at);
  if(!/^[A-Z0-9_-]{3,40}$/.test(code)||!['percent','fixed'].includes(type)||!Number.isFinite(value)||value<=0||(type==='percent'&&value>100)||!Number.isFinite(minimum)||minimum<0)throw fail('Informe código, tipo, valor e mínimo válidos.');
  const [result]=await pool.execute("INSERT INTO promo_coupons(code,type,value,min_order_value,starts_at,expires_at,total_limit,per_customer_limit,active) VALUES(?,?,?,?,?,?,?,?,?)",[code,type,value,minimum||0,b.starts_at||null,b.expires_at||null,optionalLimit(b.total_limit),optionalLimit(b.per_customer_limit),b.active===false?0:1]);
  res.status(201).json({id:result.insertId});
 }));
 app.put('/api/admin/promotions/coupons/:id',admin,route(async(req,res)=>{
  await requireSchema();const b=req.body||{},id=Number(req.params.id),code=String(b.code||'').trim().toUpperCase(),type=String(b.type||''),value=Number(b.value),minimum=Number(b.min_order_value||0);validateDateRange(b.starts_at,b.expires_at);
  if(!Number.isSafeInteger(id)||id<1||!/^[A-Z0-9_-]{3,40}$/.test(code)||!['percent','fixed'].includes(type)||!Number.isFinite(value)||value<=0||(type==='percent'&&value>100)||!Number.isFinite(minimum)||minimum<0)throw fail('Dados do cupom inválidos.');
  const [result]=await pool.execute("UPDATE promo_coupons SET code=?,type=?,value=?,min_order_value=?,starts_at=?,expires_at=?,total_limit=?,per_customer_limit=?,active=? WHERE id=?",[code,type,value,minimum,b.starts_at||null,b.expires_at||null,optionalLimit(b.total_limit),optionalLimit(b.per_customer_limit),b.active===false?0:1,id]);
  if(!result.affectedRows)throw fail('Cupom não encontrado.',404);res.json({updated:true});
 }));
 app.delete('/api/admin/promotions/coupons/:id',admin,route(async(req,res)=>{
  await requireSchema();const id=Number(req.params.id);
  const [result]=await pool.execute("UPDATE promo_coupons SET active=0 WHERE id=?",[id]);
  if(!result.affectedRows)throw fail('Cupom não encontrado.',404);res.json({deactivated:true});
 }));

 app.get('/api/admin/promotions/offers',admin,route(async(req,res)=>{
  await requireSchema();
  const [rows]=await pool.execute("SELECT o.id,o.name,o.target_type,o.product_id,o.category_id,o.discount_type,o.value,o.min_quantity,o.promo_price,o.starts_at,o.ends_at,o.active,oi.product_id AS item_product_id,oi.quantity AS item_quantity FROM promo_offers o LEFT JOIN promo_offer_items oi ON oi.offer_id=o.id ORDER BY o.id DESC,oi.product_id LIMIT 2000");
  const offers=new Map();
  for(const row of rows){let offer=offers.get(Number(row.id));if(!offer){offer={id:Number(row.id),name:row.name,target_type:row.target_type,product_id:row.product_id,category_id:row.category_id,discount_type:row.discount_type,value:row.value,min_quantity:row.min_quantity,promo_price:row.promo_price,starts_at:row.starts_at,ends_at:row.ends_at,active:row.active,items:[]};offers.set(offer.id,offer);}if(row.item_product_id!==null)offer.items.push({product_id:Number(row.item_product_id),quantity:Number(row.item_quantity)});}
  res.json([...offers.values()].slice(0,200));
 }));
 app.post('/api/admin/promotions/offers',admin,route(async(req,res)=>{
  await requireSchema();const b=req.body||{},name=String(b.name||'').trim(),target=String(b.target_type||''),kind=String(b.discount_type||''),value=Number(b.value||0);validateDateRange(b.starts_at,b.ends_at);
  if(!name||name.length>120||!['all','product','category','combo'].includes(target))throw fail('Dados da oferta inválidos.');
  if(target==='combo'){
   const items=Array.isArray(b.items)?b.items:[];if(items.length<2||items.length>10||items.some(x=>!Number.isSafeInteger(Number(x.product_id))||Number(x.product_id)<1||!Number.isInteger(Number(x.quantity))||Number(x.quantity)<1)||!Number.isFinite(Number(b.promo_price))||Number(b.promo_price)<=0)throw fail('Combo exige de 2 a 10 produtos, quantidades e preço promocional.');
  }else if(!['percent','fixed','price'].includes(kind)||!Number.isFinite(value)||value<=0||(kind==='percent'&&value>100)||(target==='product'&&(!Number.isSafeInteger(Number(b.product_id))||Number(b.product_id)<1))||(target==='category'&&(!Number.isSafeInteger(Number(b.category_id))||Number(b.category_id)<1)))throw fail('Regra de desconto da oferta inválida.');
  const c=await pool.getConnection();try{await c.beginTransaction();const [result]=await c.execute("INSERT INTO promo_offers(name,target_type,product_id,category_id,discount_type,value,min_quantity,promo_price,starts_at,ends_at,active) VALUES(?,?,?,?,?,?,?,?,?,?,?)",[name,target,b.product_id||null,b.category_id||null,kind||'price',value||0,Math.max(1,Number(b.min_quantity)||1),b.promo_price||null,b.starts_at||null,b.ends_at||null,b.active===false?0:1]);const id=result.insertId;
   if(target==='combo')for(const item of b.items)await c.execute("INSERT INTO promo_offer_items(offer_id,product_id,quantity) VALUES(?,?,?)",[id,Number(item.product_id),Number(item.quantity)]);
   await c.commit();res.status(201).json({id});
  }catch(error){await c.rollback();throw error}finally{c.release();}
 }));
 app.put('/api/admin/promotions/offers/:id',admin,route(async(req,res)=>{
  await requireSchema();const b=req.body||{},id=Number(req.params.id),name=String(b.name||'').trim(),target=String(b.target_type||''),kind=String(b.discount_type||''),value=Number(b.value||0);validateDateRange(b.starts_at,b.ends_at);
  if(!Number.isSafeInteger(id)||id<1||!name||name.length>120||!['all','product','category','combo'].includes(target))throw fail('Dados da oferta inválidos.');
  if(target==='combo'){const items=Array.isArray(b.items)?b.items:[];if(items.length<2||items.length>10||items.some(x=>!Number.isSafeInteger(Number(x.product_id))||Number(x.product_id)<1||!Number.isInteger(Number(x.quantity))||Number(x.quantity)<1)||!Number.isFinite(Number(b.promo_price))||Number(b.promo_price)<=0)throw fail('Combo inválido.');}
  else if(!['percent','fixed','price'].includes(kind)||!Number.isFinite(value)||value<=0||(kind==='percent'&&value>100)||(target==='product'&&!Number(b.product_id))||(target==='category'&&!Number(b.category_id)))throw fail('Regra de oferta inválida.');
  const c=await pool.getConnection();try{await c.beginTransaction();const [result]=await c.execute("UPDATE promo_offers SET name=?,target_type=?,product_id=?,category_id=?,discount_type=?,value=?,min_quantity=?,promo_price=?,starts_at=?,ends_at=?,active=? WHERE id=?",[name,target,b.product_id||null,b.category_id||null,kind||'price',value||0,Math.max(1,Number(b.min_quantity)||1),b.promo_price||null,b.starts_at||null,b.ends_at||null,b.active===false?0:1,id]);if(!result.affectedRows)throw fail('Oferta não encontrada.',404);
   await c.execute("DELETE FROM promo_offer_items WHERE offer_id=?",[id]);if(target==='combo')for(const item of b.items)await c.execute("INSERT INTO promo_offer_items(offer_id,product_id,quantity) VALUES(?,?,?)",[id,Number(item.product_id),Number(item.quantity)]);
   await c.commit();res.json({updated:true});
  }catch(error){await c.rollback();throw error}finally{c.release();}
 }));
 app.delete('/api/admin/promotions/offers/:id',admin,route(async(req,res)=>{
  await requireSchema();const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)throw fail('Oferta inválida.');
  const connection=await pool.getConnection();try{await connection.beginTransaction();const [existing]=await connection.execute("SELECT id FROM promo_offers WHERE id=? FOR UPDATE",[id]);if(!existing.length)throw fail('Oferta não encontrada.',404);await connection.execute("DELETE FROM promo_offer_items WHERE offer_id=?",[id]);await connection.execute("DELETE FROM promo_offers WHERE id=?",[id]);await connection.commit();res.json({deleted:true});}catch(error){await connection.rollback();throw error;}finally{connection.release();}
 }));

 app.get('/api/admin/promotions/season',admin,route(async(req,res)=>{
  res.set({ 'Cache-Control':'no-store, no-cache, must-revalidate, proxy-revalidate', Pragma:'no-cache', Expires:'0', 'Surrogate-Control':'no-store' });
  await requireSchema();const [[settings]]=await pool.execute("SELECT mode,forced_season FROM seasonal_settings WHERE id=1");
  const current=await getSeason(pool,new Date(),req.query.season);
  const [windows]=await pool.execute("SELECT id,season,label,start_date,end_date,year_override,active FROM seasonal_windows ORDER BY season,year_override,start_date LIMIT 100");
  const listed=windows.map(row=>({...row,is_current:current.reason==='window'&&Number(current.windowId)===Number(row.id)}));
  res.json({settings:settings||{mode:'auto',forced_season:'padrao'},windows:listed,current});
 }));
 app.put('/api/admin/promotions/season',admin,route(async(req,res)=>{
  await requireSchema();const b=req.body||{},mode=String(b.mode||'auto'),season=String(b.forced_season||'padrao');
  if(!['auto','force','off'].includes(mode)||!['padrao','pascoa','dia_das_maes','dia_dos_namorados','dia_dos_pais','dia_das_criancas','natal'].includes(season))throw fail('Configuração sazonal inválida.');
  await pool.execute("UPDATE seasonal_settings SET mode=?,forced_season=? WHERE id=1",[mode,season]);
  const [[persisted]]=await pool.execute("SELECT mode,forced_season FROM seasonal_settings WHERE id=1");
  if(!persisted||persisted.mode!==mode||persisted.forced_season!==season)throw fail('O banco não confirmou a gravação do tema sazonal. Tente novamente.',503);
  const current=await getSeason(pool,new Date());
  res.set({ 'Cache-Control':'no-store, no-cache, must-revalidate, proxy-revalidate', Pragma:'no-cache', Expires:'0', 'Surrogate-Control':'no-store' });
  res.json({saved:true,settings:persisted,current});
 }));
 app.post('/api/admin/promotions/season/windows',admin,route(async(req,res)=>{
  await requireSchema();const b=req.body||{},season=String(b.season||''),label=String(b.label||'').slice(0,120),start=String(b.start_date||''),end=String(b.end_date||''),year=b.year_override===''||b.year_override==null?null:Number(b.year_override);
  if(!['pascoa','dia_das_maes','dia_dos_namorados','dia_dos_pais','dia_das_criancas','natal'].includes(season)||!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end)||end<start||(year!==null&&(!Number.isInteger(year)||year<2024||year>2100)))throw fail('Período sazonal inválido.');
  const [result]=await pool.execute("INSERT INTO seasonal_windows(season,label,start_date,end_date,year_override,active) VALUES(?,?,?,?,?,1)",[season,label||season,start,end,year]);res.status(201).json({id:result.insertId});
 }));
 app.delete('/api/admin/promotions/season/windows/:id',admin,route(async(req,res)=>{
  res.set({ 'Cache-Control':'no-store, no-cache, must-revalidate, proxy-revalidate', Pragma:'no-cache', Expires:'0', 'Surrogate-Control':'no-store' });
  await requireSchema();const [result]=await pool.execute("UPDATE seasonal_windows SET active=0 WHERE id=?",[Number(req.params.id)]);if(!result.affectedRows)throw fail('Período não encontrado.',404);res.json({deactivated:true});
 }));
};
