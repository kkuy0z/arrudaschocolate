"use strict";

const multer = require("multer");
const rateLimit = require("express-rate-limit");
const { randomUUID } = require("crypto");

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function detectImage(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: "image/jpeg" };
  }
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return { mime: "image/png" };
  }
  if (buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
    return { mime: "image/webp" };
  }
  return null;
}

function imageDimensions(buffer, mime) {
  if (!Buffer.isBuffer(buffer)) return null;
  if (mime === "image/png" && buffer.length >= 33 && buffer.toString("ascii", 12, 16) === "IHDR") {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20), structurallyComplete: buffer.length >= 45 && buffer.includes(Buffer.from("IEND")) };
  }
  if (mime === "image/jpeg") {
    let offset = 2;
    while (offset + 4 < buffer.length) {
      if (buffer[offset] !== 0xff) { offset++; continue; }
      const marker = buffer[offset + 1];
      if (marker === 0xd9) break;
      if (marker === 0xda) break;
      const length = buffer.readUInt16BE(offset + 2);
      if (length < 2 || offset + 2 + length > buffer.length) return null;
      if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) {
        return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7), structurallyComplete: buffer.length >= 4 && buffer[buffer.length-2] === 0xff && buffer[buffer.length-1] === 0xd9 };
      }
      offset += 2 + length;
    }
  }
  if (mime === "image/webp" && buffer.length >= 25) {
    const chunk = buffer.toString("ascii", 12, 16);
    const declaredLength = buffer.readUInt32LE(4) + 8;
    if (chunk === "VP8X" && buffer.length >= 30) {
      return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3), structurallyComplete: declaredLength <= buffer.length };
    }
    if (chunk === "VP8 " && buffer.length >= 30 && buffer[23] === 0x9d && buffer[24] === 0x01 && buffer[25] === 0x2a) {
      return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff, structurallyComplete: declaredLength <= buffer.length };
    }
    if (chunk === "VP8L" && buffer.length >= 25 && buffer[20] === 0x2f) {
      const b1=buffer[21],b2=buffer[22],b3=buffer[23],b4=buffer[24];
      return { width: 1 + b1 + ((b2 & 0x3f) << 8), height: 1 + (b2 >> 6) + (b3 << 2) + ((b4 & 0x0f) << 10), structurallyComplete: declaredLength <= buffer.length };
    }
  }
  return null;
}

function isMissingImageTable(error) {
  return error && (error.code === "ER_NO_SUCH_TABLE" || error.errno === 1146);
}

module.exports = function registerProductImages(app, pool, autenticar) {
  let activeUploads = 0;
  const MAX_CONCURRENT_UPLOADS = 1;
  const uploadLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: "draft-7", legacyHeaders: false, message: { erro: "Muitas imagens enviadas. Aguarde alguns minutos." } });
  const acquireUploadSlot = (req, res, next) => {
    if (activeUploads >= MAX_CONCURRENT_UPLOADS) return res.status(429).json({ erro: "Já existe um envio de imagem em processamento. Aguarde e tente novamente." });
    activeUploads++;
    let released = false;
    const release = () => { if (!released) { released = true; activeUploads = Math.max(0, activeUploads - 1); } };
    res.once("finish", release);
    res.once("close", release);
    next();
  };
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_IMAGE_SIZE,
      files: 1,
      fields: 5,
      fieldSize: 16 * 1024,
      parts: 6,
      fieldNestingDepth: 2,
    },
    fileFilter: (_req, file, callback) => {
      if (ALLOWED_MIME_TYPES.has(file.mimetype)) return callback(null, true);
      const error = new Error("Envie uma imagem JPG, PNG ou WEBP.");
      error.status = 400;
      return callback(error);
    },
  });

  app.post("/api/admin/upload", autenticar, uploadLimiter, acquireUploadSlot, upload.single("imagem"), async (req, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ erro: "Selecione uma imagem." });
      const image = detectImage(req.file.buffer);
      if (!image || image.mime !== req.file.mimetype) {
        return res.status(400).json({ erro: "O conteúdo enviado não corresponde a uma imagem JPG, PNG ou WEBP válida." });
      }
      const dimensions = imageDimensions(req.file.buffer, image.mime);
      if (!dimensions || !dimensions.structurallyComplete || !Number.isInteger(dimensions.width) || !Number.isInteger(dimensions.height) ||
          dimensions.width < 1 || dimensions.height < 1 || dimensions.width > 6000 || dimensions.height > 6000 ||
          dimensions.width * dimensions.height > 20000000) {
        return res.status(400).json({ erro: "A imagem está incompleta ou excede as dimensões permitidas (máximo 6000 × 6000 e 20 megapixels)." });
      }

      const id = randomUUID();
      await pool.execute(
        "INSERT INTO product_images (id, mime_type, file_size, file_data) VALUES (?, ?, ?, ?)",
        [id, image.mime, req.file.buffer.length, req.file.buffer],
      );

      return res.status(201).json({ caminho: "/api/images/" + id });
    } catch (error) {
      if (isMissingImageTable(error)) {
        return res.status(503).json({
          erro: "O armazenamento de imagens ainda não foi preparado. Aplique a migration database/migrations/20261228_product_images.sql.",
        });
      }
      return next(error);
    }
  });

  app.get("/api/images/:id", async (req, res, next) => {
    try {
      const id = String(req.params.id || "");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
        return res.status(404).end();
      }

      const [rows] = await pool.execute(
        "SELECT mime_type, file_size, file_data FROM product_images WHERE id = ? LIMIT 1",
        [id],
      );
      const image = rows[0];
      if (!image) return res.status(404).end();

      res.setHeader("Content-Type", image.mime_type);
      res.setHeader("Content-Length", String(image.file_size));
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Disposition", "inline");
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      return res.end(image.file_data);
    } catch (error) {
      if (isMissingImageTable(error)) {
        return res.status(503).json({ erro: "O armazenamento de imagens ainda não foi preparado." });
      }
      return next(error);
    }
  });
};

module.exports.detectImage = detectImage;
module.exports.imageDimensions = imageDimensions;
module.exports.MAX_IMAGE_SIZE = MAX_IMAGE_SIZE;
