"use strict";
(() => {
  const sidebar = document.querySelector(".sidebar");
  const nav = sidebar?.querySelector(".nav");
  if (!sidebar || !nav || sidebar.dataset.adminNavInitialized === "true") return;
  sidebar.dataset.adminNavInitialized = "true";

  const path = (location.pathname.endsWith("/") ? location.pathname.slice(0, -1) : location.pathname) || "/";
  const params = new URLSearchParams(location.search);
  const isHome = path === "/admin";
  const view = params.get("view") || "overview";
  const module = params.get("module") || "";

  const icons = {
    home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7M5 9v11h14V9M9 20v-6h6v6"/></svg>',
    products: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 8 8-5 8 5-8 5-8-5ZM4 8v9l8 4 8-4V8M12 13v8"/></svg>',
    orders: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l4 4v14H6zM15 3v5h4M9 12h7M9 16h7"/></svg>',
    categories: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="8" height="7" rx="1.5"/><rect x="13" y="4" width="8" height="7" rx="1.5"/><rect x="3" y="13" width="8" height="7" rx="1.5"/><rect x="13" y="13" width="8" height="7" rx="1.5"/></svg>',
    production: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 9 5-9 5-9-5 9-5ZM3 8v8l9 5 9-5V8M12 13v8"/></svg>',
    company: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 10h.01M15 10h.01M9 14h.01M15 14h.01M10 21v-3h4v3"/></svg>',
    management: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h5M8 16h8"/></svg>',
    pix: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8 12 2.5 2.5L16 9"/></svg>'
  };
  const definitions = [
    {key:"home",selector:'[data-view="overview"],a[href="/admin/"]',label:"Início",href:"/admin/",active:isHome && (!params.has("view") || view==="overview"),primary:true},
    {key:"products",selector:'[data-view="products"],a[href="/admin/?view=products"]',label:"Produtos",href:"/admin/?view=products",active:isHome && view==="products",primary:true},
    {key:"orders",selector:'[data-module="orders"],a[href="/admin/pedidos.html"]',label:"Pedidos",href:"/admin/pedidos.html",active:path==="/admin/pedidos.html",primary:true},
    {key:"categories",selector:'[data-view="categories"],a[href="/admin/?view=categories"]',label:"Categorias",href:"/admin/?view=categories",active:isHome && view==="categories"},
    {key:"production",selector:'[data-module="production"],a[href="/admin/?module=production"]',label:"Produção",href:"/admin/?module=production",active:isHome && module==="production"},
    {key:"company",selector:'[data-module="company"],a[href="/admin/?module=company"]',label:"Dados da empresa",href:"/admin/?module=company",active:isHome && module==="company"},
    {key:"management",selector:".admin-more-link,a[href^='/admin/gestao.html']",label:"Gestão comercial",href:"/admin/gestao.html?tab=coupons",active:path==="/admin/gestao.html"},
    {key:"pix",selector:'a[href="/admin/pix-confirmacao.html"]',label:"Confirmação Pix",href:"/admin/pix-confirmacao.html",active:path==="/admin/pix-confirmacao.html"}
  ];
  const makeLink = item => {
    const link=document.createElement("a");
    link.href=item.href;
    link.innerHTML=(icons[item.key]||"")+'<span></span>';
    link.querySelector("span").textContent=item.label;
    return link;
  };
  const getItem = item => {
    const matches=[...sidebar.querySelectorAll(item.selector)];
    let node=matches.shift()||makeLink(item);
    matches.forEach(extra=>extra.remove());
    if(!isHome && node.tagName!=="A"){
      const replacement=makeLink(item);
      node.replaceWith(replacement);
      node=replacement;
    }
    if(node.tagName==="A")node.href=item.href;
    let span=node.querySelector("span");
    if(!span){span=document.createElement("span");node.append(span);}
    span.textContent=item.label;
    node.title=item.label;
    node.classList.remove("active");
    node.removeAttribute("aria-current");
    if(item.active){node.classList.add("active");node.setAttribute("aria-current","page");}
    return node;
  };
  const items=definitions.map(item=>({...item,node:getItem(item)}));
  const [home,products,orders,categories,production,company,management,pix]=items.map(item=>item.node);

  // Remove links to the old standalone pages; both routes now resolve to Gestão comercial.
  sidebar.querySelectorAll('a[href="/admin/promocoes.html"],a[href="/admin/avaliacoes.html"]').forEach(node=>node.remove());

  let logout=sidebar.querySelector("#logout");
  if(!logout){
    logout=document.createElement("button");
    logout.type="button";logout.id="logout";logout.className="logout";
    logout.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 17l5-5-5-5M15 12H3M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/></svg><span>Sair</span>';
    logout.addEventListener("click",async()=>{
      logout.disabled=true;
      try{await fetch("/api/admin/logout",{method:"POST",credentials:"same-origin",cache:"no-store"});}catch{}
      try{localStorage.removeItem("arruda_admin_token");}catch{}
      location.replace("/admin/login");
    });
  }
  logout.classList.add("menu-logout");

  let menu=sidebar.querySelector(".sidebar-more-menu")||document.createElement("div");
  menu.className="sidebar-more-menu";menu.id="adminMoreMenu";
  menu.setAttribute("aria-label","Mais opções");menu.setAttribute("role","menu");menu.hidden=true;
  const trigger=sidebar.querySelector("[data-admin-more]")||document.createElement("button");
  trigger.type="button";trigger.className="sidebar-more-trigger";trigger.dataset.adminMore="";
  trigger.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg><span>Mais</span>';
  trigger.setAttribute("aria-expanded","false");trigger.setAttribute("aria-controls",menu.id);trigger.setAttribute("aria-haspopup","menu");
  trigger.title="Mais opções";
  const more=[categories,production,company,management,pix];
  const moreActive=items.slice(3).some(item=>item.active);
  trigger.classList.toggle("is-active",moreActive);
  const mobile=window.matchMedia("(max-width: 767px)");
  const scrim=document.createElement("button");
  scrim.type="button";scrim.className="sidebar-more-scrim";scrim.setAttribute("aria-label","Fechar menu Mais");scrim.hidden=true;
  let layout=null;
  const close=restore=>{menu.hidden=true;menu.classList.remove("is-open");menu.setAttribute("aria-hidden","true");scrim.hidden=true;trigger.setAttribute("aria-expanded","false");if(restore&&mobile.matches)trigger.focus({preventScroll:true});};
  const open=()=>{
    if(!mobile.matches)return;
    if(!menu.isConnected)document.body.append(menu);
    if(!scrim.isConnected)document.body.append(scrim);
    menu.hidden=false;menu.classList.add("is-open");menu.setAttribute("aria-hidden","false");
    scrim.hidden=false;trigger.setAttribute("aria-expanded","true");
    menu.querySelector("a,button")?.focus({preventScroll:true});
  };
  const render=()=>{
    if(layout===mobile.matches)return;
    layout=mobile.matches;close(false);
    if(layout){
      nav.replaceChildren(home,products,orders,trigger);
      menu.replaceChildren(...more,logout);
      more.forEach(node=>node.setAttribute("role","menuitem"));logout.setAttribute("role","menuitem");
      if(!menu.isConnected)document.body.append(menu);
      if(!scrim.isConnected)document.body.append(scrim);
      trigger.hidden=false;trigger.removeAttribute("aria-hidden");
    }else{
      nav.replaceChildren(home,products,orders,...more);
      sidebar.append(logout);
      more.forEach(node=>node.removeAttribute("role"));logout.removeAttribute("role");
      menu.remove();scrim.remove();trigger.hidden=true;trigger.setAttribute("aria-hidden","true");
    }
    sidebar.classList.add("admin-nav-ready");
  };
  render();
  mobile.addEventListener?mobile.addEventListener("change",render):mobile.addListener(render);
  trigger.addEventListener("click",event=>{event.preventDefault();event.stopPropagation();menu.hidden?open():close(false);});
  menu.addEventListener("click",event=>{if(event.target.closest("a,button"))close(false);});
  scrim.addEventListener("click",()=>close(false));
  document.addEventListener("pointerdown",event=>{if(!menu.hidden&&!menu.contains(event.target)&&!trigger.contains(event.target))close(false);},true);
  document.addEventListener("keydown",event=>{
    if(event.key==="Escape"&&!menu.hidden)close(true);
    if(!menu.hidden&&(event.key==="ArrowDown"||event.key==="ArrowUp")){
      const links=[...menu.querySelectorAll("a,button")].filter(node=>!node.disabled);
      const index=links.indexOf(document.activeElement);
      if(index>=0){event.preventDefault();links[(index+(event.key==="ArrowDown"?1:links.length-1))%links.length].focus();}
    }
  });
})();