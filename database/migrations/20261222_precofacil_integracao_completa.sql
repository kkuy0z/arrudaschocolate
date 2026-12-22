USE arrudas_chocolates;

-- A planilha PreçoFácil permite lançar equipamentos e mão de obra diretamente
-- na composição, além de insumos e receitas.
ALTER TABLE produto_composicoes
  MODIFY tipo_item ENUM('insumo','receita','operacional') NOT NULL,
  ADD COLUMN quadro_chave VARCHAR(100) NULL AFTER receita_id,
  MODIFY unidade ENUM('g','kg','ml','L','un','h','min','mês') NOT NULL;
