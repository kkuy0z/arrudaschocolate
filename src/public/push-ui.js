"use strict";
(() => {
  const admin = location.pathname.startsWith("/admin/");
  const mount = () => {
    if (document.getElementById("arruda-push-control")) return;

    const host = document.createElement("section");
    host.id = "arruda-push-control";
    host.setAttribute("aria-label", "Notificações");
    host.innerHTML = '<div class="arruda-push-copy"><strong>Notificações</strong><small id="arruda-push-status" role="status" aria-live="polite">Verificando compatibilidade...</small><a id="arruda-push-fallback" hidden></a></div><button id="arruda-push-toggle" type="button">Ativar</button>';

    const style = document.createElement("style");
    style.textContent = '#arruda-push-control{display:flex;align-items:center;justify-content:space-between;gap:14px;margin:14px 0;padding:14px 16px;border:1px solid #d7e2eb;border-radius:13px;background:#fff;color:#173b63;font:13px/1.4 "DM Sans",Arial,sans-serif}#arruda-push-control .arruda-push-copy{display:grid;gap:5px;min-width:0}#arruda-push-control small{color:#52687c;font-size:11px}#arruda-push-fallback{color:#173b63;font-size:11px;font-weight:700;text-decoration:underline}#arruda-push-toggle{min-height:40px;padding:0 15px;border:1px solid #173b63;border-radius:9px;background:#173b63;color:#fff;font:700 12px "DM Sans",Arial,sans-serif;cursor:pointer}#arruda-push-toggle:disabled{opacity:.55;cursor:not-allowed}#arruda-push-toggle:focus-visible,#arruda-push-fallback:focus-visible{outline:3px solid #b68443;outline-offset:3px}@media(max-width:420px){#arruda-push-control{align-items:flex-start;flex-direction:column}#arruda-push-toggle{width:100%}}@media(prefers-reduced-motion:reduce){#arruda-push-control *{transition:none!important}}';
    document.head.append(style);

    const target = admin
      ? document.querySelector(".main-content") || document.querySelector("#app") || document.body
      : document.querySelector("#section-profile .data-card") || document.querySelector("#section-profile") || document.querySelector("main") || document.body;
    target.prepend(host);

    const button = host.querySelector("button");
    const status = host.querySelector("small");
    const fallback = host.querySelector("#arruda-push-fallback");
    const say = value => { status.textContent = value; };
    const showFallback = () => {
      fallback.hidden = false;
      fallback.href = admin ? "/admin/pedidos.html" : "/minha-conta.html?auth=customer";
      fallback.textContent = admin ? "Acompanhar pedidos no painel" : "Acompanhar pedidos na minha conta";
    };
    const hideFallback = () => { fallback.hidden = true; };
    const supported = "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window &&
      !!(window.crypto && window.crypto.subtle);
    const iosDevice = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const installedApp = navigator.standalone === true ||
      window.matchMedia("(display-mode: standalone)").matches;
    const base = admin ? "/admin/" : "/";
    const worker = admin ? "/admin/sw.js" : "/sw.js";
    let registration;
    let current;

    const decodeKey = value => {
      if (typeof value !== "string" || !value.trim()) throw new Error("A chave pública de notificações não foi recebida.");
      const normalized = value.trim().replace(/-/g, "+").replace(/_/g, "/");
      const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
      const bytes = Uint8Array.from(atob(padded), char => char.charCodeAt(0));
      if (bytes.length !== 65 || bytes[0] !== 4) throw new Error("A chave pública de notificações tem formato inválido.");
      return bytes;
    };

    const explainError = error => {
      if (error && error.name === "AbortError") {
        return "O serviço Push deste navegador não respondeu. Verifique a conexão e os serviços do aparelho; tente novamente mais tarde.";
      }
      if (error && error.name === "NotAllowedError") {
        return "O navegador não autorizou a inscrição. Confira as permissões de notificações deste site.";
      }
      if (error && error.name === "InvalidStateError") {
        return "O Service Worker ainda está sendo preparado. Aguarde alguns segundos e tente novamente.";
      }
      return error && error.message ? error.message : "Não foi possível ativar notificações neste dispositivo.";
    };

    const update = async () => {
      button.disabled = true;
      try {
        if (!("serviceWorker" in navigator)) {
          say("Este navegador não oferece suporte a Service Workers.");
          showFallback();
          return;
        }
        const registered = await navigator.serviceWorker.register(worker, { scope: base });
        registration = await navigator.serviceWorker.ready;
        if (!registered || !registration.pushManager) {
          say("Este navegador não oferece suporte a notificações Push.");
          showFallback();
          return;
        }
        if (iosDevice && !installedApp) {
          say("No iPhone ou iPad, adicione o site à Tela de Início para habilitar notificações.");
          showFallback();
          return;
        }
        if (!supported) {
          say("Este navegador não oferece suporte completo a notificações Push.");
          showFallback();
          return;
        }

        const accountResponse = await fetch("/api/push/status", {
          credentials: "same-origin",
          cache: "no-store"
        });
        const accountData = await accountResponse.json().catch(() => ({}));
        if (accountResponse.status === 401) {
          host.hidden = true;
          return;
        }
        if (accountResponse.status === 503) {
          say(accountData.erro || "Notificações ainda não configuradas.");
          showFallback();
          return;
        }
        if (!accountResponse.ok) throw new Error(accountData.erro || "Não foi possível consultar sua conta.");

        current = await registration.pushManager.getSubscription();
        button.textContent = current ? "Desativar" : "Ativar";
        if (current) {
          say("Notificações ativadas neste dispositivo.");
          hideFallback();
        } else if (Notification.permission === "denied") {
          say("Notificações bloqueadas nas permissões do navegador. Altere a permissão nas configurações do site.");
          showFallback();
        } else {
          say("Este dispositivo está pronto para tentar ativar notificações.");
          hideFallback();
        }
      } catch (error) {
        say(explainError(error));
        showFallback();
      } finally {
        button.disabled = false;
      }
    };

    button.addEventListener("click", async () => {
      button.disabled = true;
      hideFallback();
      try {
        if (!supported) throw new Error("Este navegador não oferece suporte completo a notificações Push.");
        if (!registration) {
          await navigator.serviceWorker.register(worker, { scope: base });
          registration = await navigator.serviceWorker.ready;
        }
        current = await registration.pushManager.getSubscription();

        if (current) {
          const removed = await fetch("/api/push/subscriptions", {
            method: "DELETE",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint: current.endpoint })
          });
          const removedData = await removed.json().catch(() => ({}));
          if (!removed.ok) throw new Error(removedData.erro || "Não foi possível desativar as notificações.");
          await current.unsubscribe();
          current = null;
          say("Notificações desativadas neste dispositivo.");
          showFallback();
        } else {
          if (iosDevice && !installedApp) {
            throw new Error("No iPhone ou iPad, adicione o site à Tela de Início antes de ativar notificações.");
          }
          if (Notification.permission === "denied") {
            throw new Error("As notificações estão bloqueadas. Altere a permissão nas configurações do navegador.");
          }
          const permission = await Notification.requestPermission();
          if (permission !== "granted") throw new Error("Permissão para notificações não concedida.");

          const keyResponse = await fetch("/api/push/public-key", {
            credentials: "same-origin",
            cache: "no-store"
          });
          const keyData = await keyResponse.json().catch(() => ({}));
          if (!keyResponse.ok || !keyData.enabled) {
            throw new Error(keyData.erro || "Notificações ainda não configuradas no servidor.");
          }

          current = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: decodeKey(keyData.publicKey)
          });

          const saved = await fetch("/api/push/subscriptions", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ subscription: current.toJSON() })
          });
          const savedData = await saved.json().catch(() => ({}));
          if (!saved.ok) {
            await current.unsubscribe().catch(() => {});
            current = null;
            throw new Error(savedData.erro || "Não foi possível salvar sua inscrição.");
          }
          say("Notificações ativadas neste dispositivo.");
        }
      } catch (error) {
        say(explainError(error));
        showFallback();
      } finally {
        button.disabled = false;
        button.textContent = current ? "Desativar" : "Ativar";
      }
    });

    void update();
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount, { once: true });
  } else {
    mount();
  }
})();
