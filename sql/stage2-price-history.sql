-- Histórico de preços dos produtos.
-- Execute manualmente no TiDB Cloud antes de publicar a versão da aplicação.
-- Não há migrations automáticas no servidor.

CREATE TABLE IF NOT EXISTS product_price_history (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id BIGINT UNSIGNED NOT NULL,
  old_price DECIMAL(12,2) NOT NULL,
  new_price DECIMAL(12,2) NOT NULL,
  changed_by BIGINT UNSIGNED NULL,
  changed_by_name VARCHAR(120) NULL,
  changed_by_email VARCHAR(190) NULL,
  source VARCHAR(32) NOT NULL DEFAULT 'produto',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_product_price_history_product_created (product_id, created_at, id),
  KEY idx_product_price_history_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Conferência após executar:
SHOW INDEX FROM product_price_history;
SELECT COUNT(*) AS registros FROM product_price_history;
