"use strict";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function getRequestOrigin(req) {
  const origin = req.headers.origin;
  if (origin) {
    try { return new URL(origin).origin; } catch { return null; }
  }

  const referer = req.headers.referer;
  if (referer) {
    try { return new URL(referer).origin; } catch { return null; }
  }

  return undefined;
}

module.exports = function createCsrfProtection(allowedOrigins) {
  const allowed = allowedOrigins instanceof Set ? allowedOrigins : new Set(allowedOrigins || []);

  return function csrfProtection(req, res, next) {
    if (SAFE_METHODS.has(String(req.method || "GET").toUpperCase())) return next();

    // Webhooks de terceiros não usam cookies de sessão do navegador; cada integração
    // valida sua própria assinatura criptográfica antes de aceitar o evento.
    const path = String(req.path || "");
    if (path.startsWith("/api/webhooks/") || path === "/api/webhooks") {
      return next();
    }

    const fetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();
    if (fetchSite === "cross-site") {
      return res.status(403).json({ erro: "Requisição bloqueada por proteção CSRF.", code: "CSRF_CROSS_SITE" });
    }

    const requestOrigin = getRequestOrigin(req);
    if (requestOrigin === null || (requestOrigin && !allowed.has(requestOrigin))) {
      return res.status(403).json({ erro: "Origem não autorizada para esta operação.", code: "CSRF_ORIGIN_DENIED" });
    }

    // Exceção legítima: clientes servidor-a-servidor autenticados por Bearer
    // não dependem de cookies e podem omitir Origin/Referer. Já uma sessão de
    // navegador por cookie exige Origin/Referer permitido ou Fetch Metadata
    // same-origin/same-site. Não aceitar POST por cookie sem qualquer sinal de origem.
    if (requestOrigin === undefined) {
      const cookieHeader = String(req.headers.cookie || "");
      const hasSessionCookie = /(?:^|;\\s*)(?:arruda_admin_session|arruda_customer_session)=/.test(cookieHeader);
      const bearer = /^Bearer\\s+\\S+/i.test(String(req.headers.authorization || ""));
      if (hasSessionCookie && !bearer && !["same-origin", "same-site"].includes(fetchSite)) {
        return res.status(403).json({ erro: "Não foi possível validar a origem desta operação. Atualize a página e tente novamente.", code: "CSRF_ORIGIN_REQUIRED" });
      }
    }
    return next();
  };
};
