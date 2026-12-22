USE arrudas_chocolates;

ALTER TABLE insumos
  ADD COLUMN fator_perda DECIMAL(8,4) NOT NULL DEFAULT 0 AFTER custo_unitario;

ALTER TABLE receitas
  ADD COLUMN fator_margem_lucro DECIMAL(10,6) NOT NULL DEFAULT 0 AFTER custo_total,
  ADD COLUMN peso_bruto_gramas DECIMAL(14,4) NOT NULL DEFAULT 0 AFTER fator_margem_lucro,
  ADD COLUMN rendimento_precificacao DECIMAL(14,4) NOT NULL DEFAULT 1 AFTER peso_bruto_gramas;

ALTER TABLE produtos
  ADD COLUMN fator_margem_lucro DECIMAL(10,6) NOT NULL DEFAULT 0 AFTER preco_sugerido,
  ADD COLUMN peso_bruto_gramas DECIMAL(14,4) NOT NULL DEFAULT 0 AFTER fator_margem_lucro,
  ADD COLUMN rendimento_precificacao DECIMAL(14,4) NOT NULL DEFAULT 1 AFTER peso_bruto_gramas;

ALTER TABLE receita_itens
  MODIFY unidade ENUM('g','kg','ml','L','un','h','min','mês') NOT NULL;
