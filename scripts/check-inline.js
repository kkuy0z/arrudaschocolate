const fs = require("node:fs");
const vm = require("node:vm");
const files = [
  "src/public/cardapio.html",
  "src/public/inicio/index.html",
  "src/public/minha-conta.html",
  "src/public/legal.html"
];
let errors = 0;
for (const file of files) {
  const html = fs.readFileSync(file, "utf8");
  const scripts = [...html.matchAll(/<script\\b([^>]*)>([\\s\\S]*?)<\\/script>/gi)];
  scripts.forEach((match, index) => {
    const attrs = match[1] || "";
    const source = match[2] || "";
    if (/\\bsrc\\s*=/.test(attrs) || /type\\s*=\\s*["']application\\/ld\\+json["']/i.test(attrs) || !source.trim()) return;
    try { new vm.Script(source, { filename: file + "#inline-" + (index + 1) }); }
    catch (error) { errors++; console.error(file + " inline script " + (index + 1) + ": " + error.message); }
  });
}
if (errors) process.exit(1);
console.log("Inline scripts syntax: OK");
