(() => {
  "use strict";

  const header = document.querySelector(".site-header");
  if (!header) return;

  // Reaproveita o link já presente na navegação e remove eventuais cópias.
  const accountLinks = [...header.querySelectorAll('a[href="/minha-conta.html"], a[href^="/minha-conta.html?"]')];
  let button = header.querySelector(".storefront-account-button") || accountLinks.shift() || document.createElement("a");

  accountLinks.forEach(link => link.remove());
  button.className = "storefront-account-button";
  button.href = "/minha-conta.html";
  button.setAttribute("aria-label", "Minha conta");
  button.title = "Minha conta";
  button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="8" r="3.5"></circle><path d="M4.8 20c.6-3.7 3.2-5.7 7.2-5.7s6.6 2 7.2 5.7"></path></svg><span>Minha conta</span>';

  const actions = header.querySelector(".header-actions");
  const menuButton = header.querySelector("#mobileMenuToggle, .menu-toggle, .menu-button");
  if (actions && menuButton && menuButton.parentElement === actions) {
    actions.insertBefore(button, menuButton);
  } else if (menuButton && menuButton.parentElement === header) {
    header.insertBefore(button, menuButton.nextSibling);
  } else {
    const nav = header.querySelector("nav");
    if (nav) header.insertBefore(button, nav);
    else header.appendChild(button);
  }

  const style = document.createElement("style");
  style.textContent = `
    .storefront-account-button{
      display:inline-flex;align-items:center;justify-content:center;gap:8px;
      min-width:42px;min-height:42px;padding:0 13px;border:1px solid rgba(35,20,13,.18);
      border-radius:999px;background:#faf6f2;color:#23140d;text-decoration:none;
      font:600 12px/1.1 "DM Sans",Arial,sans-serif;white-space:nowrap;
      transition:background .18s,border-color .18s,transform .18s;
      -webkit-tap-highlight-color:transparent
    }
    .storefront-account-button svg{width:19px;height:19px;flex:0 0 19px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
    .storefront-account-button:hover{background:#f0e7de;border-color:#5e8b7e}
    .storefront-account-button:focus-visible{outline:3px solid rgba(94,139,126,.35);outline-offset:3px}
    .storefront-account-button:active{transform:scale(.97)}
    .header-actions .storefront-account-button{margin-inline:2px}
    @media(max-width:800px){
      .storefront-account-button{width:42px;height:42px;min-width:42px;padding:0;border-radius:50%}
      .storefront-account-button span{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
    }
    @media(max-width:360px){.storefront-account-button{width:40px;height:40px;min-width:40px;min-height:40px}}
    @media(prefers-reduced-motion:reduce){.storefront-account-button{transition:none}}
  `;
  if (!document.querySelector("style[data-storefront-account-style]")) {
    style.dataset.storefrontAccountStyle = "true";
    document.head.appendChild(style);
  }

  fetch("/api/storefront/me", { credentials: "same-origin", headers: { Accept: "application/json" } })
    .then(response => response.ok ? response.json() : null)
    .then(data => {
      if (!data?.cliente) return;
      button.dataset.authenticated = "true";
      button.setAttribute("aria-label", "Minha conta — abrir painel do cliente");
      button.title = "Abrir painel do cliente";
    })
    .catch(() => {});
})();
