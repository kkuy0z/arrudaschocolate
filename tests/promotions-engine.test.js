'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { priceCart, easterSunday, annualWindow, getSeason } = require('../server/modules/promotions-engine');

function dbStub({offers=[],combos=[],coupon=null,totalUses=0,customerUses=0}={}) {
  return {
    async execute(sql) {
      if(sql.includes('FROM promo_offers o INNER JOIN promo_offer_items'))return [combos];
      if(sql.includes('FROM promo_offers WHERE'))return [offers];
      if(sql.includes('FROM promo_coupons WHERE'))return [coupon?[coupon]:[]];
      if(sql.includes('COUNT(*) AS total FROM promo_coupon_redemptions WHERE coupon_id=? AND customer_id=?'))return [[{total:customerUses}]];
      if(sql.includes('COUNT(*) AS total FROM promo_coupon_redemptions WHERE coupon_id=?'))return [[{total:totalUses}]];
      throw new Error('SQL não esperado no teste: '+sql);
    }
  };
}
const cart=[{productId:7,categoryId:2,unitPrice:20,quantity:2}];

test('calcula cupom percentual e limita o desconto ao subtotal',async()=>{
  const conn=dbStub({coupon:{id:1,code:'DOCE10',type:'percent',value:10,min_order_value:0,starts_at:null,expires_at:null,total_limit:null,per_customer_limit:null,active:1}});
  const result=await priceCart(conn,cart,44,'doce10');
  assert.equal(result.subtotal,40);
  assert.equal(result.discount,4);
  assert.equal(result.coupon.code,'DOCE10');
});

test('rejeita cupom expirado ou inativo',async()=>{
  const conn=dbStub({coupon:{id:1,code:'VENCIDO',type:'fixed',value:5,min_order_value:0,starts_at:null,expires_at:'2000-01-01 00:00:00',total_limit:null,per_customer_limit:null,active:1}});
  await assert.rejects(()=>priceCart(conn,cart,44,'VENCIDO'),{status:422});
});

test('rejeita cupom quando o limite total foi atingido',async()=>{
  const conn=dbStub({coupon:{id:1,code:'LIMITADO',type:'fixed',value:5,min_order_value:0,starts_at:null,expires_at:null,total_limit:2,per_customer_limit:null,active:1},totalUses:2});
  await assert.rejects(()=>priceCart(conn,cart,44,'LIMITADO'),{status:422});
});

test('rejeita cupom quando o limite individual foi atingido',async()=>{
  const conn=dbStub({coupon:{id:2,code:'UMUSO',type:'fixed',value:5,min_order_value:0,starts_at:null,expires_at:null,total_limit:null,per_customer_limit:1,active:1},customerUses:1});
  await assert.rejects(()=>priceCart(conn,cart,44,'UMUSO'),{status:422});
});

test('oferta de produto tem precedência e impede acumular cupom',async()=>{
  const conn=dbStub({
    offers:[
      {id:10,name:'Produto em oferta',target_type:'product',product_id:7,discount_type:'percent',value:20},
      {id:9,name:'Oferta geral',target_type:'all',discount_type:'percent',value:5}
    ],
    coupon:{id:1,code:'DOCE10',type:'percent',value:10,min_order_value:0,starts_at:null,expires_at:null,total_limit:null,per_customer_limit:null,active:1}
  });
  await assert.rejects(()=>priceCart(conn,cart,44,'DOCE10'),{status:422});
  const withoutCoupon=await priceCart(conn,cart,44,'');
  assert.equal(withoutCoupon.discount,8);
  assert.equal(withoutCoupon.offers[0].name,'Produto em oferta');
});

test('calcula Páscoa móvel por ano e permite janela anual fixa',()=>{
  assert.equal(easterSunday(2027).toISOString().slice(0,10),'2027-03-28');
  const window=annualWindow('pascoa',2027);
  assert.equal(window.start,'2027-03-07');
  assert.equal(window.end,'2027-03-29');
  assert.deepEqual(annualWindow('dia_das_criancas',2027),{start:'2027-10-01',end:'2027-10-15'});
});

test('ativa Dia das Crianças automaticamente na janela de outubro',async()=>{
  const conn={async execute(sql){
    if(sql.includes('SELECT mode,forced_season'))return [[{mode:'auto',forced_season:'padrao'}]];
    if(sql.includes('FROM seasonal_windows'))return [[]];
    throw new Error('SQL não esperado no teste: '+sql);
  }};
  const result=await getSeason(conn,new Date('2027-10-10T12:00:00.000Z'));
  assert.equal(result.season,'dia_das_criancas');
  assert.equal(result.mode,'auto');
});

