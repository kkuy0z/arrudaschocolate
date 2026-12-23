-- Atualização do catálogo de doces Arruda's Chocolates.
-- Mantém somente as categorias e os produtos confirmados pela responsável.
-- Preserva os preços e imagens já cadastrados; não cria valores novos.
USE arrudas_chocolates;

START TRANSACTION;

-- Desativa categorias antigas que não fazem mais parte do catálogo confirmado.
UPDATE categorias
SET ativa = FALSE
WHERE slug NOT IN (
  'docinhos-tradicionais',
  'docinhos-gourmet',
  'surpresa-de-uva',
  'mini-delicias',
  'brownies'
);

-- Garante as cinco categorias atuais.
INSERT INTO categorias (nome, slug, descricao, ativa, ordem) VALUES
('Docinhos Tradicionais', 'docinhos-tradicionais', 'Brigadeiros, beijinhos e outros sabores tradicionais.', TRUE, 1),
('Docinhos Gourmet', 'docinhos-gourmet', 'Docinhos com sabores e combinações especiais.', TRUE, 2),
('Surpresa de Uva', 'surpresa-de-uva', 'Surpresa de uva em diferentes coberturas.', TRUE, 3),
('Mini Delícias', 'mini-delicias', 'Seleção de mini doces e lembranças.', TRUE, 4),
('Brownies', 'brownies', 'Brownie tradicional.', TRUE, 5)
ON DUPLICATE KEY UPDATE
  nome = VALUES(nome),
  descricao = VALUES(descricao),
  ativa = TRUE,
  ordem = VALUES(ordem);

-- Mantém inativos os produtos antigos não confirmados.
UPDATE produtos
SET disponivel = FALSE
WHERE slug NOT IN (
  'docinhos-tradicionais-docinhos-tradicionais',
  'docinhos-gourmet-docinhos-gourmet',
  'surpresa-de-uva-surpresa-de-uva',
  'mini-delicias-mini-delicias',
  'brownies-brownie-tradicional'
);

-- Docinhos tradicionais: inclui brigadeiro e beijinho, além dos novos sabores.
UPDATE produtos
SET categoria_id = (SELECT id FROM categorias WHERE slug = 'docinhos-tradicionais' LIMIT 1),
    nome = 'Docinhos Tradicionais',
    descricao = 'Escolha entre brigadeiro, beijinho, bicho de pé, caramelo, chocolate branco e paçoca.',
    disponivel = TRUE,
    ordem = 1,
    opcoes = JSON_OBJECT(
      'groups', JSON_ARRAY(JSON_OBJECT(
        'key', 'sabor',
        'label', 'Sabor',
        'options', JSON_ARRAY(
          JSON_OBJECT('label', 'Brigadeiro', 'value', 'Brigadeiro'),
          JSON_OBJECT('label', 'Beijinho', 'value', 'Beijinho'),
          JSON_OBJECT('label', 'Bicho de pé', 'value', 'Bicho de pé'),
          JSON_OBJECT('label', 'Caramelo', 'value', 'Caramelo'),
          JSON_OBJECT('label', 'Chocolate branco', 'value', 'Chocolate branco'),
          JSON_OBJECT('label', 'Paçoca', 'value', 'Paçoca')
        )
      )),
      'packages', JSON_ARRAY(
        JSON_OBJECT('label', '50 unidades', 'quantity', 50, 'price', 65),
        JSON_OBJECT('label', '100 unidades', 'quantity', 100, 'price', 95)
      )
    )
WHERE slug = 'docinhos-tradicionais-docinhos-tradicionais';

-- Docinhos gourmet: sabores confirmados pela responsável.
UPDATE produtos
SET categoria_id = (SELECT id FROM categorias WHERE slug = 'docinhos-gourmet' LIMIT 1),
    nome = 'Docinhos Gourmet',
    descricao = 'Escolha entre caramelo salgado, churros, Raffaello, Ovomaltine e Oreo.',
    disponivel = TRUE,
    ordem = 2,
    opcoes = JSON_OBJECT(
      'groups', JSON_ARRAY(JSON_OBJECT(
        'key', 'sabor',
        'label', 'Sabor',
        'options', JSON_ARRAY(
          JSON_OBJECT('label', 'Caramelo salgado', 'value', 'Caramelo salgado'),
          JSON_OBJECT('label', 'Churros', 'value', 'Churros'),
          JSON_OBJECT('label', 'Raffaello', 'value', 'Raffaello'),
          JSON_OBJECT('label', 'Ovomaltine', 'value', 'Ovomaltine'),
          JSON_OBJECT('label', 'Oreo', 'value', 'Oreo')
        )
      )),
      'packages', JSON_ARRAY(
        JSON_OBJECT('label', '50 unidades', 'quantity', 50, 'price', 85),
        JSON_OBJECT('label', '100 unidades', 'quantity', 100, 'price', 120)
      )
    )
