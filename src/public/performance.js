(() => {
  "use strict";
  if (window.ArrudaPerformance) return;

  const prefetched = new Set();
  const inFlightGets = new Map();
  let toastTimer;
  let progressTimer;
  let progressFinishTimer;
  const lifecycleObservers = [];
  const slowNetwork = navigator.connection?.saveData || /2g/.test(navigator.connection?.effectiveType || "");

  function toast(message, actionLabel, action) {
    let host = document.getElementById("ac-performance-toast");
    if (!host) {
      host = document.createElement("div");
      host.id = "ac-performance-toast";
      host.className = "ac-performance-toast";
      host.setAttribute("role", "status");
      host.setAttribute("aria-live", "polite");
      document.body.appendChild(host);
    }
    host.replaceChildren();
    const text = document.createElement("span");
    text.textContent = message;
    host.appendChild(text);
    if (actionLabel && typeof action === "function") {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = actionLabel;
      button.addEventListener("click", () => {
        action();
        host.classList.remove("is-visible");
      }, { once: true });
      host.appendChild(button);
    }
    host.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => host.classList.remove("is-visible"), 6500);
  }

  function prefetch(url) {
    if (!url || slowNetwork || document.visibilityState === "hidden") return;
    let parsed;
    try { parsed = new URL(url, location.href); } catch { return; }
    if (parsed.origin !== location.origin || parsed.pathname === location.pathname ||
        /\\.(?:pdf|zip|png|jpe?g|webp|svg|mp4)$/i.test(parsed.pathname) ||
        prefetched.has(parsed.href)) return;
    prefetched.add(parsed.href);
    const link = document.createElement("link");
    link.rel = "prefetch";
    link.href = parsed.href;
    link.as = "document";
    document.head.appendChild(link);

  }

  function attachPrefetch(root = document) {
    root.querySelectorAll("a[href]").forEach(link => {
      if (link.dataset.acPrefetchBound) return;
      link.dataset.acPrefetchBound = "1";
      const run = () => prefetch(link.href);
      link.addEventListener("pointerenter", run, { passive: true, once: true });
      link.addEventListener("touchstart", run, { passive: true, once: true });
      link.addEventListener("focus", run, { once: true });
    });
  }

  function enhanceImages(root = document) {
    root.querySelectorAll("img").forEach(img => {
      if (img.dataset.acImageBound) return;
      img.dataset.acImageBound = "1";
      img.classList.add("ac-image");
      if (!img.hasAttribute("decoding")) img.decoding = "async";
      // Preserve eager/high-priority images; defer only images clearly below the fold.
      if (!img.hasAttribute("loading") && img.getAttribute("fetchpriority") !== "high") {
        const bounds = img.getBoundingClientRect();
        if (bounds.top > window.innerHeight * 1.15) img.loading = "lazy";
      }
      const ready = () => img.classList.add("ac-image-ready");
      if (img.complete && img.naturalWidth > 0) ready();
      else {
        img.addEventListener("load", ready, { once: true });
        img.addEventListener("error", () => img.classList.add("ac-image-error"), { once: true });
      }
    });
  }

  function dedupeRequest(key, request) {
    const cacheKey = String(key || "");
    if (!cacheKey || typeof request !== "function") return request();
    const existing = inFlightGets.get(cacheKey);
    if (existing) return existing;
    const pending = Promise.resolve().then(request).finally(() => {
      if (inFlightGets.get(cacheKey) === pending) inFlightGets.delete(cacheKey);
    });
    inFlightGets.set(cacheKey, pending);
    return pending;
  }

  function startProgress(label) {
    let bar = document.getElementById("ac-progress");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "ac-progress";
      bar.className = "ac-progress";
      bar.innerHTML = '<span></span><b></b>';
      document.body.appendChild(bar);
    }
    bar.querySelector("b").textContent = label || "Carregando…";
    bar.classList.add("is-active");
    bar.classList.remove("is-complete");
    const fill = bar.querySelector("span");
    fill.style.width = "18%";
    window.clearInterval(progressTimer);
    let width = 18;
    progressTimer = window.setInterval(() => {
      width = Math.min(88, width + Math.max(1, (88 - width) * 0.08));
      fill.style.width = width + "%";
    }, 220);
    return () => {
      window.clearInterval(progressTimer);
      fill.style.width = "100%";
      bar.classList.add("is-complete");
      progressFinishTimer = window.setTimeout(() => {
        bar.classList.remove("is-active", "is-complete");
        fill.style.width = "0";
        progressFinishTimer = null;
      }, 260);
    };
  }

  async function retryRequest(request, options = {}) {
    const delaySeconds = Math.max(1, Number(options.delaySeconds) || 5);
    try { return await request(); }
    catch (error) {
      if (options.retry === false) throw error;
      let remaining = delaySeconds;
      let retryNow = false;
      const attempt = () => request();
      toast("Conexão instável. Tentando novamente em " + remaining + "s…", "Tentar agora", () => { retryNow = true; });
      while (remaining > 0 && !retryNow) {
        await new Promise(resolve => window.setTimeout(resolve, 1000));
        remaining--;
        if (remaining > 0) toast("Conexão instável. Tentando novamente em " + remaining + "s…", "Tentar agora", () => { retryNow = true; });
      }
      return attempt();
    }
  }

  // Métricas locais e leves: sem SDK, beacon, cookies ou envio de dados.
  const vitalSnapshot = { ttfb: null, lcp: null, cls: 0, inp: null, apiCount: 0, apiAvgMs: 0, apiMaxMs: 0 };
  const apiDurations = [];
  try {
    const navigation = performance.getEntriesByType("navigation")[0];
    if (navigation) vitalSnapshot.ttfb = Math.round(navigation.responseStart - navigation.requestStart);
  } catch {}
  if ("PerformanceObserver" in window) {
    const observe = (type, callback) => {
      try { const observer = new PerformanceObserver(list => list.getEntries().forEach(callback)); observer.observe({ type, buffered: true }); lifecycleObservers.push({ observer, options: { type, buffered: true } }); }
      catch {}
    };
    observe("largest-contentful-paint", entry => { vitalSnapshot.lcp = Math.round(entry.startTime); });
    observe("layout-shift", entry => { if (!entry.hadRecentInput) vitalSnapshot.cls = Math.round((vitalSnapshot.cls + entry.value) * 1000) / 1000; });
    observe("event", entry => { if (entry.interactionId && entry.duration) vitalSnapshot.inp = Math.max(vitalSnapshot.inp || 0, Math.round(entry.duration)); });
    observe("resource", entry => {
      if (entry.initiatorType !== "fetch" && entry.initiatorType !== "xmlhttprequest") return;
      try { if (new URL(entry.name).origin !== location.origin || !new URL(entry.name).pathname.startsWith("/api/")) return; } catch { return; }
      apiDurations.push(entry.duration);
      if (apiDurations.length > 50) apiDurations.shift();
      vitalSnapshot.apiCount += 1;
      vitalSnapshot.apiAvgMs = Math.round(apiDurations.reduce((sum, value) => sum + value, 0) / apiDurations.length);
      vitalSnapshot.apiMaxMs = Math.round(Math.max(...apiDurations));
    });
  }
  function memorySnapshot() {
    const memory = performance.memory;
    return {
      ...vitalSnapshot,
      jsHeapUsedMB: memory ? Math.round(memory.usedJSHeapSize / 1048576 * 10) / 10 : null,
      jsHeapTotalMB: memory ? Math.round(memory.totalJSHeapSize / 1048576 * 10) / 10 : null,
      jsHeapLimitMB: memory ? Math.round(memory.jsHeapSizeLimit / 1048576 * 10) / 10 : null,
      memoryApiAvailable: Boolean(memory)
    };
  }
  window.ArrudaPerformanceMetrics = {
    getSnapshot: memorySnapshot,
    logMemorySnapshot: () => {
      const snapshot = memorySnapshot();
      console.info("[Arruda memory diagnostic]", snapshot);
      return snapshot;
    }
  };

  window.ArrudaPerformance = { toast, prefetch, retryRequest, startProgress, attachPrefetch, dedupeRequest };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => { attachPrefetch(); enhanceImages(); }, { once: true });
  } else { attachPrefetch(); enhanceImages(); }

  const observer = new MutationObserver(records => {
    for (const record of records) {
      record.addedNodes.forEach(node => {
        if (node.nodeType !== 1) return;
        if (node.matches?.("img")) enhanceImages(node.parentElement || document);
        attachPrefetch(node);
        enhanceImages(node);
      });
    }
  });
  function observeMutations() {
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
  observeMutations();
  function suspendPageWork() {
    observer.disconnect();
    window.clearTimeout(toastTimer);
    window.clearInterval(progressTimer);
    window.clearTimeout(progressFinishTimer);
    lifecycleObservers.forEach(item => item.observer.disconnect());
  }
  function resumePageWork() {
    if (document.visibilityState === "hidden") return;
    observeMutations();
    attachPrefetch();
    enhanceImages();
    lifecycleObservers.forEach(item => { try { item.observer.observe(item.options); } catch {} });
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") suspendPageWork();
    else resumePageWork();
  });
  window.addEventListener("pagehide", suspendPageWork, { once: true });
  window.addEventListener("pageshow", resumePageWork);

  document.addEventListener("click", event => {
    const link = event.target.closest("a[href]");
    if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin || url.pathname === location.pathname && url.hash) return;
    const finish = startProgress("Abrindo página…");
    window.setTimeout(finish, 900);
  }, { capture: true });
})();