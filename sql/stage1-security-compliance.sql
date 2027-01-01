-- Arruda's Chocolates — Etapa 1: segurança e conformidade
-- EXECUÇÃO MANUAL E CONTROLADA no TiDB Cloud. Nunca executar no startup da aplicação.
-- Pré-requisitos: backup recente, confirmar database/schema ativo e janela de manutenção.
-- Este arquivo não altera dados de pagamentos nem as tabelas de tentativas Pix.
-- Aplicar uma única vez. Conferir cada objeto no INFORMATION_SCHEMA antes de repetir.

USE arrudas_chocolates;

-- 1) Perfis administrativos. Valores: proprietario, gerente, atendimento, producao.
-- A coluna é adicionada separadamente para manter compatibilidade com administradores atuais.
ALTER TABLE administradores
  ADD COLUMN perfil VARCHAR(24) NOT NULL DEFAULT 'proprietario';

-- 2) Sessões administrativas revogáveis. Guardar somente o hash do jti do JWT.
CREATE TABLE IF NOT EXISTS admin_sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  admin_id BIGINT UNSIGNED NOT NULL,
  jti_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  revoked_reason VARCHAR(40) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_admin_sessions_jti (jti_hash),
  KEY idx_admin_sessions_admin_active (admin_id, revoked_at, expires_at),
  KEY idx_admin_sessions_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3) OTP administrativo persistente. O código em texto puro nunca é armazenado.
