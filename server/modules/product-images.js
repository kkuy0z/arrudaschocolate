"use strict";

const multer = require("multer");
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

function isMissingImageTable(error) {
  return error && (error.code === "ER_NO_SUCH_TABLE" || error.errno === 1146);
}

module.exports = function registerProductImages(app, pool, autenticar) {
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

  app.post("/api/admin/upload", autenticar, upload.single("imagem"), async (req, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ erro: "Selecione uma imagem." });
      const image = detectImage(req.file.buffer);
      if (!image || image.mime !== req.file.mimetype) {
        return res.status(400).json({
          erro: "O conteúdo enviado não corresponde a uma imagem JPG, PNG ou WEBP válida.",
        });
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
module.exports.MAX_IMAGE_SIZE = MAX_IMAGE_SIZE;
