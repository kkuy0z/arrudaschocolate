USE arrudas_chocolates;

-- Somente métodos online Mercado Pago permanecem ativos.
UPDATE payment_methods SET payment_type='ONLINE',provider='mercadopago',active=1,max_installments=1
WHERE name='Pix Online' AND category='pix';
INSERT INTO payment_methods(name,category,payment_type,provider,active,max_installments)
SELECT 'Pix Online','pix','ONLINE','mercadopago',1,1
WHERE NOT EXISTS(SELECT 1 FROM payment_methods WHERE name='Pix Online');
UPDATE payment_methods SET active=0 WHERE category='pix' AND name<>'Pix Online';
UPDATE payment_methods SET payment_type='ONLINE',provider='mercadopago',active=1,max_installments=6
WHERE category='credit' ORDER BY id LIMIT 1;
INSERT INTO payment_methods(name,category,payment_type,provider,active,max_installments)
SELECT 'Cartão de Crédito Online','credit','ONLINE','mercadopago',1,6
WHERE NOT EXISTS(SELECT 1 FROM payment_methods WHERE name='Cartão de Crédito Online');
INSERT INTO payment_methods(name,category,payment_type,provider,active,max_installments)
SELECT 'Cartão de Débito Online','debit','ONLINE','mercadopago',1,1
WHERE NOT EXISTS(SELECT 1 FROM payment_methods WHERE category='debit' AND provider='mercadopago');
UPDATE payment_methods SET active=0 WHERE payment_type='OFFLINE' OR provider='manual' OR category='cash';

ALTER TABLE storefront_payment_attempts MODIFY COLUMN metodo ENUM('pix','credito','debito') NOT NULL;
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='storefront_saved_cards' AND column_name='validade')=0,
 'ALTER TABLE storefront_saved_cards ADD COLUMN validade VARCHAR(10) NULL AFTER ultimos_quatro','SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS payment_settings (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  settings_json JSON NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
INSERT INTO payment_settings(id,settings_json)
VALUES(1,'{"maxInstallments":6,"passFeeToCustomer":false,"installmentFeeTable":{}}')
ON DUPLICATE KEY UPDATE id=id;

SET @ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='storefront_payment_attempts' AND column_name='installments')=0,
 'ALTER TABLE storefront_payment_attempts ADD COLUMN installments TINYINT UNSIGNED NOT NULL DEFAULT 1','SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='storefront_payment_attempts' AND column_name='fee_amount')=0,
 'ALTER TABLE storefront_payment_attempts ADD COLUMN fee_amount DECIMAL(12,2) NOT NULL DEFAULT 0','SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='storefront_payment_attempts' AND column_name='gross_amount')=0,
 'ALTER TABLE storefront_payment_attempts ADD COLUMN gross_amount DECIMAL(12,2) NULL','SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='storefront_payment_attempts' AND column_name='net_amount')=0,
 'ALTER TABLE storefront_payment_attempts ADD COLUMN net_amount DECIMAL(12,2) NULL','SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='storefront_payment_attempts' AND column_name='payment_method_type')=0,
 'ALTER TABLE storefront_payment_attempts ADD COLUMN payment_method_type VARCHAR(30) NULL','SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

UPDATE storefront_payment_attempts
SET gross_amount=amount,net_amount=amount
WHERE gross_amount IS NULL OR net_amount IS NULL;
