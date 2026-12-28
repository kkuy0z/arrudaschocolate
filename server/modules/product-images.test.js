"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { detectImage, MAX_IMAGE_SIZE } = require("./product-images");

test("accepts JPEG signatures", () => {
  assert.deepEqual(detectImage(Buffer.from([0xff, 0xd8, 0xff, 0x00])), { mime: "image/jpeg" });
});

test("accepts PNG signatures", () => {
  assert.deepEqual(
    detectImage(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    { mime: "image/png" },
  );
});

test("accepts WEBP signatures", () => {
  const webp = Buffer.from("RIFF0000WEBP", "ascii");
  assert.deepEqual(detectImage(webp), { mime: "image/webp" });
});

test("rejects unsupported or malformed content", () => {
  assert.equal(detectImage(Buffer.from("not an image")), null);
  assert.equal(detectImage(null), null);
  assert.equal(detectImage(Buffer.from([0xff, 0xd8])), null);
});

test("limits each upload to 5 MiB", () => {
  assert.equal(MAX_IMAGE_SIZE, 5 * 1024 * 1024);
});