WHERE slug = 'docinhos-gourmet-docinhos-gourmet';

-- Surpresa de uva: as quatro coberturas/sabores informados.
UPDATE produtos
SET categoria_id = (SELECT id FROM categorias WHERE slug = 'surpresa-de-uva' LIMIT 1),
    nome = 'Surpresa de Uva',
    descricao = 'Escolha a versão: Ninho, coco, chocolate branco ou beijinho.',
    disponivel = TRUE,
    ordem = 3,
    opcoes = JSON_OBJECT(
      'groups', JSON_ARRAY(JSON_OBJECT(
        'key', 'sabor',
        'label', 'Sabor',
        'options', JSON_ARRAY(
          JSON_OBJECT('label', 'Ninho', 'value', 'Ninho'),
          JSON_OBJECT('label', 'Coco', 'value', 'Coco'),
          JSON_OBJECT('label', 'Chocolate branco', 'value', 'Chocolate branco'),
          JSON_OBJECT('label', 'Beijinho', 'value', 'Beijinho')
        )
      )),
      'packages', JSON_ARRAY(
        JSON_OBJECT('label', '50 unidades', 'quantity', 50, 'price', 90),
        JSON_OBJECT('label', '100 unidades', 'quantity', 100, 'price', 140)
      )
    )
WHERE slug = 'surpresa-de-uva-surpresa-de-uva';

-- Mini delícias: mini brownie aparece somente aqui para evitar duplicidade.
UPDATE produtos
SET categoria_id = (SELECT id FROM categorias WHERE slug = 'mini-delicias' LIMIT 1),
    nome = 'Mini Delícias',
    descricao = 'Mini brownie, mini tortinha, mini banoffee, pirulitos, mini trufa, mini cone, mini pão de mel e brigadeiro recheado (cento).',
    disponivel = TRUE,
    ordem = 4,
    opcoes = JSON_OBJECT(
      'groups', JSON_ARRAY(JSON_OBJECT(
        'key', 'tipo',
        'label', 'Escolha o doce',
        'options', JSON_ARRAY(
          JSON_OBJECT('label', 'Mini brownie', 'value', 'Mini brownie'),
          JSON_OBJECT('label', 'Mini tortinha', 'value', 'Mini tortinha'),
          JSON_OBJECT('label', 'Mini banoffee', 'value', 'Mini banoffee'),
          JSON_OBJECT('label', 'Pirulito de chocolate ao leite', 'value', 'Pirulito de chocolate ao leite'),
          JSON_OBJECT('label', 'Pirulito de chocolate branco', 'value', 'Pirulito de chocolate branco'),
          JSON_OBJECT('label', 'Mini trufa', 'value', 'Mini trufa'),
          JSON_OBJECT('label', 'Mini cone', 'value', 'Mini cone'),
          JSON_OBJECT('label', 'Mini pão de mel', 'value', 'Mini pão de mel'),
          JSON_OBJECT('label', 'Brigadeiro recheado (cento)', 'value', 'Brigadeiro recheado (cento)')
        )
      )),
      'packages', JSON_ARRAY(
        JSON_OBJECT('label', '12 unidades', 'quantity', 12, 'price', 70),
        JSON_OBJECT('label', '50 unidades', 'quantity', 50, 'price', 250)
      )
    )
WHERE slug = 'mini-delicias-mini-delicias';

-- Brownie normal: preço ajustado ao cardápio enviado (R$ 12,00).
-- Mini brownie fica na categoria Mini Delícias e não é duplicado aqui.
UPDATE produtos
SET categoria_id = (SELECT id FROM categorias WHERE slug = 'brownies' LIMIT 1),
    nome = 'Brownie Tradicional',
    descricao = 'Brownie tradicional de chocolate.',
    preco = 12.00,
    disponivel = TRUE,
    ordem = 5,
    opcoes = NULL,
    preco_promocional = NULL,
    quantidade_minima_promocional = NULL
WHERE slug = 'brownies-brownie-tradicional';

COMMIT;

-- Conferência do catálogo publicado.
SELECT c.nome AS categoria, p.nome AS produto, p.preco, p.opcoes
FROM categorias c
JOIN produtos p ON p.categoria_id = c.id
WHERE c.ativa = TRUE AND p.disponivel = TRUE
ORDER BY c.ordem, p.ordem, p.nome;
