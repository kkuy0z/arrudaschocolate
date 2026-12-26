-- Arruda's Chocolates — cupons, ofertas e temas sazonais
-- TiDB Cloud: executar MANUALMENTE em janela de manutenção.
-- O backend apenas consulta este schema; não executa CREATE/ALTER em runtime.
-- Antes de aplicar, confirme que as colunas discount_* ainda não existem em pedidos.

ALTER TABLE pedidos
  ADD COLUMN discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN coupon_code VARCHAR(40) NULL,
  ADD COLUMN discount_snapshot JSON NULL,
  ADD COLUMN offer_snapshot JSON NULL;

CREATE TABLE promo_coupons (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(40) NOT NULL,
  type ENUM('percent','fixed') NOT NULL,
  value DECIMAL(12,2) NOT NULL,
  min_order_value DECIMAL(12,2) NOT NULL DEFAULT 0,
  starts_at DATETIME NULL,
  expires_at DATETIME NULL,
  total_limit INT UNSIGNED NULL,
  per_customer_limit INT UNSIGNED NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_promo_coupons_code (code),
  KEY idx_promo_coupons_active_validity (active, starts_at, expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE promo_coupon_redemptions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  coupon_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  customer_id BIGINT UNSIGNED NOT NULL,
  code_snapshot VARCHAR(40) NOT NULL,
  discount_amount DECIMAL(12,2) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_promo_redemption_order (coupon_id, order_id),
  KEY idx_promo_redemption_customer (coupon_id, customer_id),
  KEY idx_promo_redemption_order (order_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE promo_offers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  target_type ENUM('all','product','category','combo') NOT NULL,
  product_id BIGINT UNSIGNED NULL,
  category_id BIGINT UNSIGNED NULL,
  discount_type ENUM('percent','fixed','price') NOT NULL DEFAULT 'percent',
  value DECIMAL(12,2) NOT NULL DEFAULT 0,
  min_quantity INT UNSIGNED NOT NULL DEFAULT 1,
  promo_price DECIMAL(12,2) NULL,
  starts_at DATETIME NULL,
  ends_at DATETIME NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_promo_offers_active_window (active, starts_at, ends_at),
  KEY idx_promo_offers_product (target_type, product_id, active),
  KEY idx_promo_offers_category (target_type, category_id, active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE promo_offer_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  offer_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  quantity INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_promo_offer_product (offer_id, product_id),
  KEY idx_promo_offer_items_product (product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE seasonal_settings (
  id TINYINT UNSIGNED NOT NULL,
  mode ENUM('auto','force','off') NOT NULL DEFAULT 'auto',
  forced_season ENUM('padrao','pascoa','dia_das_maes','dia_dos_namorados','dia_dos_pais','dia_das_criancas','natal') NOT NULL DEFAULT 'padrao',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE seasonal_windows (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  season ENUM('pascoa','dia_das_maes','dia_dos_namorados','dia_dos_pais','dia_das_criancas','natal') NOT NULL,
  label VARCHAR(120) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  year_override SMALLINT UNSIGNED NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_seasonal_windows_active_year (active, year_override, season)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO seasonal_settings (id,mode,forced_season)
VALUES (1,'auto','padrao')
ON DUPLICATE KEY UPDATE id=VALUES(id);

-- Datas recorrentes usam o ano-base 2000; o backend compara mês/dia.
INSERT INTO seasonal_windows (season,label,start_date,end_date,year_override,active)
SELECT 'dia_das_maes','Dia das Mães', '2000-04-25','2000-05-15',NULL,1
WHERE NOT EXISTS (SELECT 1 FROM seasonal_windows WHERE season='dia_das_maes' AND year_override IS NULL);
INSERT INTO seasonal_windows (season,label,start_date,end_date,year_override,active)
SELECT 'dia_dos_namorados','Dia dos Namorados', '2000-06-01','2000-06-15',NULL,1
WHERE NOT EXISTS (SELECT 1 FROM seasonal_windows WHERE season='dia_dos_namorados' AND year_override IS NULL);
INSERT INTO seasonal_windows (season,label,start_date,end_date,year_override,active)
SELECT 'dia_dos_pais','Dia dos Pais', '2000-08-01','2000-08-15',NULL,1
WHERE NOT EXISTS (SELECT 1 FROM seasonal_windows WHERE season='dia_dos_pais' AND year_override IS NULL);
INSERT INTO seasonal_windows (season,label,start_date,end_date,year_override,active)
SELECT 'natal','Natal', '2000-12-01','2000-12-26',NULL,1
WHERE NOT EXISTS (SELECT 1 FROM seasonal_windows WHERE season='natal' AND year_override IS NULL);

-- A Páscoa é móvel: sem override anual, o backend calcula a data pelo algoritmo gregoriano.
-- Para ajustar um ano específico, cadastre uma janela com year_override preenchido.
