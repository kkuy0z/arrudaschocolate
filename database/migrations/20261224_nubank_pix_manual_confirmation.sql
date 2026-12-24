USE arrudas_chocolates;

-- Migração aditiva e preservadora. Não remove pedidos, tentativas nem pagamentos.
-- Compatibiliza o ENUM do provedor e adiciona metadados de confirmação manual.
ALTER TABLE payment_methods
  MODIFY COLUMN provider ENUM('mercadopago','manual','nubank_pix') NOT NULL;

ALTER TABLE storefront_payment_attempts
  ADD COLUMN IF NOT EXISTS confirmed_by VARCHAR(190) NULL;

ALTER TABLE storefront_payment_attempts
  ADD COLUMN IF NOT EXISTS confirmed_at DATETIME NULL;

ALTER TABLE storefront_payment_attempts
  ADD COLUMN IF NOT EXISTS confirmed_amount DECIMAL(10,2) NULL;

-- O nome é único no schema atual; ON DUPLICATE KEY torna o seed repetível.
INSERT INTO payment_methods(name,category,payment_type,provider,active,max_installments,notes)
VALUES('Pix Nubank PJ','pix','ONLINE','nubank_pix',1,1,'Pix com confirmação manual no extrato Nubank PJ')
ON DUPLICATE KEY UPDATE
  category='pix',payment_type='ONLINE',provider='nubank_pix',active=1,max_installments=1,
  notes='Pix com confirmação manual no extrato Nubank PJ';

-- Preserva métodos legados, mas impede sua seleção no checkout.
UPDATE payment_methods
SET active=0
WHERE provider<>'nubank_pix' OR payment_type<>'ONLINE' OR category<>'pix';

UPDATE payment_methods
SET active=1
WHERE name='Pix Nubank PJ' AND category='pix' AND payment_type='ONLINE' AND provider='nubank_pix';

-- Conferência pós-migração: exatamente um método ativo deve aparecer.
SELECT id,name,category,payment_type,provider,active,max_installments
FROM payment_methods
ORDER BY id;

SELECT COUNT(*) AS pending_pix_confirmations
FROM storefront_payment_attempts
WHERE metodo='pix' AND status='pending' AND confirmed_at IS NULL;
