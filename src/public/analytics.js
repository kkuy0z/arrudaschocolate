(() => {
  "use strict";
  const consent = () => {
    try {
      const choice = localStorage.getItem("cookieConsent");
      if (choice === "accepted" || choice === "rejected" || choice === "necessary") return choice === "accepted";
      const legacy = JSON.parse(localStorage.getItem("arruda_cookie_consent_v1") || "null");
      return legacy?.necessary === true && legacy?.analytics === true;
    } catch { return false; }
  };
  let ready = false;
  let booting = false;
  let queue = [];
  const send = (name, params = {}) => {
    if (!consent()) return;
    if (!ready) { queue.push([name, params]); return; }
    window.gtag("event", name, params);
  };
  const boot = async () => {
    if (ready || booting || !consent()) return;
    booting = true;
    try {
      const response = await fetch("/api/public/analytics-config", { cache: "no-store" });
      if (!response.ok) return;
      const config = await response.json();
      const measurementId = String(config.measurementId || "");
      if (!/^G-[A-Z0-9]+$/.test(measurementId) || !consent()) return;
      window.dataLayer = window.dataLayer || [];
      window.gtag = function(){ window.dataLayer.push(arguments); };
      window.gtag("consent", "default", { analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
      window.gtag("js", new Date());
      window.gtag("config", measurementId, { anonymize_ip: true, allow_google_signals: false, allow_ad_personalization_signals: false, send_page_view: true });
      const script = document.createElement("script");
      script.async = true;
      script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(measurementId);
      document.head.appendChild(script);
      ready = true;
      queue.splice(0).forEach(([name, params]) => { if (consent()) window.gtag("event", name, params); });
    } catch { /* Analytics is optional and must never affect checkout. */ }
    finally { booting = false; }
  };
  const onConsentChange = () => {
    if (consent()) {
      if (ready && window.gtag) window.gtag("consent", "update", { analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
      else boot();
    } else {
      queue = [];
      if (ready && window.gtag) window.gtag("consent", "update", { analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
    }
  };
  window.ArrudaAnalytics = { track: send };
  window.addEventListener("storage", (event) => { if (event.key === "cookieConsent" || event.key === "arruda_cookie_consent_v1") onConsentChange(); });
  window.addEventListener("arruda:cookie-consent", onConsentChange);
  window.addEventListener("arruda:checkout-start", () => send("begin_checkout", { currency: "BRL" }));
  window.addEventListener("arruda:checkout-complete", () => send("checkout_complete", { currency: "BRL" }));
  window.addEventListener("arruda:review-submitted", (event) => {
    const rating = Number(event.detail?.rating);
    send("submit_review", Number.isInteger(rating) && rating >= 1 && rating <= 5 ? { rating } : {});
  });
  boot();
})();