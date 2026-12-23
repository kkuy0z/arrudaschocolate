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
     1. CARROSSEL INFINITO — DESTAQUES ESPECIAIS
  ========================================= */

  const gallery = document.querySelector("#destaque .gallery");
  const controls = document.querySelector("#destaque .gallery-controls");
  const prevButton = controls?.querySelector("#prev");
  const nextButton = controls?.querySelector("#next");

  if (!gallery || !controls || !prevButton || !nextButton) {
    console.warn("[Destaques] Elementos do carrossel não encontrados.", {
      gallery: !!gallery, controls: !!controls,
      previousButton: !!prevButton, nextButton: !!nextButton
    });
  } else {
    const originalCells = Array.from(gallery.querySelectorAll(":scope > .gallery-cell"));
    if (!originalCells.length) {
      console.warn("[Destaques] Nenhum .gallery-cell foi encontrado dentro de .gallery.");
    } else {
      const track = document.createElement("div");
      track.className = "gallery-track";
      track.setAttribute("aria-label", "Destaques especiais");

      const lastClone = originalCells[originalCells.length - 1].cloneNode(true);
      const firstClone = originalCells[0].cloneNode(true);
      lastClone.classList.add("gallery-clone");
      firstClone.classList.add("gallery-clone");
      lastClone.setAttribute("aria-hidden", "true");
      firstClone.setAttribute("aria-hidden", "true");

      track.append(lastClone, ...originalCells, firstClone);
      gallery.appendChild(track);

      const trackCheck = gallery.querySelector(".gallery-track");
      if (!trackCheck) {
        console.warn("[Destaques] O trilho .gallery-track não foi criado.");
      } else {
        const total = originalCells.length;
        let index = 1;
        let animating = false;
        let transitionTimer = null;
        let autoplay = null;
        let resumeTimer = null;
        let galleryVisible = false;
        let startX = 0;
        let dragging = false;

        const dotsContainer = document.createElement("div");
        dotsContainer.className = "gallery-dots";
        dotsContainer.setAttribute("role", "group");
        dotsContainer.setAttribute("aria-label", "Selecionar destaque");
        const dots = originalCells.map((_, dotIndex) => {
          const dot = document.createElement("button");
          dot.type = "button";
          dot.className = "gallery-dot";
          dot.setAttribute("aria-label", `Ir para o destaque ${dotIndex + 1}`);
          dot.addEventListener("click", () => {
            pauseForManualNavigation();
            moveTo(dotIndex + 1);
          });
          dotsContainer.appendChild(dot);
          return dot;
        });
        gallery.appendChild(dotsContainer);

        const setPosition = (animate = true) => {
          track.style.transition = animate && !reduceMotion.matches
            ? "transform 500ms ease-in-out"
            : "none";
          track.style.transform = `translateX(-${index * 100}%)`;
          const active = (index - 1 + total) % total;
          dots.forEach((dot, dotIndex) =>
            dot.setAttribute("aria-current", String(dotIndex === active))
          );
        };

        const finishTransition = () => {
          if (!animating) return;
          window.clearTimeout(transitionTimer);
          if (index === total + 1) index = 1;
          else if (index === 0) index = total;
          setPosition(false);
          animating = false;
        };

        const moveTo = (nextIndex) => {
          if (animating || dragging) return;
          window.clearTimeout(transitionTimer);
          index = nextIndex;
          animating = true;
          setPosition(true);
          if (reduceMotion.matches) {
            finishTransition();
          } else {
            transitionTimer = window.setTimeout(finishTransition, 560);
          }
        };

        nextButton.addEventListener("click", (event) => {
          event.preventDefault();
          pauseForManualNavigation();
          moveTo(index + 1);
        });
        prevButton.addEventListener("click", (event) => {
          event.preventDefault();
          pauseForManualNavigation();
          moveTo(index - 1);
        });

        track.addEventListener("transitionend", (event) => {
          if (event.target === track && event.propertyName === "transform") {
            finishTransition();
          }
        });

        gallery.addEventListener("pointerdown", (event) => {
          if (event.target.closest("button, a") || animating) return;
          dragging = true;
          startX = event.clientX;
          track.style.transition = "none";
          gallery.setPointerCapture?.(event.pointerId);
        });
        gallery.addEventListener("pointerup", (event) => {
          if (!dragging) return;
          dragging = false;
          const delta = event.clientX - startX;
          if (Math.abs(delta) > gallery.clientWidth * 0.12) {
            moveTo(index + (delta < 0 ? 1 : -1));
          } else {
            setPosition(true);
          }
        });
        gallery.addEventListener("pointercancel", () => {
          if (!dragging) return;
          dragging = false;
          setPosition(true);
        });

        const stopAutoplay = () => {
          if (autoplay !== null) window.clearInterval(autoplay);
          autoplay = null;
        };
        const startAutoplay = () => {
          stopAutoplay();
          if (!galleryVisible || document.hidden || reduceMotion.matches) return;
          autoplay = window.setInterval(() => {
            if (!animating && !dragging) moveTo(index + 1);
          }, 5000);
        };
        function pauseForManualNavigation() {
          stopAutoplay();
          window.clearTimeout(resumeTimer);
          resumeTimer = window.setTimeout(startAutoplay, 5000);
        }

        document.addEventListener("visibilitychange", () => {
          if (document.hidden) stopAutoplay();
          else startAutoplay();
        });
        window.addEventListener("resize", () => setPosition(false), { passive: true });
        if ("IntersectionObserver" in window) {
          const observer = new IntersectionObserver(([entry]) => {
            galleryVisible = !!entry?.isIntersecting;
            if (galleryVisible) startAutoplay();
            else stopAutoplay();
          }, { threshold: 0.25 });
          observer.observe(gallery);
        } else {
          galleryVisible = true;
          startAutoplay();
        }

        setPosition(false);
      }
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
