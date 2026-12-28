(() => {
  "use strict";

  const create = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined && text !== null) element.textContent = String(text);
    return element;
  };
  const star = (filled) => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "m12 2.8 2.85 5.78 6.38.93-4.62 4.5 1.09 6.35L12 17.36l-5.7 3 1.09-6.35-4.62-4.5 6.38-.93L12 2.8Z");
    path.setAttribute("fill", filled ? "currentColor" : "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.5");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    return svg;
  };

  let activeOverlay = null;
  let previousFocus = null;

  function close() {
    if (!activeOverlay) return;
    if (activeOverlay._escapeHandler) document.removeEventListener("keydown", activeOverlay._escapeHandler);
    activeOverlay.remove();
    activeOverlay = null;
    if (previousFocus?.isConnected) previousFocus.focus();
    previousFocus = null;
  }

  async function open(orderCode, initialRating = 0) {
    const code = String(orderCode || "").trim();
    if (!code) return;
    close();
    previousFocus = document.activeElement;

    const overlay = create("div", "arr-review-overlay");
    overlay.setAttribute("role", "presentation");
    const dialog = create("section", "arr-review-dialog");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "arr-review-title");
    const header = create("header", "arr-review-header");
    const headingWrap = create("div");
    const title = create("h2", "", "Como foi receber seu pedido?");
    title.id = "arr-review-title";
    headingWrap.append(create("span", "arr-review-kicker", "SUA EXPERIÊNCIA"), title);
    const closeButton = create("button", "arr-review-close", "Fechar");
    closeButton.type = "button";
    closeButton.setAttribute("aria-label", "Fechar avaliação");
    closeButton.addEventListener("click", close);
    header.append(headingWrap, closeButton);
    const orderLine = create("p", "arr-review-order", "Pedido " + code);
    const loading = create("p", "arr-review-message", "Verificando seu pedido…");
    loading.setAttribute("role", "status");
    dialog.append(header, orderLine, loading);
    overlay.append(dialog);
    overlay.addEventListener("click", (event) => { if (event.target === overlay) close(); });
    overlay._escapeHandler = onEscape;
    document.addEventListener("keydown", onEscape);
    function onEscape(event) {
      if (event.key === "Escape" && activeOverlay === overlay) {
        document.removeEventListener("keydown", onEscape);
        close();
      }
    }
    document.body.append(overlay);
    activeOverlay = overlay;

    try {
      const check = await fetch("/api/storefront/orders/" + encodeURIComponent(code) + "/review", {
        credentials: "same-origin",
        cache: "no-store"
      });
      const data = await check.json().catch(() => ({}));
      if (activeOverlay !== overlay) return;
      if (!check.ok) throw new Error(data.erro || "Não foi possível validar o pedido.");
      orderLine.textContent = (data.item_summary || "Pedido da loja online") + " · Pedido " + code;
      loading.remove();

      if (data.already_submitted) {
        const done = create("div", "arr-review-done");
        done.append(create("strong", "", "Este pedido já foi avaliado."), create("p", "", "A avaliação foi registrada e seguirá o processo de curadoria da loja."));
        const doneButton = create("button", "arr-review-submit", "Concluir");
        doneButton.type = "button";
        doneButton.addEventListener("click", close);
        dialog.append(done, doneButton);
        doneButton.focus();
        return;
      }

      const form = create("form", "arr-review-form");
      const ratingLabel = create("span", "arr-review-label", "Sua nota");
      const ratingGroup = create("div", "arr-review-stars");
      ratingGroup.setAttribute("role", "group");
      ratingGroup.setAttribute("aria-label", "Selecione uma nota de 1 a 5");
      let rating = Math.max(0, Math.min(5, Number(initialRating) || 0));
      const ratingButtons = [];
      const ratingText = create("span", "arr-review-rating-text", "Selecione de 1 a 5 estrelas");
      const updateStars = () => {
        ratingButtons.forEach((button, index) => {
          const selected = index < rating;
          button.setAttribute("aria-pressed", String(index + 1 === rating));
          button.replaceChildren(star(selected));
        });
        ratingText.textContent = rating ? rating + (rating === 1 ? " estrela" : " estrelas") : "Selecione de 1 a 5 estrelas";
      };
      for (let value = 1; value <= 5; value += 1) {
        const button = create("button", "arr-review-star");
        button.type = "button";
        button.setAttribute("aria-label", value + (value === 1 ? " estrela" : " estrelas"));
        button.setAttribute("aria-pressed", "false");
        button.append(star(false));
        button.addEventListener("click", () => { rating = value; updateStars(); });
        ratingButtons.push(button);
        ratingGroup.append(button);
      }
      updateStars();

      const commentLabel = create("label", "arr-review-label", "Comentário (opcional)");
      const comment = create("textarea", "arr-review-comment");
      comment.minLength = 8;
      comment.maxLength = 500;
      comment.rows = 4;
      comment.placeholder = "Se quiser, conte brevemente como foi sua experiência.";
      commentLabel.append(comment);
      const message = create("p", "arr-review-message");
      message.setAttribute("role", "status");
      message.setAttribute("aria-live", "polite");
      const submit = create("button", "arr-review-submit", "Enviar avaliação");
      submit.type = "submit";
      form.append(ratingLabel, ratingGroup, ratingText, commentLabel, message, submit);
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!rating) {
          message.textContent = "Selecione uma nota antes de enviar.";
          ratingButtons[0].focus();
          return;
        }
        submit.disabled = true;
        message.textContent = "Enviando para curadoria…";
        try {
          const response = await fetch("/api/storefront/reviews", {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ order_code: code, rating, comment: comment.value.trim() })
          });
          const result = await response.json().catch(() => ({}));
          if (activeOverlay !== overlay) return;
          if (!response.ok) throw new Error(result.erro || "Não foi possível enviar a avaliação.");
          form.replaceChildren(
            create("strong", "arr-review-success", "Avaliação enviada."),
            create("p", "arr-review-message", "Obrigado. Seu comentário ficará pendente até a revisão da equipe.")
          );
          const finish = create("button", "arr-review-submit", "Concluir");
          finish.type = "button";
          finish.addEventListener("click", close);
          form.append(finish);
          finish.focus();
        } catch (error) {
          message.textContent = error.message;
          submit.disabled = false;
        }
      });
      dialog.append(form);
      ratingButtons[0].focus();
    } catch (error) {
      loading.textContent = error.message;
      const retryClose = create("button", "arr-review-submit", "Fechar");
      retryClose.type = "button";
      retryClose.addEventListener("click", close);
      dialog.append(retryClose);
      retryClose.focus();
    }
  }


  function invite(orderCode) {
    const code=String(orderCode||"").trim();if(!code)return;
    document.querySelector(".arr-review-toast")?.remove();
    const toast=create("section","arr-review-toast");toast.setAttribute("role","region");toast.setAttribute("aria-live","polite");
    const copy=create("div","arr-review-toast-copy");copy.append(create("strong","","Seu pedido chegou!"),create("span","","Como foi sua experiência?"));
    const stars=create("div","arr-review-toast-stars");stars.setAttribute("role","group");stars.setAttribute("aria-label","Escolha uma nota de 1 a 5 estrelas");let selected=0;const buttons=[];
    const paint=()=>buttons.forEach((button,index)=>{button.setAttribute("aria-pressed",String(index+1===selected));button.replaceChildren(star(index<selected));});
    for(let value=1;value<=5;value++){const button=create("button");button.append(star(false));button.type="button";button.setAttribute("aria-label",value+" "+(value===1?"estrela":"estrelas"));button.setAttribute("aria-pressed","false");button.addEventListener("click",()=>{selected=value;paint();});buttons.push(button);stars.append(button);}
    const actions=create("div","arr-review-toast-actions");const rate=create("button","arr-review-toast-primary","Avaliar pedido");rate.type="button";rate.addEventListener("click",()=>{toast.remove();open(code,selected);});const dismiss=create("button","arr-review-toast-dismiss","Agora não");dismiss.type="button";dismiss.addEventListener("click",()=>toast.remove());actions.append(rate,dismiss);toast.append(copy,stars,actions);document.body.append(toast);
  }

  window.ArrudaReviews = Object.freeze({ open, invite, close });
})();