/* ==================================================
   ARRUDA'S CHOCOLATES
   SCRIPT.JS — FUNCIONALIDADES DA PÁGINA INICIAL
================================================== */

document.addEventListener("DOMContentLoaded", () => {
  /* =========================================
     NAVEGAÇÃO RESPONSIVA
  ========================================= */
  const siteHeader = document.querySelector("#site-header");
  const menuToggle = document.querySelector(".menu-toggle");
  const mainNavigation = document.querySelector("#main-navigation");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  if (siteHeader) {
    const closeMobileMenu = (restoreFocus = false) => {
      const wasOpen = siteHeader.classList.contains("menu-open");
      siteHeader.classList.remove("menu-open");
      menuToggle?.setAttribute("aria-expanded", "false");
      menuToggle?.setAttribute("aria-label", "Abrir menu");
      if (restoreFocus && wasOpen) menuToggle?.focus();
    };

    menuToggle?.addEventListener("click", () => {
      const opening = menuToggle.getAttribute("aria-expanded") !== "true";
      siteHeader.classList.toggle("menu-open", opening);
      menuToggle.setAttribute("aria-expanded", String(opening));
      menuToggle.setAttribute("aria-label", opening ? "Fechar menu" : "Abrir menu");
    });

    mainNavigation?.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => closeMobileMenu(false));
    });

    document.addEventListener("click", (event) => {
      if (!siteHeader.contains(event.target)) closeMobileMenu(false);
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeMobileMenu(true);
    });

    // A barra permanece acessível em qualquer posição da página.
    let ticking = false;
    window.addEventListener("scroll", () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        siteHeader.classList.toggle("header-scrolled", window.scrollY > 18);
        siteHeader.classList.remove("header-hidden");
        ticking = false;
      });
    }, { passive: true });

    siteHeader.classList.remove("header-hidden");
  }

  /* =========================================
     ANIMAÇÕES DE ENTRADA AO ROLAR
  ========================================= */

  const revealTargets = document.querySelectorAll(
    "#categorias .catalog-heading, .catalog-record, .destaques-header, .gallery-wrapper, .order-copy, .order-notes, .process-heading, .process-step, .process-detail, #contato > h1, #contato > h2, .contact-card, .delivery-header, .delivery-card"
  );

  if (reduceMotion.matches || !("IntersectionObserver" in window)) {
    revealTargets.forEach((element) => element.classList.add("is-revealed"));
  } else {
    const revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-revealed");
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -35px 0px" });

    revealTargets.forEach((element, index) => {
      element.classList.add("reveal-on-scroll");
      element.style.transitionDelay = (Math.min(index % 4, 3) * 75) + "ms";
      revealObserver.observe(element);
    });
  }

  /* =========================================
     1. CARROSSEL INFINITO
  ========================================= */

  const gallery = document.querySelector(".gallery");
  const prevButton = document.querySelector("#prev");
  const nextButton = document.querySelector("#next");

  if (gallery && prevButton && nextButton) {
    const originalCells = Array.from(gallery.querySelectorAll(".gallery-cell"));

    if (originalCells.length > 0) {
      const track = document.createElement("div");
      track.className = "gallery-track";

      // Clones para criar a continuidade entre o último e o primeiro card.
      const firstClone = originalCells[0].cloneNode(true);
      const lastClone = originalCells[originalCells.length - 1].cloneNode(true);

      firstClone.classList.add("gallery-clone");
      lastClone.classList.add("gallery-clone");

      firstClone.setAttribute("aria-hidden", "true");
      lastClone.setAttribute("aria-hidden", "true");

      // Monta a sequência: último clone + originais + primeiro clone.
      track.appendChild(lastClone);

      originalCells.forEach((cell) => {
        track.appendChild(cell);
      });

      track.appendChild(firstClone);

      gallery.appendChild(track);

      const cells = Array.from(track.children);
      const totalOriginalCells = originalCells.length;

      // Indicadores de navegação dentro do viewport.
      const dotsContainer = document.createElement("div");
      dotsContainer.className = "gallery-dots";
      dotsContainer.setAttribute("aria-label", "Selecionar destaque");
      dotsContainer.setAttribute("role", "group");
      const dots = originalCells.map((_, dotIndex) => {
        const dot = document.createElement("button");
        dot.type = "button";
        dot.className = "gallery-dot";
        dot.setAttribute("aria-label", `Ir para o destaque ${dotIndex + 1}`);
        dot.setAttribute("aria-current", "false");
        dotsContainer.appendChild(dot);
        return dot;
      });
      gallery.appendChild(dotsContainer);

      // Começa no primeiro card original.
      let currentIndex = 1;

      let isAnimating = false;
      let animationFallback = null;

      // Controle de arraste.
      let isDragging = false;
      let startX = 0;
      let currentX = 0;
      let dragStartPosition = 0;
      let activePointerId = null;

      const prefersReducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      );

      // Cada slide ocupa a largura integral do viewport.
      function getPosition(index) {
        return -index * gallery.clientWidth;
      }

      // Atualiza o slide e o indicador ativo.
      function updateGallery(animate = true, duration = 500, easing = "ease-in-out") {
        const shouldAnimate = animate && !prefersReducedMotion.matches;
        track.style.transition = shouldAnimate ? `transform ${duration}ms ${easing}` : "none";
        track.style.transform = `translate3d(${getPosition(currentIndex)}px, 0, 0)`;
        const activeDot = (currentIndex - 1 + totalOriginalCells) % totalOriginalCells;
        dots.forEach((dot, dotIndex) => dot.setAttribute("aria-current", String(dotIndex === activeDot)));
      }

      // Finaliza a transição e reposiciona os clones.
      function finishTransition() {
        if (!isAnimating) return;

        clearTimeout(animationFallback);

        // Chegou ao clone do primeiro card.
        if (currentIndex === cells.length - 1) {
          currentIndex = 1;
          updateGallery(false);
        }

        // Chegou ao clone do último card.
        else if (currentIndex === 0) {
          currentIndex = cells.length - 2;
          updateGallery(false);
        }

        isAnimating = false;
      }

      // Navega até determinado índice.
      function goToSlide(index, duration = 850, easing = "cubic-bezier(0.22, 0.61, 0.36, 1)") {
        if (isAnimating || isDragging) return;

        isAnimating = true;
        currentIndex = index;

        updateGallery(true, duration, easing);

        // Garante que o bloqueio seja liberado mesmo
        // quando o navegador não dispara transitionend.
        if (prefersReducedMotion.matches) {
          finishTransition();
        } else {
          animationFallback = setTimeout(finishTransition, duration + 150);
        }
      }

      // Navegação direta pelos indicadores.
      dots.forEach((dot, dotIndex) => {
        dot.addEventListener("click", () => {
          pauseForManualNavigation();
          goToSlide(dotIndex + 1, 500, "ease-in-out");
        });
      });

      // Próximo card.
      function nextSlide(duration = 850, easing = "cubic-bezier(0.22, 0.61, 0.36, 1)") {
        if (isAnimating || isDragging) return;

        goToSlide(currentIndex + 1, duration, easing);
      }

      // Card anterior.
      function prevSlide() {
        if (isAnimating || isDragging) return;

        goToSlide(currentIndex - 1, 850);
      }

      // Detecta o fim da animação.
      track.addEventListener("transitionend", (event) => {
        if (event.target !== track || event.propertyName !== "transform") {
          return;
        }

        finishTransition();
      });

      // Botões manuais: pausam o autoplay e reiniciam a espera a cada clique.
      nextButton.addEventListener("click", () => {
        pauseForManualNavigation();
        nextSlide(850);
      });
      prevButton.addEventListener("click", () => {
        pauseForManualNavigation();
        prevSlide();
      });

      // Evita arrastar imagens individualmente.
      cells.forEach((cell) => {
        const image = cell.querySelector("img");

        if (image) {
          image.draggable = false;
        }
      });

      /* =========================================
         ARRASTAR COM MOUSE OU TOQUE
      ========================================= */

      gallery.addEventListener("pointerdown", (event) => {
        if (event.target.closest("button")) return;
        if (event.target.closest("a")) return;
        if (isAnimating) return;

        isDragging = true;

        startX = event.clientX;
        currentX = startX;

        activePointerId = event.pointerId;

        dragStartPosition = getPosition(currentIndex);

        track.style.transition = "none";

        gallery.setPointerCapture(event.pointerId);
      });

      gallery.addEventListener("pointermove", (event) => {
        if (!isDragging) return;

        if (event.pointerId !== activePointerId) return;

        currentX = event.clientX;

        const difference = currentX - startX;

        track.style.transform = `translateX(${dragStartPosition + difference}px)`;
      });

      function finishDrag(event) {
        if (!isDragging) return;

        if (
          event &&
          activePointerId !== null &&
          event.pointerId !== activePointerId
        ) {
          return;
        }

        isDragging = false;

        const difference = currentX - startX;

        const threshold = gallery.clientWidth * 0.12;

        activePointerId = null;

        if (Math.abs(difference) > threshold) {
          if (difference < 0) {
            nextSlide();
          } else {
            prevSlide();
          }
        } else if (Math.abs(difference) > 3) {
          updateGallery(true, 350);
        }
      }

      gallery.addEventListener("pointerup", finishDrag);
      gallery.addEventListener("pointercancel", finishDrag);

      gallery.addEventListener("lostpointercapture", () => {
        if (isDragging) {
          finishDrag();
        }
      });

      /* =========================================
         REDIMENSIONAMENTO DA TELA
      ========================================= */

      let resizeTimeout;

      window.addEventListener("resize", () => {
        clearTimeout(resizeTimeout);

        resizeTimeout = setTimeout(() => {
          if (!isDragging) {
            updateGallery(false);
          }
        }, 100);
      });

      // Atualiza caso a preferência de movimento seja alterada.
      prefersReducedMotion.addEventListener?.("change", () => {
        updateGallery(false);
      });

      // Reprodução automática: só avança quando a pessoa não está interagindo.
      let autoplayInterval = null;
      let manualResumeTimeout = null;
      let isGalleryVisible = false;

      function stopAutoplay() {
        if (autoplayInterval !== null) {
          clearInterval(autoplayInterval);
          autoplayInterval = null;
        }
      }

      function startAutoplay() {
        stopAutoplay();

        if (
          !isGalleryVisible ||
          document.hidden ||
          isDragging ||
          reduceMotion.matches
        ) {
          return;
        }

        // Avanço automático a cada 2 segundos, com movimento sereno e gradual.
        autoplayInterval = setInterval(() => {
          if (!isAnimating && !isDragging) {
            // Movimento sereno e orgânico, com aceleração e desaceleração graduais.
            nextSlide(1000, "cubic-bezier(0.37, 0, 0.63, 1)");
          }
        }, 2000);
      }

      // Após uma ação manual, aguarda 4 segundos sem novos cliques
      // antes de retomar a rotação automática.
      function pauseForManualNavigation() {
        stopAutoplay();
        clearTimeout(manualResumeTimeout);

        manualResumeTimeout = setTimeout(() => {
          manualResumeTimeout = null;
          startAutoplay();
        }, 4000);
      }

      // A rotação continua mesmo com o cursor sobre as fotos ou controles.
      // Somente os cliques nas setas pausam temporariamente o autoplay.
      const galleryInteractionArea = gallery.parentElement || gallery;

      // Mantém a pausa enquanto a aba estiver em segundo plano.
      gallery.addEventListener("pointerdown", (event) => {
        if (!event.target.closest("button")) stopAutoplay();
      });
      gallery.addEventListener("pointerup", () => {
        if (!manualResumeTimeout && !document.hidden) startAutoplay();
      });
      gallery.addEventListener("pointercancel", () => {
        if (!manualResumeTimeout && !document.hidden) startAutoplay();
      });

      document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
          stopAutoplay();
        } else {
          startAutoplay();
        }
      });

      prefersReducedMotion.addEventListener?.("change", () => {
        // Respeita a preferência de movimento reduzido e só retoma quando permitido.
        startAutoplay();
      });

      // Aguarda as imagens terem dimensões definitivas antes de posicionar
      // o primeiro card. Isso evita o primeiro deslocamento brusco.
      const firstOriginalImage = originalCells[0]?.querySelector("img");
      if (firstOriginalImage) {
        firstOriginalImage.loading = "eager";
        firstOriginalImage.fetchPriority = "high";
      }

      // Aguarda somente a primeira foto; as demais usam carregamento lazy.
      const firstImageReady = firstOriginalImage && !firstOriginalImage.complete
        ? new Promise((resolve) => {
            firstOriginalImage.addEventListener("load", resolve, { once: true });
            firstOriginalImage.addEventListener("error", resolve, { once: true });
          })
        : Promise.resolve();

      firstImageReady.then(() => {
        // Centraliza Encomendas Especiais antes de liberar o autoplay.
        requestAnimationFrame(() => {
          updateGallery(false);
          requestAnimationFrame(() => updateGallery(false));
        });

        // O autoplay só começa quando a seção realmente entra na tela.
        if ("IntersectionObserver" in window) {
          const galleryObserver = new IntersectionObserver(
            (entries) => {
              const entry = entries[0];
              isGalleryVisible = Boolean(entry && entry.isIntersecting);

              if (isGalleryVisible) {
                startAutoplay();
              } else {
                stopAutoplay();
              }
            },
            { threshold: 0.35 },
          );

          galleryObserver.observe(galleryInteractionArea);
        } else {
          isGalleryVisible = true;
          requestAnimationFrame(() => {
            requestAnimationFrame(startAutoplay);
          });
        }
      });
    }
  }

  /* =========================================
     2. FLUXO INTERATIVO — COMO FUNCIONA
  ========================================= */

  const processFlow = document.querySelector("#process-flow");

  if (processFlow) {
    const steps = Array.from(processFlow.querySelectorAll(".process-step"));
    const progressFill = document.querySelector("#process-progress-fill");
    const detail = document.querySelector(".process-detail");
    const detailKicker = document.querySelector("#process-detail-kicker");
    const detailTitle = document.querySelector("#process-detail-title");
    const detailText = document.querySelector("#process-detail-text");
    const detailLink = document.querySelector("#process-detail-link");

    const processContent = [
      {
        title: "Escolha seus favoritos",
        text: "Explore nosso cardápio e selecione os doces, bolos ou salgados que deseja encomendar.",
        link: "Explorar cardápio",
        href: "cardapio.html",
      },
      {
        title: "Combine a data da entrega",
        text: "Entre em contato para informar a data desejada e consultar a disponibilidade. Faça sua encomenda com pelo menos 7 dias de antecedência.",
        link: "Consultar disponibilidade",
        href: "https://wa.me/5511947802179",
      },
      {
        title: "Confirme sua encomenda",
        text: "Com os detalhes alinhados, confirme o pedido realizando o sinal de 30% via PIX. Assim, sua encomenda fica reservada.",
        link: "Falar pelo WhatsApp",
        href: "https://wa.me/5511947802179",
      },
      {
        title: "Receba e aproveite",
        text: "Na data combinada, receba sua encomenda por entrega e aproveite seus momentos especiais.",
        link: "Tirar dúvidas",
        href: "https://wa.me/5511947802179",
      },
    ];

    function activateProcessStep(index) {
      const content = processContent[index];

      if (!content) return;

      steps.forEach((step, stepIndex) => {
        const active = stepIndex === index;
        step.classList.toggle("is-active", active);
        step.setAttribute("aria-pressed", String(active));
      });

      if (progressFill) {
        progressFill.style.width = `${(index / (steps.length - 1)) * 100}%`;
      }

      if (detail) {
        detail.classList.remove("is-changing");
        // Reinicia a animação de entrada ao trocar de etapa.
        void detail.offsetWidth;
        detail.classList.add("is-changing");
      }

      if (detailKicker) {
        detailKicker.textContent = `ETAPA 0${index + 1} DE 0${steps.length}`;
      }

      if (detailTitle) detailTitle.textContent = content.title;
      if (detailText) detailText.textContent = content.text;

      if (detailLink) {
        detailLink.href = content.href;
        detailLink.textContent = content.link;
        detailLink.setAttribute("aria-label", content.link);
        if (content.href.startsWith("https://")) {
          detailLink.target = "_blank";
          detailLink.rel = "noopener noreferrer";
        } else {
          detailLink.removeAttribute("target");
          detailLink.removeAttribute("rel");
        }
      }
    }

    steps.forEach((step, index) => {
      step.addEventListener("mouseenter", () => activateProcessStep(index));
      step.addEventListener("focus", () => activateProcessStep(index));
      step.addEventListener("click", () => activateProcessStep(index));
    });

    activateProcessStep(0);
  }

  /* =========================================
     2. CONEXÕES CURVAS RESPONSIVAS
  ========================================= */

  const flow = document.querySelector("#process-flow");

  if (flow) {
    const svg = flow.querySelector(".process-curve");
    const cards = Array.from(flow.querySelectorAll(".process-step"));

    if (svg && cards.length > 1) {
      const paths = Array.from(svg.querySelectorAll("path"));

      function updateProcessCurves() {
        const flowRect = flow.getBoundingClientRect();
        const width = flow.clientWidth;
        const height = flow.clientHeight;
        const mobile = window.matchMedia("(max-width: 650px)").matches;

        if (!width || !height) return;

        svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
        svg.setAttribute("preserveAspectRatio", "none");
        svg.style.display = "block";

        for (let index = 0; index < cards.length - 1; index += 1) {
          const current = cards[index].getBoundingClientRect();
          const next = cards[index + 1].getBoundingClientRect();

          let startX;
          let startY;
          let endX;
          let endY;
          let pathData;

          if (mobile) {
            startX = current.left - flowRect.left + current.width / 2;
            startY = current.bottom - flowRect.top;
            endX = next.left - flowRect.left + next.width / 2;
            endY = next.top - flowRect.top;
            const curve = Math.max(28, (endY - startY) * 0.48);
            pathData = `M ${startX} ${startY} C ${startX} ${startY + curve}, ${endX} ${endY - curve}, ${endX} ${endY}`;
          } else {
            const nextIsRight = next.left > current.left;
            startX = current.left - flowRect.left + current.width * (nextIsRight ? 0.72 : 0.28);
            startY = current.bottom - flowRect.top;
            endX = next.left - flowRect.left + (nextIsRight ? 0 : next.width);
            endY = next.top - flowRect.top + Math.min(76, next.height * 0.38);

            const verticalGap = Math.max(35, endY - startY);
            const bend = Math.min(150, verticalGap * 0.62);
            pathData = `M ${startX} ${startY} C ${startX} ${startY + bend}, ${endX} ${endY - bend}, ${endX} ${endY}`;
          }

          if (paths[index]) paths[index].setAttribute("d", pathData);
        }
      }

      updateProcessCurves();

      if ("ResizeObserver" in window) {
        const flowObserver = new ResizeObserver(updateProcessCurves);
        flowObserver.observe(flow);
        cards.forEach((card) => flowObserver.observe(card));
      } else {
        // Fallback apenas em navegadores sem ResizeObserver; evita trabalho duplicado.
        window.addEventListener("resize", updateProcessCurves, { passive: true });
      }

      window.addEventListener("load", updateProcessCurves, { once: true });
      document.fonts?.ready?.then(updateProcessCurves);
    }
  }

  /* =========================================
     2. NAVEGAÇÃO SUAVE
  ========================================= */

  const internalLinks = document.querySelectorAll('a[href^="#"]');

  internalLinks.forEach((link) => {
    link.addEventListener("click", (event) => {
      const targetId = link.getAttribute("href");

      if (!targetId || targetId === "#") return;

      const target = document.querySelector(targetId);

      if (!target) return;

      event.preventDefault();

      target.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
        block: "start",
      });

      history.replaceState(null, "", targetId);
    });
  });

  /* =========================================
     3. BOTÃO FAZER ENCOMENDA
  ========================================= */

  const buttonEncomenda = document.querySelector("#encomendar");

  if (buttonEncomenda) {
    buttonEncomenda.addEventListener("click", () => {
      const contato = document.querySelector("#contato");

      if (contato) {
        contato.scrollIntoView({
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches
            ? "auto"
            : "smooth",
          block: "start",
        });
      }
    });
  }

  /* =========================================
     4. ANO AUTOMÁTICO NO FOOTER
  ========================================= */

  const yearElement = document.querySelector("#current-year");

  if (yearElement) {
    yearElement.textContent = new Date().getFullYear();
  }

  /* =========================================
     5. NAVEGAÇÃO ATIVA
  ========================================= */

  const sections = document.querySelectorAll(
    "#hero, #categorias, #destaque, #contato",
  );

  const navLinks = document.querySelectorAll("header nav a[href^='#']");

  if ("IntersectionObserver" in window) {
    const sectionObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;

          const sectionId = entry.target.id;

          navLinks.forEach((link) => {
            const isActive = link.getAttribute("href") === `#${sectionId}`;

            link.classList.toggle("active", isActive);
          });
        });
      },
      {
        rootMargin: "-30% 0px -60% 0px",
      },
    );

    sections.forEach((section) => {
      sectionObserver.observe(section);
    });
  }
});
