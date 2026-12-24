-- Cria as estruturas usadas para métodos de acesso e confirmação de exclusão de conta.
-- Idempotente: pode ser aplicada mais de uma vez.
USE arrudas_chocolates;

CREATE TABLE IF NOT EXISTS storefront_account_deletion_codes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  cliente_id BIGINT UNSIGNED NOT NULL,
  code_hash CHAR(64) NOT NULL,
  tentativas TINYINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_deletion_customer (cliente_id, created_at),
  CONSTRAINT fk_deletion_customer FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS storefront_customer_auth_methods (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  cliente_id BIGINT UNSIGNED NOT NULL,
  provider ENUM('email','google') NOT NULL,
  provider_subject VARCHAR(255) NOT NULL,
  email VARCHAR(190) NOT NULL,
  linked_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_auth_provider_subject (provider, provider_subject),
  UNIQUE KEY uq_customer_auth_provider (cliente_id, provider),
  CONSTRAINT fk_customer_auth_methods FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
