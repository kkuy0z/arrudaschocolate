(() => {
  "use strict";
  const consent = () => {
    try {
      if (localStorage.getItem("cookieConsent") === "accepted") return true;
      const legacy = JSON.parse(localStorage.getItem("arruda_cookie_consent_v1") || "null");
      return legacy?.analytics === true;
    } catch { return false; }
  };
  let ready = false;
  let queue = [];
  let measurementId = "";
  const send = (name, params = {}) => {
    if (!consent()) return;
    if (!ready) { queue.push([name, params]); return; }
    window.gtag("event", name, params);
  };
  const boot = async () => {
    if (ready || !consent()) return;
    try {
      const response = await fetch("/api/public/analytics-config", { cache: "no-store" });
      const config = await response.json();
      measurementId = String(config.measurementId || "");
      if (!/^G-[A-Z0-9]+$/.test(measurementId)) return;
      window.dataLayer = window.dataLayer || [];
      window.gtag = function(){ window.dataLayer.push(arguments); };
      window.gtag("js", new Date());
      window.gtag("config", measurementId, { anonymize_ip: true, send_page_view: true });
      const script = document.createElement("script");
      script.async = true;
      script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(measurementId);
      document.head.appendChild(script);
      ready = true;
      queue.splice(0).forEach(([name, params]) => window.gtag("event", name, params));
    } catch { /* Analytics is optional; storefront behavior must not depend on it. */ }
  };
  window.ArrudaAnalytics = { track: send };
  window.addEventListener("storage", (event) => { if (event.key === "cookieConsent" || event.key === "arruda_cookie_consent_v1") boot(); });
  window.addEventListener("arruda:cookie-consent", boot);
  boot();
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (...args) => {
    const input = args[0];
    const url = typeof input === "string" ? input : input?.url || "";
    const isOrder = /\/api\/storefront\/orders(?:\?|$)/.test(url) && String(args[1]?.method || input?.method || "GET").toUpperCase() === "POST";
    if (isOrder) send("begin_checkout", { currency: "BRL" });
    const response = await originalFetch(...args);
    if (isOrder && response.ok) send("purchase", { currency: "BRL" });
    return response;
  };
})();