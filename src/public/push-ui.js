"use strict";
(() => {
  const admin = location.pathname.startsWith("/admin/");
  const PREFERENCE_KEY = "arruda_push_preference_v1";
  const readPreference = () => {
    try { return localStorage.getItem(PREFERENCE_KEY) === "enabled"; }
    catch { return false; }
  };
  const savePreference = enabled => {
    try { localStorage.setItem(PREFERENCE_KEY, enabled ? "enabled" : "disabled"); }
    catch (error) { log("preference-storage", error); }
  };
  const DEBUG = new URLSearchParams(location.search).get("pushDebug") === "1";
  const log = (stage, error) => {
    if (!DEBUG) return;
    console.warn("[Arruda Web Push][" + stage + "]", {
      name: String(error?.name || "Error"),
      message: String(error?.message || "Falha sem mensagem").slice(0, 240)
    });
  };
  const mount = () => {
    if (document.getElementById("arruda-push-control")) return;
    const host = document.createElement("section");
    host.id = "arruda-push-control";
    host.setAttribute("aria-label", "Notificações");
    host.classList.add("arruda-push-floating");
    host.innerHTML = '<div class="arruda-push-copy"><small id="arruda-push-status" role="status" aria-live="polite">Verificando compatibilidade...</small><a id="arruda-push-fallback" hidden></a></div><button id="arruda-push-toggle" type="button" aria-label="Permitir notificações"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg><span id="arruda-push-label">Permitir notificações</span></button>';
    const style = document.createElement("style");
    style.textContent = '#arruda-push-control[hidden]{display:none!important}#arruda-push-control{display:flex;align-items:center;justify-content:space-between;gap:14px;margin:14px 0;padding:14px 16px;border:1px solid #d7e2eb;border-radius:13px;background:#fff;color:#173b63;font:13px/1.4 "DM Sans",Arial,sans-serif}#arruda-push-control .arruda-push-copy{display:grid;gap:5px;min-width:0}#arruda-push-control small{color:#52687c;font-size:11px}#arruda-push-fallback{color:#52687c;font-size:11px;font-weight:700;text-decoration:underline}#arruda-push-toggle{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:40px;padding:0 15px;border:1px solid #173b63;border-radius:999px;background:#173b63;color:#fff;font:700 12px "DM Sans",Arial,sans-serif;cursor:pointer}#arruda-push-toggle svg{width:18px;height:18px;flex:0 0 18px}#arruda-push-toggle:disabled{opacity:.55;cursor:not-allowed}#arruda-push-toggle:focus-visible,#arruda-push-fallback:focus-visible{outline:3px solid #b68443;outline-offset:3px}#arruda-push-control.arruda-push-floating{position:fixed;right:24px;left:auto;bottom:calc(24px + env(safe-area-inset-bottom,0px));z-index:1201;display:block;width:auto;max-width:calc(100vw - 32px);margin:0;padding:0;border:0;border-radius:999px;background:transparent;box-shadow:none;color:#fff;animation:arruda-push-enter .68s cubic-bezier(.2,.8,.2,1) both}#arruda-push-control.arruda-push-floating .arruda-push-copy{display:none!important}#arruda-push-control.arruda-push-floating #arruda-push-toggle{box-sizing:border-box;width:56px;min-width:56px;height:56px;min-height:56px;padding:0;flex-direction:row;gap:0;justify-content:center;overflow:hidden;white-space:nowrap;transition:width .24s ease,min-width .24s ease,padding .24s ease,background .22s ease,box-shadow .22s ease}#arruda-push-control.arruda-push-floating #arruda-push-label{display:block;flex:0 0 0;width:0;max-width:0;overflow:hidden;opacity:0;transition:max-width .24s ease,opacity .16s ease}#arruda-push-control.arruda-push-floating #arruda-push-toggle:hover,#arruda-push-control.arruda-push-floating #arruda-push-toggle:focus-visible{width:224px;min-width:224px;justify-content:flex-start;flex-direction:row-reverse;gap:10px;padding:0 18px}#arruda-push-control.arruda-push-floating #arruda-push-toggle:hover #arruda-push-label,#arruda-push-control.arruda-push-floating #arruda-push-toggle:focus-visible #arruda-push-label{flex:0 1 auto;width:auto;max-width:170px;opacity:1}#arruda-push-control.arruda-push-floating #arruda-push-toggle svg{flex:0 0 21px}#arruda-push-control.arruda-push-floating .arruda-push-copy{position:absolute;left:0;bottom:calc(100% + 11px);width:min(310px,calc(100vw - 32px));gap:7px;padding:12px 14px;border:1px solid var(--season-border,#DCC6B4);border-radius:14px;background:var(--season-soft,#F1E6DC);color:var(--season-ink,#3B281E);box-shadow:0 10px 30px rgba(35,23,16,.18);opacity:0;visibility:hidden;transform:translateY(7px);transition:opacity .2s ease,transform .2s ease,visibility .2s ease}#arruda-push-control.arruda-push-floating.has-status .arruda-push-copy{opacity:1;visibility:visible;transform:translateY(0)}#arruda-push-control.arruda-push-floating small{color:var(--season-ink,#3B281E);font-size:11px;line-height:1.5}#arruda-push-control.arruda-push-floating #arruda-push-fallback{color:var(--season-accent,var(--season-primary,#8B674D))}#arruda-push-control.arruda-push-floating #arruda-push-toggle{min-height:56px;padding:0 18px;border:1px solid var(--season-border,#DCC6B4);background:var(--season-primary,#8B674D);color:var(--season-on-primary,#FFFDF9);box-shadow:0 8px 24px rgba(20,30,40,.18);font-size:13px;transition:transform .22s ease,background .22s ease,box-shadow .22s ease}#arruda-push-control.arruda-push-floating #arruda-push-toggle:hover{transform:translateY(-3px);background:var(--season-secondary,var(--season-primary,#8B674D));color:var(--season-on-primary,#FFFDF9);box-shadow:0 12px 28px rgba(20,30,40,.22)}#arruda-push-control.arruda-push-floating #arruda-push-toggle svg{width:21px;height:21px}#arruda-push-control.arruda-push-floating #arruda-push-toggle:active{transform:translateY(-1px)}@keyframes arruda-push-enter{from{opacity:0;transform:translate3d(0,24px,0) scale(.94)}to{opacity:1;transform:translate3d(0,0,0) scale(1)}}@media(max-width:650px){#arruda-push-control.arruda-push-floating{right:12px;left:auto;bottom:calc(16px + env(safe-area-inset-bottom,0px));max-width:calc(100vw - 24px)}#arruda-push-control.arruda-push-floating #arruda-push-toggle{width:54px;min-width:54px;height:54px;min-height:54px;padding:0 15px;font-size:11px}#arruda-push-control.arruda-push-floating #arruda-push-toggle:hover,#arruda-push-control.arruda-push-floating #arruda-push-toggle:focus-visible{width:min(224px,calc(100vw - 24px));min-width:min(224px,calc(100vw - 24px))}#arruda-push-control.arruda-push-floating #arruda-push-toggle svg{width:19px;height:19px}}@media(prefers-reduced-motion:reduce){#arruda-push-control *{transition:none!important;animation:none!important}}';
    document.head.append(style);
    {
      const positionFloatingControl = () => {
        const contact = document.querySelector(".whatsapp-float, [data-whatsapp-float]");
        if (!contact) {
          host.style.removeProperty("bottom");
          host.style.removeProperty("right");
          return;
        }
        const rect = contact.getBoundingClientRect();
        const gap = 12;
        const bottom = Math.max(12, window.innerHeight - rect.top + gap);
        host.style.bottom = bottom + "px";
        host.style.right = Math.max(12, window.innerWidth - rect.right) + "px";
      };
      positionFloatingControl();
      window.addEventListener("resize", positionFloatingControl, { passive: true });
      window.addEventListener("orientationchange", positionFloatingControl, { passive: true });
      window.addEventListener("scroll", positionFloatingControl, { passive: true });
      if ("ResizeObserver" in window) {
        const contact = document.querySelector(".whatsapp-float, [data-whatsapp-float]");
        if (contact) new ResizeObserver(positionFloatingControl).observe(contact);
      }
    }
    host.querySelector(".arruda-push-copy")?.setAttribute("aria-hidden", "true");
    document.body.append(host);
    const button = host.querySelector("button");
    const buttonLabel = host.querySelector("#arruda-push-label");
    const setButtonLabel = value => { buttonLabel.textContent = value; button.setAttribute("aria-label", value); };
    const status = host.querySelector("small");
    const fallback = host.querySelector("#arruda-push-fallback");
    let userInteracted = false;
    const say = value => { status.textContent = value; if (userInteracted) host.classList.add("has-status"); };
    const showFallback = () => {
      fallback.hidden = false;
      if (!admin) return;
      fallback.href = "/admin/pedidos.html";
      fallback.textContent = "Acompanhar pedidos no painel";
    };
    const hideFallback = () => { fallback.hidden = true; };
    const supported = "serviceWorker" in navigator && "PushManager" in window &&
      "Notification" in window && !!(window.crypto && window.crypto.subtle);
    const iosDevice = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const installedApp = navigator.standalone === true ||
      window.matchMedia("(display-mode: standalone)").matches;
    const base = admin ? "/admin/" : "/";
    const worker = admin ? "/admin/sw.js" : "/sw.js";
    const expectedScope = new URL(base, location.origin).href;
    const expectedWorker = new URL(worker, location.origin).href;
    let registration = null;
    let current = null;

    const decodeKey = async value => {
      if (typeof value !== "string" || !value.trim()) {
        const error = new Error("A chave pública VAPID não foi configurada no servidor.");
        error.stage = "config";
        throw error;
      }
      const encoded = value.trim();
      if (!/^[A-Za-z0-9_-]{87}$/.test(encoded)) {
        const error = new Error("A chave pública VAPID precisa estar em Base64 URL-safe, sem padding, e representar 65 bytes P-256.");
        error.stage = "vapid";
        throw error;
      }
      let bytes;
      try {
        const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/") + "=";
        bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
      } catch {
        const error = new Error("A chave pública VAPID não está em Base64 URL-safe válido.");
        error.stage = "vapid";
        throw error;
      }
      if (bytes.length !== 65 || bytes[0] !== 4) {
        const error = new Error("A chave pública VAPID não contém um ponto P-256 não comprimido de 65 bytes.");
        error.stage = "vapid";
        throw error;
      }
      try {
        await crypto.subtle.importKey("raw", bytes, { name: "ECDH", namedCurve: "P-256" }, false, []);
      } catch {
        const error = new Error("A chave pública VAPID não é um ponto válido da curva P-256. Confira VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY.");
        error.stage = "vapid";
        throw error;
      }
      return bytes;
    };
    const explainPermission = () => {
      const ua = navigator.userAgent;
      if (/Edg\//.test(ua)) return "Notificações bloqueadas. No Edge, abra as permissões do site pelo ícone ao lado do endereço e permita Notificações.";
      if (/Chrome\//.test(ua) && /Android/.test(ua)) return "Notificações bloqueadas. No Chrome Android, abra Informações do site > Permissões > Notificações e selecione Permitir.";
      if (/Firefox\//.test(ua)) return "Notificações bloqueadas. No Firefox, abra as permissões do site ao lado do endereço e altere Notificações para Permitir.";
      if (/Safari/.test(ua)) return "Notificações bloqueadas. No Safari, ajuste as configurações de notificações do site; no iPhone/iPad, use o app adicionado à Tela de Início.";
      return "Notificações bloqueadas. Abra as configurações do site pelo ícone ao lado do endereço e altere Notificações para Permitir.";
    };
    const postJson = async (url, body, timeoutMs = 15000) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(url, {
          method: "POST", credentials: "same-origin", cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body), signal: controller.signal
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          const error = new Error(data.erro || "O servidor recusou o registro da assinatura.");
          error.stage = "persist";
          error.httpStatus = response.status;
          throw error;
        }
        return data;
      } catch (error) {
        if (error.stage === "persist") throw error;
        const wrapped = new Error(error.name === "AbortError"
          ? "O servidor demorou para registrar a assinatura. Tente novamente."
          : "Não foi possível comunicar com o servidor para registrar a assinatura.");
        wrapped.name = error.name || "NetworkError";
        wrapped.stage = "persist";
        throw wrapped;
      } finally {
        clearTimeout(timer);
      }
    };
    const waitForActive = async reg => {
      if (reg.active?.state === "activated") return reg;
      await new Promise((resolve, reject) => {
        const workerRef = reg.installing || reg.waiting || reg.active;
        if (!workerRef) return reject(new Error("Service Worker sem instância ativa."));
        const timer = setTimeout(() => reject(new Error("Tempo esgotado aguardando o Service Worker.")), 12000);
        const finish = () => {
          if (reg.active?.state === "activated") { clearTimeout(timer); workerRef.removeEventListener("statechange", finish); resolve(); }
          else if (workerRef.state === "redundant") { clearTimeout(timer); workerRef.removeEventListener("statechange", finish); reject(new Error("Service Worker foi substituído antes de ativar.")); }
        };
        workerRef.addEventListener("statechange", finish);
        finish();
      });
      return reg;
    };
    const getRegistration = async () => {
      const reg = await navigator.serviceWorker.register(worker, { scope: base });
      if (reg.scope !== expectedScope) throw new Error("Escopo do Service Worker incompatível com esta área.");
      registration = await waitForActive(reg);
      if (registration.scope !== expectedScope) {
        throw new Error("O Service Worker foi registrado em um escopo diferente do esperado.");
      }
      if (registration.active?.scriptURL !== expectedWorker) {
        throw new Error("O Service Worker ativo não corresponde à área " + (admin ? "administrativa" : "do cliente") + ".");
      }
      return registration;
    };
    const getPublicKey = async () => {
      let response;
      try {
        response = await fetch("/api/push/vapid-public-key", { credentials: "same-origin", cache: "no-store" });
      } catch (cause) {
        const error = new Error("Não foi possível alcançar o endpoint de configuração do serviço Push.");
        error.stage = "server-route";
        error.cause = cause;
        throw error;
      }
      const data = await response.json().catch(() => ({}));
      if (response.status === 404) {
        const error = new Error("A rota /api/push/vapid-public-key não foi encontrada no servidor. Verifique a versão implantada da API.");
        error.stage = "server-route";
        error.httpStatus = 404;
        throw error;
      }
      if (response.status === 503) {
        const error = new Error(data.erro || "Serviço Push indisponível: configure as chaves VAPID no servidor.");
        error.stage = "server-config";
        error.httpStatus = 503;
        throw error;
      }
      if (!response.ok) {
        const error = new Error(data.erro || "O servidor não conseguiu fornecer a chave pública VAPID.");
        error.stage = "server-route";
        error.httpStatus = response.status;
        throw error;
      }
      if (typeof data.publicKey !== "string" || !data.publicKey.trim()) {
        const error = new Error("O endpoint do serviço Push respondeu sem uma chave pública VAPID válida.");
        error.stage = "server-config";
        error.httpStatus = response.status;
        throw error;
      }
      if (data.enabled !== true) {
        const error = new Error(data.erro || "Serviço Push desabilitado no servidor.");
        error.stage = "server-config";
        error.httpStatus = response.status;
        throw error;
      }
      return decodeKey(data.publicKey);
    };
    const subscribeWithTimeout = async options => {
      const maxAttempts = 2;
      let lastError;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        let timedOut = false;
        let timer;
        try {
          const pending = registration.pushManager.subscribe(options);
          pending.then(subscription => {
            if (timedOut) subscription.unsubscribe().catch(() => {});
          }).catch(() => {});
          const subscription = await Promise.race([
            pending,
            new Promise((_, reject) => {
              timer = setTimeout(() => {
                timedOut = true;
                const error = new Error("Tempo esgotado aguardando o serviço Push do navegador.");
                error.name = "PushTimeoutError";
                error.stage = "subscribe";
                reject(error);
              }, 25000);
            })
          ]);
          return subscription;
        } catch (error) {
          lastError = error;
          if (attempt >= maxAttempts || !["AbortError", "NetworkError", "PushTimeoutError"].includes(error?.name)) {
            error.stage = "subscribe";
            error.attempt = attempt;
            throw error;
          }
          log("subscribe-retry", Object.assign(new Error("Tentativa " + attempt + " falhou: " + (error.message || error.name)), { name: error.name }));
          await new Promise(resolve => setTimeout(resolve, 1200));
        } finally {
          clearTimeout(timer);
        }
      }
      lastError.stage = "subscribe";
      throw lastError;
    };
    const handleError = error => {
      if (error?.stage === "subscribe" || error?.name === "AbortError" || error?.name === "NotAllowedError") {
        log("subscribe", error);
      } else if (error?.stage === "persist") {
        log("persist", { name: error.name, message: "HTTP " + (error.httpStatus || "rede") + ": " + error.message });
      } else {
        log(error?.stage || "setup", error);
      }
      if (error?.httpStatus === 401) { host.hidden = true; return; }
      if (error?.name === "NotAllowedError" || Notification.permission === "denied") return say(explainPermission());
      if (error?.stage === "server-route") return say("O endpoint do serviço Push está indisponível no servidor. A equipe técnica precisa verificar /api/push/vapid-public-key e a implantação da API. Isso não é um bloqueio de permissão ou do Shields.");
      if (error?.stage === "server-config") return say(error.message || "O serviço Push está temporariamente indisponível por configuração do servidor.");
      if (error?.stage === "persist") return say("A assinatura foi criada, mas não foi salva no servidor (HTTP " + (error.httpStatus || "sem resposta") + "). Tente sincronizar novamente.");
      if (error?.stage === "vapid") return say("A chave VAPID do servidor é inválida. A equipe responsável deve conferir VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY; não é necessário alterar as permissões do navegador.");
      if (error?.stage === "subscribe" && (error?.name === "InvalidAccessError" || error?.name === "DataError" || error?.name === "TypeError")) return say("O navegador rejeitou a chave VAPID ou os parâmetros da assinatura. Confira a configuração VAPID do servidor e tente novamente.");
      if (error?.stage === "subscribe" && (error?.name === "AbortError" || error?.name === "PushTimeoutError" || error?.name === "NetworkError")) return say("O navegador não conseguiu alcançar o serviço de notificações Push, mesmo após uma nova tentativa. A chave VAPID e o servidor já foram verificados nesta etapa. Feche e reabra o navegador e confira se a rede permite o serviço Push do navegador. Se continuar, este navegador ou perfil pode não conseguir usar Push nesta rede.");
      if (error?.stage === "subscribe") return say("O navegador não conseguiu concluir a assinatura Push. Verifique se o serviço Push é compatível e se Shields, extensões ou VPN não estão bloqueando a conexão.");
      say(error?.message || "Não foi possível ativar notificações neste dispositivo.");
    };
    const getAccountStatus = async () => {
      const response = await fetch("/api/push/status", { credentials: "same-origin", cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      return { response, data };
    };
    const requireAuthenticated = async () => {
      const { response, data } = await getAccountStatus();
      if (response.status === 401 || data.authenticated !== true) {
        host.hidden = true;
        return null;
      }
      if (response.status === 503) {
        const error = new Error(data.erro || "Notificações ainda não configuradas.");
        error.stage = "server-config";
        throw error;
      }
      if (!response.ok) throw new Error(data.erro || "Não foi possível validar sua sessão.");
      return data;
    };
    const persist = async subscription => {
      try {
        await postJson("/api/push/subscriptions", { subscription: subscription.toJSON() });
      } catch (error) {
        await subscription.unsubscribe().catch(() => {});
        current = null;
        throw error;
      }
    };
    const update = async () => {
      button.disabled = true;
      try {
        // A permissão e a assinatura do navegador sobrevivem ao fechamento do site.
        // A preferência local mantém a escolha visual neste dispositivo; o servidor
        // continua sendo a fonte de verdade da assinatura vinculada à conta.
        if (readPreference() && supported && Notification.permission === "granted") {
          await getRegistration();
          current = await registration.pushManager.getSubscription();
          if (current) {
            host.hidden = true;
            return;
          }
          savePreference(false);
        }
        if (!supported) {
          say("Este navegador não oferece suporte completo a notificações Push.");
          showFallback();
          return;
        }
        if (iosDevice && !installedApp) {
          say("No iPhone ou iPad, adicione o site à Tela de Início para habilitar notificações.");
          showFallback();
          return;
        }
        const accountData = await requireAuthenticated();
        if (!accountData) return;
        await getRegistration();
        current = await registration.pushManager.getSubscription();
        if (current && !accountData.subscribed) {
          try {
            await postJson("/api/push/subscriptions", { subscription: current.toJSON() });
            accountData.subscribed = true;
            savePreference(true);
          } catch (error) {
            handleError(error);
            showFallback();
            setButtonLabel("Sincronizar");
            return;
          }
        }
        if (current && accountData.subscribed === true && Notification.permission === "granted") {
          savePreference(true);
          host.hidden = true;
          return;
        }
        setButtonLabel(current ? "Desativar notificações" : "Permitir notificações");
        if (current) { say("Notificações ativadas neste dispositivo."); hideFallback(); }
        else if (Notification.permission === "denied") { say(explainPermission()); showFallback(); }
        else { say("Este dispositivo está pronto para tentar ativar notificações."); hideFallback(); }
      } catch (error) {
        handleError(error);
        showFallback();
      } finally {
        button.disabled = false;
      }
    };
    button.addEventListener("click", async () => {
      userInteracted = true;
      host.classList.add("has-status");
      button.disabled = true;
      hideFallback();
      try {
        const accountData = await requireAuthenticated();
        if (!accountData) return;
        if (!supported) throw new Error("Este navegador não oferece suporte completo a notificações Push.");
        if (iosDevice && !installedApp) throw new Error("No iPhone ou iPad, adicione o site à Tela de Início antes de ativar notificações.");
        if (!registration) await getRegistration();
        current = await registration.pushManager.getSubscription();
        if (current && buttonLabel.textContent === "Sincronizar") {
          await persist(current);
          savePreference(true);
          say("Assinatura existente sincronizada com o servidor.");
          hideFallback();
        } else if (current) {
          const response = await fetch("/api/push/subscriptions", {
            method: "DELETE", credentials: "same-origin", cache: "no-store",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint: current.endpoint })
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) {
            const error = new Error(data.erro || "Não foi possível desativar a assinatura.");
            error.stage = "persist";
            error.httpStatus = response.status;
            throw error;
          }
          await current.unsubscribe();
          current = null;
          savePreference(false);
          say("Notificações desativadas neste dispositivo.");
          showFallback();
        } else {
          if (Notification.permission === "denied") throw Object.assign(new Error(explainPermission()), { name: "NotAllowedError" });
          const permission = await Notification.requestPermission();
          if (permission !== "granted") {
            if (permission === "denied") throw Object.assign(new Error(explainPermission()), { name: "NotAllowedError" });
            throw new Error("Permissão para notificações não concedida.");
          }
          const applicationServerKey = await getPublicKey();
          try {
            current = await subscribeWithTimeout({ userVisibleOnly: true, applicationServerKey });
          } catch (error) {
            error.stage = "subscribe";
            throw error;
          }
          try {
            await persist(current);
          } catch (error) {
            throw error;
          }
          savePreference(true);
          say("Notificações ativadas neste dispositivo.");
          hideFallback();
          host.hidden = true;
        }
      } catch (error) {
        handleError(error);
        showFallback();
      } finally {
        button.disabled = false;
        setButtonLabel(current ? "Desativar notificações" : "Permitir notificações");
      }
    });
    void update();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount, { once: true });
  else mount();
})();