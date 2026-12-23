-- Substitui o catálogo público sem apagar produtos vinculados ao histórico de pedidos.
-- Produtos antigos ficam indisponíveis; registros históricos e IDs são preservados.
USE arrudas_chocolates;

ALTER TABLE produtos
  ADD COLUMN preco_promocional DECIMAL(10,2) NULL,
  ADD COLUMN quantidade_minima_promocional INT UNSIGNED NULL;

START TRANSACTION;

UPDATE produtos SET disponivel = FALSE;
UPDATE categorias SET ativa = FALSE;

INSERT INTO categorias (nome, slug, descricao, ativa, ordem) VALUES
('Docinhos tradicionais','docinhos-tradicionais',NULL,TRUE,1),
('Docinhos especiais','docinhos-especiais',NULL,TRUE,2),
('Surpresa de uva','surpresa-de-uva',NULL,TRUE,3),
('Mini delícias','mini-delicias',NULL,TRUE,4),
('Pão de mel','pao-de-mel',NULL,TRUE,5),
('Trufas','trufas',NULL,TRUE,6),
('Cones','cones',NULL,TRUE,7),
('Copo da felicidade','copo-da-felicidade',NULL,TRUE,8),
('Bombas','bombas',NULL,TRUE,9),
('Espetos','espetos',NULL,TRUE,10),
('Brownies','brownies',NULL,TRUE,11)
ON DUPLICATE KEY UPDATE nome=VALUES(nome), ativa=TRUE, ordem=VALUES(ordem);

