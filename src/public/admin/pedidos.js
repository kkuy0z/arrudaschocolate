(()=>{'use strict';
const $=id=>document.getElementById(id);
const tokenKey='arruda_admin_token';
let activeStatus='',searchTimer=0,orders=[],loading=false;
const statuses=[
 {id:'em_preparo',label:'Em preparo'},
 {id:'pronto',label:'Pronto'},
 {id:'saiu_para_entrega',label:'Saiu para entrega'},
 {id:'entregue',label:'Entregue'}
];
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const money=value=>Number(value||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const date=value=>{if(!value)return 'Data não informada';const d=new Date(value);return Number.isNaN(d.getTime())?'Data não informada':d.toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'})};
const phone=value=>{let digits=String(value||'').replace(/\D/g,'');if(digits.length===10||digits.length===11)digits='55'+digits;return digits};
function parseItems(value){if(Array.isArray(value))return value;if(typeof value==='string'){try{const parsed=JSON.parse(value);return Array.isArray(parsed)?parsed:[]}catch{return []}}return []}
function currentStatus(order){return order.operational_status||order.fulfillment_status||'em_preparo'}
function statusLabel(id){return statuses.find(s=>s.id===id)?.label||(id==='cancelado'?'Cancelado':'Em preparo')}
function addressHtml(order){
 if(order.tipo_entrega==='retirada')return '<div class="address"><strong>Retirada no local</strong><p>O cliente fará a retirada.</p></div>';
 const fields=[['Rua',order.endereco_rua],['Número',order.endereco_numero],['Complemento',order.endereco_complemento],['Bairro',order.endereco_bairro],['CEP',order.endereco_cep],['Referência',order.endereco_referencia]];
 const structured=fields.filter(([,value])=>value).map(([label,value])=>label+': '+value).join(' · ');
 const raw=order.endereco||'Endereço não informado';
 return '<div class="address"><strong>Endereço de entrega</strong><p>'+esc(structured||raw)+'</p></div>';
}
function itemHtml(item){
 const name=item.produto_nome||item.name||'Produto';
 const quantity=Number(item.quantidade??item.quantity??0);
 const variation=item.variacao||item.selection||'';
 const note=item.observacoes||item.notes||'';
 return '<div class="item"><div><div class="item-name">'+esc(name)+'</div><div class="item-meta">Quantidade: '+esc(quantity)+(variation?' · Variação: '+esc(variation):'')+'</div>'+(note?'<div class="note">Observação: '+esc(note)+'</div>':'')+'</div><div class="item-price">'+money(item.total)+'</div></div>';
}
function orderHtml(order){
 const status=currentStatus(order),items=parseItems(order.itens||order.itens_snapshot);
 const digits=phone(order.cliente_telefone);
 const whatsapp=digits?'https://wa.me/'+digits:'';
 const paid=order.pagamento_status==='confirmed';
 const customerPhone=whatsapp?'<a class="phone" href="'+whatsapp+'" target="_blank" rel="noopener noreferrer">'+esc(order.cliente_telefone||'Abrir WhatsApp')+' · WhatsApp</a>':'<span class="item-meta">Telefone não informado</span>';
 return '<article class="order" data-order-id="'+esc(order.id)+'">'+
 '<div class="order-head"><div><div class="code">'+esc(order.codigo)+'</div><div class="date">'+date(order.criado_em)+'</div></div><div class="total">'+money(order.total)+'</div></div>'+
 '<div class="badges"><span class="badge '+(paid?'paid':'pending')+'">'+(paid?'Pago / Confirmado':'Pix Pendente')+'</span>'+(order.metodo_pagamento?'<span class="badge">'+esc(order.metodo_pagamento)+'</span>':'')+(paid?'<span class="badge paid">Valor recebido: '+money(order.valor_recebido||0)+'</span>':'')+'<span class="badge fulfillment">'+statusLabel(status)+'</span>'+(order.delivery_status==='delivery_issue'?'<span class="badge pending">Problema de entrega</span>':'')+'</div>'+
 '<div class="details"><section class="customer"><h2 class="section-title">Cliente</h2><strong>'+esc(order.cliente_nome||'Cliente não informado')+'</strong>'+customerPhone+'</section>'+
 '<section><h2 class="section-title">Itens do pedido</h2><div class="items">'+(items.map(itemHtml).join('')||'<div class="item-meta">Itens não informados.</div>')+'</div></section></div>'+
 addressHtml(order)+
 (order.observacoes?'<div class="note">Observações do pedido: '+esc(order.observacoes)+'</div>':'')+
 (order.delivery_status==='delivery_issue'?'<div class="note">Ocorrência: '+esc(({not_arrived:'Pedido não chegou',wrong_address:'Endereço incorreto',missing_items:'Itens faltando',damaged_package:'Embalagem danificada',other:'Outro problema'})[order.delivery_issue_reason]||order.delivery_issue_reason||'Não informado')+' · '+esc(order.delivery_issue_note||'Sem observação')+'</div>':'')+
 '<div class="actions" role="group" aria-label="Atualizar status do pedido">'+(order.delivery_status==='delivery_issue'?'<button class="status-button" type="button" data-delivery-action="resume_delivery">Retomar entrega</button><button class="status-button" type="button" data-delivery-action="mark_delivered">Marcar como entregue</button><button class="status-button" type="button" data-delivery-action="manual_resolution">Resolução manual</button>':statuses.map(s=>'<button class="status-button" type="button" data-next-status="'+s.id+'" aria-pressed="'+String(status===s.id)+'" '+(status===s.id?'disabled':'')+'>'+s.label+'</button>').join(''))+'</div>'+
 '<div class="feedback" role="status" aria-live="polite"></div></article>';
}
async function api(url,options={}){
 const response=await fetch(url,{...options,cache:String(options.method||'GET').toUpperCase()==='GET'?'no-store':options.cache,headers:{Authorization:'Bearer '+(localStorage.getItem(tokenKey)||''),'Content-Type':'application/json',...(options.headers||{})}});
 const data=await response.json().catch(()=>({}));
 if(response.status===401||response.status===403){localStorage.removeItem(tokenKey);location.replace('/admin/');throw new Error(data.erro||'Sessão administrativa expirada.')}
 if(!response.ok)throw new Error(data.erro||'Não foi possível concluir a operação.');
 return data;
}
function draw(){
 $('orders').innerHTML=orders.map(orderHtml).join('')||'<div class="empty">Nenhum pedido encontrado com esses filtros.</div>';
 $('count').textContent=orders.length+' pedido(s) encontrado(s)';
}
async function load(){
 if(loading)return;loading=true;$('refresh').disabled=true;$('orders').setAttribute('aria-busy','true');
 if(!orders.length)$('orders').innerHTML='<div class="admin-skeleton-list" aria-hidden="true">'+Array.from({length:3},()=>'<div class="admin-skeleton-card"><i></i><b></b><span></span><span></span></div>').join('')+'</div>';
 const params=new URLSearchParams();params.set('limit','500');
 if(activeStatus)params.set('status',activeStatus);
 if($('search').value.trim())params.set('busca',$('search').value.trim());
 try{const data=await api(activeStatus==='delivery_issue'?'/api/admin/orders/delivery-issues':'/api/admin/orders?'+params.toString());orders=Array.isArray(data)?data:[];draw()}
 catch(error){$('orders').innerHTML='<div class="empty">'+esc(error.message)+'</div>';$('count').textContent='Não foi possível carregar os pedidos.'}
 finally{loading=false;$('refresh').disabled=false;$('orders').setAttribute('aria-busy','false')}
}
async function changeStatus(button){
 const card=button.closest('[data-order-id]'),id=card?.dataset.orderId,next=button.dataset.nextStatus;
 const order=orders.find(item=>String(item.id)===String(id));if(!order||!next||button.disabled)return;
 const previous=currentStatus(order),feedback=card.querySelector('.feedback');
 order.operational_status=next;draw();
 const refreshedCard=document.querySelector('[data-order-id="'+CSS.escape(String(id))+'"]');
 const refreshedFeedback=refreshedCard?.querySelector('.feedback');
 if(refreshedFeedback)refreshedFeedback.textContent='Salvando alteração…';
 try{
  const result=await api('/api/admin/orders/'+encodeURIComponent(id)+'/status',{method:'PATCH',body:JSON.stringify({status:next})});
  order.operational_status=result.fulfillment_status||next;
  order.fulfillment_updated_at=result.fulfillment_updated_at||null;
  draw();
  const updatedCard=document.querySelector('[data-order-id="'+CSS.escape(String(id))+'"]');
  if(updatedCard?.querySelector('.feedback'))updatedCard.querySelector('.feedback').textContent='Status atualizado: '+statusLabel(next)+'.';
 }catch(error){
  order.operational_status=previous;draw();
  const failedCard=document.querySelector('[data-order-id="'+CSS.escape(String(id))+'"]');
  if(failedCard?.querySelector('.feedback'))failedCard.querySelector('.feedback').textContent=error.message;
 }
}
function connectOrderRealtime(){
 const token=localStorage.getItem(tokenKey)||'';if(!token)return;
 const scheme=location.protocol==='https:'?'wss:':'ws:';
 const socket=new WebSocket(scheme+'//'+location.host+'/ws',['arruda-admin','auth.'+token]);
 socket.addEventListener('message',event=>{let message;try{message=JSON.parse(event.data)}catch{return}if(message.type==='order:updated'||message.type==='order:created'||message.type==='payment:confirmed')load()});
 socket.addEventListener('close',()=>setTimeout(connectOrderRealtime,3000));
 socket.addEventListener('error',()=>socket.close());
}
async function resolveDeliveryIssue(button){
 const card=button.closest('[data-order-id]'),id=card?.dataset.orderId,action=button.dataset.deliveryAction;if(!id||!action)return;
 let note='';if(action==='manual_resolution'){note=window.prompt('Descreva a resolução manual (obrigatório):')||'';if(!note.trim())return;}
 if(action==='mark_delivered'&&!window.confirm('Confirmar que o pedido foi entregue após contato com o cliente?'))return;
 button.disabled=true;const feedback=card.querySelector('.feedback');if(feedback)feedback.textContent='Salvando resolução…';
 try{await api('/api/admin/orders/'+encodeURIComponent(id)+'/delivery-issue',{method:'PATCH',body:JSON.stringify({action,note})});await load();}
 catch(error){button.disabled=false;if(feedback)feedback.textContent=error.message;}
}
$('orders').addEventListener('click',event=>{const issue=event.target.closest('[data-delivery-action]');if(issue){resolveDeliveryIssue(issue);return;}const button=event.target.closest('[data-next-status]');if(button)changeStatus(button)});
$('refresh').addEventListener('click',load);
$('search').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(load,250)});
document.querySelectorAll('[data-status]').forEach(button=>button.addEventListener('click',()=>{activeStatus=button.dataset.status||'';document.querySelectorAll('[data-status]').forEach(tab=>tab.setAttribute('aria-pressed',String(tab===button)));load()}));
if(!localStorage.getItem(tokenKey)){location.replace('/admin/');return}
connectOrderRealtime();
load();
let refreshTimer=null;
function syncAdminRefresh(){
 if(document.hidden){if(refreshTimer){window.clearInterval(refreshTimer);refreshTimer=null;}return;}
 if(!refreshTimer)refreshTimer=window.setInterval(()=>{if(!document.hidden)load()},30000);
}
document.addEventListener('visibilitychange',syncAdminRefresh);
syncAdminRefresh();
})();
