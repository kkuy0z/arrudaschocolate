-- Arruda's Chocolates — confirmação de recebimento e ocorrências de entrega
-- EXECUÇÃO MANUAL NO TiDB. O backend não executa esta migration.
ALTER TABLE pedidos
  ADD COLUMN delivery_status VARCHAR(24) NOT NULL DEFAULT 'not_applicable',
  ADD COLUMN delivery_issue_reason VARCHAR(40) NULL,
  ADD COLUMN delivery_issue_note VARCHAR(1000) NULL,
  ADD COLUMN delivered_at DATETIME NULL,
  ADD COLUMN delivery_issue_opened_at DATETIME NULL,
  ADD COLUMN delivery_issue_resolved_at DATETIME NULL,
  ADD COLUMN delivery_issue_resolution VARCHAR(40) NULL,
  ADD COLUMN delivery_issue_resolution_note VARCHAR(1000) NULL,
  ADD COLUMN delivery_issue_resolved_by BIGINT UNSIGNED NULL,
  ADD INDEX idx_pedidos_delivery_status (delivery_status);

-- Sincroniza somente entregas que já estão em rota; não marca históricos como recebidos.
UPDATE pedidos
SET delivery_status = 'out_for_delivery'
WHERE fulfillment_status = 'saiu_para_entrega'
  AND tipo_entrega = 'entrega'
  AND delivery_status = 'not_applicable';
