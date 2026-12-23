USE arrudas_chocolates;

CREATE TABLE IF NOT EXISTS clientes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  nome VARCHAR(160) NOT NULL,
  email VARCHAR(190) NOT NULL,
  telefone VARCHAR(40) NULL,
  senha_hash VARCHAR(255) NOT NULL,
  mercado_pago_customer_id VARCHAR(100) NULL,
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_clientes_email (email),
  UNIQUE KEY uq_clientes_mp_customer (mercado_pago_customer_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema=DATABASE() AND table_name='pedidos' AND column_name='cliente_id')=0,
  'ALTER TABLE pedidos ADD COLUMN cliente_id BIGINT UNSIGNED NULL AFTER id',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns
   WHERE table_schema=DATABASE() AND table_name='pedidos' AND column_name='origem')=0,
  'ALTER TABLE pedidos ADD COLUMN origem ENUM(''admin'',''site'') NOT NULL DEFAULT ''admin'' AFTER plataforma',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.statistics
   WHERE table_schema=DATABASE() AND table_name='pedidos' AND index_name='idx_pedidos_cliente_id')=0,
  'ALTER TABLE pedidos ADD KEY idx_pedidos_cliente_id (cliente_id)',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.table_constraints
   WHERE constraint_schema=DATABASE() AND table_name='pedidos' AND constraint_name='fk_pedidos_cliente')=0,
  'ALTER TABLE pedidos ADD CONSTRAINT fk_pedidos_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE SET NULL',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS storefront_payment_attempts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  pedido_id BIGINT UNSIGNED NOT NULL,
  cliente_id BIGINT UNSIGNED NOT NULL,
  provider_order_id VARCHAR(100) NULL,
  external_reference VARCHAR(64) NOT NULL,
  metodo ENUM('pix','credito') NOT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'pending',
  status_detail VARCHAR(100) NULL,
  amount DECIMAL(12,2) NOT NULL,
  qr_code TEXT NULL,
  qr_code_base64 MEDIUMTEXT NULL,
  ticket_url TEXT NULL,
  payment_id VARCHAR(100) NULL,
  payment_recorded_at DATETIME NULL,
  raw_response JSON NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_storefront_external_reference (external_reference),
  UNIQUE KEY uq_storefront_provider_order (provider_order_id),
  KEY idx_storefront_order (pedido_id, criado_em),
  KEY idx_storefront_customer (cliente_id, criado_em),
  CONSTRAINT fk_storefront_attempt_order FOREIGN KEY (pedido_id) REFERENCES pedidos(id) ON DELETE CASCADE,
  CONSTRAINT fk_storefront_attempt_customer FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS storefront_saved_cards (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  cliente_id BIGINT UNSIGNED NOT NULL,
  mercado_pago_card_id VARCHAR(100) NOT NULL,
  bandeira VARCHAR(60) NULL,
  ultimos_quatro CHAR(4) NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_storefront_saved_card (cliente_id, mercado_pago_card_id),
  CONSTRAINT fk_storefront_card_customer FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
