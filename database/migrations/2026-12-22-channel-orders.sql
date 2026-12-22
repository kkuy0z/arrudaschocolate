-- Centralização de pedidos externos e links dos marketplaces.
CREATE TABLE IF NOT EXISTS channel_orders (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  channel ENUM('ifood','99food','keeta','direct','manual') NOT NULL,
  external_order_id VARCHAR(190) NULL,
  customer_name VARCHAR(190) NOT NULL,
  items JSON NOT NULL,
  delivery_type VARCHAR(40) NULL,
  total DECIMAL(12,2) NOT NULL DEFAULT 0,
  notes TEXT NULL,
  status ENUM('new','confirmed','preparing','ready','dispatched','completed','cancelled') NOT NULL DEFAULT 'new',
  raw_payload JSON NULL,
  source_params JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_channel_external (channel, external_order_id),
  KEY idx_channel_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS channel_settings (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY DEFAULT 1,
  ifood_url VARCHAR(1000) NULL,
  food99_url VARCHAR(1000) NULL,
  keeta_url VARCHAR(1000) NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
INSERT IGNORE INTO channel_settings(id) VALUES (1);

CREATE TABLE IF NOT EXISTS channel_redirect_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  channel ENUM('ifood','99food','keeta') NOT NULL,
  source_params JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_redirect_channel (channel, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
