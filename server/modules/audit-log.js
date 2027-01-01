"use strict";

const { randomUUID } = require("crypto");

function classify(method, path) {
  const verb = String(method || "").toUpperCase();
  if (verb === "POST" && /(?:confirm|confirmation|verify)/i.test(path)) return "confirm";
  if (verb === "POST") return "create";
  if (verb === "DELETE") return "delete";
  if ((verb === "PUT" || verb === "PATCH") && /(?:perfil|permission)/i.test(path)) return "permission_change";
  if (verb === "PUT" || verb === "PATCH") return "update";
  return "action";
}

function safeResource(path) {
  return String(path || "").split("?")[0].replace(/\/[0-9]+(?=\/|$)/g, "/:id").slice(0, 80);
}

function recordAdminEvent(pool, event) {
  const details = {
    status: Number(event.status) || 0,
    requestId: String(event.requestId || "").slice(0, 36),
  };
  return pool.execute(
    "INSERT INTO admin_audit_log (event_uuid,admin_id,admin_email,admin_profile,action,resource,resource_id,request_id,http_method,route,outcome,details) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
    [randomUUID(), event.adminId || null, event.email || null, event.profile || null,
      event.action, event.resource, event.resourceId || null, event.requestId || null,
      event.method || null, event.route || null, event.status >= 400 ? "failure" : "success",
      JSON.stringify(details)],
  );
}

module.exports = function registerAdminAudit(app, pool) {
  app.use((req, res, next) => {
    if (!req.path.startsWith("/api/") || !["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return next();
    let written = false;
    res.once("finish", () => {
      if (written || !req.admin) return;
      written = true;
      const path = req.path;
      const match = path.match(/\/(\d+)(?:\/|$)/);
      recordAdminEvent(pool, {
        adminId: req.admin.id, email: req.admin.email, profile: req.admin.perfil,
        action: classify(req.method, path), resource: safeResource(path),
        resourceId: match?.[1] || null, requestId: req.requestId,
        method: req.method, route: path, status: res.statusCode,
      }).catch(error => console.error("[AdminAudit] persist_failed", {
        requestId: req.requestId, code: error.code || "AUDIT_WRITE_FAILED",
      }));
    });
    next();
  });
};

module.exports.recordAdminEvent = recordAdminEvent;
