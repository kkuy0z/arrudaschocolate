'use strict';

const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

function easterSunday(year) {
  const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),month=Math.floor((h+l-7*m+114)/31),day=((h+l-7*m+114)%31)+1;
  return new Date(Date.UTC(year,month-1,day));
}
function isoDate(date) { return date.toISOString().slice(0,10); }
function addDays(date, days) { const copy=new Date(date);copy.setUTCDate(copy.getUTCDate()+days);return copy; }
function annualWindow(season, year) {
  const fixed={
    dia_das_maes:{start:[5,1],end:[5,15]},
    dia_dos_namorados:{start:[6,1],end:[6,15]},
    dia_dos_pais:{start:[8,1],end:[8,15]},
    dia_das_criancas:{start:[10,1],end:[10,15]},
    natal:{start:[12,1],end:[12,26]}
  }[season];
  if(fixed)return {start:isoDate(new Date(Date.UTC(year,fixed.start[0]-1,fixed.start[1]))),end:isoDate(new Date(Date.UTC(year,fixed.end[0]-1,fixed.end[1])))};
  if(season==='pascoa'){const easter=easterSunday(year);return {start:isoDate(addDays(easter,-21)),end:isoDate(addDays(easter,1))};}
  return null;
}
function parseJson(value, fallback) { if(value&&typeof value==='object')return value;try{return JSON.parse(value)}catch{return fallback;} }

async function getSeason(conn, now = new Date(), explicitOverride = null) {
  const valid = new Set(['padrao','pascoa','dia_das_maes','dia_dos_namorados','dia_dos_pais','dia_das_criancas','natal']);
  const override = String(explicitOverride || '').trim().replace(/-/g, '_');
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).reduce((out, part) => { out[part.type] = part.value; return out; }, {});
  const today = parts.year + '-' + parts.month + '-' + parts.day;
  const referenceDate = today;
  if (valid.has(override)) return { season: override, label: override === 'padrao' ? '' : override, mode: 'override', reason: 'override', referenceDate };
  const [[settings]] = await conn.execute("SELECT mode,forced_season FROM seasonal_settings WHERE id=1");
  if (settings?.mode === 'off') return { season: 'padrao', label: '', mode: 'off', reason: 'configured', referenceDate };
  if (settings?.mode === 'force' && valid.has(settings.forced_season)) return { season: settings.forced_season, label: settings.forced_season === 'padrao' ? '' : settings.forced_season, mode: 'force', reason: 'configured', referenceDate };
  const year = Number(parts.year);
  const [windows] = await conn.execute("SELECT id,season,label,DATE_FORMAT(start_date,'%Y-%m-%d') AS start_date,DATE_FORMAT(end_date,'%Y-%m-%d') AS end_date,year_override FROM seasonal_windows WHERE active=1 AND (year_override IS NULL OR year_override=?) LIMIT 100", [year]);
  const todayDate = new Date(today + 'T00:00:00.000Z');
  const daysBetween = (from, to) => Math.round((Date.parse(to + 'T00:00:00.000Z') - Date.parse(from + 'T00:00:00.000Z')) / 86400000);
  const candidates = [];
  for (const row of windows) {
    const startValue = String(row.start_date).slice(0, 10);
    const endValue = String(row.end_date).slice(0, 10);
    let start = startValue, end = endValue;
    if (row.year_override === null || row.year_override === undefined) {
      const startMonthDay = startValue.slice(5), endMonthDay = endValue.slice(5);
      if (startMonthDay <= endMonthDay) {
        start = year + '-' + startMonthDay;
        end = year + '-' + endMonthDay;
      } else if (today.slice(5) <= endMonthDay) {
        start = (year - 1) + '-' + startMonthDay;
        end = year + '-' + endMonthDay;
      } else {
        start = year + '-' + startMonthDay;
        end = (year + 1) + '-' + endMonthDay;
      }
    }
    if (today >= start && today <= end) {
      candidates.push({ row, start, end, elapsed: daysBetween(start, today), duration: daysBetween(start, end) });
    }
  }
  candidates.sort((a, b) => a.elapsed - b.elapsed || a.duration - b.duration || Number(b.row.id || 0) - Number(a.row.id || 0));
  const matching = candidates[0]?.row;
  if (matching) return { season: matching.season, label: matching.label || matching.season, mode: 'auto', reason: 'window', referenceDate, windowId: Number(matching.id) };
  for (const season of ['pascoa','dia_das_maes','dia_dos_namorados','dia_dos_pais','dia_das_criancas','natal']) {
    const window = annualWindow(season, year);
    if (window && today >= window.start && today <= window.end) return { season, label: season, mode: 'auto', reason: 'month', referenceDate };
  }
  return { season: 'padrao', label: '', mode: 'auto', reason: 'month', referenceDate };
}

