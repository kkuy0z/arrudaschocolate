-- Execute manualmente no TiDB Cloud antes de habilitar Web Push.
-- A aplicação apenas consulta/insere/remove registros; nunca cria ou altera esta tabela em runtime.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  owner_id BIGINT UNSIGNED NOT NULL,
  role ENUM('cliente','admin') NOT NULL,
  endpoint_hash CHAR(64) NOT NULL,
  endpoint VARCHAR(2048) NOT NULL,
  p256dh VARCHAR(256) NOT NULL,
  auth_key VARCHAR(256) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_push_endpoint_hash (endpoint_hash),
  KEY idx_push_owner_role (owner_id, role, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
