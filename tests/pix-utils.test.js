"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {buildPixPayload,crc16,normalizePixCity,validatePixPayload}=require("../server/modules/pix-utils");

test("gera BR Code Pix EMV com CRC16-CCITT válido",()=>{
  const payload=buildPixPayload({key:"12345678000199",merchantName:"ARRUDAS CHOCOLATES",merchantCity:"SAO BERNARDO",amount:12.34,txid:"AC-12345678901234567890"});
  assert.equal(payload.slice(-8,-4),"6304");
  assert.equal(payload.slice(-4),crc16(payload.slice(0,-4)));
  assert.equal(validatePixPayload(payload),true);\n  assert.ok(payload.startsWith("000201010211"));
  assert.equal(normalizePixCity("SAO BERNARDO DO CAMPO"),"SAO BERNARDO");
  assert.match(payload,/BR\.GOV\.BCB\.PIX/);
  assert.match(payload,/540512\.34/);
});

test("rejeita configuração Pix incompleta ou valor inválido",()=>{
  assert.throws(()=>buildPixPayload({key:"",merchantName:"ARRUDAS",merchantCity:"SAO BERNARDO",amount:1,txid:"T1"}),/NUBANK_PIX_KEY/);
  assert.throws(()=>buildPixPayload({key:"key",merchantName:"ARRUDAS",merchantCity:"SAO BERNARDO",amount:0,txid:"T1"}),/Valor Pix/);
});
