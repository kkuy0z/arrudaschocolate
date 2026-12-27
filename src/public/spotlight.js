(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const node = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined && text !== null) element.textContent = String(text);
    return element;
  };
  const svgIcon = (kind) => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    if (kind === "star") {
      const path = document.createElementNS(svg.namespaceURI, "path");
      path.setAttribute("d", "M12 2.8l2.82 5.72 6.31.92-4.56 4.45 1.08 6.28L12 17.2l-5.65 2.97 1.08-6.28-4.56-4.45 6.31-.92L12 2.8z");
      path.setAttribute("fill", "currentColor");
      svg.append(path);
    } else {
      const path = document.createElementNS(svg.namespaceURI, "path");
      path.setAttribute("d", "M5 12.5l4.1 4.1L19.5 6.8");
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "currentColor");
      path.setAttribute("stroke-width", "2");
      path.setAttribute("stroke-linecap", "round");
      path.setAttribute("stroke-linejoin", "round");
      svg.append(path);
    }
    return svg;
  };
  const track = (name, params) => window.ArrudaAnalytics?.track(name, params);
  const formatDate = (value) => {
    if (!value) return "";
    const date = new Date(String(value).replace(" ", "T") + (String(value).includes("Z") ? "" : "Z"));
    return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric" }).format(date);
  };
  function renderReviews(section, reviews, summary) {
    if (!reviews.length) return;
    const header = section.querySelector(".customer-reviews-header");
    const summaryNode = section.querySelector("#customer-reviews-summary");
    const list = section.querySelector("#customer-reviews-list");
    const average = Number(summary?.average) || 0;
    const total = Number(summary?.total) || 0;
    summaryNode.textContent = total
      ? average.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " de 5 · " + total + (total === 1 ? " avaliação aprovada" : " avaliações aprovadas")
      : "";
    reviews.forEach((review) => {
      const card = node("article", "customer-review");
      const top = node("div", "customer-review-top");
      const name = node("strong", "customer-review-name", review.customer_initials || review.customer_name || "Cliente");
      const date = node("time", "customer-review-date", formatDate(review.created_at));
      if (review.created_at) {
        const parsedDate = new Date(String(review.created_at).replace(" ", "T") + (String(review.created_at).includes("Z") ? "" : "Z"));
        if (!Number.isNaN(parsedDate.getTime())) date.dateTime = parsedDate.toISOString();
      }
      top.append(name, date);
      const rating = Math.max(1, Math.min(5, Number(review.rating) || 1));
      const stars = node("div", "customer-review-stars");
      stars.setAttribute("role", "img");
      stars.setAttribute("aria-label", "Avaliação: " + rating + " de 5");
      for (let i = 1; i <= 5; i++) {
        const star = svgIcon("star");
        star.classList.toggle("is-muted", i > rating);
        stars.append(star);
      }
      const comment = node("p", "customer-review-comment", review.comment || "Avaliação enviada após o recebimento do pedido.");
      const verified = node("span", "customer-review-verified");
      verified.append(svgIcon("check"), node("span", "", "Compra verificada"));
      const order = node("span", "customer-review-order", [review.item_summary, "Pedido " + review.order_code].filter(Boolean).join(" · "));
      const footer = node("div", "customer-review-footer");
      footer.append(verified, order);
      card.append(top, stars, comment, footer);
      list.append(card);
    });
    section.hidden = false;
  }
  let loading = false;
  async function load() {
    if (loading || document.hidden) return;
    loading = true;
    const offersHost = $("active-offers");
    const reviewsHost = $("customer-reviews");
    if (!offersHost && !reviewsHost) return;
    try {
      const response = await fetch("/api/public/spotlight", { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json();
      const offers = Array.isArray(data.offers) ? data.offers : [];
      if (offersHost) { offersHost.querySelector(".spotlight-offers-list")?.remove(); offersHost.querySelector(".spotlight-empty-state")?.remove(); offersHost.hidden = true; }
      const reviewsList = reviewsHost?.querySelector("#customer-reviews-list");
      if (reviewsList) reviewsList.replaceChildren();
      if (reviewsHost) reviewsHost.hidden = true;
      if (offersHost && offers.length) {
        const list = node("div", "spotlight-offers-list");
        offers.forEach((offer) => {
          const card = node("article", "spotlight-offer");
          const media = node("div", "spotlight-offer-media");
          const image = node("img", "", ""); image.src = offer.image_url || "/assets/destaques/destaque-3.jpg"; image.alt = ""; image.loading = "lazy"; image.decoding = "async"; image.width = 640; image.height = 360; media.append(image);
          media.append(node("span", "spotlight-offer-badge", offer.badge || (offer.discount_type === "percent" ? Number(offer.value).toLocaleString("pt-BR") + "% OFF" : "Oferta especial")));
          const copy = node("div", "spotlight-offer-copy"); copy.append(node("h3", "", offer.title), node("p", "spotlight-description", offer.description), node("p", "spotlight-rule", offer.discount_rule));
          if (offer.ends_at) copy.append(node("small", "spotlight-validity", "Válida até " + formatDate(offer.ends_at)));
          const cta = node("a", "spotlight-offer-cta", "Ver no cardápio"); cta.href = "/cardapio.html#catalogo"; copy.append(cta); card.append(media, copy);
          if (offer.coupon_code) card.append(node("span", "spotlight-code", "Cupom: " + offer.coupon_code));
          list.append(card);
          track("view_promotion", { promotion_id: String(offer.id), promotion_name: String(offer.title).slice(0, 80) });
        });
        offersHost.append(list);
        offersHost.hidden = false;
      } else if (offersHost) {
        offersHost.append(node("p", "spotlight-empty-state", "No momento, não há ofertas vigentes. Consulte o cardápio para conhecer todos os produtos."));
        offersHost.hidden = false;
      } else if (offersHost) {
        offersHost.append(node("p", "spotlight-empty-state", "No momento, não há ofertas vigentes. Consulte o cardápio para conhecer todos os produtos."));
        offersHost.hidden = false;
      }
      if (reviewsHost) renderReviews(reviewsHost, Array.isArray(data.reviews) ? data.reviews : [], data.review_summary || data.reviewSummary || {});
    } catch { /* Seções opcionais permanecem ocultas em caso de falha. */ }
    finally { loading = false; }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", load, { once: true });
  else load();
  // Atualiza após alterações no admin sem exigir reload; uma única rotina e sem listeners duplicados.
  window.setInterval(() => { if (!document.hidden) void load(); }, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void load(); });
})();