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
  });

  const mobileQuery = window.matchMedia("(max-width: 767px)");
  const scrim = document.createElement("button");
  scrim.type = "button";
  scrim.className = "sidebar-more-scrim";
  scrim.setAttribute("aria-label", "Fechar menu Mais");
  scrim.hidden = true;

  menu.hidden = true;
  menu.classList.remove("is-open");
  menu.setAttribute("aria-hidden", "true");
  trigger.setAttribute("aria-expanded", "false");
  trigger.setAttribute("aria-controls", menu.id);
  trigger.setAttribute("aria-haspopup", "menu");

  const closeMenu = (returnFocus = false) => {
    menu.hidden = true;
    menu.classList.remove("is-open");
    menu.setAttribute("aria-hidden", "true");
    scrim.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if (returnFocus && mobileQuery.matches) trigger.focus({ preventScroll: true });
  };

  const openMenu = () => {
    if (!mobileQuery.matches) return;
    if (!menu.isConnected) document.body.append(menu);
    if (!scrim.isConnected) document.body.append(scrim);
    menu.hidden = false;
    menu.classList.add("is-open");
    menu.setAttribute("aria-hidden", "false");
    scrim.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    menu.querySelector("a,button")?.focus({ preventScroll: true });
  };

  const setOpen = open => {
    if (open) openMenu();
    else closeMenu();
  };

  const renderLayout = () => {
    closeMenu();
    if (mobileQuery.matches) {
      nav.replaceChildren(home, products, orders, trigger);
      menu.replaceChildren(...menuItems);
      menuItems.forEach(node => node.setAttribute("role", "menuitem"));
      if (!menu.isConnected) document.body.append(menu);
      if (!scrim.isConnected) document.body.append(scrim);
      trigger.hidden = false;
      trigger.removeAttribute("aria-hidden");
    } else {
      nav.replaceChildren(home, products, orders, ...menuItems);
      menuItems.forEach(node => node.removeAttribute("role"));
      menu.hidden = true;
      menu.remove();
      scrim.hidden = true;
      scrim.remove();
      trigger.hidden = true;
      trigger.setAttribute("aria-hidden", "true");
    }
    sidebar.classList.add("admin-nav-ready");
    trigger.classList.toggle("is-active", menuActive.some(Boolean));
  };

  renderLayout();
  if (mobileQuery.addEventListener) mobileQuery.addEventListener("change", renderLayout);
  else mobileQuery.addListener(renderLayout);

  const toggleMenu = event => {
    event.preventDefault();
    event.stopPropagation();
    setOpen(menu.hidden);
  };
  let lastPointerToggle = 0;
  trigger.addEventListener("pointerup", event => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    lastPointerToggle = Date.now();
    toggleMenu(event);
  });
  trigger.addEventListener("click", event => {
    if (Date.now() - lastPointerToggle < 800) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    toggleMenu(event);
  });

  menu.addEventListener("click", event => {
    if (event.target.closest("a,button")) closeMenu();
  });
  scrim.addEventListener("click", () => closeMenu());
  document.addEventListener("pointerdown", event => {
    if (!menu.hidden && !menu.contains(event.target) && !trigger.contains(event.target)) closeMenu();
  }, true);
  document.addEventListener("click", event => {
    if (!menu.hidden && !menu.contains(event.target) && !trigger.contains(event.target)) closeMenu();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !menu.hidden) closeMenu(true);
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
