(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const node = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = String(text); return el; };
  const track = (name, params) => window.ArrudaAnalytics?.track(name, params);
  const svgNS = "http://www.w3.org/2000/svg";
  function makeStars(rating) {
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 110 20");
    svg.setAttribute("class", "review-stars");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Nota " + rating + " de 5");
    for (let i = 0; i < 5; i++) {
      const star = document.createElementNS(svgNS, "path");
      star.setAttribute("d", "M10 1.2 12.7 7h6.1l-4.8 3.8 1.8 6-5.8-3.5-5.8 3.5 1.8-6L1.2 7h6.1z");
      star.setAttribute("transform", "translate(" + (i * 22) + " 0)");
      star.setAttribute("class", i < Number(rating) ? "is-filled" : "is-empty");
      svg.append(star);
    }
    return svg;
  }
  const formatDate = value => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
  };
  async function load() {
    const offersHost = $("active-offers");
    const reviewsHost = $("customer-reviews");
    if (!offersHost || !reviewsHost) return;
    try {
      const response = await fetch("/api/public/spotlight", { cache: "no-store", credentials: "same-origin" });
      if (!response.ok) return;
      const data = await response.json();
      const offers = Array.isArray(data.offers) ? data.offers : [];
      const reviews = Array.isArray(data.reviews) ? data.reviews : [];
      if (offers.length) {
        const list = node("div", "spotlight-offers-list");
        offers.forEach((offer) => {
          const card = node("article", "spotlight-offer");
          card.append(node("h3", "", offer.title), node("p", "", offer.description), node("p", "spotlight-rule", offer.discount_rule));
          if (offer.coupon_code) card.append(node("span", "spotlight-code", "Cupom: " + offer.coupon_code));
          list.append(card);
          track("view_promotion", { promotion_id: String(offer.id), promotion_name: String(offer.title).slice(0, 80) });
        });
        offersHost.append(list);
        offersHost.hidden = false;
      }
      if (reviews.length) {
        const summary = data.reviewSummary || {};
        const average = Number(summary.average) || 0;
        const total = Number(summary.total) || 0;
        $("customer-reviews-summary").append(makeStars(Math.round(average)), node("strong", "customer-reviews-average", average.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "/5"), node("span", "customer-reviews-total", total + (total === 1 ? " avaliação aprovada" : " avaliações aprovadas")));
        const list = $("customer-reviews-list");
        reviews.forEach((review) => {
          const card = node("article", "customer-review");
          const top = node("div", "customer-review-top");
          top.append(makeStars(review.rating), node("span", "customer-review-rating", Number(review.rating) + "/5"));
          const comment = node("p", "customer-review-comment", review.comment || "Avaliação enviada sem comentário.");
          const verified = node("span", "customer-review-verified", "Compra verificada");
          const check = document.createElementNS(svgNS, "svg");
          check.setAttribute("viewBox", "0 0 16 16"); check.setAttribute("aria-hidden", "true");
          const path = document.createElementNS(svgNS, "path");
          path.setAttribute("d", "m3 8 3.1 3.1L13 4.5"); path.setAttribute("fill", "none"); path.setAttribute("stroke", "currentColor"); path.setAttribute("stroke-width", "1.7"); path.setAttribute("stroke-linecap", "round"); path.setAttribute("stroke-linejoin", "round");
          check.append(path); verified.prepend(check);
          const order = node("div", "customer-review-order");
          order.append(node("strong", "", review.item_summary || "Pedido " + review.order_code), node("span", "", "Pedido " + review.order_code));
          const footer = node("footer", "customer-review-footer");
          footer.append(node("strong", "", review.customer_name || "Cliente"), node("time", "", formatDate(review.created_at)));
          card.append(top, comment, verified, order, footer);
          list.append(card);
        });
        reviewsHost.hidden = false;
      }
    } catch { /* As seções permanecem ocultas se a API estiver indisponível. */ }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", load, { once: true }); else load();
})();