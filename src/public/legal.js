(() => {
  const KEY = "cookieConsent";
  const LEGACY_KEY = "arruda_cookie_consent_v1";
  const read = () => {
    try {
      const current = localStorage.getItem(KEY);
      if (current === "accepted" || current === "rejected" || current === "necessary") return current;
      const cookie = document.cookie.split("; ").find((item) => item.startsWith(KEY + "="));
      if (cookie) {
        const value = decodeURIComponent(cookie.split("=").slice(1).join("="));
        if (["accepted", "rejected", "necessary"].includes(value)) return value;
      }
      const legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || "null");
      if (legacy && legacy.necessary === true) return legacy.analytics ? "accepted" : "necessary";
    } catch (error) {
      console.warn("[Cookies] Não foi possível ler a preferência salva:", error);
    }
    return null;
  };
  const save = (choice) => {
    try {
      localStorage.setItem(KEY, choice);
      document.cookie = KEY + "=" + encodeURIComponent(choice) + "; max-age=31536000; path=/; SameSite=Lax";
    } catch (error) {
      console.warn("[Cookies] Não foi possível salvar a preferência:", error);
    }
    window.dispatchEvent(new CustomEvent("arruda:cookie-consent", { detail: { choice } }));
    try {
      let clientRef = localStorage.getItem("arruda_privacy_client_ref");
      if (!/^[0-9a-f-]{36}$/i.test(clientRef || "")) {
        clientRef = crypto.randomUUID();
        localStorage.setItem("arruda_privacy_client_ref", clientRef);
      }
      fetch("/api/privacy/consent", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_ref: clientRef, choice: choice === "accepted" ? "granted" : "denied" })
      }).catch(error => console.warn("[Cookies] Não foi possível sincronizar a preferência:", error));
    } catch (error) {
      console.warn("[Cookies] Não foi possível preparar o registo de preferência:", error);
    }
    render();
  };
  const style = document.createElement("style");
  style.textContent = `

    .cookie-consent{position:fixed;z-index:9998;left:18px;right:18px;bottom:18px;max-width:760px;margin:auto;padding:20px;background:#fff;color:#231710;border:1px solid #b99b87;box-shadow:0 12px 40px #23171030;border-radius:12px;font:14px/1.55 "DM Sans",Arial,sans-serif}
    .cookie-consent h2{margin:0 0 6px;font-size:17px}.cookie-consent p{margin:0 0 12px}
    .cookie-actions{display:flex;flex-wrap:wrap;gap:8px}.cookie-actions button{padding:10px 14px;border:1px solid #231710;border-radius:6px;background:#231710;color:#fff;font-weight:600;cursor:pointer}
    .cookie-actions button.secondary{background:#fff;color:#231710}
    .footer-legal{display:flex;flex-wrap:wrap;justify-content:center;gap:12px;margin:14px auto;font-size:12px}
    .footer-legal a,.footer-legal button{color:inherit;text-decoration:underline;text-underline-offset:3px;background:none;border:0;padding:4px;cursor:pointer;font:inherit}
    .legal-company{padding:18px 0;border-top:1px solid #dfc4b0;margin-top:24px}
    .legal-company p{margin:5px 0}
    :where(a,button,input,select,textarea):focus-visible{outline:3px solid #8a6048;outline-offset:3px}
    @media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;transition:none!important}}
  `;
  document.head.append(style);
  function render(){
    document.querySelector(".cookie-consent")?.remove();
    if(read()) return;
    const box=document.createElement("section");
    box.className="cookie-consent";box.setAttribute("role","dialog");box.setAttribute("aria-modal","false");box.setAttribute("aria-labelledby","cookieTitle");
    box.innerHTML='<h2 id="cookieTitle">Preferências de cookies</h2><p>Utilizamos armazenamento estritamente necessário para guardar sua escolha. Não ativamos analytics ou publicidade neste site sem consentimento. Consulte o <a href="/legal.html#cookies">Aviso de Cookies</a>.</p><div class="cookie-actions"><button type="button" data-cookie-accept>Permitir opcionais</button><button type="button" class="secondary" data-cookie-reject>Rejeitar opcionais</button><button type="button" class="secondary" data-cookie-necessary>Apenas necessários</button><button type="button" class="secondary" data-cookie-close aria-label="Fechar aviso de cookies">Fechar</button></div>';
    document.body.append(box);
    box.querySelector("[data-cookie-accept]").onclick=()=>save("accepted");
    box.querySelector("[data-cookie-reject]").onclick=()=>save("rejected");
    box.querySelector("[data-cookie-necessary]").onclick=()=>save("necessary");
    box.querySelector("[data-cookie-close]").onclick=()=>save("necessary");
  }
  document.addEventListener("click",e=>{if(e.target.closest("[data-cookie-settings]")){localStorage.removeItem(KEY);localStorage.removeItem(LEGACY_KEY);document.cookie=KEY+"=; max-age=0; path=/; SameSite=Lax";render();document.querySelector(".cookie-consent")?.querySelector("button")?.focus();}});
  fetch("/api/empresa/publica").then(r=>r.ok?r.json():null).then(company=>{
    if(!company)return;
    document.querySelectorAll("[data-company-name]").forEach(el=>el.textContent=company.nome_fantasia||"Arruda's Chocolates");
    document.querySelectorAll("[data-company-details]").forEach(el=>{
      const rows=[["Razão social",company.razao_social],["CNPJ",company.cnpj],["Atendimento",company.whatsapp||company.telefone],["E-mail",company.email],["Cidade/UF",company.cidade_uf]].filter(x=>x[1]);
      el.replaceChildren(...rows.map(([label,value])=>{const p=document.createElement("p");const b=document.createElement("strong");b.textContent=label+": ";p.append(b,document.createTextNode(value));return p;}));
    });
    document.querySelectorAll("[data-privacy-contact]").forEach(el=>{
      const contact=company.whatsapp||company.telefone||company.email;
      if(contact)el.textContent=contact;
    });
  }).catch(()=>{});
  const initializeConsent = () => render();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeConsent, { once: true });
  } else {
    initializeConsent();
  }
})();