async function calculateOffers(conn, items, subtotal) {
  const now = new Date();
  const [offers] = await conn.execute(
    "SELECT id,name,target_type,product_id,category_id,discount_type,value,min_quantity,promo_price,starts_at,ends_at FROM promo_offers WHERE active=1 AND (starts_at IS NULL OR starts_at<=UTC_TIMESTAMP()) AND (ends_at IS NULL OR ends_at>=UTC_TIMESTAMP()) ORDER BY CASE WHEN target_type='product' THEN 1 WHEN target_type='category' THEN 2 WHEN target_type='all' THEN 3 ELSE 4 END ASC,id DESC LIMIT 100"
  );
  const applied=[];
  const lineDiscounts=new Map();
  for(const item of items){
    let chosen=null;
    for(const offer of offers){
      if(offer.target_type==='product'&&Number(offer.product_id)===Number(item.productId))chosen=offer;
      else if(offer.target_type==='category'&&Number(offer.category_id)===Number(item.categoryId))chosen=offer;
      else if(offer.target_type==='all')chosen=offer;
      if(chosen)break;
    }
    if(chosen){
      const line=money(item.unitPrice*item.quantity);
      let discount=0;
      if(chosen.discount_type==='percent')discount=money(line*Math.min(100,Math.max(0,Number(chosen.value)))/100);
      else if(chosen.discount_type==='fixed')discount=money(Math.min(line,Number(chosen.value)*item.quantity));
      else if(chosen.discount_type==='price')discount=money(Math.max(0,(item.unitPrice-Number(chosen.value))*item.quantity));
      if(discount>0){lineDiscounts.set(item,{discount,offer:chosen});applied.push({id:Number(chosen.id),name:chosen.name,discount});}
    }
  }
  // Combos use an explicit list of products and a promotional total price.
  const [combos]=await conn.execute(
    "SELECT o.id,o.name,o.promo_price,o.min_quantity,oi.product_id,oi.quantity AS required_quantity FROM promo_offers o INNER JOIN promo_offer_items oi ON oi.offer_id=o.id WHERE o.active=1 AND o.target_type='combo' AND (o.starts_at IS NULL OR o.starts_at<=UTC_TIMESTAMP()) AND (o.ends_at IS NULL OR o.ends_at>=UTC_TIMESTAMP()) ORDER BY o.id DESC LIMIT 100"
  );
  const comboMap=new Map();
  for(const row of combos){if(!comboMap.has(row.id))comboMap.set(row.id,{id:Number(row.id),name:row.name,promoPrice:Number(row.promo_price),minQuantity:Number(row.min_quantity)||1,items:[]});comboMap.get(row.id).items.push({productId:Number(row.product_id),quantity:Number(row.required_quantity)});}
  for(const combo of comboMap.values()){
    const matched=combo.items.every(required=>items.some(item=>Number(item.productId)===required.productId&&item.quantity>=required.quantity))&&combo.items.reduce((sum,required)=>sum+required.quantity,0)>=combo.minQuantity;
    if(!matched)continue;
    const selected=combo.items.map(required=>({required,item:items.find(item=>Number(item.productId)===required.productId)}));
    const original=selected.reduce((sum,row)=>sum+row.item.unitPrice*row.required.quantity,0);
    if(original>combo.promoPrice){
      const discount=money(original-combo.promoPrice);
      for(const row of selected)lineDiscounts.delete(row.item);
      applied.push({id:combo.id,name:combo.name,discount,combo:true});
      break;
    }
  }
  const discount=money(Math.min(subtotal,[...lineDiscounts.values()].reduce((sum,row)=>sum+row.discount,0)+applied.filter(x=>x.combo).reduce((sum,row)=>sum+row.discount,0)));
  return {discount,offers:applied,hasOffer:discount>0};
}

