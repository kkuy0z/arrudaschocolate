"use strict";
(() => {
  const sidebar=document.querySelector(".sidebar");
  const nav=sidebar?.querySelector(".nav");
  if(!sidebar||!nav||sidebar.dataset.adminNavInitialized==="true")return;
  sidebar.dataset.adminNavInitialized="true";

  const path=location.pathname.replace(/\/$/,"")||"/";
  const params=new URLSearchParams(location.search);
  const isHome=path==="/admin";
  const view=params.get("view")||"overview";
  const module=params.get("module")||"";
  const icons={
    home:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7M5 9v11h14V9M9 20v-6h6v6"/></svg>',
    products:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 8 8-5 8 5-8 5-8-5ZM4 8v9l8 4 8-4V8M12 13v8"/></svg>',
    orders:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l4 4v14H6zM15 3v5h4M9 12h7M9 16h7"/></svg>',
    categories:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="8" height="7" rx="1.5"/><rect x="13" y="4" width="8" height="7" rx="1.5"/><rect x="3" y="13" width="8" height="7" rx="1.5"/><rect x="13" y="13" width="8" height="7" rx="1.5"/></svg>',
    production:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 9 5-9 5-9-5 9-5ZM3 8v8l9 5 9-5V8M12 13v8"/></svg>',
    company:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 10h.01M15 10h.01M9 14h.01M15 14h.01M10 21v-3h4v3"/></svg>',
    management:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h5M8 16h8"/></svg>',
    pix:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8 12 2.5 2.5L16 9"/></svg>'
  };
  const definitions=[
    {key:"home",label:"Início",href:"/admin/",selector:'[data-view="overview"],a[href="/admin/"]',active:isHome&&((!params.has("view")&&!params.has("module"))||(view==="overview"&&!params.has("module")))},
    {key:"products",label:"Produtos",href:"/admin/?view=products",selector:'[data-view="products"],a[href="/admin/?view=products"]',active:isHome&&view==="products"&&!params.has("module")},
    {key:"orders",label:"Pedidos",href:"/admin/pedidos.html",selector:'[data-module="orders"],a[href="/admin/pedidos.html"]',active:path==="/admin/pedidos.html"},
    {key:"categories",label:"Categorias",href:"/admin/?view=categories",selector:'[data-view="categories"],a[href="/admin/?view=categories"]',active:isHome&&view==="categories"&&!params.has("module")},
    {key:"production",label:"Produção",href:"/admin/?module=production",selector:'[data-module="production"],a[href="/admin/?module=production"]',active:isHome&&module==="production"&&!params.has("view")},
    {key:"company",label:"Dados da empresa",href:"/admin/?module=company",selector:'[data-module="company"],a[href="/admin/?module=company"]',active:isHome&&module==="company"&&!params.has("view")},
    {key:"management",label:"Gestão comercial",href:"/admin/gestao.html?tab=coupons",selector:'.admin-more-link,a[href^="/admin/gestao.html"]',active:path==="/admin/gestao.html"},
    {key:"pix",label:"Confirmação Pix",href:"/admin/pix-confirmacao.html",selector:'a[href="/admin/pix-confirmacao.html"]',active:path==="/admin/pix-confirmacao.html"}
  ];
  const makeLink=item=>{
    const link=document.createElement("a");
    link.href=item.href;
    link.innerHTML=(icons[item.key]||"")+'<span></span>';
    link.querySelector("span").textContent=item.label;
    return link;
  };
  const nodes=definitions.map(item=>{
    const matches=[...sidebar.querySelectorAll(item.selector)];
    let node=matches.shift()||makeLink(item);
    matches.forEach(extra=>extra.remove());
    if(!isHome&&node.tagName!=="A"){
      const replacement=makeLink(item);
      node.replaceWith(replacement);
      node=replacement;
    }
    if(node.tagName==="A")node.href=item.href;
    let label=node.querySelector("span");
    if(!label){label=document.createElement("span");node.append(label);}
    label.textContent=item.label;
    node.title=item.label;
    node.classList.remove("active");
    node.removeAttribute("aria-current");
    if(item.active){node.classList.add("active");node.setAttribute("aria-current","page");}
    return node;
  });

  // As opções antigas passaram a fazer parte da Gestão comercial.
  sidebar.querySelectorAll('a[href="/admin/promocoes.html"],a[href="/admin/avaliacoes.html"]').forEach(node=>node.remove());
  nav.replaceChildren(...nodes);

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
    sidebar.append(logout);
  }
  logout.classList.add("menu-logout");

  nav.addEventListener("click",event=>{
    const selected=event.target.closest("a,button");
    if(!selected||!nav.contains(selected))return;
    nodes.forEach(node=>{node.classList.remove("active");node.removeAttribute("aria-current");});
    selected.classList.add("active");
    if(selected.tagName==="A")selected.setAttribute("aria-current","page");
    else selected.setAttribute("aria-current","page");
  });

  sidebar.classList.add("admin-nav-ready");
})();