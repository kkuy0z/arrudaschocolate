USE arrudas_chocolates;

CREATE TABLE IF NOT EXISTS fornecedores (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, nome VARCHAR(160) NOT NULL,
 contato VARCHAR(190) NULL, telefone VARCHAR(40) NULL, observacoes TEXT NULL,
 ativo BOOLEAN NOT NULL DEFAULT TRUE, criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS insumos (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, nome VARCHAR(160) NOT NULL,
 categoria VARCHAR(100) NULL, quantidade_compra DECIMAL(14,4) NOT NULL,
 unidade_compra ENUM('g','kg','ml','L','un') NOT NULL,
 preco_compra DECIMAL(12,2) NOT NULL, unidade_base ENUM('g','ml','un') NOT NULL,
 custo_unitario DECIMAL(14,6) NOT NULL, densidade DECIMAL(12,6) NULL,
 fornecedor_id BIGINT UNSIGNED NULL, estoque_atual DECIMAL(14,4) NOT NULL DEFAULT 0,
 estoque_minimo DECIMAL(14,4) NOT NULL DEFAULT 0, ativo BOOLEAN NOT NULL DEFAULT TRUE,
 criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 CONSTRAINT fk_insumo_fornecedor FOREIGN KEY(fornecedor_id) REFERENCES fornecedores(id) ON DELETE SET NULL,
 KEY idx_insumos_nome(nome), KEY idx_insumos_estoque(ativo,estoque_atual,estoque_minimo)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS receitas (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, nome VARCHAR(160) NOT NULL,
 tipo ENUM('massa','recheio') NOT NULL, categoria VARCHAR(100) NULL,
 rendimento DECIMAL(14,4) NOT NULL, unidade_rendimento ENUM('g','ml','un') NOT NULL,
 observacoes TEXT NULL, ativo BOOLEAN NOT NULL DEFAULT TRUE,
 custo_total DECIMAL(14,4) NOT NULL DEFAULT 0,
 criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 KEY idx_receitas_tipo(tipo,ativo)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS receita_itens (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, receita_id BIGINT UNSIGNED NOT NULL,
 tipo_item ENUM('insumo','receita') NOT NULL, insumo_id BIGINT UNSIGNED NULL,
 receita_componente_id BIGINT UNSIGNED NULL, quantidade DECIMAL(14,4) NOT NULL,
 unidade ENUM('g','kg','ml','L','un') NOT NULL, perda_percentual DECIMAL(6,3) NOT NULL DEFAULT 0,
 custo_unitario DECIMAL(14,6) NOT NULL DEFAULT 0, custo_total DECIMAL(14,4) NOT NULL DEFAULT 0,
 CONSTRAINT fk_ri_receita FOREIGN KEY(receita_id) REFERENCES receitas(id) ON DELETE CASCADE,
 CONSTRAINT fk_ri_insumo FOREIGN KEY(insumo_id) REFERENCES insumos(id) ON DELETE RESTRICT,
 CONSTRAINT fk_ri_componente FOREIGN KEY(receita_componente_id) REFERENCES receitas(id) ON DELETE RESTRICT,
 CHECK(perda_percentual >= 0 AND perda_percentual < 100), KEY idx_ri_receita(receita_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS produto_composicoes (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, produto_id BIGINT UNSIGNED NOT NULL,
 tipo_item ENUM('insumo','receita') NOT NULL, insumo_id BIGINT UNSIGNED NULL,
 receita_id BIGINT UNSIGNED NULL, quantidade DECIMAL(14,4) NOT NULL,
 unidade ENUM('g','kg','ml','L','un') NOT NULL, perda_percentual DECIMAL(6,3) NOT NULL DEFAULT 0,
 custo_total DECIMAL(14,4) NOT NULL DEFAULT 0,
 FOREIGN KEY(produto_id) REFERENCES produtos(id) ON DELETE CASCADE,
 FOREIGN KEY(insumo_id) REFERENCES insumos(id) ON DELETE RESTRICT,
 FOREIGN KEY(receita_id) REFERENCES receitas(id) ON DELETE RESTRICT,
 CHECK(perda_percentual >= 0 AND perda_percentual < 100), KEY idx_pc_produto(produto_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS movimentacoes_estoque (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, insumo_id BIGINT UNSIGNED NOT NULL,
 tipo ENUM('entrada','saida','ajuste','perda') NOT NULL, quantidade DECIMAL(14,4) NOT NULL,
 custo_unitario DECIMAL(14,6) NULL, motivo VARCHAR(255) NULL,
 criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(insumo_id) REFERENCES insumos(id) ON DELETE RESTRICT,
 KEY idx_mov_insumo_data(insumo_id,criado_em)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS pedidos (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, codigo VARCHAR(32) NOT NULL UNIQUE,
 cliente_nome VARCHAR(160) NOT NULL, cliente_telefone VARCHAR(40) NULL, cliente_email VARCHAR(190) NULL,
 tipo_entrega ENUM('entrega','retirada') NOT NULL DEFAULT 'entrega',
 endereco TEXT NULL, plataforma VARCHAR(40) NULL, data_entrega DATETIME NULL,
 status ENUM('pendente','confirmado','em_producao','pronto','saiu_entrega','concluido','cancelado') NOT NULL DEFAULT 'pendente',
 subtotal DECIMAL(12,2) NOT NULL DEFAULT 0, taxa_entrega DECIMAL(12,2) NOT NULL DEFAULT 0,
 total DECIMAL(12,2) NOT NULL DEFAULT 0, observacoes TEXT NULL,
 criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 KEY idx_pedidos_data_status(data_entrega,status), KEY idx_pedidos_cliente(cliente_nome)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS pedido_itens (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, pedido_id BIGINT UNSIGNED NOT NULL,
 produto_id BIGINT UNSIGNED NULL, produto_nome VARCHAR(160) NOT NULL,
 quantidade DECIMAL(12,3) NOT NULL, preco_unitario DECIMAL(12,2) NOT NULL,
 total DECIMAL(12,2) NOT NULL, FOREIGN KEY(pedido_id) REFERENCES pedidos(id) ON DELETE CASCADE,
 FOREIGN KEY(produto_id) REFERENCES produtos(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS pagamentos (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, pedido_id BIGINT UNSIGNED NOT NULL,
 valor DECIMAL(12,2) NOT NULL, metodo ENUM('pix','credito','debito','dinheiro','outro') NOT NULL DEFAULT 'pix',
 status ENUM('recebido','estornado') NOT NULL DEFAULT 'recebido',
 referencia VARCHAR(190) NULL, recebido_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(pedido_id) REFERENCES pedidos(id) ON DELETE CASCADE, KEY idx_pag_pedido(pedido_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS empresa_config (
 id TINYINT UNSIGNED PRIMARY KEY DEFAULT 1, nome_fantasia VARCHAR(160) NOT NULL DEFAULT 'Arruda\'s Chocolates',
 razao_social VARCHAR(190) NULL, cnpj VARCHAR(24) NULL, logotipo VARCHAR(500) NULL,
 telefone VARCHAR(40) NULL, whatsapp VARCHAR(40) NULL, email VARCHAR(190) NULL,
 endereco TEXT NULL, horario_funcionamento TEXT NULL, chave_pix VARCHAR(190) NULL,
 dados_retirada TEXT NULL, regioes_entrega TEXT NULL, link_ifood VARCHAR(500) NULL,
 link_99 VARCHAR(500) NULL, link_keeta VARCHAR(500) NULL, instagram VARCHAR(500) NULL,
 criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP, atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;
INSERT IGNORE INTO empresa_config(id,nome_fantasia) VALUES(1,'Arruda''s Chocolates');
