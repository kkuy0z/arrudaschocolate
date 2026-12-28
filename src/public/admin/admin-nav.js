"use strict";
(() => {
  const sidebar = document.querySelector(".sidebar");
  const nav = sidebar?.querySelector(".nav");
  if (!sidebar || !nav || sidebar.dataset.adminNavInitialized === "true") return;
  sidebar.dataset.adminNavInitialized = "true";

  const path = location.pathname.replace(/\/$/, "") || "/";
  const params = new URLSearchParams(location.search);
  const isHome = path === "/admin";
  const view = params.get("view") || "overview";
  const module = params.get("module") || "";

  const icons = {
    home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7M5 9v11h14V9M9 20v-6h6v6"/></svg>',
    products: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 8 8-5 8 5-8 5-8-5ZM4 8v9l8 4 8-4V8M12 13v8"/></svg>',
    orders: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l4 4v18H6zM15 3v5h4M9 12h7M9 16h7"/></svg>',
    categories: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="8" height="7" rx="1.5"/><rect x="13" y="4" width="8" height="7" rx="1.5"/><rect x="3" y="13" width="8" height="7" rx="1.5"/><rect x="13" y="13" width="8" height="7" rx="1.5"/></svg>',
    production: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21V9l6 4V9l6 4V6l6 3v12H3Z"/><path d="M7 17h2m3 0h2m3 0h2"/></svg>',
    company: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 10h.01M15 10h.01M9 14h.01M15 14h.01M10 21v-3h4v3"/></svg>',
    management: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h5M8 16h8"/></svg>',
    more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg>',
    logout: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 17l5-5-5-5M15 12H3M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/></svg>'
  };

  const definitions = [
    { key: "home", label: "Início", href: "/admin/", selector: '[data-view="overview"],a[href="/admin/"]', active: isHome && ((!params.has("view") && !params.has("module")) || (view === "overview" && !params.has("module"))) },
    { key: "products", label: "Produtos", href: "/admin/?view=products", selector: '[data-view="products"],a[href="/admin/?view=products"]', active: isHome && view === "products" && !params.has("module") },
    { key: "orders", label: "Pedidos", href: "/admin/pedidos.html", selector: '[data-module="orders"],a[href="/admin/pedidos.html"]', active: path === "/admin/pedidos.html" },
    { key: "categories", label: "Categorias", href: "/admin/?view=categories", selector: '[data-view="categories"],a[href="/admin/?view=categories"]', active: isHome && view === "categories" && !params.has("module") },
    { key: "production", label: "Produção", href: "/admin/?module=production", selector: '[data-module="production"],a[href="/admin/?module=production"]', active: isHome && module === "production" && !params.has("view") },
    { key: "company", label: "Dados da empresa", href: "/admin/?module=company", selector: '[data-module="company"],a[href="/admin/?module=company"]', active: isHome && module === "company" && !params.has("view") },
    { key: "management", label: "Gestão comercial", href: "/admin/gestao.html?tab=coupons", selector: '.admin-more-link,a[href^="/admin/gestao.html"]', active: path === "/admin/gestao.html" }
  ];

  const makeItem = item => {
    const node = document.createElement(isHome ? "button" : "a");
    if (isHome) {
      if (item.key === "home" || item.key === "products" || item.key === "categories") node.dataset.view = item.key === "home" ? "overview" : item.key;
      else if (item.key === "orders") node.dataset.module = "orders";
      else if (item.key === "production" || item.key === "company") node.dataset.module = item.key;
    } else {
      node.href = item.href;
    }
    node.innerHTML = icons[item.key] + "<span></span>";
    return node;
  };

  const items = definitions.map(item => {
    const matches = [...sidebar.querySelectorAll(item.selector)];
    let node = matches.shift() || makeItem(item);
    matches.forEach(extra => extra.remove());
    if (!isHome && node.tagName !== "A") {
      const replacement = makeItem(item);
      node.replaceWith(replacement);
      node = replacement;
    }
    if (node.tagName === "A") node.href = item.href;
    let label = node.querySelector("span");
    if (!label) { label = document.createElement("span"); node.append(label); }
    label.textContent = item.label;
    node.title = item.label;
    node.classList.remove("active");
    node.removeAttribute("aria-current");
    if (item.active) {
      node.classList.add("active");
      node.setAttribute("aria-current", "page");
    }
    return node;
  });

  sidebar.querySelectorAll('a[href="/admin/promocoes.html"],a[href="/admin/avaliacoes.html"],a[href="/admin/pix-confirmacao.html"]').forEach(node => node.remove());
  nav.replaceChildren(...items.slice(0, 3));

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "sidebar-more-trigger";
  trigger.id = "adminMoreTrigger";
  trigger.setAttribute("aria-controls", "adminMoreMenu");
  trigger.setAttribute("aria-expanded", "false");
  trigger.innerHTML = icons.more + '<span>Mais</span>';

  const menu = document.createElement("div");
  menu.className = "sidebar-more-menu";
  menu.id = "adminMoreMenu";
  menu.setAttribute("aria-label", "Mais opções");
  items.slice(3).forEach(item => menu.append(item));

  let logout = sidebar.querySelector("#logout");
  if (!logout) {
    logout = document.createElement("button");
    logout.type = "button";
    logout.id = "logout";
    logout.className = "logout";
    logout.innerHTML = icons.logout + "<span>Sair</span>";
    logout.addEventListener("click", async () => {
      logout.disabled = true;
      try { await fetch("/api/admin/logout", { method: "POST", credentials: "same-origin", cache: "no-store" }); } catch {}
      try { localStorage.removeItem("arruda_admin_token"); } catch {}
      location.replace("/admin/login");
    });
  }
  let logoutLabel = logout.querySelector("span");
  if (!logoutLabel) { logoutLabel = document.createElement("span"); logout.append(logoutLabel); }
  logoutLabel.textContent = "Sair";
  logout.title = "Sair";
  logout.classList.remove("active");
  logout.removeAttribute("aria-current");
  let scrim = sidebar.querySelector(".sidebar-more-scrim") || document.querySelector(".sidebar-more-scrim");
  if (!scrim) {
    scrim = document.createElement("button");
    scrim.type = "button";
    scrim.className = "sidebar-more-scrim";
    scrim.hidden = true;
    scrim.setAttribute("aria-label", "Fechar menu");
    sidebar.append(scrim);
  }

  const closeMenu = () => {
    menu.classList.remove("is-open");
    trigger.classList.remove("is-active");
    trigger.setAttribute("aria-expanded", "false");
    scrim.hidden = true;
  };
  const openMenu = () => {
    menu.classList.add("is-open");
    trigger.classList.add("is-active");
    trigger.setAttribute("aria-expanded", "true");
    scrim.hidden = false;
  };

  trigger.addEventListener("click", () => menu.classList.contains("is-open") ? closeMenu() : openMenu());
  scrim.addEventListener("click", closeMenu);
  document.addEventListener("keydown", event => { if (event.key === "Escape") closeMenu(); });
  document.addEventListener("click", event => {
    if (!menu.classList.contains("is-open")) return;
    if (!sidebar.contains(event.target)) closeMenu();
  });

  // Em notebook e telas grandes, todos os atalhos ficam visíveis diretamente.
  // O botão "Mais" e o menu recolhido existem somente no layout mobile.
  const mobileLayout = window.matchMedia("(max-width: 767px)");
  const renderNavigation = () => {
    closeMenu();
    if (mobileLayout.matches) {
      menu.replaceChildren(...items.slice(3), logout);
      nav.replaceChildren(...items.slice(0, 3), trigger, menu);
      sidebar.append(scrim);
      scrim.hidden = true;
      return;
    }
    menu.replaceChildren();
    trigger.remove();
    menu.remove();
    scrim.remove();
    nav.replaceChildren(...items);
    sidebar.append(logout);
  };

  renderNavigation();
  mobileLayout.addEventListener("change", renderNavigation);
  sidebar.classList.add("admin-nav-ready");
})();