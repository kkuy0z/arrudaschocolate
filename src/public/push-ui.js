"use strict";
(() => {
  const admin = location.pathname.startsWith("/admin/");
  const mount = () => {
    if (document.getElementById("arruda-push-control")) return;
    const host = document.createElement("section");
    host.id = "arruda-push-control";
    host.setAttribute("aria-label", "Notificações");
    host.innerHTML = '<div class="arruda-push-copy"><strong>Notificações</strong><small id="arruda-push-status" role="status">Receba atualizações mesmo fora do site.</small></div><button id="arruda-push-toggle" type="button">Ativar</button>';
    const style = document.createElement("style");
    style.textContent = '#arruda-push-control{display:flex;align-items:center;justify-content:space-between;gap:14px;margin:14px 0;padding:14px 16px;border:1px solid #d7e2eb;border-radius:13px;background:#fff;color:#173b63;font:13px/1.4 "DM Sans",Arial,sans-serif}#arruda-push-control .arruda-push-copy{display:grid;gap:3px;min-width:0}#arruda-push-control small{color:#52687c;font-size:11px}#arruda-push-toggle{min-height:40px;padding:0 15px;border:1px solid #173b63;border-radius:9px;background:#173b63;color:#fff;font:700 12px "DM Sans",Arial,sans-serif;cursor:pointer}#arruda-push-toggle:focus-visible{outline:3px solid #b68443;outline-offset:3px}@media(prefers-reduced-motion:reduce){#arruda-push-control *{transition:none!important}}';
    document.head.append(style);
    const target = admin
      ? document.querySelector(".main-content") || document.querySelector("#app") || document.body
      : document.querySelector("#section-profile .data-card") || document.querySelector("#section-profile") || document.querySelector("main") || document.body;
    target.prepend(host);
    const button = host.querySelector("button"), status = host.querySelector("small");
    const say = value => { status.textContent = value; };
    const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    const iosDevice = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    const installedApp = navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
    const base = admin ? "/admin/" : "/";
    const worker = admin ? "/admin/sw.js" : "/sw.js";
    let registration, current;
    const update = async () => {
      try {
        if ("serviceWorker" in navigator) registration = await navigator.serviceWorker.register(worker, { scope: base });
        if (iosDevice && !installedApp) { button.disabled = true; say("No iPhone ou iPad, adicione o site à Tela de Início para habilitar notificações."); return; }
        if (!supported) { button.disabled = true; say("Este navegador não oferece suporte a notificações push."); return; }
        const accountResponse = await fetch("/api/push/status", { credentials: "same-origin", cache: "no-store" });
        const accountData = await accountResponse.json().catch(() => ({}));
        if (accountResponse.status === 401) { host.hidden = true; return; }
        if (accountResponse.status === 503) { button.disabled = true; say(accountData.erro || "Notificações ainda não configuradas."); return; }
        if (!accountResponse.ok) throw new Error(accountData.erro || "Não foi possível consultar sua conta.");
        current = await registration.pushManager.getSubscription();
        button.textContent = current ? "Desativar" : "Ativar";
        say(current ? "Notificações ativadas neste dispositivo." : "Receba atualizações mesmo fora do site.");
      } catch { button.disabled = true; say("Não foi possível preparar notificações neste navegador."); }
    };
    const decodeKey = value => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        if (!supported) throw new Error("Seu navegador não oferece suporte a notificações.");
        registration ||= await navigator.serviceWorker.register(worker, { scope: base });
        current ||= await registration.pushManager.getSubscription();
        if (current) {
          const removed = await fetch("/api/push/subscriptions", { method: "DELETE", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: current.endpoint }) });
          const removedData = await removed.json().catch(() => ({}));
          if (!removed.ok) throw new Error(removedData.erro || "Não foi possível desativar as notificações.");
          await current.unsubscribe();
          current = null;
          say("Notificações desativadas neste dispositivo.");
        } else {
          if (Notification.permission === "denied") throw new Error("As notificações estão bloqueadas nas permissões do navegador.");
          const permission = await Notification.requestPermission();
          if (permission !== "granted") throw new Error("Permissão não concedida.");
          const keyResponse = await fetch("/api/push/public-key", { credentials: "same-origin", cache: "no-store" });
          const keyData = await keyResponse.json();
          if (!keyResponse.ok || !keyData.enabled) throw new Error(keyData.erro || "Notificações ainda não configuradas.");
          current = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(keyData.publicKey) });
          const saved = await fetch("/api/push/subscriptions", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subscription: current.toJSON() }) });
          const savedData = await saved.json().catch(() => ({}));
          if (!saved.ok) { await current.unsubscribe(); current = null; throw new Error(savedData.erro || "Não foi possível salvar sua inscrição."); }
          say("Notificações ativadas neste dispositivo.");
        }
      } catch (error) {
        say(error.message || "Não foi possível alterar as notificações.");
      } finally {
        button.disabled = false;
        button.textContent = current ? "Desativar" : "Ativar";
      }
    });
    void update();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount, { once: true }); else mount();
})();
