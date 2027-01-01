"use strict";

const ROLE = Object.freeze({
  OWNER: "proprietario",
  MANAGER: "gerente",
  SERVICE: "atendimento",
  PRODUCTION: "producao",
});

function permissionFor(method, pathname) {
  const path = String(pathname || "").split("?")[0];
  const verb = String(method || "GET").toUpperCase();
  if (path === "/api/admin/logout") return [ROLE.OWNER, ROLE.MANAGER, ROLE.SERVICE, ROLE.PRODUCTION];
  if (/^\/api\/admin\/administradores(?:\/|$)/.test(path)) return [ROLE.OWNER];
  if (/pix|payment|pagamento/i.test(path)) return [ROLE.OWNER, ROLE.MANAGER];
  if (/^\/api\/admin\/orders(?:\/|$)/.test(path)) {
    if (verb === "GET" || verb === "HEAD") return [ROLE.OWNER, ROLE.MANAGER, ROLE.SERVICE, ROLE.PRODUCTION];
    if (verb === "PATCH" && /(?:status|fulfillment|delivery-issue)/i.test(path)) return [ROLE.OWNER, ROLE.MANAGER, ROLE.SERVICE, ROLE.PRODUCTION];
    return [ROLE.OWNER, ROLE.MANAGER, ROLE.SERVICE];
  }
  if (/^\/api\/admin\/(?:quadro-dados|.*\/precificacao)(?:\/|$)/.test(path)) return [ROLE.OWNER, ROLE.MANAGER];
  if (/^\/api\/admin\/insumos(?:\/|$)/.test(path)) {
    if (verb === "GET" || verb === "HEAD") return [ROLE.OWNER, ROLE.MANAGER, ROLE.PRODUCTION];
    if (/\/movimentacoes(?:\/|$)/.test(path) && verb === "POST") return [ROLE.OWNER, ROLE.MANAGER, ROLE.PRODUCTION];
    return [ROLE.OWNER, ROLE.MANAGER];
  }
  if (/^\/api\/admin\/receitas(?:\/|$)/.test(path)) {
    if (verb === "GET" || verb === "HEAD") return [ROLE.OWNER, ROLE.MANAGER, ROLE.PRODUCTION];
    return [ROLE.OWNER, ROLE.MANAGER];
  }
  if (/^\/api\/admin\/produtos\/[^/]+\/alimentacao$/.test(path) && verb === "PUT") return [ROLE.OWNER, ROLE.MANAGER, ROLE.PRODUCTION];
  if (/^\/api\/admin\/(?:produtos|categorias|fornecedores|promocoes|cupons|ofertas|avaliacoes|reviews)(?:\/|$)/.test(path)) {
    if (verb === "GET" || verb === "HEAD") return [ROLE.OWNER, ROLE.MANAGER, ROLE.SERVICE, ROLE.PRODUCTION];
    return [ROLE.OWNER, ROLE.MANAGER];
  }
  if (/^\/api\/admin\/upload$/.test(path)) return [ROLE.OWNER, ROLE.MANAGER];
  if (/^\/api\/admin\/lotes(?:\/|$)/.test(path)) return [ROLE.OWNER, ROLE.MANAGER, ROLE.PRODUCTION];
  if (/^\/api\/admin\/(?:push|notifications|canais|channels)/.test(path)) return [ROLE.OWNER, ROLE.MANAGER];
  if (/^\/api\/admin\//.test(path)) return [ROLE.OWNER, ROLE.MANAGER];
  return [ROLE.OWNER, ROLE.MANAGER, ROLE.SERVICE, ROLE.PRODUCTION];
}

function hasPermission(profile, method, pathname) {
  return permissionFor(method, pathname).includes(String(profile || ""));
}

module.exports = { ROLE, permissionFor, hasPermission };
