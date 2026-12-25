const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "pix-email-monitor.gs"), "utf8");

function loadMonitor() {
  const context = {
    console,
    Logger: { log() {}, warn() {}, clear() {} },
    Utilities: { newBlob(value) { return { getBytes: () => Buffer.from(String(value), "utf8") }; } },
    PropertiesService: {},
    GmailApp: {},
    LockService: {},
    ScriptApp: {},
    UrlFetchApp: {}
  };
  vm.createContext(context);
  vm.runInContext(source, context, { filename: "pix-email-monitor.gs" });
  return context;
}

const authHeader = [
  "mx.google.com;",
  " dkim=pass header.i=@nubank.com.br header.s=mail;",
  " spf=pass (google.com: domain of aviso@nubank.com.br designates 192.0.2.1 as permitted sender) smtp.mailfrom=aviso@nubank.com.br;",
  " dmarc=pass (p=NONE sp=NONE dis=NONE) header.from=nubank.com.br"
].join("\n");

function message(html, plain = "") {
  return { getBody: () => html, getPlainBody: () => plain };
}

test("aceita Authentication-Results Gmail com header.i, SPF e DMARC válidos", () => {
  const monitor = loadMonitor();
  assert.equal(monitor.hasTrustedAuthentication(authHeader), true);
});

test("aceita header.d alinhado e rejeita d=externo mesmo com i= alinhado", () => {
  const monitor = loadMonitor();
  const valid = "mx.google.com; dkim=pass header.d=nubank.com.br header.i=@nubank.com.br; spf=pass smtp.mailfrom=aviso@nubank.com.br; dmarc=pass header.from=nubank.com.br";
  const invalid = "mx.google.com; dkim=pass header.d=sendgrid.info header.i=@nubank.com.br; spf=pass smtp.mailfrom=aviso@nubank.com.br; dmarc=pass header.from=nubank.com.br";
  assert.equal(monitor.hasTrustedAuthentication(valid), true);
  assert.equal(monitor.hasTrustedAuthentication(invalid), false);
});

test("rejeita falha ou ausência de qualquer mecanismo SPF/DKIM/DMARC e authserv-id externo", () => {
  const monitor = loadMonitor();
  assert.equal(monitor.hasTrustedAuthentication(authHeader.replace("spf=pass", "spf=fail")), false);
  assert.equal(monitor.hasTrustedAuthentication(authHeader.replace("dmarc=pass", "dmarc=fail")), false);
  assert.equal(monitor.hasTrustedAuthentication(authHeader.replace("dkim=pass", "dkim=fail")), false);
  assert.equal(monitor.hasTrustedAuthentication(authHeader.replace("mx.google.com", "mail.example.net")), false);
});

test("extrai valor único e nome, ignorando rodapé Nubank", () => {
  const monitor = loadMonitor();
  const body = "<div>FULANO DE TAL e o valor já está disponível na sua conta Nu Empresas</div><div>R$ 123,45</div><footer>Central de ajuda · Nu Pagamentos S.A. · R$ 999,99</footer>";
  assert.deepEqual(
    JSON.parse(JSON.stringify(monitor.parsePixEmail(message(body, "FULANO DE TAL e o valor já está disponível na sua conta Nu Empresas R$ 123,45")))),
    { amount: "123.45", payerName: "FULANO DE TAL" }
  );
});

test("normaliza milhar brasileiro e rejeita múltiplos valores monetários distintos", () => {
  const monitor = loadMonitor();
  const one = "<p>MARIA DA SILVA e o valor já está disponível na sua conta Nu Empresas</p><p>R$ 1.234,56</p>";
  const two = "<p>MARIA DA SILVA e o valor já está disponível na sua conta Nu Empresas</p><p>R$ 123,45</p><p>Tarifa R$ 10,00</p>";
  assert.equal(monitor.parsePixEmail(message(one)).amount, "1234.56");
  assert.equal(monitor.parsePixEmail(message(two)), null);
});

test("registra versão e motivo no estado review", () => {
  const monitor = loadMonitor();
  const values = new Map();
  const props = {
    setProperty(key, value) { values.set(key, value); },
    getProperty(key) { return values.get(key) || null; }
  };
  monitor.markMessageHandled_(props, "gmail-message-123", "review", "parse");
  const record = monitor.getMessageOutcome_(props, "gmail-message-123");
  assert.equal(record.outcome, "review");
  assert.equal(record.reason, "parse");
  assert.equal(record.parserVersion, monitor.CONFIG.PARSER_VERSION);
});

test("resumo de erro redige segredo e preserva requestId", () => {
  const monitor = loadMonitor();
  const summary = monitor.summarizeWebhookResponse_({
    getContentText: () => JSON.stringify({
      erro: "secret=private-value",
      requestId: "request-123"
    })
  });
  assert.match(summary, /request-123/);
  assert.doesNotMatch(summary, /private-value/);
  assert.match(summary, /\[redacted\]/);
});
