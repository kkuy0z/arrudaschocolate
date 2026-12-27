"use strict";
(() => {
  const admin = location.pathname.startsWith("/admin/");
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
        await getRegistration();
        const accountResponse = await fetch("/api/push/status", { credentials: "same-origin", cache: "no-store" });
        const accountData = await accountResponse.json().catch(() => ({}));
        if (accountResponse.status === 401) { host.hidden = true; return; }
        if (accountResponse.status === 503) {
          say(accountData.erro || "Notificações ainda não configuradas.");
          showFallback();
          return;
        }
        if (!accountResponse.ok) throw new Error(accountData.erro || "Não foi possível consultar sua conta.");
        current = await registration.pushManager.getSubscription();
        if (current && !accountData.subscribed) {
          try {
            await postJson("/api/push/subscriptions", { subscription: current.toJSON() });
            accountData.subscribed = true;
          } catch (error) {
            handleError(error);
            showFallback();
            button.textContent = "Sincronizar";
            return;
          }
        }
        button.textContent = current ? "Desativar" : "Ativar";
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
      button.disabled = true;
      hideFallback();
      try {
        if (!supported) throw new Error("Este navegador não oferece suporte completo a notificações Push.");
        if (iosDevice && !installedApp) throw new Error("No iPhone ou iPad, adicione o site à Tela de Início antes de ativar notificações.");
        if (!registration) await getRegistration();
        current = await registration.pushManager.getSubscription();
        if (current && button.textContent === "Sincronizar") {
          await persist(current);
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
          say("Notificações ativadas neste dispositivo.");
          hideFallback();
        }
      } catch (error) {
        handleError(error);
        showFallback();
      } finally {
        button.disabled = false;
        button.textContent = current ? "Desativar" : "Ativar";
      }
    });
    void update();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount, { once: true });
  else mount();
})();