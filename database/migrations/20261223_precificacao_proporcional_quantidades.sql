-- Precificação proporcional por quantidade para o catálogo Arruda's Chocolates.
-- Executar depois de 20261223_catalogo_precos_confirmados.sql e
-- 20261223_sabores_em_cards_individuais.sql.
USE arrudas_chocolates;
START TRANSACTION;

-- Todos os itens passam a aceitar quantidade livre. As opções de sabor já estão
-- identificadas no nome de cada cartão individual.
UPDATE produtos
SET unitario=TRUE,
    opcoes=NULL,
    preco_promocional=NULL,
    quantidade_minima_promocional=NULL
WHERE disponivel=TRUE;

-- Docinhos tradicionais: R$ 1,30/un. até 99; R$ 0,95/un. a partir de 100.
UPDATE produtos
SET preco=1.30,
    descricao='Preço proporcional: R$ 1,30 por unidade; a partir de 100 unidades, R$ 0,95 por unidade.',
    opcoes=JSON_OBJECT('tiers',JSON_ARRAY(
      JSON_OBJECT('min',1,'unitPrice',1.30),
      JSON_OBJECT('min',100,'unitPrice',0.95)
    ))
WHERE disponivel=TRUE AND slug IN (
 'docinhos-tradicionais-brigadeiro',
 'docinhos-tradicionais-beijinho',
 'docinhos-tradicionais-ninho',
 'docinhos-tradicionais-bicho-de-pe',
 'docinhos-tradicionais-pacoca'
);

-- Docinhos gourmet: R$ 1,70/un. até 99; R$ 1,20/un. a partir de 100.
UPDATE produtos
SET preco=1.70,
    descricao='Preço proporcional: R$ 1,70 por unidade; a partir de 100 unidades, R$ 1,20 por unidade.',
    opcoes=JSON_OBJECT('tiers',JSON_ARRAY(
      JSON_OBJECT('min',1,'unitPrice',1.70),
      JSON_OBJECT('min',100,'unitPrice',1.20)
    ))
WHERE disponivel=TRUE AND slug IN (
 'docinhos-gourmet-ferrero-rocher',
 'docinhos-gourmet-ninho-com-nutella',
 'docinhos-gourmet-nozes'
);

-- Mini delícias: 12 unidades = R$ 70; a partir de 50 = R$ 5 por unidade.
UPDATE produtos
SET preco=5.833333,
    descricao='Preço proporcional: R$ 70,00 por 12 unidades; a partir de 50 unidades, R$ 5,00 por unidade.',
    opcoes=JSON_OBJECT('tiers',JSON_ARRAY(
      JSON_OBJECT('min',1,'unitPrice',5.833333),
      JSON_OBJECT('min',50,'unitPrice',5.00)
    ))
WHERE disponivel=TRUE AND slug IN (
 'mini-delicias-mini-trufa',
 'mini-delicias-mini-cone',
 'mini-delicias-mini-pao-de-mel'
);

-- Pão de mel: R$ 8 por unidade até 12; R$ 7,50 a partir de 13.
UPDATE produtos
SET preco=8.00,
    descricao='R$ 8,00 por unidade; acima de 12 unidades, R$ 7,50 por unidade.',
    opcoes=JSON_OBJECT('tiers',JSON_ARRAY(
      JSON_OBJECT('min',1,'unitPrice',8.00),
      JSON_OBJECT('min',13,'unitPrice',7.50)
    ))
WHERE disponivel=TRUE AND slug IN (
 'pao-de-mel-doce-de-leite',
 'pao-de-mel-brigadeiro',
 'pao-de-mel-prestigio'
);

COMMIT;

-- Conferência dos preços-base e regras armazenadas.
SELECT nome,slug,preco,unitario,opcoes
FROM produtos
WHERE disponivel=TRUE
ORDER BY categoria_id,ordem,nome;
