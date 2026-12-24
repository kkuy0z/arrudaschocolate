(() => {
  "use strict";

  const header = document.querySelector(".site-header");
  if (!header) return;

  const accountLinks = [...header.querySelectorAll('a[href="/minha-conta.html"], a[href^="/minha-conta.html?"]')];
  accountLinks.forEach(link => link.remove());

  const actions = header.querySelector(".header-actions");
  const existing = header.querySelector(".storefront-account-button");
  const button = existing || document.createElement("button");
  button.type = "button";
  button.className = "storefront-account-button";
  button.setAttribute("aria-label", "Minha conta");
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", "false");
  button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="8" r="3.5"></circle><path d="M4.8 20c.6-3.7 3.2-5.7 7.2-5.7s6.6 2 7.2 5.7"></path></svg>';

  const menuButton = header.querySelector("#mobileMenuToggle, .menu-toggle, .menu-button");
  if (!existing) {
    if (actions && menuButton && menuButton.parentElement === actions) actions.insertBefore(button, menuButton);
    else if (menuButton && menuButton.parentElement === header) header.insertBefore(button, menuButton.nextSibling);
    else if (actions) actions.appendChild(button);
    else {
      const nav = header.querySelector("nav");
      if (nav) header.insertBefore(button, nav);
      else header.appendChild(button);
    }
  }

  const style = document.createElement("style");
  style.dataset.storefrontAccountStyle = "true";
  style.textContent = `
    .storefront-account-button{
      display:inline-flex;align-items:center;justify-content:center;
      width:44px;height:44px;min-width:44px;min-height:44px;padding:0;
      border:1px solid rgba(35,20,13,.18);border-radius:50%;
      background:#faf6f2;color:#23140d;cursor:pointer;
      transition:background .18s,border-color .18s,transform .18s;
      -webkit-tap-highlight-color:transparent;touch-action:manipulation
    }
    .storefront-account-button svg{width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
    .storefront-account-button:hover{background:#f0e7de;border-color:#5e8b7e}
    .storefront-account-button:focus-visible{outline:3px solid rgba(94,139,126,.35);outline-offset:3px}
    .storefront-account-button:active{transform:scale(.97)}
    .header-actions .storefront-account-button{margin-inline:2px}
    .storefront-account-menu{
      position:fixed;z-index:2147483000;width: min(224px, calc(100vw - 16px));
      padding:6px;background:#fff;border:1px solid #e8dfd5;border-radius:13px;
      box-shadow:0 12px 34px rgba(35,20,13,.18),0 2px 7px rgba(35,20,13,.08);
      color:#23140d;font:500 13px/1.35 "DM Sans",Arial,sans-serif;
      transform-origin:top right;animation:storefront-menu-in .14s ease-out
    }
    .storefront-account-menu[hidden]{display:none}
    .storefront-account-menu button,.storefront-account-menu a{
      box-sizing:border-box;display:flex;align-items:center;gap:11px;width:100%;
      min-height:48px;padding:0 12px;border:0;border-radius:9px;background:transparent;
      color:#23140d;text-align:left;text-decoration:none;font:600 13px/1.3 "DM Sans",Arial,sans-serif;
      cursor:pointer;touch-action:manipulation
    }
    .storefront-account-menu button:hover,.storefront-account-menu a:hover{background:#faf6f2}
    .storefront-account-menu button:focus-visible,.storefront-account-menu a:focus-visible{outline:2px solid #5e8b7e;outline-offset:-2px}
    .storefront-account-menu svg{width:18px;height:18px;flex:0 0 18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
    .storefront-account-menu .storefront-menu-separator{height:1px;margin:5px 4px;background:#e8dfd5}
    .storefront-account-menu .storefront-logout{color:#6d3429}
    .storefront-account-menu button:disabled{opacity:.55;cursor:wait}
    @keyframes storefront-menu-in{from{opacity:0;transform:translateY(-4px) scale(.985)}to{opacity:1;transform:translateY(0) scale(1)}}
    @media(prefers-reduced-motion:reduce){.storefront-account-button,.storefront-account-menu{transition:none;animation:none}}
  `;
  document.head.appendChild(style);

  const menu = document.createElement("div");
  menu.className = "storefront-account-menu";
  menu.id = "storefront-account-menu";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Menu da conta");
  menu.hidden = true;
  menu.innerHTML = `
    <a href="/minha-conta.html" role="menuitem" data-account-panel>
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="1.2"></rect><rect x="13.5" y="3.5" width="7" height="7" rx="1.2"></rect><rect x="3.5" y="13.5" width="7" height="7" rx="1.2"></rect><rect x="13.5" y="13.5" width="7" height="7" rx="1.2"></rect></svg>
      <span>Meu painel</span>
    </a>
    <div class="storefront-menu-separator" role="separator"></div>
    <button class="storefront-logout" type="button" role="menuitem" data-account-logout>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 17l5-5-5-5M15 12H3"></path><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"></path></svg>
      <span>Sair da conta</span>
    </button>
  `;
  document.body.appendChild(menu);

  const session = window.ArrudaCustomerSession = {
    status: "checking",
    authenticated: false,
    customer: null,
    checkedAt: 0,
    httpStatus: 0,
    refresh: checkSession
  };

  async function checkSession() {
    session.httpStatus = 0;
    try {
      const response = await fetch("/api/storefront/me", {
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store"
      });
      session.httpStatus = response.status;
      if (response.status === 401) {
        session.status = "anonymous";
        session.authenticated = false;
        session.customer = null;
      } else if (response.ok) {
        const data = await response.json();
        session.status = data?.cliente ? "authenticated" : "unknown";
        session.authenticated = Boolean(data?.cliente);
        session.customer = data?.cliente || null;
      } else {
        throw new Error("Não foi possível verificar a sessão.");
      }
    } catch (error) {
      session.status = "unknown";
      session.authenticated = false;
      session.customer = null;
      console.warn("Arruda's Chocolates: falha ao verificar sessão.", error);
    }
    session.checkedAt = Date.now();
    button.dataset.authenticated = session.authenticated ? "true" : "false";
    button.setAttribute("aria-label", session.authenticated ? "Minha conta — abrir menu" : "Minha conta — entrar ou cadastrar");
    button.title = session.authenticated ? "Abrir menu da conta" : "Minha conta";
    window.dispatchEvent(new CustomEvent("arruda:session-change", { detail: { authenticated: session.authenticated, customer: session.customer, status: session.status } }));
    return session.status;
  }

  function positionMenu() {
    const rect = button.getBoundingClientRect();
    const width = Math.min(224, window.innerWidth - 16);
    const right = Math.max(8, window.innerWidth - rect.right);
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, window.innerWidth - right - width));
    menu.style.top = Math.min(window.innerHeight - 112, rect.bottom + 8) + "px";
    menu.style.left = left + "px";
  }

  function closeMenu(returnFocus = false) {
    if (menu.hidden) return;
    menu.hidden = true;
    button.setAttribute("aria-expanded", "false");
    if (returnFocus) button.focus();
  }

  function openMenu() {
    positionMenu();
    menu.hidden = false;
    button.setAttribute("aria-expanded", "true");
    menu.querySelector("[data-account-panel]").focus({ preventScroll: true });
  }

  button.addEventListener("click", async () => {
    if (session.status === "checking" || session.status === "unknown") {
      button.disabled = true;
      const status = await checkSession();
      button.disabled = false;
      if (status === "unknown") {
        button.title = "Não foi possível verificar sua sessão. Tente novamente.";
        return;
      }
    }
    if (!session.authenticated) {
      window.location.assign("/minha-conta.html");
      return;
    }
    if (menu.hidden) openMenu();
    else closeMenu();
  });

  menu.querySelector("[data-account-panel]").addEventListener("click", () => closeMenu());
  menu.querySelector("[data-account-logout]").addEventListener("click", async event => {
    const logoutButton = event.currentTarget;
    if (logoutButton.disabled) return;
    logoutButton.disabled = true;
    logoutButton.querySelector("span").textContent = "Saindo…";
    try {
      const response = await fetch("/api/storefront/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: { Accept: "application/json" }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.encerrada !== true) throw new Error(data.erro || "Não foi possível encerrar sua sessão.");
      try { localStorage.removeItem("arruda_customer"); } catch {}
      try { sessionStorage.removeItem("arruda_customer"); } catch {}
      session.status = "anonymous";
      session.authenticated = false;
      session.customer = null;
      window.dispatchEvent(new CustomEvent("arruda:session-change", { detail: { authenticated: false, customer: null, status: "anonymous" } }));
      closeMenu();
      window.location.replace("/minha-conta.html?logout=1");
    } catch (error) {
      logoutButton.disabled = false;
      logoutButton.querySelector("span").textContent = "Sair da conta";
      console.error("Arruda's Chocolates: falha ao sair.", error);
      window.alert(error.message || "Não foi possível sair agora. Tente novamente.");
    }
  });

  document.addEventListener("pointerdown", event => {
    if (!menu.hidden && !menu.contains(event.target) && !button.contains(event.target)) closeMenu();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !menu.hidden) closeMenu(true);
  });
  window.addEventListener("resize", () => { if (!menu.hidden) positionMenu(); });
  window.addEventListener("scroll", () => { if (!menu.hidden) closeMenu(); }, true);

  checkSession();
})();
