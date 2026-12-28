USE arrudas_chocolates;

-- Armazena imagens de produtos no banco, sem depender do disco do servidor.
-- Limite por arquivo na API: 5 MiB. Não executada automaticamente pela aplicação.
CREATE TABLE IF NOT EXISTS product_images (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  mime_type VARCHAR(32) NOT NULL,
  file_size INT UNSIGNED NOT NULL,
  file_data MEDIUMBLOB NOT NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_product_images_created (criado_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
