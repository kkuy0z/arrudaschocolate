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

ALTER TABLE storefront_payment_attempts
  ADD COLUMN payment_method_id BIGINT UNSIGNED NULL AFTER cliente_id,
  ADD COLUMN expires_at DATETIME NULL AFTER qr_code_base64,
  ADD KEY idx_storefront_attempt_method (payment_method_id),
  ADD CONSTRAINT fk_storefront_attempt_method FOREIGN KEY (payment_method_id) REFERENCES payment_methods(id) ON DELETE SET NULL;
