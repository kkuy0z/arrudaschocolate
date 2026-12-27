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
    if (path.startsWith("/api/webhooks/") || path === "/api/webhooks" ||
        path.startsWith("/api/pix-email/") || path.startsWith("/api/whatsapp/meta/webhook")) {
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

    // Clientes de integração sem Origin/Referer permanecem compatíveis. Navegadores
    // modernos enviam Origin em operações POST/PUT/PATCH/DELETE; Fetch Metadata
    // bloqueia explicitamente contextos cross-site mesmo sem Origin.
    return next();
  };
};
