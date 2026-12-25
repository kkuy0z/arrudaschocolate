USE arrudas_chocolates;

-- Credenciais OAuth do Gmail: uma única conta Nubank monitorada.
-- Tokens são criptografados pela aplicação com AES-256-GCM.
CREATE TABLE IF NOT EXISTS gmail_integrations (
  id TINYINT UNSIGNED NOT NULL DEFAULT 1,
  account_email VARCHAR(190) NULL,
  refresh_token_ciphertext TEXT NULL,
  refresh_token_iv VARCHAR(32) NULL,
  refresh_token_tag VARCHAR(32) NULL,
  pending_state_hash CHAR(64) NULL,
  pending_state_expires_at DATETIME NULL,
  last_sync_at DATETIME NULL,
  last_history_id VARCHAR(64) NULL,
  gmail_next_page_token TEXT NULL,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT chk_gmail_integrations_singleton CHECK (id = 1)
) ENGINE=InnoDB;

INSERT IGNORE INTO gmail_integrations (id, enabled) VALUES (1, FALSE);

-- Estado durável por ID interno da mensagem Gmail. Não substitui a
-- idempotência financeira de pix_email_receipts no webhook existente.
CREATE TABLE IF NOT EXISTS gmail_pix_message_sync (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  gmail_message_id VARCHAR(191) NOT NULL,
  outcome ENUM('confirmed','manual_review','retry') NOT NULL DEFAULT 'retry',
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  last_http_status SMALLINT UNSIGNED NULL,
  last_error_code VARCHAR(80) NULL,
  processed_at DATETIME NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_gmail_pix_message_id (gmail_message_id),
  KEY idx_gmail_pix_retry (outcome, atualizado_em)
) ENGINE=InnoDB;
