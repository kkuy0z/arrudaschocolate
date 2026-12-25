"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  parseMessage,
  parseBodyText,
  encryptToken,
  decryptToken,
} = require("../server/modules/gmail-pix-integration");

test("parser rejects bodies with more than one distinct monetary amount", () => {
  assert.equal(
    parseBodyText("Transferência recebida: R$ 50,00. Saldo disponível: R$ 60,00."),
    null,
  );
});

test("parser rejects bodies without a monetary amount", () => {
  assert.equal(parseBodyText("Você recebeu uma transferência pelo Pix."), null);
});

test("message without trusted Google authentication is sent to manual review", () => {
  const message = {
    internalDate: String(Date.now()),
    payload: {
      headers: [
        { name: "From", value: "Nu Pagamentos <todomundo@nubank.com.br>" },
        { name: "Subject", value: "Você recebeu uma transferência pelo Pix" },
        { name: "Authentication-Results", value: "mx.google.com; dkim=fail; spf=fail; dmarc=fail" },
      ],
      mimeType: "text/plain",
      body: { data: Buffer.from("R$ 25,00").toString("base64url") },
    },
  };
  assert.deepEqual(parseMessage(message), { review: "authentication_failed" });
});

test("refresh token encryption uses authenticated AES-256-GCM", () => {
  const previous = process.env.GMAIL_TOKEN_ENCRYPTION_KEY;
  process.env.GMAIL_TOKEN_ENCRYPTION_KEY = "a".repeat(64);
  try {
    const encrypted = encryptToken("refresh-token-test");
    assert.notEqual(encrypted.ciphertext, "refresh-token-test");
    assert.equal(decryptToken({
      refresh_token_ciphertext: encrypted.ciphertext,
      refresh_token_iv: encrypted.iv,
      refresh_token_tag: encrypted.tag,
    }), "refresh-token-test");
    assert.throws(() => decryptToken({
      refresh_token_ciphertext: encrypted.ciphertext,
      refresh_token_iv: encrypted.iv,
      refresh_token_tag: "00".repeat(16),
    }));
  } finally {
    if (previous === undefined) delete process.env.GMAIL_TOKEN_ENCRYPTION_KEY;
    else process.env.GMAIL_TOKEN_ENCRYPTION_KEY = previous;
  }
});
