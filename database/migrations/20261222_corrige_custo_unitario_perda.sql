USE arrudas_chocolates;

-- O custo unitário representa o custo bruto por unidade base.
-- O fator de perda é aplicado uma única vez na composição, conforme o rendimento aproveitável.
UPDATE insumos
SET custo_unitario = preco_compra / (
  quantidade_compra *
  CASE
    WHEN unidade_compra IN ('kg', 'L') THEN 1000
    ELSE 1
  END
)
WHERE quantidade_compra > 0;
