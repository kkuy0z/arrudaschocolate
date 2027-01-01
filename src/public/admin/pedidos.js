(()=>{'use strict';
const $=id=>document.getElementById(id);
const tokenKey='arruda_admin_token';
let activeStatus='',searchTimer=0,orders=[],loading=false,loadRequested=false,orderSocket=null,pageOffset=0,refreshTimer=null,eventRefreshTimer=null,reconnectTimer=null,loadController=null;const pageSize=20;
const pendingUpdates=new Set();
const statuses=[
 {id:'em_preparo',label:'Em preparo'},
 {id:'pronto',label:'Pronto'},
 {id:'saiu_para_entrega',label:'Saiu para entrega'}
];
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const money=value=>Number(value||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const date=value=>{if(!value)return 'Data não informada';const d=new Date(value);return Number.isNaN(d.getTime())?'Data não informada':d.toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'})};
const phone=value=>{let digits=String(value||'').replace(/\D/g,'');if(digits.length===10||digits.length===11)digits='55'+digits;return digits};
function parseItems(value){if(Array.isArray(value))return value;if(typeof value==='string'){try{const parsed=JSON.parse(value);return Array.isArray(parsed)?parsed:[]}catch{return []}}return []}
function currentStatus(order){return order.operational_status||order.fulfillment_status||'em_preparo'}
function statusLabel(id){return statuses.find(s=>s.id===id)?.label||({cancelado:'Cancelado',entregue:'Recebido pelo cliente',novo:'Novo'}[id]||'Em preparo')}
function addressHtml(order){
 if(order.tipo_entrega==='retirada')return '<div class="address"><strong>Retirada no local</strong><p>O cliente fará a retirada.</p></div>';
 const fields=[['Rua',order.endereco_rua],['Número',order.endereco_numero],['Complemento',order.endereco_complemento],['Bairro',order.endereco_bairro],['CEP',order.endereco_cep],['Referência',order.endereco_referencia]];
 const structured=fields.filter(([,value])=>value).map(([label,value])=>label+': '+value).join(' · ');
 return '<div class="address"><strong>Endereço de entrega</strong><p>'+esc(structured||order.endereco||'Endereço não informado')+'</p></div>';
}
function itemHtml(item){
 const name=item.produto_nome||item.name||'Produto',quantity=Number(item.quantidade??item.quantity??0),variation=item.variacao||item.selection||'',note=item.observacoes||item.notes||'';
 return '<div class="item"><div><div class="item-name">'+esc(name)+'</div><div class="item-meta">Quantidade: '+esc(quantity)+(variation?' · Variação: '+esc(variation):'')+'</div>'+(note?'<div class="note">Observação: '+esc(note)+'</div>':'')+'</div><div class="item-price">'+money(item.total)+'</div></div>';
}
function printOrderReceipt(order){
 const popup=window.open('','_blank');
 if(!popup){window.alert('Permita a abertura de janelas para imprimir o comprovante.');return;}
 popup.opener=null;
 const items=parseItems(order.itens||order.itens_snapshot);
 const paid=order.pagamento_status==='confirmed'&&Boolean(String(order.confirmed_by||'').trim())&&Boolean(order.confirmed_at)&&Number(order.confirmed_amount)>0&&Boolean(order.payment_recorded_at);
 const method=String(order.metodo_pagamento||'Pix Nubank PJ');
 const itemRows=items.map(item=>{
  const name=esc(item.produto_nome||item.name||'Produto');
  const qty=Number(item.quantidade??item.quantity??0);
  const variation=item.variacao||item.selection||'';
  const note=item.observacoes||item.notes||'';
  return '<tr><td><strong>'+name+'</strong>'+(variation?'<small>Variação: '+esc(variation)+'</small>':'')+(note?'<small>Observação: '+esc(note)+'</small>':'')+'</td><td>'+esc(qty)+'</td><td>'+money(item.preco_unitario??item.unit_price??0)+'</td><td>'+money(item.total??0)+'</td></tr>';
 }).join('');
 const delivery=order.tipo_entrega==='retirada'
  ?'<p><strong>Retirada no local</strong></p>'
  :'<p><strong>Entrega</strong><br>'+esc([order.endereco_rua,order.endereco_numero,order.endereco_complemento,order.endereco_bairro,order.endereco_cep,order.endereco_referencia].filter(Boolean).join(' · ')||order.endereco||'Endereço não informado')+'</p>';
 const discount=Number(order.discount_amount||0);
 const subtotal=Number(order.subtotal||0);
 const fee=Number(order.taxa_entrega||order.delivery_fee||0);
 const payment=paid
  ?'<strong class="paid">Pagamento confirmado</strong><p>Valor confirmado: '+money(order.confirmed_amount)+'</p><p>Confirmação administrativa: '+esc(date(order.confirmed_at))+'</p>'
  :'<strong class="pending">Pagamento pendente</strong><p>Este documento não confirma recebimento de valores.</p>';
 const html='<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Comprovante do pedido '+esc(order.codigo)+'</title><style>'+
 'body{font:14px/1.5 Arial,sans-serif;color:#23140d;margin:0;padding:28px}header{border-bottom:2px solid #315e50;padding-bottom:14px;margin-bottom:18px}h1{font-size:22px;margin:0}h2{font-size:14px;margin:22px 0 8px}p{margin:4px 0}.muted{color:#68564b;font-size:12px}.meta{display:grid;grid-template-columns:1fr 1fr;gap:8px}.meta>div{padding:9px;border:1px solid #ddd;border-radius:6px}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{text-align:left;padding:9px 6px;border-bottom:1px solid #ddd;vertical-align:top}th{font-size:11px;text-transform:uppercase}td:nth-child(n+2),th:nth-child(n+2){text-align:right;white-space:nowrap}small{display:block;color:#68564b}.totals{margin:14px 0 0 auto;width:min(100%,300px)}.totals div{display:flex;justify-content:space-between;padding:4px 0}.grand{border-top:2px solid #23140d;margin-top:6px;padding-top:8px!important;font-size:17px;font-weight:bold}.paid{color:#245b3b}.pending{color:#8b4b12}.notice{margin-top:22px;padding:10px;border:1px solid #ddd;background:#faf7f2;font-size:11px}.actions{margin-top:22px;display:flex;gap:10px}.actions button{padding:10px 18px;border:1px solid #76513b;background:#fff;border-radius:6px}@media print{body{padding:0}.actions{display:none}@page{size:A4;margin:14mm}}'+
 '</style></head><body><header><h1>Arruda’s Chocolates</h1><p class="muted">Comprovante do pedido · Documento operacional, não fiscal</p></header>'+
 '<div class="meta"><div><strong>Pedido</strong><br>'+esc(order.codigo||'Não informado')+'</div><div><strong>Data</strong><br>'+esc(date(order.criado_em))+'</div><div><strong>Cliente</strong><br>'+esc(order.cliente_nome||'Não informado')+'</div><div><strong>Telefone</strong><br>'+esc(order.cliente_telefone||'Não informado')+'</div><div><strong>Andamento</strong><br>'+esc(statusLabel(currentStatus(order)))+'</div><div><strong>Pagamento</strong><br>'+esc(method)+'</div></div>'+
 '<h2>Itens do pedido</h2><table><thead><tr><th>Produto</th><th>Qtd.</th><th>Unitário</th><th>Total</th></tr></thead><tbody>'+(itemRows||'<tr><td colspan="4">Itens não informados.</td></tr>')+'</tbody></table>'+
 '<div class="totals"><div><span>Subtotal</span><strong>'+money(subtotal)+'</strong></div>'+(fee>0?'<div><span>Entrega</span><strong>'+money(fee)+'</strong></div>':'')+(discount>0?'<div><span>Desconto'+(order.coupon_code?' ('+esc(order.coupon_code)+')':'')+'</span><strong>−'+money(discount)+'</strong></div>':'')+'<div class="grand"><span>Total</span><strong>'+money(order.total)+'</strong></div></div>'+
 '<h2>Entrega ou retirada</h2>'+delivery+
 (order.observacoes?'<h2>Observações</h2><p>'+esc(order.observacoes)+'</p>':'')+
 '<h2>Situação do pagamento</h2>'+payment+
 '<div class="notice">Este comprovante resume os dados do pedido disponíveis no painel no momento da impressão. A situação “Pagamento pendente” não representa quitação. Documento operacional, sem valor de nota fiscal.</div>'+
 '<div class="actions"><button onclick="window.print()">Imprimir</button><button onclick="window.close()">Fechar</button></div></body></html>';
 popup.addEventListener('load',()=>{popup.focus();popup.print()},{once:true});
 popup.document.open();popup.document.write(html);popup.document.close();
}
function orderHtml(order){
 const status=currentStatus(order),items=parseItems(order.itens||order.itens_snapshot),digits=phone(order.cliente_telefone),whatsapp=digits?'https://wa.me/'+digits:'';
 const paid=order.pagamento_status==='confirmed'&&Boolean(String(order.confirmed_by||'').trim())&&Boolean(order.confirmed_at)&&Number(order.confirmed_amount)>0&&Boolean(order.payment_recorded_at),method=order.metodo_pagamento||'Pix Nubank PJ';
 const discount=Number(order.discount_amount||0),coupon=String(order.coupon_code||'');
 const financeLabel=paid?'Confirmado':(String(method).toLowerCase().includes('pix')?'Pix Pendente':'Pagamento pendente');
 const customerPhone=whatsapp?'<a class="phone" href="'+whatsapp+'" target="_blank" rel="noopener noreferrer">'+esc(order.cliente_telefone||'Abrir WhatsApp')+' · WhatsApp</a>':'<span class="item-meta">Telefone não informado</span>';
 const pickupReady=order.tipo_entrega==='retirada'&&status==='pronto';
 const availableStatuses=order.tipo_entrega==='retirada'?statuses.filter(s=>s.id!=='saiu_para_entrega'):statuses;
 const terminal=['entregue','cancelado'].includes(status)||pickupReady,busy=pendingUpdates.has(String(order.id));
 const actions=order.delivery_status==='delivery_issue'
  ?'<button class="status-button" type="button" data-delivery-action="resume_delivery">Retomar entrega</button><button class="status-button" type="button" data-delivery-action="manual_resolution">Resolução manual</button>'
  :availableStatuses.map(s=>'<button class="status-button'+(status===s.id?' is-current':'')+'" type="button" data-next-status="'+s.id+'" aria-pressed="'+String(status===s.id)+'" '+(status===s.id||busy||terminal?'disabled':'')+'>'+s.label+'</button>').join('');
 return '<article class="order" data-order-id="'+esc(order.id)+'">'+
 '<div class="order-head"><div><div class="code">'+esc(order.codigo)+'</div><div class="date">'+date(order.criado_em)+'</div></div><div class="total">'+money(order.total)+'</div></div>'+
 '<div class="status-grid"><section class="status-panel financial-panel"><div class="panel-kicker">Pagamento</div><div class="finance-row"><span class="badge '+(paid?'paid':'pending')+'">'+financeLabel+'</span><span class="badge method">'+esc(method)+'</span></div>'+(paid?'<div class="received">Valor recebido: <strong>'+money(order.valor_recebido||0)+'</strong></div>':'')+'</section>'+
 '<section class="status-panel operational-panel"><div class="panel-kicker">Andamento do pedido</div><span class="badge fulfillment">'+statusLabel(status)+'</span>'+(order.delivery_status==='delivery_issue'?'<span class="badge pending">Problema de entrega</span>':'')+'</section></div>'+
 '<div class="order-pricing-summary" style="display:flex;flex-wrap:wrap;gap:8px 16px;padding:10px 12px;margin:0 0 14px;border:1px solid #eadfd8;border-radius:9px;background:#fffdfa;font-size:11px"><span>Subtotal: <strong>'+money(order.subtotal||0)+'</strong></span>'+(discount>0?'<span>Desconto'+(coupon?' · '+esc(coupon):'')+': <strong>−'+money(discount)+'</strong></span>':'')+'<strong style="margin-left:auto">Total: '+money(order.total)+'</strong></div>'+
 '<div class="details"><section class="customer"><h2 class="section-title">Cliente</h2><strong>'+esc(order.cliente_nome||'Cliente não informado')+'</strong>'+customerPhone+'</section>'+
 '<section><h2 class="section-title">Itens do pedido</h2><div class="items">'+(items.map(itemHtml).join('')||'<div class="item-meta">Itens não informados.</div>')+'</div></section></div>'+
 addressHtml(order)+(order.observacoes?'<div class="note">Observações do pedido: '+esc(order.observacoes)+'</div>':'')+
 (order.delivery_status==='delivery_issue'?'<div class="note">Ocorrência: '+esc(({not_arrived:'Pedido não chegou',wrong_address:'Endereço incorreto',missing_items:'Itens faltando',damaged_package:'Embalagem danificada',other:'Outro problema'})[order.delivery_issue_reason]||order.delivery_issue_reason||'Não informado')+' · '+esc(order.delivery_issue_note||'Sem observação')+'</div>':'')+
 '<div class="actions" role="group" aria-label="Atualizar andamento operacional">'+actions+'</div><div class="receipt-actions"><button class="status-button receipt-button" type="button" data-print-receipt="'+esc(order.id)+'">Imprimir comprovante</button></div><div class="feedback" role="status" aria-live="polite"></div></article>';
}
async function api(url,options={}){
 const method=String(options.method||'GET').toUpperCase();
 const response=await fetch(url,{...options,cache:method==='GET'?'no-store':options.cache,headers:{Authorization:'Bearer '+(localStorage.getItem(tokenKey)||''),'Content-Type':'application/json',...(options.headers||{})}});
 const data=await response.json().catch(()=>({}));
 if(response.status===401||response.status===403){localStorage.removeItem(tokenKey);location.replace('/admin/');throw new Error(data.erro||'Sessão administrativa expirada.')}
 if(!response.ok)throw new Error(data.erro||'Não foi possível concluir a operação.');
 return data;
}
function csvCell(value){
 let text=String(value??"");
 if(/^[=+\-@\t\r]/.test(text))text="'"+text;
 return '"'+text.replace(/"/g,'""')+'"';
}
function exportOrdersCsv(){
 if(!orders.length){window.alert("Não há pedidos nesta página para exportar.");return}
 const headers=["Pedido","Data","Cliente","Andamento","Pagamento","Tipo","Itens","Subtotal","Desconto","Total"];
 const rows=orders.map(order=>{
  const items=parseItems(order.itens||order.itens_snapshot).map(item=>{
   const name=String(item.produto_nome||item.name||"Produto");
   const qty=Number(item.quantidade??item.quantity??0);
   const variation=String(item.variacao||item.selection||"");
   return name+" ("+qty+")"+(variation?" - "+variation:"");
  }).join(" | ");
  const paid=order.pagamento_status==="confirmed"&&Boolean(String(order.confirmed_by||"").trim())&&Boolean(order.confirmed_at)&&Number(order.confirmed_amount)>0&&Boolean(order.payment_recorded_at);
  const method=order.metodo_pagamento||"Pix Nubank PJ";
  return [order.codigo,date(order.criado_em),order.cliente_nome||"Cliente não informado",statusLabel(currentStatus(order)),paid?"Confirmado":(String(method).toLowerCase().includes("pix")?"Pix pendente":"Pagamento pendente"),order.tipo_entrega==="retirada"?"Retirada":"Entrega",items,Number(order.subtotal||0).toFixed(2),Number(order.discount_amount||0).toFixed(2),Number(order.total||0).toFixed(2)];
 });
 const csv="\uFEFF"+[headers,...rows].map(row=>row.map(csvCell).join(";")).join("\r\n");
 const blob=new Blob([csv],{type:"text/csv;charset=utf-8"});
 const url=URL.createObjectURL(blob),link=document.createElement("a");
 const day=new Date().toISOString().slice(0,10);
 link.href=url;link.download="arrudas-pedidos-pagina-"+(Math.floor(pageOffset/pageSize)+1)+"-"+day+".csv";
 document.body.append(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function printOrdersPage(){
 if(!orders.length){window.alert("Não há pedidos nesta página para imprimir.");return}
 window.print();
}
function draw(){
 const cards=orders.map(orderHtml).join('')||'<div class="empty">Nenhum pedido encontrado com esses filtros.</div>';
 const pagination=activeStatus==='delivery_issue'?'':'<div class="orders-pagination" style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 2px"><button type="button" data-page-prev '+(pageOffset<=0?'disabled':'')+' style="min-height:40px;padding:0 14px">Anterior</button><span style="font-size:12px;color:#806f62">Página '+(Math.floor(pageOffset/pageSize)+1)+'</span><button type="button" data-page-next '+(orders.length<pageSize?'disabled':'')+' style="min-height:40px;padding:0 14px">Próxima</button></div>';
 $('orders').innerHTML=cards+pagination;
 $('count').textContent=orders.length+' pedido(s) nesta página';
}
async function load(){
 if(loading){loadRequested=true;return;}loading=true;$('refresh').disabled=true;$('orders').setAttribute('aria-busy','true');
 if(!orders.length)$('orders').innerHTML='<div class="admin-skeleton-list" aria-hidden="true">'+Array.from({length:3},()=>'<div class="admin-skeleton-card"><i></i><b></b><span></span><span></span></div>').join('')+'</div>';
 const params=new URLSearchParams();params.set('limit',String(pageSize));params.set('offset',String(pageOffset));
 if(activeStatus)params.set('status',activeStatus);
 if($('search').value.trim())params.set('busca',$('search').value.trim());
 loadController=new AbortController();const controller=loadController;
 try{const data=await api(activeStatus==='delivery_issue'?'/api/admin/orders/delivery-issues':'/api/admin/orders?'+params.toString(),{signal:controller.signal});orders=Array.isArray(data)?data:[];draw()}
 catch(error){if(error.name!=='AbortError'){$('orders').innerHTML='<div class="empty">'+esc(error.message)+'</div>';$('count').textContent='Não foi possível carregar os pedidos.'}}
 finally{if(loadController===controller)loadController=null;loading=false;$('refresh').disabled=false;$('orders').setAttribute('aria-busy','false');if(loadRequested){loadRequested=false;if(!document.hidden)window.setTimeout(load,0)}}
}
async function changeStatus(button){
 const card=button.closest('[data-order-id]'),id=card?.dataset.orderId,next=button.dataset.nextStatus;
 const order=orders.find(item=>String(item.id)===String(id));
 if(!order||!next||button.disabled||pendingUpdates.has(String(id)))return;
 const previous={operational_status:order.operational_status,fulfillment_status:order.fulfillment_status,fulfillment_updated_at:order.fulfillment_updated_at};
 pendingUpdates.add(String(id));
 order.operational_status=next;order.fulfillment_status=next;draw();
 const optimistic=document.querySelector('[data-order-id="'+CSS.escape(String(id))+'"]');
 if(optimistic?.querySelector('.feedback'))optimistic.querySelector('.feedback').textContent='Salvando atualização…';
 try{
  const result=await api('/api/admin/orders/'+encodeURIComponent(id)+'/status',{method:'PATCH',body:JSON.stringify({status:next})});
  order.operational_status=result.fulfillment_status||next;order.fulfillment_status=result.fulfillment_status||next;order.fulfillment_updated_at=result.fulfillment_updated_at||null;
  pendingUpdates.delete(String(id));draw();
  const updated=document.querySelector('[data-order-id="'+CSS.escape(String(id))+'"]');
  if(updated?.querySelector('.feedback'))updated.querySelector('.feedback').textContent=result.unchanged?'Este pedido já estava nessa etapa.':'Status atualizado: '+statusLabel(next)+'.';
 }catch(error){
  Object.assign(order,previous);pendingUpdates.delete(String(id));draw();
  const failed=document.querySelector('[data-order-id="'+CSS.escape(String(id))+'"]');
  if(failed?.querySelector('.feedback'))failed.querySelector('.feedback').textContent=error.message;
 }
}
function connectOrderRealtime(){
 const token=localStorage.getItem(tokenKey)||'';
 if(!token||orderSocket&&[WebSocket.CONNECTING,WebSocket.OPEN].includes(orderSocket.readyState))return;
 const scheme=location.protocol==='https:'?'wss:':'ws:';
 const socket=new WebSocket(scheme+'//'+location.host+'/ws',['arruda-admin','auth.'+token]);orderSocket=socket;
 socket.addEventListener('open',()=>{if(orderSocket===socket&&!document.hidden)load()});
 socket.addEventListener('message',event=>{
  let message;try{message=JSON.parse(event.data)}catch{return}
  if(!['order:updated','order:created','payment:confirmed'].includes(message.type))return;
  if(eventRefreshTimer)window.clearTimeout(eventRefreshTimer);
  eventRefreshTimer=window.setTimeout(()=>{eventRefreshTimer=null;if(!document.hidden)load()},100);
 });
 socket.addEventListener('close',()=>{
  if(orderSocket===socket)orderSocket=null;
  if(!document.hidden&&!reconnectTimer)reconnectTimer=window.setTimeout(()=>{reconnectTimer=null;connectOrderRealtime()},3000);
 });
 socket.addEventListener('error',()=>socket.close());
}
async function resolveDeliveryIssue(button){
 const card=button.closest('[data-order-id]'),id=card?.dataset.orderId,action=button.dataset.deliveryAction;if(!id||!action||button.disabled)return;
 let note='';if(action==='manual_resolution'){note=window.prompt('Descreva a resolução manual (obrigatório):')||'';if(!note.trim())return;}
 if(action==='mark_delivered')return;
 const group=[...card.querySelectorAll('[data-delivery-action]')];group.forEach(item=>item.disabled=true);
 const feedback=card.querySelector('.feedback');if(feedback)feedback.textContent='Salvando resolução…';
 try{await api('/api/admin/orders/'+encodeURIComponent(id)+'/delivery-issue',{method:'PATCH',body:JSON.stringify({action,note})});await load();}
 catch(error){group.forEach(item=>item.disabled=false);if(feedback)feedback.textContent=error.message;}
}
$('orders').addEventListener('click',event=>{if(event.target.closest('[data-page-prev]')){pageOffset=Math.max(0,pageOffset-pageSize);load();return;}if(event.target.closest('[data-page-next]')){pageOffset+=pageSize;load();return;}const receipt=event.target.closest('[data-print-receipt]');if(receipt){const order=orders.find(item=>String(item.id)===String(receipt.dataset.printReceipt));if(order)printOrderReceipt(order);return;}const issue=event.target.closest('[data-delivery-action]');if(issue){resolveDeliveryIssue(issue);return;}const button=event.target.closest('[data-next-status]');if(button)changeStatus(button)});
$('refresh').addEventListener('click',load);
$('exportOrders')?.addEventListener('click',exportOrdersCsv);
$('printOrders')?.addEventListener('click',printOrdersPage);
$('search').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{pageOffset=0;load()},300)});
document.querySelectorAll('[data-status]').forEach(button=>button.addEventListener('click',()=>{activeStatus=button.dataset.status||'';pageOffset=0;document.querySelectorAll('[data-status]').forEach(tab=>tab.setAttribute('aria-pressed',String(tab===button)));load()}));
if(!localStorage.getItem(tokenKey)){location.replace('/admin/');return}
connectOrderRealtime();load();
function syncAdminRefresh(){
 if(document.hidden){
  if(loadController){loadController.abort();loadController=null;}
  if(orderSocket){const socket=orderSocket;orderSocket=null;try{socket.close(1000,'Aba em segundo plano');}catch(_error){}}
  if(refreshTimer){window.clearInterval(refreshTimer);refreshTimer=null;}
  if(reconnectTimer){window.clearTimeout(reconnectTimer);reconnectTimer=null;}
  if(eventRefreshTimer){window.clearTimeout(eventRefreshTimer);eventRefreshTimer=null;}
  return;
 }
 // O WebSocket é o canal principal; o polling de 8s é apenas fallback de consistência.
 if(!refreshTimer)refreshTimer=window.setInterval(()=>{if(!document.hidden)load()},8000);
 if(!orderSocket)connectOrderRealtime();
 load();
}
document.addEventListener('visibilitychange',syncAdminRefresh);window.addEventListener('pagehide',()=>{if(loadController)loadController.abort();if(orderSocket){try{orderSocket.close(1000,'Página encerrada');}catch(_error){}}if(refreshTimer)window.clearInterval(refreshTimer);if(eventRefreshTimer)window.clearTimeout(eventRefreshTimer);if(reconnectTimer)window.clearTimeout(reconnectTimer);});syncAdminRefresh();
})();