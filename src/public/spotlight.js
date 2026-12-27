(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const node = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined && text !== null) element.textContent = String(text).replace(/\\{1,2}r\\{1,2}n|\\{1,2}n|\\{1,2}r/g, "\n");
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
    return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric", timeZone: "America/Sao_Paulo" }).format(date);
  };
  function renderReviews(section, reviews, summary) {
    if (!reviews.length) return;
    const header = section.querySelector(".customer-reviews-header");
    const summaryNode = section.querySelector("#customer-reviews-summary");
    const list = section.querySelector("#customer-reviews-list");
    // A seção pode existir em páginas sem o markup completo de avaliações.
    // Não interrompe o restante do destaque por ausência desses elementos.
    if (!summaryNode || !list) return;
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
  const money = (value) => Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const shortDate = (value) => formatDate(value).replace(" de ", " ").replace(".", "");
  const couponDismissKey = "arruda_coupon_banner_dismissed";
  function renderCoupon(section, coupons) {
    section.querySelector(".spotlight-coupon-banner")?.remove();
    section.querySelector(".spotlight-coupon-placeholder")?.remove();
    let dismissed = false;
    try { dismissed = sessionStorage.getItem(couponDismissKey) === "1"; } catch {}
    const coupon = coupons.find((item) => item && item.code);
    if (!coupon || dismissed) return;

    const banner = node("div", "spotlight-coupon-banner");
    banner.setAttribute("aria-label", "Cupom ativo");
    const discount = coupon.type === "percent"
      ? Number(coupon.value).toLocaleString("pt-BR") + "% OFF"
      : money(coupon.value) + " OFF";
    banner.append(node("strong", "spotlight-coupon-value", discount));

    const codeWrap = node("div", "spotlight-coupon-code-wrap");
    codeWrap.append(node("span", "spotlight-coupon-code-label", "Código"), node("strong", "spotlight-coupon-code", coupon.code));
    const copyButton = node("button", "spotlight-coupon-copy-button", "Copiar");
    copyButton.type = "button";
    copyButton.addEventListener("click", async () => {
      try {
        if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(coupon.code);
        else {
          const field = node("textarea", "spotlight-copy-fallback");
          field.value = coupon.code; field.setAttribute("readonly", ""); document.body.append(field); field.select();
          const copied = document.execCommand("copy"); field.remove(); if (!copied) throw new Error("copy");
        }
        showCouponToast(banner, "Código copiado: " + coupon.code);
      } catch {
        showCouponToast(banner, "Não foi possível copiar. Selecione o código para copiar.", true);
      }
    });
    codeWrap.append(copyButton);

    const validity = node("small", "spotlight-coupon-validity", coupon.expires_at
      ? "Até " + shortDate(coupon.expires_at)
      : "Por tempo limitado");
    const close = node("button", "spotlight-coupon-close", "×");
    close.type = "button";
    close.setAttribute("aria-label", "Ocultar cupom nesta sessão");
    close.addEventListener("click", () => {
      try { sessionStorage.setItem(couponDismissKey, "1"); } catch {}
      banner.remove();
    });

    banner.append(codeWrap, validity, close);
    const promo = section.querySelector(".spotlight-promo-content");
    const headingEnd = section.querySelector(".spotlight-section-subtitle")?.nextSibling || section.firstChild;
    section.insertBefore(banner, promo || headingEnd);
  }
  function showCouponToast(section, message, error = false) {
    let toast = section.querySelector(".spotlight-coupon-toast");
    if (!toast) { toast = node("div", "spotlight-coupon-toast"); toast.setAttribute("role", "status"); toast.setAttribute("aria-live", "polite"); section.append(toast); }
    toast.textContent = message; toast.classList.toggle("is-error", error); toast.hidden = false;
    let timer = 0;
    const dismiss = () => { window.clearTimeout(timer); timer = window.setTimeout(() => { toast.hidden = true; }, 3200); };
    const pause = () => window.clearTimeout(timer);
    toast.onpointerenter = pause; toast.onpointerleave = dismiss; toast.onfocusin = pause; toast.onfocusout = dismiss;
    dismiss();
  }
  function appendOfferPrices(host, offer) {
    const originalRaw = offer.original_price ?? offer.compare_at_price ?? offer.originalPrice ?? offer.preco_original;
    const currentRaw = offer.current_price ?? offer.sale_price ?? offer.currentPrice ?? offer.preco_promocional;
    const original = Number(originalRaw), current = Number(currentRaw);
    const validDiscount = originalRaw !== null && originalRaw !== undefined &&
      currentRaw !== null && currentRaw !== undefined &&
      Number.isFinite(original) && Number.isFinite(current) && original > current && current > 0;
    const row = node("div", "spotlight-price-row");
    if (validDiscount) {
      const percent = Math.round((1 - current / original) * 100);
      row.setAttribute("aria-label", "De " + money(original) + " por " + money(current) + ". Economia de " + percent + "%.");
      const oldGroup = node("span", "spotlight-price-before");
      oldGroup.append(node("span", "spotlight-price-caption", "De"), node("del", "spotlight-price-old", money(original)));
      const currentGroup = node("span", "spotlight-price-now");
      currentGroup.append(node("span", "spotlight-price-current-label", "Por"), node("strong", "spotlight-price-current", money(current)));
      row.append(oldGroup, currentGroup, node("span", "spotlight-price-saving", percent + "% OFF"));
    } else if (Number.isFinite(current) && current > 0) {
      row.setAttribute("aria-label", "Preço: " + money(current));
      row.append(node("strong", "spotlight-price-current", money(current)));
    }
    if (row.childNodes.length) host.append(row);
  }
  function renderOfferCard(offer, index) {
    const card = node("article", "spotlight-offer-card");
    const media = node("div", "spotlight-offer-media");
    const image = node("img", "spotlight-offer-image", "");
    image.src = offer.image_url || "/assets/destaques/destaque-3.jpg";
    image.alt = offer.title ? String(offer.title) : "Oferta da Arruda's Chocolates";
    image.loading = "lazy"; image.decoding = "async"; image.width = 640; image.height = 800;
    media.append(image);
    media.append(node("span", "spotlight-offer-badge", offer.badge || (offer.discount_type === "percent" ? Number(offer.value).toLocaleString("pt-BR") + "% OFF" : "Oferta especial")));
    const shade = node("div", "spotlight-offer-shade");
    const copy = node("div", "spotlight-offer-copy");
    copy.append(node("h3", "", offer.title || "Oferta especial"));
    copy.append(node("p", "spotlight-description", offer.description || "Uma seleção especial para aproveitar."));
    if (Number(offer.current_price) > 0) appendOfferPrices(copy, offer);
    else if (offer.discount_rule) copy.append(node("p", "spotlight-rule", offer.discount_rule));
    if (offer.ends_at) copy.append(node("small", "spotlight-validity", "Até " + shortDate(offer.ends_at)));
    const cta = node("a", "spotlight-offer-cta", "Ver no cardápio");
    cta.href = "/cardapio.html#catalogo";
    copy.append(cta);
    media.append(shade, copy);
    card.append(media);
    card.dataset.offerIndex = String(index);
    track("view_promotion", { promotion_id: String(offer.id), promotion_name: String(offer.title || "Oferta especial").slice(0, 80) });
    return card;
  }
  function renderOffers(section, offers) {
    section.querySelector(".spotlight-promo-content")?.remove();
    section.querySelector(".spotlight-loading-placeholder")?.remove();
    const content = node("div", "spotlight-promo-content");
    if (!offers.length) {
      content.append(node("p", "spotlight-empty-state", "No momento, não há ofertas vigentes. Consulte o cardápio para conhecer nossos doces, chocolates e encomendas."));
      section.append(content); section.hidden = false; return;
    }
    const featured = node("div", "spotlight-featured");
    const carousel = node("div", "spotlight-banner-carousel");
    const trackNode = node("div", "spotlight-banner-track");
    const controls = node("div", "spotlight-banner-controls");
    const prev = node("button", "spotlight-carousel-arrow", "Anterior"); prev.type = "button"; prev.setAttribute("aria-label", "Ver oferta anterior");
    const next = node("button", "spotlight-carousel-arrow", "Próxima"); next.type = "button"; next.setAttribute("aria-label", "Ver próxima oferta");
    const dots = node("div", "spotlight-carousel-dots"); dots.setAttribute("role", "group"); dots.setAttribute("aria-label", "Selecionar oferta em destaque");
    let active = 0;
    const slides = offers.slice(0, 3).map((offer, index) => {
      const slide = node("article", "spotlight-banner-slide");
      const image = node("img", "spotlight-banner-image"); image.src = offer.image_url || "/assets/destaques/destaque-3.jpg"; image.alt = ""; image.loading = index === 0 ? "eager" : "lazy"; image.decoding = "async"; image.width = 1200; image.height = 520;
      const shade = node("div", "spotlight-banner-shade");
      const text = node("div", "spotlight-banner-copy"); text.append(node("span", "spotlight-banner-kicker", offer.badge || "Destaque da casa"), node("h3", "", offer.title), node("p", "", offer.description || (Number(offer.current_price) > 0 ? "Uma condição especial para aproveitar." : offer.discount_rule || "Conheça a condição especial.")));
      if (Number(offer.current_price) > 0) appendOfferPrices(text, offer);
      const cta = node("a", "spotlight-banner-cta", "Ver oferta"); cta.href = "/cardapio.html#catalogo"; text.append(cta);
      slide.append(image, shade, text); slide.setAttribute("aria-roledescription", "slide"); slide.setAttribute("aria-label", (index + 1) + " de " + Math.min(offers.length, 3)); trackNode.append(slide);
      const dot = node("button", "spotlight-carousel-dot"); dot.type = "button"; dot.setAttribute("aria-label", "Mostrar oferta " + (index + 1)); dot.addEventListener("click", () => show(index)); dots.append(dot);
      return slide;
    });
    const show = (index) => { active = (index + slides.length) % slides.length; trackNode.style.transform = "translateX(-" + (active * 100) + "%)"; dots.querySelectorAll("button").forEach((dot, i) => { dot.classList.toggle("is-active", i === active); dot.setAttribute("aria-current", i === active ? "true" : "false"); }); };
    prev.addEventListener("click", () => show(active - 1)); next.addEventListener("click", () => show(active + 1));
    controls.append(prev, dots, next); carousel.append(trackNode, controls); featured.append(carousel);
    // Mantém apenas o carrossel em destaque; remove a lista repetida de cards promocionais.
    content.append(featured);
    section.append(content); section.hidden = false; show(0);
  }
  let loading = false;
  async function load() {
    const offersHost = $("active-offers"), reviewsHost = $("customer-reviews");
    if (loading || document.hidden || (!offersHost && !reviewsHost)) return;
    loading = true;
    try {
      const response = await fetch("/api/public/spotlight", { cache: "no-store", headers: { "Cache-Control": "no-cache" } });
      if (!response.ok) return;
      const data = await response.json();
      if (offersHost) {
        renderCoupon(offersHost, Array.isArray(data.coupons) ? data.coupons : []);
        renderOffers(offersHost, Array.isArray(data.offers) ? data.offers : []);
      }
      if (reviewsHost) {
        const reviewsList = reviewsHost.querySelector("#customer-reviews-list");
        if (reviewsList) reviewsList.replaceChildren();
        reviewsHost.hidden = true;
        renderReviews(reviewsHost, Array.isArray(data.reviews) ? data.reviews : [], data.review_summary || data.reviewSummary || {});
      }
      if (offersHost) offersHost.setAttribute("aria-busy", "false");
    } catch { /* Conteúdo promocional é complementar; mantém o restante da loja disponível. */ }
    finally { loading = false; }
  }
  // O script usa defer: o HTML já foi analisado. Inicia o fetch sem aguardar
  // DOMContentLoaded, mantendo o primeiro paint independente da API.
  void load();
  // Atualiza após alterações no admin sem exigir reload; uma única rotina e sem listeners duplicados.
  window.setInterval(() => { if (!document.hidden) void load(); }, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void load(); });
})();