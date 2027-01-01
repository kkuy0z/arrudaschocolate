-- Arruda's Chocolates — Etapa 2: controle de lotes e validade
-- EXECUÇÃO MANUAL no TiDB Cloud. Fazer backup e validar o schema antes de executar.
-- Não executar no startup da aplicação. Este script é aditivo e não altera pagamentos/Pix.

USE arrudas_chocolates;

-- Campos novos: quantidade disponível e status operacional do lote.
ALTER TABLE product_batches
  ADD COLUMN quantity_available DECIMAL(12,3) NOT NULL DEFAULT 0 AFTER quantity_produced,
  ADD COLUMN responsible VARCHAR(120) NULL AFTER storage_instructions,
  ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'disponivel' AFTER responsible;

-- Backfill conservador: considera disponível o que foi produzido em lotes existentes.
-- Conferir fisicamente os saldos antes de executar este UPDATE em produção.
UPDATE product_batches
SET quantity_available = quantity_produced
WHERE quantity_available = 0 AND quantity_produced > 0;

ALTER TABLE product_batches
  ADD KEY idx_product_batches_status_expiry (status, expires_at),
  ADD KEY idx_product_batches_product_status_expiry (product_id, status, expires_at);

-- Histórico imutável por aplicação: cada entrada/saída/perda/ajuste registra saldo anterior e posterior.
CREATE TABLE IF NOT EXISTS product_batch_movements (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  batch_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  movement_type VARCHAR(16) NOT NULL,
  quantity DECIMAL(12,3) NOT NULL,
  quantity_before DECIMAL(12,3) NOT NULL,
  quantity_after DECIMAL(12,3) NOT NULL,
  reason VARCHAR(240) NULL,
  responsible VARCHAR(120) NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_batch_movements_batch_created (batch_id, created_at, id),
  KEY idx_batch_movements_product_created (product_id, created_at),
  KEY idx_batch_movements_type_created (movement_type, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Pós-validação. Confirmar contagem e saldos antes de abrir o painel.
SELECT COUNT(*) AS lotes, SUM(quantity_available) AS quantidade_disponivel
FROM product_batches;
SELECT status, COUNT(*) AS total FROM product_batches GROUP BY status;
SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_batch_movements';

-- Exemplo de conferência de lotes e validade (sem imagens/BLOBs).
SELECT id, product_id, batch_code, produced_at, expires_at,
       quantity_produced, quantity_available, quantity_unit, status
FROM product_batches ORDER BY expires_at, id;
