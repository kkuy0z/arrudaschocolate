ALTER TABLE receita_itens MODIFY tipo_item ENUM('insumo','receita','operacional') NOT NULL;
ALTER TABLE receita_itens ADD COLUMN quadro_chave VARCHAR(100) NULL AFTER receita_componente_id;
ALTER TABLE receita_itens MODIFY unidade ENUM('g','kg','ml','L','un','h','mês') NOT NULL;
