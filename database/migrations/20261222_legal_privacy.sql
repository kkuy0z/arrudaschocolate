-- Dados públicos mínimos para identificação da empresa nos documentos legais.
-- Execute uma única vez no schema arrudas_chocolates.
USE arrudas_chocolates;
ALTER TABLE empresa_config
  ADD COLUMN cidade_uf VARCHAR(120) NULL AFTER cnpj;
