(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const token = () => localStorage.getItem("arruda_admin_token") || "";
  const message = (value) => { $("admin-message").textContent = value; };
  const el = (tag, text, className) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = String(text); if (className) node.className = className; return node; };
  async function api(url, options = {}) {
    const response = await fetch(url, { ...options, cache: "no-store", headers: { Authorization: "Bearer " + token(), ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { if (response.status === 401 || response.status === 403) location.href = "/admin/"; throw new Error(data.erro || "Não foi possível concluir."); }
    return data;
  }
  const formatDate = (value) => value ? new Date(String(value).replace(" ", "T") + (String(value).includes("Z") ? "" : "Z")).toLocaleString("pt-BR") : "—";
  let reviewSettings = { max_featured: 3 };
  async function loadReviewSettings() {
    reviewSettings = await api("/api/admin/reviews/settings");
    $("review-feature-limit").value = String(reviewSettings.max_featured);
  }
  async function loadReviews() {
    const rows = await api("/api/admin/reviews?status=" + encodeURIComponent($("review-filter").value) + "&featured_on_home=" + encodeURIComponent($("featured-filter").value) + "&limit=100");
    const host = $("review-list"); host.replaceChildren();
    if (!rows.length) { host.append(el("p", "Nenhuma avaliação nesta categoria.", "meta")); return; }
    rows.forEach((row) => {
      const item = el("article", undefined, "entry");
      const body = el("div");
      body.append(el("strong", row.customer_name + " · " + row.rating + "/5"), el("span", "Pedido " + row.order_code + " · " + formatDate(row.created_at), "meta"));
      if (row.item_summary) body.append(el("span", "Itens: " + row.item_summary, "meta"));
      if (row.comment) body.append(el("p", row.comment));
      body.append(el("span", "Status: " + row.status + (row.featured_on_home ? " · Exibir no início · Posição " + row.featured_order : ""), "meta"));
      const actions = el("div", undefined, "entry-actions");
      if (row.status !== "approved") actions.append(actionButton("Aprovar", "approve", row.id));
      if (row.status !== "rejected") actions.append(actionButton("Rejeitar", "reject", row.id));
      if (row.status === "approved") {
        const orderLabel = el("label", "Posição", "meta");
        const orderInput = el("input");
        orderInput.type = "number"; orderInput.min = "1"; orderInput.max = String(reviewSettings.max_featured);
        orderInput.value = String(row.featured_order || 1); orderInput.dataset.featureOrder = "true";
        orderInput.setAttribute("aria-label", "Posição da avaliação " + row.id);
        orderInput.style.cssText = "width:68px;min-height:40px;padding:7px;border:1px solid #d9c8bc;border-radius:6px";
        orderLabel.append(orderInput); actions.append(orderLabel);
        actions.append(actionButton(row.featured_on_home ? "Remover do início" : "Exibir no início", "featured", row.id, row.featured_on_home));
      }
      actions.append(actionButton("Excluir", "delete", row.id));
      item.append(body, actions); host.append(item);
    });
  }
  function actionButton(label, action, id, current) { const button = el("button", label, "btn " + (action === "delete" || action === "reject" ? "danger" : "secondary")); button.type = "button"; button.dataset.action = action; button.dataset.id = id; if (current !== undefined) button.dataset.current = String(current); return button; }
  $("review-filter").addEventListener("change", () => loadReviews().catch((e) => message(e.message)));
  $("featured-filter").addEventListener("change", () => loadReviews().catch((e) => message(e.message)));
  $("review-reload").addEventListener("click", () => loadReviews().catch((e) => message(e.message)));
  $("review-feature-limit").addEventListener("change", async () => {
    try {
      reviewSettings = await api("/api/admin/reviews/settings", { method: "PATCH", body: JSON.stringify({ max_featured: Number($("review-feature-limit").value) }) });
      await loadReviews(); message("Limite da seção atualizado.");
    } catch (error) { message(error.message); await loadReviewSettings().catch(() => {}); }
  });
  $("review-list").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]"); if (!button) return;
    const { action, id, current } = button.dataset;
    try {
      if (action === "approve" || action === "reject") await api("/api/admin/reviews/" + id + "/moderation", { method: "PATCH", body: JSON.stringify({ status: action === "approve" ? "approved" : "rejected" }) });
      if (action === "featured") { const position = Number(button.closest(".entry")?.querySelector("[data-feature-order]")?.value || 1); await api("/api/admin/reviews/" + id + "/featured", { method: "PATCH", body: JSON.stringify({ featured_on_home: current !== "true", featured_order: position }) }); }
      if (action === "delete" && !confirm("Excluir esta avaliação permanentemente?")) return;
      if (action === "delete") await api("/api/admin/reviews/" + id, { method: "DELETE" });
      await loadReviews(); message("Curadoria atualizada.");
    } catch (error) { message(error.message); }
  });
  const dateInput = (value) => { if (!value) return ""; const d = new Date(String(value).replace(" ", "T") + "Z"); if (Number.isNaN(d.getTime())) return ""; const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return local.toISOString().slice(0, 16); };
  const sqlDate = (value) => value ? new Date(value).toISOString().slice(0, 19).replace("T", " ") : "";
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
      await api("/api/admin/spotlight-offers/" + id, { method: "DELETE" }); await loadOffers(); message("Oferta excluída.");
    } catch (error) { message(error.message); }
  });
  if (!token()) { location.href = "/admin/"; return; }
  Promise.all([loadReviewSettings(), loadReviews(), loadOffers()]).catch((error) => message(error.message));
})();