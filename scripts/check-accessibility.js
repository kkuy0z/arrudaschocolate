const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..", "src", "public");
const htmlFiles = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith(".html")) htmlFiles.push(full);
  }
}
walk(root);
const failures = [];
for (const file of htmlFiles) {
  const html = fs.readFileSync(file, "utf8");
  for (const match of html.matchAll(/<img\b([^>]*)>/gi)) {
    if (!/\balt\s*=/i.test(match[1])) failures.push(path.relative(root, file) + ": imagem sem atributo alt");
  }
  for (const match of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) {
    const attrs = match[1] || "";
    const body = (match[2] || "").replace(/<svg\b[\s\S]*?<\/svg>/gi, "").replace(/<[^>]*>/g, "").replace(/&(?:nbsp|times|plus|minus);/gi, "").trim();
    if (!body && !/\b(?:aria-label|aria-labelledby|title)\s*=/i.test(attrs)) {
      failures.push(path.relative(root, file) + ": botão somente-ícone sem nome acessível");
    }
  }
}
const catalog = fs.readFileSync(path.join(root, "cardapio.html"), "utf8");
const expectedProductAlt = 'alt="' + "'+esc(product.nome)+'" + '"';
if (!catalog.includes(expectedProductAlt)) failures.push("cardapio.html: imagem dinâmica de produto sem alt descritivo");
if (!catalog.includes('aria-label="Diminuir quantidade"') || !catalog.includes('aria-label="Aumentar quantidade"')) failures.push("cardapio.html: controle de quantidade sem aria-label");
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("Acessibilidade básica: OK (" + htmlFiles.length + " páginas HTML verificadas).");
