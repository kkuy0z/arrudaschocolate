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
      if (match[2].startsWith("/api/admin/") && match[2] !== "/api/admin/login" && match[2] !== "/api/admin/login/verify") {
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

test("entrada dos painéis é protegida por sessão, sem flash e sem cache privado", () => {
  const server = read("server.js");
  const customerPage = read("src/public/minha-conta.html");
  const adminPage = read("src/public/admin/index.html");
  const authCss = read("src/public/auth-guard.css");

  assert.match(server, /app\.get\("\/minha-conta\.html"/);
  assert.match(server, /readCustomerSession\(req\)/);
  assert.match(server, /payload\.role !== "customer"/);
  assert.match(server, /app\.get\(\["\/admin", "\/admin\/", "\/admin\/index\.html", "\/admin\/login"\]/);
  assert.match(server, /payload\.role !== "admin"/);
  assert.match(server, /setNoStore\(res\)/);
  assert.match(server, /app\.post\("\/api\/admin\/logout", autenticar/);
  assert.match(server, /admin_login_challenges/);
  assert.match(server, /admin_sessions/);
  assert.doesNotMatch(server, /adminLoginChallenges = new Map/);

  assert.match(customerPage, /data-auth-state="checking"/);
  assert.match(customerPage, /initialParams\.get\("auth"\)==="customer"/);
  assert.match(customerPage, /location\.replace\("\/minha-conta\.html\?auth=login"\)/);
  assert.match(adminPage, /data-auth-state="checking"/);
  assert.match(adminPage, /location\.pathname==="\/admin\/login"/);
  assert.match(adminPage, /location\.replace\("\/admin\/login"\)/);
  assert.match(authCss, /body\[data-auth-state="checking"\]/);
  assert.match(authCss, /authGuardSpin/);
});

test("endpoint de health check e limites de autenticação estão presentes", () => {
  const server = read("server.js");
  const storefront = read("server/modules/storefront.js");
  assert.match(server, /app\.get\(\["\/health", "\/api\/health"\]/);
  assert.match(server, /loginLimiter/);
  assert.ok(server.includes('app.post("/api/admin/login", loginLimiter'));
  assert.match(storefront, /customerLoginLimiter/);
  assert.match(storefront, /expires_at>UTC_TIMESTAMP\(\)/);
});

test("páginas de erro e documentos legais estão publicados no frontend", () => {
  for (const file of ["src/public/404.html", "src/public/500.html", "src/public/legal.html", "src/public/robots.txt", "src/public/sitemap.xml"]) {
    assert.ok(fs.existsSync(path.join(root, file)), file + " deve existir");
  }
});


test("exclusão de conta exige autenticação, confirmação OTP e preserva histórico anonimizado", () => {
  const storefront = read("server/modules/storefront.js");
  assert.match(storefront, /app\.post\("\/api\/storefront\/account-deletion\/send-code", customerLoginLimiter, customerAuth/);
  assert.match(storefront, /app\.delete\("\/api\/storefront\/account", customerLoginLimiter, customerAuth/);
  assert.match(storefront, /confirmacao.*EXCLUIR/);
  assert.match(storefront, /storefront_account_deletion_codes/);
  assert.match(storefront, /cliente_nome='Usuário removido'/);
  assert.match(storefront, /ativo=FALSE/);
  assert.match(storefront, /status NOT IN \('concluido','cancelado'\)/);
});

test("métodos de acesso são registrados e podem ser gerenciados", () => {
  const storefront = read("server/modules/storefront.js");
  assert.match(storefront, /storefront_customer_auth_methods/);
  assert.match(storefront, /app\.get\("\/api\/storefront\/auth-methods"/);
  assert.match(storefront, /app\.delete\("\/api\/storefront\/auth-methods\/:provider"/);
  const account = read("src/public/minha-conta.html");
  assert.match(account, /authMethodsList/);
  assert.doesNotMatch(account, /esqueci minha senha|alterar senha/i);
});

test("checkout Pix não expõe liquidação simulada e confirmação manual exige admin", () => {
  const storefront = read("server/modules/storefront.js");
  assert.doesNotMatch(storefront, /testing\/payments\/:code\/status/);
  assert.doesNotMatch(storefront, /mockPaymentMode|PAYMENT_MODE/);
  assert.match(storefront, /app\.get\("\/api\/admin\/storefront\/payments\/pending",authenticate,adminAllowed/);
  assert.match(storefront, /app\.post\("\/api\/admin\/storefront\/payments\/:reference\/confirm",authenticate,adminAllowed/);
  const confirmation = read("server/modules/pix-manual-confirmation.js");
  assert.match(confirmation, /confirmed_by=\?,confirmed_at=UTC_TIMESTAMP\(\),confirmed_amount=\?/);
  assert.match(confirmation, /FOR UPDATE/);
  assert.match(confirmation, /httpError\(409/);
  assert.ok(fs.existsSync(path.join(root, "scripts/integration-storefront-flow.js")));
});

test("comando de smoke test de produção está disponível", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.scripts["smoke:prod"], "node scripts/smoke.js https://www.arrudaschocolates.com.br");
});


test("proxy headers não são confiados por padrão e logs não incluem query string", () => {
  const server = read("server.js");
  const storefront = read("server/modules/storefront.js");
  assert.match(server, /app\.set\("trust proxy", trustProxyHops \|\| false\)/);
  assert.match(server, /TRUST_PROXY_HOPS/);
  assert.doesNotMatch(storefront, /req\.originalUrl/);
});

test("módulos runtime não executam DDL e tabelas de canais são verificadas via INFORMATION_SCHEMA", () => {
  const runtimeFiles = [
    "server.js",
    "server/modules/management.js",
    "server/modules/channels.js",
    "server/modules/storefront.js",
    "server/modules/promotions.js",
    "server/modules/reviews-offers.js",
  ];
  for (const file of runtimeFiles) {
    assert.doesNotMatch(read(file), /\\bCREATE\\s+TABLE\\b/i, file + " não pode criar tabelas em runtime");
  }
  assert.match(read("server/modules/channels.js"), /INFORMATION_SCHEMA\.TABLES/);
});

test("tokens e slugs não dependem de Math.random", () => {
  for (const file of ["server.js", "server/modules/management.js", "server/modules/storefront.js", "server/modules/channels.js"]) {
    assert.doesNotMatch(read(file), /Math\.random\s*\(/, file);
  }
  assert.match(read("server/modules/management.js"), /crypto\.randomBytes/);
});

test("códigos temporários de e-mail e OAuth são consumidos uma única vez", () => {
  const storefront = read("server/modules/storefront.js");
  assert.match(storefront, /DELETE FROM storefront_auth_codes WHERE id=\? AND expires_at>UTC_TIMESTAMP\(\) AND tentativas<5 AND code_hash=\?/);
  assert.match(storefront, /DELETE FROM storefront_oauth_codes WHERE code_hash=\? AND expires_at>UTC_TIMESTAMP\(\)/);
  assert.match(storefront, /FOR UPDATE/);
  assert.match(storefront, /crypto\.timingSafeEqual/);
});

test("parser Gmail limita entrada e usa criptografia autenticada AES-GCM", () => {
  const gmail = read("server/modules/gmail-pix-integration.js");
  assert.match(gmail, /MAX_GMAIL_BODY_CHARS = 100000/);
  assert.match(gmail, /depth > 12/);
  assert.match(gmail, /createCipheriv\(\s*"aes-256-gcm"/);
  assert.match(gmail, /createDecipheriv\(/);
  assert.match(gmail, /crypto\.timingSafeEqual/);
  assert.doesNotMatch(gmail, /aes-(?:128|192|256)-(?:cbc|ecb)/i);
});

test("respostas privadas e APIs bloqueiam armazenamento compartilhado", () => {
  const server = read("server.js");
  assert.match(server, /no-store, no-cache, must-revalidate, proxy-revalidate/);
  assert.match(server, /app\.use\(\(req, res, next\) => \{[\s\S]*?req\.path\.startsWith\("\/api\/"\)/);
  assert.match(server, /app\.get\(\["\/admin"/);
  assert.match(server, /app\.get\("\/minha-conta\.html"/);
});

test("e-mails HTML escapam valores externos antes de interpolar templates", () => {
  const notifications = read("server/modules/email-notifications.js");
  assert.match(notifications, /const name = escapeHtml\(customerName/);
  assert.match(notifications, /const code = escapeHtml\(orderCode/);
  assert.match(notifications, /const url = escapeHtml\(finalAccountUrl\)/);
});


test("upload multipart usa Multer corrigido e limites explícitos de parsing", () => {
  const pkg = JSON.parse(read("package.json"));
  const lock = JSON.parse(read("package-lock.json"));
  const upload = read("server/modules/product-images.js");
  assert.equal(pkg.dependencies.multer, "^2.5.0");
  assert.equal(lock.packages["node_modules/multer"].version, "2.5.0");
  assert.match(upload, /fieldSize: 16 \* 1024/);
  assert.match(upload, /fieldNestingDepth: 2/);
  assert.match(upload, /fileSize: MAX_IMAGE_SIZE/);
  assert.match(upload, /MAX_CONCURRENT_UPLOADS = 1/);
  assert.match(upload, /imageDimensions/);
});
