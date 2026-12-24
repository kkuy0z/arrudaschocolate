"use strict";

function resolvePixTtlMinutes(value) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 1440 ? parsed : 15;
}

function getPixExpirationState({ expiresAt, now = Date.now(), isPaid = false } = {}) {
  if (isPaid) return { isExpired: false, secondsRemaining: null };
  const timestamp = expiresAt instanceof Date ? expiresAt.getTime() : new Date(expiresAt).getTime();
  if (!Number.isFinite(timestamp)) return { isExpired: true, secondsRemaining: 0 };
  const secondsRemaining = Math.max(0, Math.ceil((timestamp - Number(now)) / 1000));
  return { isExpired: secondsRemaining === 0, secondsRemaining };
}

module.exports = { resolvePixTtlMinutes, getPixExpirationState };