INSERT INTO produtos (categoria_id,nome,slug,descricao,preco,disponivel,destaque,ordem,unitario,aceita_encomenda,preco_promocional,quantidade_minima_promocional)
VALUES
( (SELECT id FROM categorias WHERE slug='docinhos-tradicionais' LIMIT 1), 'Brigadeiro — 50 unidades', 'docinhos-tradicionais-brigadeiro-50-unidades', 'Brigadeiro. Caixa com 50 unidades.', 65.00, TRUE, FALSE, 1, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='docinhos-tradicionais' LIMIT 1), 'Brigadeiro — 100 unidades', 'docinhos-tradicionais-brigadeiro-100-unidades', 'Brigadeiro. Cento com 100 unidades.', 95.00, TRUE, FALSE, 2, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='docinhos-tradicionais' LIMIT 1), 'Beijinho — 50 unidades', 'docinhos-tradicionais-beijinho-50-unidades', 'Beijinho. Caixa com 50 unidades.', 65.00, TRUE, FALSE, 3, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='docinhos-tradicionais' LIMIT 1), 'Beijinho — 100 unidades', 'docinhos-tradicionais-beijinho-100-unidades', 'Beijinho. Cento com 100 unidades.', 95.00, TRUE, FALSE, 4, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='docinhos-tradicionais' LIMIT 1), 'Ninho — 50 unidades', 'docinhos-tradicionais-ninho-50-unidades', 'Ninho. Caixa com 50 unidades.', 65.00, TRUE, FALSE, 5, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='docinhos-tradicionais' LIMIT 1), 'Ninho — 100 unidades', 'docinhos-tradicionais-ninho-100-unidades', 'Ninho. Cento com 100 unidades.', 95.00, TRUE, FALSE, 6, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='docinhos-tradicionais' LIMIT 1), 'Bicho de pé — 50 unidades', 'docinhos-tradicionais-bicho-de-pe-50-unidades', 'Bicho de pé. Caixa com 50 unidades.', 65.00, TRUE, FALSE, 7, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='docinhos-tradicionais' LIMIT 1), 'Bicho de pé — 100 unidades', 'docinhos-tradicionais-bicho-de-pe-100-unidades', 'Bicho de pé. Cento com 100 unidades.', 95.00, TRUE, FALSE, 8, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='docinhos-tradicionais' LIMIT 1), 'Paçoca — 50 unidades', 'docinhos-tradicionais-pacoca-50-unidades', 'Paçoca. Caixa com 50 unidades.', 65.00, TRUE, FALSE, 9, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='docinhos-tradicionais' LIMIT 1), 'Paçoca — 100 unidades', 'docinhos-tradicionais-pacoca-100-unidades', 'Paçoca. Cento com 100 unidades.', 95.00, TRUE, FALSE, 10, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='docinhos-especiais' LIMIT 1), 'Ferrero Rocher — 50 unidades', 'docinhos-especiais-ferrero-rocher-50-unidades', 'Ferrero Rocher. Caixa com 50 unidades.', 85.00, TRUE, FALSE, 11, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='docinhos-especiais' LIMIT 1), 'Ferrero Rocher — 100 unidades', 'docinhos-especiais-ferrero-rocher-100-unidades', 'Ferrero Rocher. Cento com 100 unidades.', 120.00, TRUE, FALSE, 12, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='docinhos-especiais' LIMIT 1), 'Ninho com Nutella — 50 unidades', 'docinhos-especiais-ninho-com-nutella-50-unidades', 'Ninho com Nutella. Caixa com 50 unidades.', 85.00, TRUE, FALSE, 13, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='docinhos-especiais' LIMIT 1), 'Ninho com Nutella — 100 unidades', 'docinhos-especiais-ninho-com-nutella-100-unidades', 'Ninho com Nutella. Cento com 100 unidades.', 120.00, TRUE, FALSE, 14, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='docinhos-especiais' LIMIT 1), 'Nozes — 50 unidades', 'docinhos-especiais-nozes-50-unidades', 'Nozes. Caixa com 50 unidades.', 85.00, TRUE, FALSE, 15, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='docinhos-especiais' LIMIT 1), 'Nozes — 100 unidades', 'docinhos-especiais-nozes-100-unidades', 'Nozes. Cento com 100 unidades.', 120.00, TRUE, FALSE, 16, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='surpresa-de-uva' LIMIT 1), 'Surpresa de uva — 50 unidades', 'surpresa-de-uva-surpresa-de-uva-50-unidades', 'Docinhos de surpresa de uva. Caixa com 50 unidades.', 90.00, TRUE, FALSE, 17, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='surpresa-de-uva' LIMIT 1), 'Surpresa de uva — 100 unidades', 'surpresa-de-uva-surpresa-de-uva-100-unidades', 'Docinhos de surpresa de uva. Cento com 100 unidades.', 140.00, TRUE, FALSE, 18, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='mini-delicias' LIMIT 1), 'Mini trufas — 12 unidades', 'mini-delicias-mini-trufas-12-unidades', 'Mini trufas. Caixa com 12 unidades.', 70.00, TRUE, FALSE, 19, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='mini-delicias' LIMIT 1), 'Mini trufas — 50 unidades', 'mini-delicias-mini-trufas-50-unidades', 'Mini trufas. Caixa com 50 unidades.', 250.00, TRUE, FALSE, 20, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='mini-delicias' LIMIT 1), 'Mini cones — 12 unidades', 'mini-delicias-mini-cones-12-unidades', 'Mini cones. Caixa com 12 unidades.', 70.00, TRUE, FALSE, 21, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='mini-delicias' LIMIT 1), 'Mini cones — 50 unidades', 'mini-delicias-mini-cones-50-unidades', 'Mini cones. Caixa com 50 unidades.', 250.00, TRUE, FALSE, 22, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='mini-delicias' LIMIT 1), 'Mini pão de mel — 12 unidades', 'mini-delicias-mini-pao-de-mel-12-unidades', 'Mini pão de mel. Caixa com 12 unidades.', 70.00, TRUE, FALSE, 23, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='mini-delicias' LIMIT 1), 'Mini pão de mel — 50 unidades', 'mini-delicias-mini-pao-de-mel-50-unidades', 'Mini pão de mel. Caixa com 50 unidades.', 250.00, TRUE, FALSE, 24, FALSE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='pao-de-mel' LIMIT 1), 'Pão de mel — Doce de leite', 'pao-de-mel-pao-de-mel-doce-de-leite', 'Recheio de Doce de leite. Acima de 12 unidades: R$ 7,50 cada.', 8.80, TRUE, FALSE, 25, TRUE, FALSE, 7.50,13 ),
( (SELECT id FROM categorias WHERE slug='pao-de-mel' LIMIT 1), 'Pão de mel — Brigadeiro', 'pao-de-mel-pao-de-mel-brigadeiro', 'Recheio de Brigadeiro. Acima de 12 unidades: R$ 7,50 cada.', 8.80, TRUE, FALSE, 26, TRUE, FALSE, 7.50,13 ),
( (SELECT id FROM categorias WHERE slug='pao-de-mel' LIMIT 1), 'Pão de mel — Prestígio', 'pao-de-mel-pao-de-mel-prestigio', 'Recheio de Prestígio. Acima de 12 unidades: R$ 7,50 cada.', 8.80, TRUE, FALSE, 27, TRUE, FALSE, 7.50,13 ),
( (SELECT id FROM categorias WHERE slug='trufas' LIMIT 1), 'Trufa tradicional — Maracujá', 'trufas-trufa-tradicional-maracuja', 'Trufa tradicional de Maracujá.', 6.00, TRUE, FALSE, 28, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='trufas' LIMIT 1), 'Trufa tradicional — Prestígio', 'trufas-trufa-tradicional-prestigio', 'Trufa tradicional de Prestígio.', 6.00, TRUE, FALSE, 29, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='trufas' LIMIT 1), 'Trufa tradicional — Brigadeiro', 'trufas-trufa-tradicional-brigadeiro', 'Trufa tradicional de Brigadeiro.', 6.00, TRUE, FALSE, 30, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='trufas' LIMIT 1), 'Trufa tradicional — Ninho', 'trufas-trufa-tradicional-ninho', 'Trufa tradicional de Ninho.', 6.00, TRUE, FALSE, 31, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='trufas' LIMIT 1), 'Trufa tradicional — Limão', 'trufas-trufa-tradicional-limao', 'Trufa tradicional de Limão.', 6.00, TRUE, FALSE, 32, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='trufas' LIMIT 1), 'Trufa tradicional — Paçoca', 'trufas-trufa-tradicional-pacoca', 'Trufa tradicional de Paçoca.', 6.00, TRUE, FALSE, 33, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='trufas' LIMIT 1), 'Trufa gourmet — Cereja', 'trufas-trufa-gourmet-cereja', 'Trufa gourmet de Cereja.', 7.50, TRUE, FALSE, 34, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='trufas' LIMIT 1), 'Trufa gourmet — Ninho com Nutella', 'trufas-trufa-gourmet-ninho-com-nutella', 'Trufa gourmet de Ninho com Nutella.', 7.50, TRUE, FALSE, 35, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='trufas' LIMIT 1), 'Trufa gourmet — Ferrero Rocher', 'trufas-trufa-gourmet-ferrero-rocher', 'Trufa gourmet de Ferrero Rocher.', 7.50, TRUE, FALSE, 36, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='trufas' LIMIT 1), 'Trufa gourmet — Crocante Ovomaltine', 'trufas-trufa-gourmet-crocante-ovomaltine', 'Trufa gourmet de Crocante Ovomaltine.', 7.50, TRUE, FALSE, 37, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='trufas' LIMIT 1), 'Trufa gourmet — Kit Kat', 'trufas-trufa-gourmet-kit-kat', 'Trufa gourmet de Kit Kat.', 7.50, TRUE, FALSE, 38, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='trufas' LIMIT 1), 'Trufa gourmet — Trufa branca', 'trufas-trufa-gourmet-trufa-branca', 'Trufa gourmet de Trufa branca.', 7.50, TRUE, FALSE, 39, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='trufas' LIMIT 1), 'Trufa gourmet — Morango com geleia', 'trufas-trufa-gourmet-morango-com-geleia', 'Trufa gourmet de Morango com geleia.', 7.50, TRUE, FALSE, 40, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='trufas' LIMIT 1), 'Trufa gourmet — Ninho com geleia de morango', 'trufas-trufa-gourmet-ninho-com-geleia-de-morango', 'Trufa gourmet de Ninho com geleia de morango.', 7.50, TRUE, FALSE, 41, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='trufas' LIMIT 1), 'Trufa gourmet — Sonho de Valsa', 'trufas-trufa-gourmet-sonho-de-valsa', 'Trufa gourmet de Sonho de Valsa.', 7.50, TRUE, FALSE, 42, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='trufas' LIMIT 1), 'Trufa gourmet — Chocolate amargo', 'trufas-trufa-gourmet-chocolate-amargo', 'Trufa gourmet de Chocolate amargo.', 7.50, TRUE, FALSE, 43, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='trufas' LIMIT 1), 'Trufa — Nutella pura', 'trufas-trufa-nutella-pura', 'Trufa com recheio de Nutella pura.', 9.00, TRUE, FALSE, 44, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='cones' LIMIT 1), 'Cone tradicional', 'cones-cone-tradicional', 'Cone recheado tradicional.', 8.00, TRUE, FALSE, 45, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='cones' LIMIT 1), 'Cone gourmet', 'cones-cone-gourmet', 'Cone recheado gourmet.', 12.00, TRUE, FALSE, 46, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='cones' LIMIT 1), 'Cone de Nutella pura', 'cones-cone-de-nutella-pura', 'Cone com Nutella pura.', 14.00, TRUE, FALSE, 47, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='copo-da-felicidade' LIMIT 1), 'Copo da felicidade — Uva', 'copo-da-felicidade-copo-da-felicidade-uva', '300 ml. Uva, brownie com brigadeiro branco e ganache de chocolate.', 18.00, TRUE, FALSE, 48, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='copo-da-felicidade' LIMIT 1), 'Copo da felicidade — Morango', 'copo-da-felicidade-copo-da-felicidade-morango', '300 ml. Geleia de morango, brownie com brigadeiro branco e ganache de chocolate.', 18.00, TRUE, FALSE, 49, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='copo-da-felicidade' LIMIT 1), 'Copo da felicidade — Maracujá', 'copo-da-felicidade-copo-da-felicidade-maracuja', '300 ml. Geleia de maracujá, brownie com brigadeiro branco e ganache de chocolate.', 18.00, TRUE, FALSE, 50, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='bombas' LIMIT 1), 'Bomba de morango com Ninho', 'bombas-bomba-de-morango-com-ninho', 'Bomba recheada com morango e Ninho.', 15.00, TRUE, FALSE, 51, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='bombas' LIMIT 1), 'Bomba de uva com Ninho', 'bombas-bomba-de-uva-com-ninho', 'Bomba recheada com uva e Ninho.', 15.00, TRUE, FALSE, 52, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='bombas' LIMIT 1), 'Coxinha de morango com brigadeiro', 'bombas-coxinha-de-morango-com-brigadeiro', 'Coxinha de morango com brigadeiro.', 10.00, TRUE, FALSE, 53, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='espetos' LIMIT 1), 'Espeto de morango com Ninho', 'espetos-espeto-de-morango-com-ninho', 'Espeto de morango com Ninho.', 25.00, TRUE, FALSE, 54, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='espetos' LIMIT 1), 'Espeto de uvas com Ninho', 'espetos-espeto-de-uvas-com-ninho', 'Espeto de uvas com Ninho.', 25.00, TRUE, FALSE, 55, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='brownies' LIMIT 1), 'Brownie tradicional', 'brownies-brownie-tradicional', 'Brownie tradicional sem recheio.', 8.00, TRUE, FALSE, 56, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='brownies' LIMIT 1), 'Brownie recheado — Prestígio', 'brownies-brownie-recheado-prestigio', 'Brownie recheado de Prestígio.', 12.00, TRUE, FALSE, 57, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='brownies' LIMIT 1), 'Brownie recheado — Ninho com Nutella', 'brownies-brownie-recheado-ninho-com-nutella', 'Brownie recheado de Ninho com Nutella.', 12.00, TRUE, FALSE, 58, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='brownies' LIMIT 1), 'Brownie recheado — Ninho com geleia de morango', 'brownies-brownie-recheado-ninho-com-geleia-de-morango', 'Brownie recheado de Ninho com geleia de morango.', 12.00, TRUE, FALSE, 59, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='brownies' LIMIT 1), 'Brownie recheado — Ninho com geleia de maracujá', 'brownies-brownie-recheado-ninho-com-geleia-de-maracuja', 'Brownie recheado de Ninho com geleia de maracujá.', 12.00, TRUE, FALSE, 60, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='brownies' LIMIT 1), 'Brownie recheado — Nozes', 'brownies-brownie-recheado-nozes', 'Brownie recheado de Nozes.', 12.00, TRUE, FALSE, 61, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='brownies' LIMIT 1), 'Brownie recheado — Brigadeiro', 'brownies-brownie-recheado-brigadeiro', 'Brownie recheado de Brigadeiro.', 12.00, TRUE, FALSE, 62, TRUE, FALSE, NULL,NULL ),
( (SELECT id FROM categorias WHERE slug='brownies' LIMIT 1), 'Brownie recheado — Ninho', 'brownies-brownie-recheado-ninho', 'Brownie recheado de Ninho.', 12.00, TRUE, FALSE, 63, TRUE, FALSE, NULL,NULL )
ON DUPLICATE KEY UPDATE categoria_id=VALUES(categoria_id), nome=VALUES(nome), descricao=VALUES(descricao), preco=VALUES(preco), disponivel=TRUE, destaque=FALSE, ordem=VALUES(ordem), unitario=VALUES(unitario), preco_promocional=VALUES(preco_promocional), quantidade_minima_promocional=VALUES(quantidade_minima_promocional);

COMMIT;
