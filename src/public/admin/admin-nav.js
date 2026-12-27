"use strict";
(() => {
  const current = location.pathname;
  const params = new URLSearchParams(location.search);
  const isAdminHome = current === "/admin/" || current === "/admin";
  const view = params.get("view") || "";
  const module = params.get("module") || "";
  const sidebar = document.querySelector(".sidebar");
  if (!sidebar) return;

  const nav = sidebar.querySelector(".nav");
  if (!nav) return;

  const menu = sidebar.querySelector(".sidebar-more-menu") || document.createElement("div");
  menu.className = "sidebar-more-menu";
  menu.id = "adminMoreMenu";
  menu.setAttribute("aria-label", "Mais opções");
  menu.setAttribute("role", "menu");
  menu.hidden = true;

  const allItems = [...nav.children, ...menu.children];
  const findItem = selector => allItems.find(node => node.matches?.(selector)) || null;
  const makeIcon = kind => {
    const icons = {
      home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m3 10 9-7 9 7"/><path d="M5 9v11h14V9M9 20v-6h6v6"/></svg>',
      products: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m4 8 8-5 8 5-8 5-8-5Z"/><path d="M4 8v9l8 4 8-4V8M12 13v8"/></svg>',
      orders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M6 3h9l4 4v14H6zM15 3v5h4M9 12h7M9 16h7"/></svg>',
      categories: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="4" width="8" height="7" rx="1.5"/><rect x="13" y="4" width="8" height="7" rx="1.5"/><rect x="3" y="13" width="8" height="7" rx="1.5"/><rect x="13" y="13" width="8" height="7" rx="1.5"/></svg>',
      production: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="M3 8v8l9 5 9-5V8M12 13v8"/></svg>',
      company: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 10h.01M15 10h.01M9 14h.01M15 14h.01M10 21v-3h4v3"/></svg>',
      management: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h5M8 16h8"/></svg>',
      promotions: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M20 12 12 20 3 11V4h7zM7.5 7.5h.01M12 8l4 4"/></svg>',
      reviews: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z"/></svg>',
      pix: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8 12 2.5 2.5L16 9"/></svg>',
      logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M10 17l5-5-5-5M15 12H3M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/></svg>'
    };
    return icons[kind] || "";
  };
  const makeLink = (label, href, kind) => {
    const link = document.createElement("a");
    link.href = href;
    link.innerHTML = makeIcon(kind) + "<span></span>";
    link.querySelector("span").textContent = label;
    link.title = label;
    return link;
  };
  const label = (node, text) => {
    let span = node.querySelector("span");
    if (!span) {
      span = document.createElement("span");
      node.append(span);
    }
    span.textContent = text;
    node.title = text;
    return node;
  };
  const setRoute = (node, href) => {
    if (node instanceof HTMLAnchorElement) node.href = href;
    return node;
  };
  const getOrCreate = (selector, text, href, icon) => {
    let node = findItem(selector);
    if (!node) node = makeLink(text, href, icon);
    label(node, text);
    setRoute(node, href);
    if (!isAdminHome && node.tagName === "BUTTON") {
      const replacement = makeLink(text, href, icon);
      node.replaceWith(replacement);
      node = replacement;
    }
    return node;
  };

  const home = getOrCreate('[data-view="overview"],a[href="/admin/"]', "Início", "/admin/", "home");
  const products = getOrCreate('[data-view="products"],a[href="/admin/?view=products"]', "Produtos", "/admin/?view=products", "products");
  const orders = getOrCreate('[data-module="orders"],a[href="/admin/pedidos.html"]', "Pedidos", "/admin/pedidos.html", "orders");

  const trigger = sidebar.querySelector("[data-admin-more]") || document.createElement("button");
  trigger.type = "button";
  trigger.className = "sidebar-more-trigger";
  trigger.dataset.adminMore = "";
  trigger.setAttribute("aria-expanded", "false");
  trigger.setAttribute("aria-controls", menu.id);
  trigger.setAttribute("aria-haspopup", "menu");
  trigger.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg><span>Mais</span>';
  trigger.title = "Mais opções";

  const category = getOrCreate('[data-view="categories"],a[href="/admin/?view=categories"]', "Categorias", "/admin/?view=categories", "categories");
  const production = getOrCreate('[data-module="production"],a[href="/admin/?module=production"]', "Produção", "/admin/?module=production", "production");
  const company = getOrCreate('[data-module="company"],a[href="/admin/?module=company"]', "Dados da empresa", "/admin/?module=company", "company");
  const management = getOrCreate(".admin-more-link,a[href^='/admin/gestao.html']", "Gestão", "/admin/gestao.html", "management");
  const promotions = getOrCreate('a[href="/admin/promocoes.html"]', "Promoções", "/admin/promocoes.html", "promotions");
  const reviews = getOrCreate('a[href="/admin/avaliacoes.html"]', "Avaliações", "/admin/avaliacoes.html", "reviews");
  const pix = getOrCreate('a[href="/admin/pix-confirmacao.html"]', "Confirmação Pix", "/admin/pix-confirmacao.html", "pix");

  let logout = sidebar.querySelector("#logout") || allItems.find(node => node.id === "logout");
  const hadLogout = Boolean(logout);
  if (!logout) {
    logout = document.createElement("button");
    logout.type = "button";
    logout.id = "logout";
    logout.className = "logout";
    logout.innerHTML = makeIcon("logout") + "<span>Sair</span>";
  }
  label(logout, "Sair");
  logout.classList.add("menu-logout");
  if (!hadLogout && !logout.dataset.navLogoutBound) {
    logout.dataset.navLogoutBound = "true";
    logout.addEventListener("click", async () => {
      logout.disabled = true;
      try { await fetch("/api/admin/logout", { method: "POST", credentials: "same-origin", cache: "no-store" }); } catch {}
      try { localStorage.removeItem("arruda_admin_token"); } catch {}
      location.replace("/admin/login");
    });
  }


  const primaryActive = [
    isAdminHome && (!view || view === "overview"),
    isAdminHome && view === "products",
    current === "/admin/pedidos.html"
  ];
  [home, products, orders].forEach((node, index) => {
    node.classList.toggle("active", primaryActive[index]);
    if (primaryActive[index]) node.setAttribute("aria-current", "page");
    else node.removeAttribute("aria-current");
  });

  const menuItems = [category, production, company, management, promotions, reviews, pix, logout];
  const menuActive = [
    isAdminHome && view === "categories",
    isAdminHome && module === "production",
    isAdminHome && module === "company",
    current === "/admin/gestao.html",
    current === "/admin/promocoes.html",
    current === "/admin/avaliacoes.html",
    current === "/admin/pix-confirmacao.html",
    false
  ];
  menuItems.forEach((node, index) => {
    node.classList.toggle("active", menuActive[index]);
    if (menuActive[index]) node.setAttribute("aria-current", "page");
    else node.removeAttribute("aria-current");
    node.setAttribute("role", "menuitem");
  });

  nav.replaceChildren(home, products, orders, trigger);
  menu.replaceChildren(...menuItems);
  if (!menu.isConnected) sidebar.append(menu);
  menu.hidden = true;
  sidebar.classList.add("admin-nav-ready");
  trigger.classList.toggle("is-active", menuActive.slice(3, 7).some(Boolean) || menuActive[0] || menuActive[1] || menuActive[2]);

  const style = document.createElement("style");
  style.id = "admin-nav-runtime-fix";
  style.textContent = `
    .sidebar,.admin-app>.sidebar,#app>.sidebar{overflow:visible!important;isolation:isolate!important}
    #app>.sidebar .nav,.admin-app>.sidebar .nav,.sidebar .nav{display:flex!important;overflow:hidden!important;overflow-x:hidden!important;overflow-y:hidden!important;scrollbar-width:none!important}
    #app>.sidebar .nav::-webkit-scrollbar,.sidebar .nav::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}
    #app>.sidebar [data-admin-more],.admin-app>.sidebar [data-admin-more],.sidebar [data-admin-more]{display:flex!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;width:auto!important;min-width:40px!important;min-height:48px!important}
    #app>.sidebar .sidebar-more-menu,.admin-app>.sidebar .sidebar-more-menu,.sidebar .sidebar-more-menu{display:flex!important;position:absolute!important;z-index:10000!important;left:calc(100% + 10px)!important;right:auto!important;top:12px!important;bottom:auto!important;width:280px!important;max-width:calc(100vw - 32px)!important;max-height:calc(100dvh - 32px)!important;overflow-y:auto!important;overflow-x:hidden!important;scrollbar-width:none!important;-ms-overflow-style:none!important;flex-direction:column!important;gap:4px!important;padding:8px!important;background:var(--admin-panel,#FAF6F2)!important;color:#23140D!important;border:1px solid rgba(35,20,13,.22)!important;border-radius:15px!important;box-shadow:0 14px 36px rgba(20,10,4,.24)!important}
    .sidebar .sidebar-more-menu::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}
    #app>.sidebar .sidebar-more-menu[hidden],.admin-app>.sidebar .sidebar-more-menu[hidden],.sidebar .sidebar-more-menu[hidden]{display:none!important}
    .sidebar .sidebar-more-menu :is(a,button){display:flex!important;align-items:center!important;justify-content:flex-start!important;gap:12px!important;min-height:44px!important;flex:0 0 44px!important;width:100%!important;min-width:0!important;padding:8px 12px!important;color:#23140D!important;background:transparent!important;border:1px solid transparent!important;border-radius:10px!important;font:650 13px/1.25 "DM Sans",Arial,sans-serif!important;text-align:left!important;white-space:nowrap!important;word-break:keep-all!important;overflow-wrap:normal!important;hyphens:none!important}
    #app>.sidebar .sidebar-more-menu :is(a,button),#app>.sidebar .sidebar-more-menu :is(a,button) span,#app>.sidebar .sidebar-more-menu .admin-more-link,#app>.sidebar .sidebar-more-menu .admin-more-link span,.sidebar .sidebar-more-menu :is(a,button),.sidebar .sidebar-more-menu :is(a,button) span{display:inline!important;width:auto!important;white-space:nowrap!important;word-break:keep-all!important;overflow-wrap:normal!important;hyphens:none!important;text-overflow:clip!important}
    .sidebar .sidebar-more-menu :is(a,button):is(:hover,:focus-visible,.active,[aria-current="page"]){background:#493323!important;color:#FFFFFF!important;border-color:#C7A35B!important}
    .sidebar .sidebar-more-menu :is(a,button):focus-visible,.sidebar [data-admin-more]:focus-visible{outline:3px solid #8A633E!important;outline-offset:3px!important}
    @media(max-width:650px){
      .admin-app>.sidebar,#app>.sidebar,.sidebar{position:relative!important;inset:auto!important;width:calc(100% - 20px)!important;height:76px!important;min-height:76px!important;margin:8px 10px 14px!important;padding:8px 9px!important;display:flex!important;flex-direction:row!important;align-items:center!important;gap:7px!important;overflow:visible!important}
      .sidebar .sidebar-brand{width:40px!important;min-width:40px!important;flex:0 0 40px!important;margin:0!important}
      #app>.sidebar .nav,.admin-app>.sidebar .nav,.sidebar .nav{display:flex!important;flex:1 1 auto!important;min-width:0!important;min-height:52px!important;height:52px!important;flex-direction:row!important;justify-content:space-between!important;gap:2px!important;overflow:hidden!important}
      .sidebar .nav :is(a,button),.sidebar .sidebar-more-trigger{display:flex!important;flex:1 1 0!important;width:auto!important;min-width:38px!important;max-width:none!important;height:52px!important;min-height:48px!important;padding:4px 1px!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;white-space:nowrap!important}
      .sidebar .nav :is(a,button) span,.sidebar .sidebar-more-trigger span{font-size:8px!important;white-space:nowrap!important;overflow:visible!important;text-overflow:clip!important;word-break:keep-all!important;overflow-wrap:normal!important}
      #app>.sidebar .sidebar-more-menu,.admin-app>.sidebar .sidebar-more-menu,.sidebar .sidebar-more-menu{left:auto!important;right:0!important;top:calc(100% + 8px)!important;bottom:auto!important;width:min(280px,calc(100vw - 36px))!important;max-height:min(64vh,480px)!important}
    }
    @media(prefers-reduced-motion:reduce){.sidebar .nav,.sidebar .nav *,.sidebar .sidebar-more-menu,.sidebar .sidebar-more-menu *,.sidebar [data-admin-more]{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
  `;
  document.head.append(style);

  const setOpen = open => {
    menu.hidden = !open;
    menu.classList.toggle("is-open", open);
    trigger.setAttribute("aria-expanded", String(open));
    if (open) menu.querySelector("a,button")?.focus({ preventScroll: true });
  };
  trigger.addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();
    setOpen(menu.hidden);
  });
  menu.addEventListener("click", event => {
    if (event.target.closest("a,button")) setOpen(false);
  });
  document.addEventListener("click", event => {
    if (!sidebar.contains(event.target)) setOpen(false);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !menu.hidden) {
      setOpen(false);
      trigger.focus({ preventScroll: true });
    }
    if (!menu.hidden && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      const items = [...menu.querySelectorAll("a,button")].filter(item => !item.disabled);
      const index = items.indexOf(document.activeElement);
      if (items.length && index >= 0) {
        event.preventDefault();
        items[(index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
      }
    }
  });
})();
