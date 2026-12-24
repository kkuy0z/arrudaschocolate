const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("arquivos de ambiente reais permanecem ignorados pelo Git", () => {
  const ignore = read(".gitignore");
  assert.match(ignore, /^\.env\s*$/m);
  assert.match(ignore, /^\.env\.\*\s*$/m);
  assert.match(ignore, /^!\.env\.example\s*$/m);
});

test("rotas administrativas principais exigem autenticação", () => {
  const files = ["server.js", "server/modules/management.js", "server/modules/channels.js"];
  for (const file of files) {
    const source = read(file);
    const routePattern = /app\.(?:get|post|put|patch|delete)\(\s*(['"`])([^'"`]+)\1([\s\S]*?)(?=\n\s*app\.|\n\s*\}\);|$)/g;
    for (const match of source.matchAll(routePattern)) {
      if (match[2].startsWith("/api/admin/") && match[2] !== "/api/admin/login") {
        assert.match(match[3], /autenticar/, file + " " + match[2] + " deve exigir autenticar");
      }
    }
  }
});

test("rotas privadas da área do cliente declaram customerAuth", () => {
  const source = read("server/modules/storefront.js");
  const routePattern = /app\.(?:get|post|put|patch|delete)\(\s*(['"`])([^'"`]+)\1([\s\S]*?)(?=\n\s*app\.|\n\s*\}\);|$)/g;
  for (const match of source.matchAll(routePattern)) {
    const route = match[2];
    if (/^\/api\/storefront\/(?:me|addresses|payments|orders|cards)/.test(route) && !route.endsWith("/events")) {
      assert.match(match[3], /customerAuth/, route + " deve exigir customerAuth");
    }
  }
});

test("endpoint de health check e limites de autenticação estão presentes", () => {
  const server = read("server.js");
  const storefront = read("server/modules/storefront.js");
  assert.match(server, /app\.get\(\["\/health", "\/api\/health"\]/);
  assert.match(server, /loginLimiter/);
  assert.match(server, /app\\.post\\("\/api\/admin\/login", loginLimiter/);
  assert.match(storefront, /customerLoginLimiter/);
  assert.match(storefront, /expires_at>UTC_TIMESTAMP\(\)/);
});

test("páginas de erro e documentos legais estão publicados no frontend", () => {
  for (const file of ["src/public/404.html", "src/public/500.html", "src/public/legal.html", "src/public/robots.txt", "src/public/sitemap.xml"]) {
    assert.ok(fs.existsSync(path.join(root, file)), file + " deve existir");
  }
});
