"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {resolvePixTtlMinutes,getPixExpirationState}=require("../server/modules/pix-expiration");

test("Pix TTL usa 15 minutos como fallback e limita valores inválidos",()=>{
  assert.equal(resolvePixTtlMinutes(undefined),15);
  assert.equal(resolvePixTtlMinutes("abc"),15);
  assert.equal(resolvePixTtlMinutes("0"),15);
  assert.equal(resolvePixTtlMinutes("1441"),15);
  assert.equal(resolvePixTtlMinutes("30"),30);
});

test("expiração é calculada por tempo e não expira pagamentos confirmados",()=>{
  const now=Date.UTC(2026,11,24,12,0,0);
  assert.deepEqual(getPixExpirationState({expiresAt:new Date(now+90000),now}),{isExpired:false,secondsRemaining:90});
  assert.deepEqual(getPixExpirationState({expiresAt:new Date(now-1000),now}),{isExpired:true,secondsRemaining:0});
  assert.deepEqual(getPixExpirationState({expiresAt:new Date(now-1000),now,isPaid:true}),{isExpired:false,secondsRemaining:null});
});