async function calculateCoupon(conn, code, customerId, eligibleSubtotal, options={}) {
  const normalized=String(code||'').trim().toUpperCase();
  if(!normalized)return {discount:0,coupon:null};
  const lock=options.lock===true;
  const [rows]=await conn.execute(
    "SELECT id,code,type,value,min_order_value,starts_at,expires_at,total_limit,per_customer_limit,active FROM promo_coupons WHERE code=? "+(lock?"FOR UPDATE":""),
    [normalized]
  );
  const coupon=rows[0];
  if(!coupon||!coupon.active)throw fail("Cupom inválido ou inativo.",422);
  if(coupon.starts_at&&new Date(coupon.starts_at).getTime()>Date.now())throw fail("Este cupom ainda não está válido.",422);
  if(coupon.expires_at&&new Date(coupon.expires_at).getTime()<Date.now())throw fail("Este cupom expirou.",422);
  if(eligibleSubtotal+0.00001<Number(coupon.min_order_value||0))throw fail("O pedido não atingiu o valor mínimo deste cupom.",422);
  const [[usage]]=await conn.execute("SELECT COUNT(*) AS total FROM promo_coupon_redemptions WHERE coupon_id=?",[coupon.id]);
  if(coupon.total_limit!==null&&Number(usage.total)>=Number(coupon.total_limit))throw fail("O limite total deste cupom foi atingido.",422);
  const [[customerUsage]]=await conn.execute("SELECT COUNT(*) AS total FROM promo_coupon_redemptions WHERE coupon_id=? AND customer_id=?",[coupon.id,customerId]);
  if(coupon.per_customer_limit!==null&&Number(customerUsage.total)>=Number(coupon.per_customer_limit))throw fail("Você já atingiu o limite de uso deste cupom.",422);
  const raw=coupon.type==='percent'?eligibleSubtotal*Math.min(100,Number(coupon.value))/100:Number(coupon.value);
  const discount=money(Math.min(eligibleSubtotal,Math.max(0,raw)));
  return {discount,coupon:{id:Number(coupon.id),code:coupon.code,type:coupon.type,value:Number(coupon.value),name:coupon.code}};
}

async function priceCart(conn, items, customerId, couponCode, options={}) {
  const subtotal=money(items.reduce((sum,item)=>sum+item.unitPrice*item.quantity,0));
  const offerResult=await calculateOffers(conn,items,subtotal);
  if(couponCode&&offerResult.hasOffer)throw fail("Este pedido já possui oferta ativa. Cupons não acumulam com ofertas.",422);
  const couponResult=await calculateCoupon(conn,couponCode,customerId,subtotal,{lock:options.lockCoupon===true});
  const discount=offerResult.hasOffer?offerResult.discount:couponResult.discount;
  return {subtotal,discount,offerDiscount:offerResult.discount,couponDiscount:couponResult.discount,coupon:couponResult.coupon,offers:offerResult.offers,hasOffer:offerResult.hasOffer,totalBeforeDelivery:money(Math.max(0,subtotal-discount))};
}

module.exports={money,priceCart,getSeason,fail,easterSunday,annualWindow};
