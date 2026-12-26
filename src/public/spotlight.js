(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const node = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = String(text); return el; };
  const track = (name, params) => window.ArrudaAnalytics?.track(name, params);
  async function load() {
    const offersHost = $("active-offers");
    const reviewsHost = $("customer-reviews");
    if (!offersHost || !reviewsHost) return;
    try {
      const response = await fetch("/api/public/spotlight", { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json();
      const offers = Array.isArray(data.offers) ? data.offers : [];
      const reviews = Array.isArray(data.reviews) ? data.reviews : [];
      if (offers.length) {
        const list = node("div", "spotlight-offers-list");
        offers.forEach((offer) => {
          const card = node("article", "spotlight-offer");
          card.append(node("h3", "", offer.title), node("p", "", offer.description), node("p", "spotlight-rule", offer.discount_rule));
          if (offer.coupon_code) {
            const code = node("span", "spotlight-code", "Cupom: " + offer.coupon_code);
            card.append(code);
          }
          list.append(card);
          track("view_promotion", { promotion_id: String(offer.id), promotion_name: String(offer.title).slice(0, 80) });
        });
        offersHost.append(list);
        offersHost.hidden = false;
      }
      if (reviews.length) {
        const list = node("div", "customer-reviews-list");
        reviews.forEach((review) => {
          const card = node("article", "customer-review");
          const heading = node("div", "customer-review-heading");
          heading.append(node("strong", "", review.customer_name || "Cliente"), node("span", "customer-review-rating", Number(review.rating) + "/5"));
          card.append(heading, node("p", "", review.comment));
          list.append(card);
        });
        reviewsHost.append(list);
        reviewsHost.hidden = false;
      }
    } catch { /* Silent fallback: sections stay hidden and page layout remains unchanged. */ }
  }
  const form = $("review-submit-form");
  if (form) form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = $("review-submit-message");
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    message.textContent = "Enviando para moderação…";
    try {
      const response = await fetch("/api/storefront/reviews", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ order_code: $("review-order-code").value.trim(), rating: Number($("review-rating").value), comment: $("review-comment").value.trim() }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.erro || "Não foi possível enviar a avaliação.");
      const submittedRating = Number($("review-rating").value);
      form.reset();
      message.textContent = "Avaliação enviada. Ela será exibida somente após a moderação.";
      window.dispatchEvent(new CustomEvent("arruda:review-submitted", { detail: { rating: submittedRating } }));
    } catch (error) { message.textContent = error.message; }
    finally { submit.disabled = false; }
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", load, { once: true }); else load();
})();