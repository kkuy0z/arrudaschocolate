require("dotenv").config();
const mysql = require("mysql2/promise");
const bcrypt = require("bcryptjs");
const readline = require("readline");

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (question) => new Promise((resolve) => rl.question(question, resolve));

async function main() {
  const nome = (await ask("Nome do administrador: ")).trim();
  const email = (await ask("E-mail: ")).trim().toLowerCase();
  const senha = await ask("Senha (mínimo 12 caracteres): ");
  if (!nome || !email || senha.length < 12) {
    throw new Error("Nome/e-mail obrigatórios e senha com pelo menos 12 caracteres.");
  }

  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "arrudas_chocolates"
  });

  try {
    const hash = await bcrypt.hash(senha, 12);
    await connection.execute(
      "INSERT INTO administradores (nome, email, senha_hash) VALUES (?, ?, ?)",
      [nome, email, hash]
    );
    console.log("Administrador criado com sucesso.");
  } finally {
    await connection.end();
    rl.close();
  }
}

main().catch((error) => {
  console.error("Não foi possível criar o administrador:", error.message);
  rl.close();
  process.exitCode = 1;
});
