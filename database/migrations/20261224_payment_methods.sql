USE arrudas_chocolates;

CREATE TABLE IF NOT EXISTS payment_methods (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  category ENUM('pix','credit','debit','cash') NOT NULL,
  payment_type ENUM('ONLINE','OFFLINE') NOT NULL,
  provider ENUM('mercadopago','manual') NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  max_installments TINYINT UNSIGNED NOT NULL DEFAULT 1,
  notes VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payment_methods_name (name),
  KEY idx_payment_methods_active_type (active,payment_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO payment_methods(name,category,payment_type,provider,active,max_installments)
VALUES
 ('Pix Online','pix','ONLINE','mercadopago',1,1),
 ('Cartão de Crédito Online','credit','ONLINE','mercadopago',0,1),
 ('Dinheiro na Entrega / Retirada','cash','OFFLINE','manual',1,1),
 ('Cartão na Entrega / Retirada','debit','OFFLINE','manual',1,1)
ON DUPLICATE KEY UPDATE
 category=VALUES(category),payment_type=VALUES(payment_type),provider=VALUES(provider);

SET @ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='storefront_payment_attempts' AND column_name='payment_method_id')=0,
 'ALTER TABLE storefront_payment_attempts ADD COLUMN payment_method_id BIGINT UNSIGNED NULL AFTER cliente_id','SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='storefront_payment_attempts' AND column_name='expires_at')=0,
 'ALTER TABLE storefront_payment_attempts ADD COLUMN expires_at DATETIME NULL AFTER qr_code_base64','SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='storefront_payment_attempts' AND index_name='idx_storefront_attempt_method')=0,
 'ALTER TABLE storefront_payment_attempts ADD KEY idx_storefront_attempt_method (payment_method_id)','SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema=DATABASE() AND table_name='storefront_payment_attempts' AND constraint_name='fk_storefront_attempt_method')=0,
 'ALTER TABLE storefront_payment_attempts ADD CONSTRAINT fk_storefront_attempt_method FOREIGN KEY (payment_method_id) REFERENCES payment_methods(id) ON DELETE SET NULL','SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = 'ALTER TABLE storefront_payment_attempts MODIFY metodo ENUM(''pix'',''credito'',''debito'',''dinheiro'') NOT NULL DEFAULT ''pix''';
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = 'ALTER TABLE storefront_payment_attempts MODIFY metodo ENUM(''pix'',''credito'',''debito'',''dinheiro'') NOT NULL DEFAULT ''pix''';
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