CREATE TABLE IF NOT EXISTS admin_login_challenges (
  challenge_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  admin_id BIGINT UNSIGNED NOT NULL,
  admin_email VARCHAR(190) NOT NULL,
  salt CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  code_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  consumed_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (challenge_id),
  KEY idx_admin_challenges_expiry (expires_at),
  KEY idx_admin_challenges_admin (admin_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4) Auditoria administrativa append-only por convenção da aplicação.
-- Não armazenar senha, token, código OTP, dados completos de cartão ou payloads sensíveis.
CREATE TABLE IF NOT EXISTS admin_audit_log (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  event_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  admin_id BIGINT UNSIGNED NULL,
  admin_email VARCHAR(190) NULL,
  admin_profile VARCHAR(24) NULL,
  action VARCHAR(40) NOT NULL,
  resource VARCHAR(80) NOT NULL,
  resource_id VARCHAR(80) NULL,
  request_id CHAR(36) NULL,
  http_method VARCHAR(10) NULL,
  route VARCHAR(190) NULL,
  outcome VARCHAR(20) NOT NULL DEFAULT 'success',
  details JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_admin_audit_event_uuid (event_uuid),
  KEY idx_admin_audit_created (created_at),
  KEY idx_admin_audit_admin_created (admin_id, created_at),
  KEY idx_admin_audit_resource (resource, resource_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5) Dados de segurança alimentar por produto. Não cria selos ou alegações automáticas.
CREATE TABLE IF NOT EXISTS product_food_information (
  product_id BIGINT UNSIGNED NOT NULL,
  ingredients TEXT NULL,
  allergens TEXT NULL,
  cross_contact TEXT NULL,
  contains_gluten TINYINT(1) NULL,
  contains_lactose TINYINT(1) NULL,
  net_weight DECIMAL(10,3) NULL,
  quantity_description VARCHAR(160) NULL,
  storage_instructions VARCHAR(500) NULL,
  shelf_life_description VARCHAR(240) NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (product_id),
  KEY idx_product_food_reviewed (reviewed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6) Lotes de produção e validade. Datas e condições devem ser informadas e conferidas
-- pela responsável técnica/produção; não são calculadas automaticamente.
CREATE TABLE IF NOT EXISTS product_batches (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id BIGINT UNSIGNED NOT NULL,
  batch_code VARCHAR(80) NOT NULL,
  produced_at DATETIME NULL,
  expires_at DATETIME NULL,
  quantity_produced DECIMAL(12,3) NOT NULL DEFAULT 0,
  quantity_unit VARCHAR(20) NOT NULL DEFAULT 'un',
  storage_instructions VARCHAR(500) NULL,
  ingredients_snapshot TEXT NULL,
  allergens_snapshot TEXT NULL,
  cross_contact_snapshot TEXT NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_product_batches_code (batch_code),
  KEY idx_product_batches_product_expiry (product_id, expires_at),
  KEY idx_product_batches_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7) Snapshot alimentar por item/pedido: preservar a informação apresentada na compra,
-- sem substituir nem modificar o fluxo financeiro/Pix existente.
CREATE TABLE IF NOT EXISTS order_item_food_snapshots (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  pedido_id BIGINT UNSIGNED NOT NULL,
  pedido_item_id BIGINT UNSIGNED NULL,
  product_id BIGINT UNSIGNED NULL,
  batch_id BIGINT UNSIGNED NULL,
  product_name VARCHAR(160) NOT NULL,
  ingredients TEXT NULL,
  allergens TEXT NULL,
  cross_contact TEXT NULL,
  contains_gluten TINYINT(1) NULL,
  contains_lactose TINYINT(1) NULL,
  net_weight DECIMAL(10,3) NULL,
  quantity_description VARCHAR(160) NULL,
  storage_instructions VARCHAR(500) NULL,
  shelf_life_description VARCHAR(240) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_order_food_snapshot_order (pedido_id),
  KEY idx_order_food_snapshot_item (pedido_item_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8) Registo de escolhas de privacidade/consentimento.
-- Registar apenas escolhas realmente apresentadas e efetuadas; não tratar consentimento
-- como base legal universal. Necessidade contratual/obrigação legal/interesse legítimo
-- devem ser avaliados separadamente por finalidade.
CREATE TABLE IF NOT EXISTS privacy_consent_records (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  subject_ref CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  purpose VARCHAR(80) NOT NULL,
  choice ENUM('granted','denied','withdrawn') NOT NULL,
  policy_version VARCHAR(40) NOT NULL,
  source VARCHAR(40) NOT NULL DEFAULT 'website',
  recorded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  withdrawn_at DATETIME NULL,
  metadata JSON NULL,
  PRIMARY KEY (id),
  KEY idx_privacy_consent_subject (subject_ref, purpose, recorded_at),
  KEY idx_privacy_consent_purpose (purpose, recorded_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9) Limpeza operacional: executar por tarefa agendada externa/manual, nunca no startup.
-- Desafios expirados/consumidos podem ser removidos após 30 dias.
-- DELETE FROM admin_login_challenges
-- WHERE expires_at < UTC_TIMESTAMP() - INTERVAL 30 DAY
--    OR consumed_at < UTC_TIMESTAMP() - INTERVAL 30 DAY;
--
-- Sessões revogadas/expiradas podem ser removidas após 90 dias, conforme política de retenção.
-- DELETE FROM admin_sessions
-- WHERE (revoked_at IS NOT NULL AND revoked_at < UTC_TIMESTAMP() - INTERVAL 90 DAY)
--    OR expires_at < UTC_TIMESTAMP() - INTERVAL 90 DAY;

-- 10) Pós-validação obrigatória:
-- SELECT perfil, COUNT(*) FROM administradores GROUP BY perfil;
-- SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES
-- WHERE TABLE_SCHEMA = DATABASE()
-- AND TABLE_NAME IN ('admin_sessions','admin_login_challenges','admin_audit_log',
-- 'product_food_information','product_batches','order_item_food_snapshots','privacy_consent_records');
-- Não ativar código que dependa destes objetos antes de confirmar a aplicação integral do SQL.

-- 11) Perfil padrão seguro para futuras contas.
-- Se este arquivo já foi executado antes desta linha ser adicionada, execute
-- SOMENTE o ALTER abaixo; não reexecute o arquivo inteiro.
ALTER TABLE administradores
  MODIFY COLUMN perfil VARCHAR(24) NOT NULL DEFAULT 'atendimento';

-- 12) Importante: a criação inicial da coluna atribuiu 'proprietario' aos
-- administradores que já existiam. Revise a lista e atribua os perfis corretos
-- manualmente, usando o e-mail exato. Exemplo (substitua os endereços):
-- SELECT id,nome,email,perfil,ativo FROM administradores ORDER BY nome;
-- UPDATE administradores SET perfil='proprietario' WHERE email='EMAIL_DO_PROPRIETARIO';
-- UPDATE administradores SET perfil='gerente' WHERE email IN ('EMAIL_GERENTE');
-- UPDATE administradores SET perfil='atendimento' WHERE email IN ('EMAIL_ATENDIMENTO');
-- UPDATE administradores SET perfil='producao' WHERE email IN ('EMAIL_PRODUCAO');
