USE arrudas_chocolates;

-- Migração manual e aditiva. Nunca é executada automaticamente pelo backend.
-- Preserva tentativas, pedidos e pagamentos existentes.
ALTER TABLE storefront_payment_attempts
  ADD COLUMN IF NOT EXISTS expires_at DATETIME NULL;

-- Tentativas Pix pendentes antigas sem vencimento recebem TTL histórico de 15 minutos.
-- Não altera status nem apaga qualquer registro.
UPDATE storefront_payment_attempts
SET expires_at = DATE_ADD(criado_em, INTERVAL 15 MINUTE)
WHERE metodo='pix' AND status='pending' AND expires_at IS NULL;

-- Conferência pós-migração.
SELECT id,external_reference,status,expires_at
FROM storefront_payment_attempts
WHERE metodo='pix'
ORDER BY id DESC
LIMIT 50;
