-- Arruda's Chocolates: avaliações moderadas e destaques promocionais.
-- Aplicação MANUAL no TiDB Cloud. A aplicação Node.js não executa DDL nem migrations.
-- IDs compatíveis com pedidos.id e clientes.id (BIGINT UNSIGNED).

CREATE TABLE IF NOT EXISTS storefront_reviews (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id BIGINT UNSIGNED NOT NULL,
  customer_id BIGINT UNSIGNED NOT NULL,
  rating TINYINT NOT NULL,
  comment VARCHAR(500) NOT NULL,
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  show_on_home BOOLEAN NOT NULL DEFAULT FALSE,
  featured_order SMALLINT NOT NULL DEFAULT 0,
  moderated_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  approved_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_storefront_reviews_order (order_id),
  KEY idx_storefront_reviews_public (status, show_on_home, featured_order, approved_at),
  KEY idx_storefront_reviews_customer (customer_id, created_at),
  KEY idx_storefront_reviews_moderation (status, created_at),
  CONSTRAINT chk_storefront_reviews_rating CHECK (rating BETWEEN 1 AND 5),
  CONSTRAINT chk_storefront_reviews_comment CHECK (CHAR_LENGTH(comment) BETWEEN 8 AND 500)
);

CREATE TABLE IF NOT EXISTS storefront_spotlight_offers (
  id BIGINT NOT NULL AUTO_INCREMENT,
  title VARCHAR(100) NOT NULL,
  description VARCHAR(220) NOT NULL,
  coupon_code VARCHAR(32) NULL,
  discount_rule VARCHAR(100) NOT NULL,
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NOT NULL,
  active BOOLEAN NOT NULL DEFAULT FALSE,
  priority SMALLINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_storefront_spotlight_coupon (coupon_code),
  KEY idx_storefront_spotlight_active_window (active, starts_at, ends_at, priority)
);
