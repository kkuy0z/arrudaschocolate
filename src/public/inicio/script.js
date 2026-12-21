/* ==================================================
   ARRUDA'S CHOCOLATES
   SCRIPT.JS — FUNCIONALIDADES DA PÁGINA INICIAL
================================================== */

document.addEventListener("DOMContentLoaded", () => {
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

      // Calcula a posição para centralizar o card.
      function getPosition(index) {
        const cell = cells[index];

        if (!cell) return 0;

        const galleryWidth = gallery.clientWidth;

        const cellCenter = cell.offsetLeft + cell.offsetWidth / 2;

        return galleryWidth / 2 - cellCenter;
      }

      // Aplica a posição do carrossel.
      function updateGallery(animate = true) {
        const shouldAnimate = animate && !prefersReducedMotion.matches;

        track.style.transition = shouldAnimate ? "transform 0.5s ease" : "none";

        track.style.transform = `translateX(${getPosition(currentIndex)}px)`;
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
      function goToSlide(index) {
        if (isAnimating || isDragging) return;

        isAnimating = true;
        currentIndex = index;

        updateGallery(true);

        // Garante que o bloqueio seja liberado mesmo
        // quando o navegador não dispara transitionend.
        if (prefersReducedMotion.matches) {
          finishTransition();
        } else {
          animationFallback = setTimeout(finishTransition, 650);
        }
      }

      // Próximo card.
      function nextSlide() {
        if (isAnimating || isDragging) return;

        goToSlide(currentIndex + 1);
      }

      // Card anterior.
      function prevSlide() {
        if (isAnimating || isDragging) return;

        goToSlide(currentIndex - 1);
      }

      // Detecta o fim da animação.
      track.addEventListener("transitionend", (event) => {
        if (event.target !== track || event.propertyName !== "transform") {
          return;
        }

        finishTransition();
      });

      // Botões de navegação.
      nextButton.addEventListener("click", nextSlide);
      prevButton.addEventListener("click", prevSlide);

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
        } else {
          updateGallery(true);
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

      // Posição inicial.
      updateGallery(false);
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
