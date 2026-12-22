USE arrudas_chocolates;

-- MASSAS e RECHEIOS são receitas-base: armazenam rendimento e custo
-- da composição. A margem e a precificação comercial pertencem a PRODUTOS.
ALTER TABLE receitas
  DROP COLUMN fator_margem_lucro,
  DROP COLUMN peso_bruto_gramas,
  DROP COLUMN rendimento_precificacao;
