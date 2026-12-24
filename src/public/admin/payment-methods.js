(()=>{"use strict";
const menu=document.getElementById("adminMoreMenu"),main=document.querySelector(".main");
if(!menu||!main)return;
const nav=document.createElement("button");
nav.type="button";nav.dataset.paymentMethodsNav="";
nav.innerHTML='<span aria-hidden="true">▤</span><span>Pagamento</span>';
menu.insertBefore(nav,menu.querySelector(".logout"));
const view=document.createElement("section");
view.id="paymentMethodsView";view.className="module-view";view.hidden=true;
view.innerHTML='<div class="top"><div><h1>Pagamento</h1><p>Configuração única da loja.</p></div></div><article class="pix-admin-card"><span class="pix-admin-icon" aria-hidden="true">▦</span><div><h2>Pix Nubank PJ</h2><p>Único método de pagamento disponível. O pedido permanece pendente até a conferência manual do crédito no extrato da conta PJ.</p><strong>Ativo · Confirmação manual</strong></div></article><p id="pixAdminFeedback" role="status" aria-live="polite"></p>';
main.append(view);
const style=document.createElement("style");
style.textContent='#paymentMethodsView{padding:8px 0 36px;color:#23140d}#paymentMethodsView .top{margin:0 0 20px}#paymentMethodsView h1{margin:0;font-size:clamp(22px,3vw,30px)}#paymentMethodsView .top p{color:#806e63;font-size:13px}#paymentMethodsView .pix-admin-card{display:flex;align-items:flex-start;gap:16px;padding:20px;border:1px solid #e5d9d0;border-radius:14px;background:#fff;max-width:720px}#paymentMethodsView .pix-admin-icon{display:grid;place-items:center;flex:0 0 46px;height:46px;border-radius:12px;background:#eaf1eb;color:#426d58;font-size:25px}#paymentMethodsView h2{margin:0 0 8px;font-size:17px}#paymentMethodsView p{line-height:1.6;color:#6f5c50;font-size:13px}#paymentMethodsView strong{display:inline-block;margin-top:6px;color:#426d58;font-size:12px}';
document.head.append(style);
function activate(show){view.hidden=!show;for(const child of [...main.children]){if(child===view)continue;if(child.matches(".top")||child.id==="overviewView"||child.id==="productsView"||child.id==="categoriesView"||child.id==="adminModules")child.hidden=show;else if(child.classList.contains("module-view"))child.hidden=show?true:child.hidden;}nav.classList.toggle("active",show);}
nav.addEventListener("click",()=>activate(true));
document.addEventListener("click",e=>{if(e.target.closest("[data-view]")||e.target.closest("[data-module]")){if(!view.hidden)activate(false);}});
})();