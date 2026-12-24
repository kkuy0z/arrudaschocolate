"use strict";

function tlv(id, value) {
  const text = String(value);
  const length = Buffer.byteLength(text, "utf8");
  if (length > 99) throw new Error("Campo Pix excede o limite EMV.");
  return id + String(length).padStart(2, "0") + text;
}

function crc16(payload) {
  let crc = 0xffff;
  for (const byte of Buffer.from(payload, "utf8")) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function normalizeMerchant(value, maxLength) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function normalizePixCity(value) {
  let city = String(value || "").normalize("NFD").replace(/[\\u0300-\\u036f]/g, "")
    .toUpperCase().replace(/[^A-Z0-9 ]/g, " ").replace(/\\s+/g, " ").trim();
  if (city === "SAO BERNARDO DO CAMPO") city = "SAO BERNARDO";
  return city;
}

function buildPixPayload({ key, merchantName, merchantCity, amount, txid }) {
  const pixKey = String(key || "").trim();
  const name = normalizeMerchant(merchantName, 25);
  const rawCity = String(merchantCity || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const city = rawCity.slice(0, 15);
  const numericAmount = Number(amount);
  const reference = String(txid || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 25) || "***";

  if (!pixKey || Buffer.byteLength(pixKey, "utf8") > 77) throw new Error("NUBANK_PIX_KEY ausente ou inválida.");
  if (!name) throw new Error("PIX_MERCHANT_NAME ausente ou inválido.");
  if (!city) throw new Error("PIX_MERCHANT_CITY ausente ou inválido.");
  if (rawCity.length > 15) throw new Error("PIX_MERCHANT_CITY deve ter no máximo 15 caracteres no padrão EMV Pix.");
  if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 99999999.99) throw new Error("Valor Pix inválido.");

  const merchantAccount = tlv("00", "BR.GOV.BCB.PIX") + tlv("01", pixKey);
  const additional = tlv("05", reference);
  const body = tlv("00", "01") + tlv("01", "12") + tlv("26", merchantAccount) +
    tlv("52", "0000") + tlv("53", "986") + tlv("54", numericAmount.toFixed(2)) +
    tlv("58", "BR") + tlv("59", name) + tlv("60", city) + tlv("62", additional) + "6304";
  return body + crc16(body);
}

function validatePixPayload(payload) {
  if (typeof payload !== "string" || !payload.endsWith("6304" + crc16(payload.slice(0, -4)))) return false;
  return payload.startsWith("000201") && payload.includes("BR.GOV.BCB.PIX");
}

module.exports = { buildPixPayload, crc16, normalizePixCity, validatePixPayload };