test('respeita override manual de Dia das Crianças',async()=>{
  const conn={async execute(sql){
    if(sql.includes('SELECT mode,forced_season'))return [[{mode:'force',forced_season:'dia_das_criancas'}]];
    throw new Error('Não deveria consultar janelas quando há override manual.');
  }};
  const result=await getSeason(conn,new Date('2027-02-10T12:00:00.000Z'));
  assert.equal(result.season,'dia_das_criancas');
  assert.equal(result.mode,'force');
});


function seasonConn(windows, settings={mode:'auto',forced_season:'padrao'}) {
  return {async execute(sql) {
    if(sql.includes('SELECT mode,forced_season'))return [[settings]];
    if(sql.includes('FROM seasonal_windows'))return [windows];
    throw new Error('SQL não esperado no teste: '+sql);
  }};
}

test('resolve sobreposição pelo período que começou mais recentemente, com desempate estável',async()=>{
  const windows=[
    {id:4,season:'natal',label:'Período longo',start_date:'2000-12-01',end_date:'2001-01-10',year_override:null},
    {id:7,season:'dia_das_maes',label:'Período curto',start_date:'2000-12-20',end_date:'2001-01-05',year_override:null},
    {id:8,season:'dia_dos_pais',label:'Mesmo início, id maior',start_date:'2000-12-20',end_date:'2001-01-05',year_override:null}
  ];
  const result=await getSeason(seasonConn(windows),new Date('2027-12-22T15:00:00.000Z'));
  assert.equal(result.season,'dia_dos_pais');
  assert.equal(result.windowId,8);
});

test('override de URL prevalece sobre períodos ativos',async()=>{
  const windows=[{id:9,season:'natal',label:'Natal',start_date:'2000-12-01',end_date:'2000-12-26',year_override:null}];
  const result=await getSeason(seasonConn(windows),new Date('2027-12-10T15:00:00.000Z'),'pascoa');
  assert.equal(result.season,'pascoa');
  assert.equal(result.reason,'override');
});

test('janela recorrente atravessando o ano resolve corretamente',async()=>{
  const windows=[{id:11,season:'natal',label:'Virada',start_date:'2000-12-20',end_date:'2001-01-10',year_override:null}];
  const result=await getSeason(seasonConn(windows),new Date('2028-01-05T15:00:00.000Z'));
  assert.equal(result.season,'natal');
  assert.equal(result.windowId,11);
});

test('não mantém fallback sazonal pelo mês inteiro fora da janela',async()=>{
  const result=await getSeason(seasonConn([]),new Date('2027-05-25T15:00:00.000Z'));
  assert.equal(result.season,'padrao');
});

test('período específico de Páscoa prevalece no intervalo e depois retorna ao calendário automático',async()=>{
  const windows=[{
    id:21,
    season:'pascoa',
    label:'Páscoa especial 2027',
    start_date:'2027-03-10',
    end_date:'2027-03-20',
    year_override:2027
  }];
  const queries=[];
  const conn={async execute(sql,params){
    queries.push({sql,params});
    if(sql.includes('SELECT mode,forced_season'))return [[{mode:'auto',forced_season:'padrao'}]];
    if(sql.includes('FROM seasonal_windows'))return [windows];
    throw new Error('SQL não esperado no teste: '+sql);
  }};

  const inside=await getSeason(conn,new Date('2027-03-15T15:00:00.000Z'));
  assert.equal(inside.season,'pascoa');
  assert.equal(inside.label,'Páscoa especial 2027');
  assert.equal(inside.reason,'window');
  assert.equal(inside.windowId,21);

  const afterSpecificButDuringAnnual=await getSeason(conn,new Date('2027-03-25T15:00:00.000Z'));
  assert.equal(afterSpecificButDuringAnnual.season,'pascoa');
  assert.equal(afterSpecificButDuringAnnual.reason,'month');
  assert.equal(afterSpecificButDuringAnnual.windowId,undefined);

  const afterAnnual=await getSeason(conn,new Date('2027-03-30T15:00:00.000Z'));
  assert.equal(afterAnnual.season,'padrao');
  assert.equal(afterAnnual.reason,'month');

  const windowQuery=queries.find(entry=>entry.sql.includes('FROM seasonal_windows'));
  assert.match(windowQuery.sql,/year_override IS NULL OR year_override=\?/);
  assert.deepEqual(windowQuery.params,[2027]);
  assert.doesNotMatch(queries.map(entry=>entry.sql).join(' '),/\\b(?:CREATE|ALTER|DROP)\\s+TABLE\\b/i);
});
