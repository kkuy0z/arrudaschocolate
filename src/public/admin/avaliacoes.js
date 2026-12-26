(() => {
  "use strict";
  const collapseAdminItem = async function collapseAdminItem(element){
 if(!element)return;
 if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){element.remove();return;}
 const height=Math.max(1,element.getBoundingClientRect().height);
 element.style.setProperty('--admin-collapse-height',height+'px');
 element.classList.add('admin-collapse');
 await new Promise(resolve=>requestAnimationFrame(()=>{element.classList.add('is-collapsing');setTimeout(resolve,190);}));
 element.remove();
}
  const $ = (id) => document.getElementById(id);
  const message = (value) => { $("admin-message").textContent = value; };
  const successMessage = (value) => { message(value); const icon=document.createElementNS("http://www.w3.org/2000/svg","svg");icon.setAttribute("viewBox","0 0 20 20");icon.setAttribute("aria-hidden","true");icon.classList.add("admin-success-check");const path=document.createElementNS("http://www.w3.org/2000/svg","path");path.setAttribute("d","M3.5 10.5 8 15l8.5-10");icon.append(path);$("admin-message").prepend(icon); };
  const el = (tag, text, className) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = String(text); if (className) node.className = className; return node; };
  async function api(url, options = {}) {
    const response = await fetch(url, { ...options, cache: "no-store", credentials: "same-origin", headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { if (response.status === 401 || response.status === 403) location.href = "/admin/"; throw new Error(data.erro || "Não foi possível concluir."); }
    return data;
  }
  const formatDate = (value) => value ? new Date(String(value).replace(" ", "T") + (String(value).includes("Z") ? "" : "Z")).toLocaleString("pt-BR") : "—";
  async function loadReviews() {
    const host = $("review-list"); host.classList.add("is-loading"); host.setAttribute("aria-busy", "true");
    try {
      const rows = await api("/api/admin/reviews?status=" + encodeURIComponent($("review-filter").value) + "&limit=100");
      host.replaceChildren();
      if (!rows.length) { host.append(el("p", "Nenhuma avaliação nesta categoria.", "meta empty-state")); return; }
      rows.forEach((row) => {
        const item = el("article", undefined, "entry");
        const body = el("div");
        body.append(el("strong", row.customer_name + " · " + row.rating + "/5"), el("span", "Pedido " + row.order_code + (row.item_summary ? " · " + row.item_summary : "") + " · " + formatDate(row.created_at), "meta"), el("p", row.comment || "Sem comentário"), el("span", "Status: " + row.status + (row.featured_on_home ? " · Exibida no início" : ""), "meta"));
        const actions = el("div", undefined, "entry-actions");
        if (row.status !== "approved") actions.append(actionButton("Aprovar", "approve", row.id));
        if (row.status !== "rejected") actions.append(actionButton("Rejeitar", "reject", row.id));
        if (row.status === "approved") {
          actions.append(actionButton(row.featured_on_home ? "Remover destaque" : "Mostrar no início", "featured", row.id, row.featured_on_home));
          const orderInput = el("input"); orderInput.type = "number"; orderInput.min = "1"; orderInput.max = "6"; orderInput.value = String(row.featured_order || 0); orderInput.dataset.order = "true"; orderInput.setAttribute("aria-label", "Ordem de exibição"); orderInput.style.cssText = "width:76px;min-height:40px;padding:6px;border:1px solid #d9c8bc;border-radius:6px";
          actions.append(orderInput, actionButton("Salvar ordem", "order", row.id, row.featured_on_home));
        }
        actions.append(actionButton("Excluir", "delete", row.id));
        item.append(body, actions); host.append(item);
      });
    } finally { host.classList.remove("is-loading"); host.removeAttribute("aria-busy"); host.classList.add("is-loaded"); }
  }
  function actionButton(label, action, id, current) { const button = el("button", label, "btn " + (action === "delete" || action === "reject" ? "danger" : "secondary")); button.type = "button"; button.dataset.action = action; button.dataset.id = id; if (action === "delete") button.dataset.holdConfirm = "true"; if (current !== undefined) button.dataset.current = String(current); return button; }
  $("review-filter").addEventListener("change", () => { const host=$("review-list"); host.setAttribute("aria-busy","true"); host.classList.add("is-loading"); loadReviews().catch((e) => message(e.message)).finally(()=>{host.removeAttribute("aria-busy");host.classList.remove("is-loading");}); });
  $("review-reload").addEventListener("click", (event) => { const button=event.currentTarget, label=button.textContent; button.disabled=true; button.textContent="Atualizando…"; const host=$("review-list"); host.setAttribute("aria-busy","true"); host.classList.add("is-loading"); loadReviews().catch((e) => message(e.message)).finally(()=>{button.disabled=false;button.textContent=label;host.removeAttribute("aria-busy");host.classList.remove("is-loading");}); });
  function bindHoldToConfirm(container) {
    const states = new WeakMap();
    const restore = (button, state) => { button.textContent = state.label; button.removeAttribute("aria-busy"); };
    const start = (button) => {
      if (states.has(button)) return;
      const state = { label: button.textContent, complete: false, timer: null };
      states.set(button, state); button.textContent = "Segure por 1 s"; button.setAttribute("aria-busy", "true");
      state.timer = window.setTimeout(() => { state.complete = true; button.textContent = "Solte para confirmar"; }, 900);
    };
    const finish = (button, cancel = false) => {
      const state = states.get(button); if (!state) return;
      window.clearTimeout(state.timer);
      if (cancel) { restore(button, state); states.delete(button); }
      else if (!state.complete) restore(button, state);
    };
    container.addEventListener("pointerdown", (event) => { const button = event.target.closest("button[data-hold-confirm]"); if (!button || button.disabled) return; start(button); try { button.setPointerCapture(event.pointerId); } catch (_) {} });
    container.addEventListener("pointerup", (event) => { const button = event.target.closest("button[data-hold-confirm]"); if (button) finish(button); });
    container.addEventListener("pointercancel", (event) => { const button = event.target.closest("button[data-hold-confirm]"); if (button) finish(button, true); });
    container.addEventListener("keydown", (event) => { const button = event.target.closest("button[data-hold-confirm]"); if (button && !button.disabled && (event.key === " " || event.key === "Enter")) start(button); });
    container.addEventListener("keyup", (event) => { const button = event.target.closest("button[data-hold-confirm]"); if (button && (event.key === " " || event.key === "Enter")) finish(button); });
    container.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-hold-confirm]"); if (!button) return;
      const state = states.get(button);
      if (!state?.complete) { event.preventDefault(); event.stopImmediatePropagation(); if (state) restore(button, state); states.delete(button); message("Mantenha pressionado por 1 segundo para confirmar."); return; }
      restore(button, state); states.delete(button);
    });
  }
  bindHoldToConfirm($("review-list"));
  $("review-list").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]"); if (!button) return;
    const { action, id, current } = button.dataset;
    try {
      if (action === "approve" || action === "reject") await api("/api/admin/reviews/" + id + "/moderation", { method: "PATCH", body: JSON.stringify({ status: action === "approve" ? "approved" : "rejected" }) });
      if (action === "featured" || action === "order") {
        const orderInput = button.closest(".entry")?.querySelector("[data-order]");
        await api("/api/admin/reviews/" + id + "/featured", { method: "PATCH", body: JSON.stringify({ featured_on_home: action === "featured" ? current !== "true" : current === "true", featured_order: Number(orderInput?.value || 0) }) });
      }
      
      if (action === "delete") { await api("/api/admin/reviews/" + id, { method: "DELETE" }); await collapseAdminItem(button.closest(".entry")); }
      await loadReviews(); successMessage("Curadoria atualizada.");
    } catch (error) { message(error.message); }
  });
  // Os campos datetime-local representam America/Sao_Paulo, independentemente do fuso do computador.
  const saoPauloParts = (date) => Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(date).filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  const dateInput = (value) => {
    if (!value) return "";
    const date = new Date(String(value).replace(" ", "T") + (String(value).includes("Z") ? "" : "Z"));
    if (Number.isNaN(date.getTime())) return "";
    const parts = saoPauloParts(date);
    return parts.year + "-" + parts.month + "-" + parts.day + "T" + parts.hour + ":" + parts.minute;
  };
  const sqlDate = (value) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(value || ""));
    if (!match) return "";
    const [, year, month, day, hour, minute] = match;
    const wallClockAsUtc = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
    let utcMillis = wallClockAsUtc;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const parts = saoPauloParts(new Date(utcMillis));
      const representedAsUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
      utcMillis = wallClockAsUtc - (representedAsUtc - Math.floor(utcMillis / 1000) * 1000);
    }
    const date = new Date(utcMillis);
    if (Number.isNaN(date.getTime())) return "";
    return date.toISOString().slice(0, 19).replace("T", " ");
  };
  const clearForm = () => { $("offer-form").reset(); $("offer-id").value = ""; $("offer-priority").value = "0"; $("offer-active").value = "true"; $("offer-form-title").textContent = "Cadastrar oferta ou cupom"; };
  const payload = () => ({ title: $("offer-title").value.trim(), description: $("offer-description").value.trim(), coupon_code: $("offer-coupon").value.trim(), discount_rule: $("offer-rule").value.trim(), priority: Number($("offer-priority").value), starts_at: sqlDate($("offer-start").value), ends_at: sqlDate($("offer-end").value), active: $("offer-active").value === "true" });
  let offers = [];
  async function loadOffers() {
    offers = await api("/api/admin/spotlight-offers");
    const host = $("offer-list"); host.replaceChildren();
    if (!offers.length) { host.append(el("p", "Nenhuma oferta cadastrada.", "meta")); return; }
    offers.forEach((row) => {
      const item = el("article", undefined, "entry"), body = el("div"), actions = el("div", undefined, "entry-actions");
      body.append(el("strong", row.title), el("p", row.description), el("span", [row.discount_rule, row.coupon_code ? "Cupom " + row.coupon_code : "", row.active ? "Ativa" : "Inativa", "Prioridade " + row.priority].filter(Boolean).join(" · "), "meta"), el("span", formatDate(row.starts_at) + " até " + formatDate(row.ends_at), "meta"));
      actions.append(actionButton("Editar", "edit-offer", row.id), actionButton("Excluir", "delete-offer", row.id));
      item.append(body, actions); host.append(item);
    });
  }
  // A aba Gestão comercial usa o formulário novo (offerForm/offerList), controlado por promocoes.js.
  // Este bloco legado só deve inicializar na página antiga de avaliações.
  if ($("offer-form") && $("offer-list")) {
    $("offer-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        const id = $("offer-id").value, body = JSON.stringify(payload());
        await api(id ? "/api/admin/spotlight-offers/" + id : "/api/admin/spotlight-offers", { method: id ? "PUT" : "POST", body });
        clearForm(); await loadOffers(); message("Oferta salva.");
      } catch (error) { message(error.message); }
    });
    $("offer-clear").addEventListener("click", clearForm);
    $("offer-list").addEventListener("click", async (event) => {
      const button = event.target.closest("button[data-action]"); if (!button) return;
      const { action, id } = button.dataset;
      try {
        if (action === "edit-offer") {
          const row = offers.find((item) => String(item.id) === id); if (!row) return;
          $("offer-id").value = row.id; $("offer-title").value = row.title; $("offer-description").value = row.description; $("offer-coupon").value = row.coupon_code || ""; $("offer-rule").value = row.discount_rule; $("offer-priority").value = row.priority; $("offer-start").value = dateInput(row.starts_at); $("offer-end").value = dateInput(row.ends_at); $("offer-active").value = row.active ? "true" : "false"; $("offer-form-title").textContent = "Editar oferta"; window.scrollTo({ top: 0, behavior: "smooth" }); return;
        }
        if (action === "delete-offer" && !confirm("Excluir esta oferta?")) return;
        await api("/api/admin/spotlight-offers/" + id, { method: "DELETE" }); await collapseAdminItem(button.closest(".entry")); await loadOffers(); successMessage("Oferta excluída.");
      } catch (error) { message(error.message); }
    });
  
  }
  loadReviews().catch((error) => message(error.message));
  if ($("offer-form") && $("offer-list")) loadOffers().catch((error) => message(error.message));
})();