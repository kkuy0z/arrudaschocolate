(()=>{"use strict";
const sidebar=document.querySelector(".sidebar");
if(!sidebar||sidebar.dataset.navEnhanced==="true")return;
sidebar.dataset.navEnhanced="true";
const nav=sidebar.querySelector(".nav");if(!nav)return;
const menu=sidebar.querySelector(".sidebar-more-menu")||document.createElement("div");
menu.className="sidebar-more-menu";menu.id="adminMoreMenu";menu.setAttribute("aria-label","Mais opções");menu.setAttribute("role","menu");menu.hidden=true;
const oldTrigger=sidebar.querySelector("[data-admin-more]");
const trigger=oldTrigger||document.createElement("button");trigger.type="button";trigger.className="sidebar-more-trigger";trigger.dataset.adminMore="";trigger.setAttribute("aria-expanded","false");trigger.setAttribute("aria-controls",menu.id);trigger.setAttribute("aria-haspopup","menu");
trigger.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg><span>Mais</span>';
const children=[...nav.children].filter(node=>node!==trigger);
const findPrimary=(kind)=>children.find(node=>kind==="home"?(node.matches('[data-view="overview"]')||node.getAttribute("href")==="/admin/"):kind==="products"?(node.matches('[data-view="products"]')||node.getAttribute("href")==="/admin/?view=products"): (node.matches('[data-module="orders"]')||node.getAttribute("href")==="/admin/pedidos.html"));
const home=findPrimary("home")||document.createElement("a");
if(!home.isConnected){home.href="/admin/";home.innerHTML='<span>Início</span>';}
let products=findPrimary("products");
if(!products){products=document.createElement("a");products.href="/admin/?view=products";products.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m4 8 8-5 8 5-8 5-8-5Z"/><path d="M4 8v9l8 4 8-4V8M12 13v8"/></svg><span>Produtos</span>';products.title="Produtos";}
let orders=findPrimary("orders");
if(!orders){orders=document.createElement("a");orders.href="/admin/pedidos.html";orders.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M6 3h9l4 4v14H6zM15 3v5h4M9 12h7M9 16h7"/></svg><span>Pedidos</span>';orders.title="Pedidos";}
const pinned=[home,products,orders];const view=new URLSearchParams(location.search).get("view");const active=[current==="/admin/"&&(!view||view==="overview"),current==="/admin/"&&view==="products",current==="/admin/pedidos.html"];pinned.forEach((node,index)=>{if(active[index]){node.classList.add("active");node.setAttribute("aria-current","page");}else{node.classList.remove("active");node.removeAttribute("aria-current");}});const overflow=children.filter(node=>!pinned.includes(node));nav.replaceChildren(...pinned,trigger);if(!menu.isConnected)sidebar.append(menu);overflow.forEach(node=>menu.append(node));
const current=location.pathname;
const ensureLink=(label,href)=>{let link=[...menu.querySelectorAll("a")].find(a=>a.textContent.trim().toLowerCase()===label.toLowerCase());if(!link){link=document.createElement("a");link.textContent=label;menu.append(link);}link.href=href;link.setAttribute("role","menuitem");if(current===href.split("?")[0]){link.classList.add("active");link.setAttribute("aria-current","page");}return link;};
let category=menu.querySelector('[data-view="categories"]');
if(category){if(current!=="/admin/"){const a=document.createElement("a");a.href="/admin/?view=categories";a.textContent="Categorias";a.setAttribute("role","menuitem");category.replaceWith(a);}else category.setAttribute("role","menuitem");}else ensureLink("Categorias","/admin/?view=categories");
const management=menu.querySelector(".admin-more-link");if(management){management.href="/admin/gestao.html";management.querySelector("span")&&(management.querySelector("span").textContent="Gestão");management.setAttribute("role","menuitem");if(current==="/admin/gestao.html"){management.classList.add("active");management.setAttribute("aria-current","page");}}else ensureLink("Gestão","/admin/gestao.html");
ensureLink("Promoções","/admin/promocoes.html");ensureLink("Avaliações","/admin/avaliacoes.html");ensureLink("Confirmação Pix","/admin/pix-confirmacao.html");menu.querySelectorAll("a").forEach(link=>{const url=new URL(link.href,location.origin);const active=url.pathname===current&&(!url.search||url.search===location.search);if(active){link.classList.add("active");link.setAttribute("aria-current","page");}else{link.classList.remove("active");link.removeAttribute("aria-current");}});trigger.classList.toggle("active",["/admin/gestao.html","/admin/promocoes.html","/admin/avaliacoes.html","/admin/pix-confirmacao.html"].includes(current));
const logout=sidebar.querySelector("#logout")||document.createElement("button");
if(!logout.id){logout.id="logout";logout.type="button";logout.className="logout";logout.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 17l5-5-5-5"/><path d="M15 12H3"/><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/></svg><span>Sair</span>';}
logout.classList.add("menu-logout");logout.setAttribute("role","menuitem");menu.append(logout);
if(!logout.dataset.logoutBound&&!["/admin/","/admin/gestao.html"].includes(current)){logout.dataset.logoutBound="true";logout.addEventListener("click",async()=>{logout.disabled=true;try{await fetch("/api/admin/logout",{method:"POST",credentials:"same-origin",cache:"no-store"});}catch(error){}try{localStorage.removeItem("arruda_admin_token");}catch(error){}location.replace("/admin/login");});}
const setOpen=open=>{menu.hidden=!open;menu.classList.toggle("is-open",open);trigger.setAttribute("aria-expanded",String(open));if(open)menu.querySelector("a,button")?.focus({preventScroll:true});};
trigger.addEventListener("click",event=>{event.preventDefault();event.stopPropagation();setOpen(menu.hidden);});
menu.addEventListener("click",event=>{if(event.target.closest("a"))setOpen(false);});
document.addEventListener("click",event=>{if(!sidebar.contains(event.target))setOpen(false);});
document.addEventListener("keydown",event=>{if(event.key==="Escape"&&!menu.hidden){setOpen(false);trigger.focus({preventScroll:true});}});
})();