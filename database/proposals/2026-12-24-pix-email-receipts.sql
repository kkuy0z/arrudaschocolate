-- PROPOSTA — NÃO EXECUTAR ANTES DA APROVAÇÃO EXPLÍCITA.
-- TiDB/MySQL: registro idempotente de cada e-mail recebido.
CREATE TABLE IF NOT EXISTS pix_email_receipts (
  email_message_id VARCHAR(191) NOT NULL,
  sender_email VARCHAR(254) NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  payer_name VARCHAR(180) NULL,
  received_at DATETIME NOT NULL,
  status VARCHAR(24) NOT NULL,
  matched_attempt_id BIGINT NULL,
  review_reason VARCHAR(80) NULL,
  processed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (email_message_id),
  KEY idx_pix_email_receipts_status_created (status, created_at),
  KEY idx_pix_email_receipts_attempt (matched_attempt_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
