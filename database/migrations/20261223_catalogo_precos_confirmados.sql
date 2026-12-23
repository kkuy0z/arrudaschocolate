-- Atualiza o catálogo da Arruda's Chocolates com os preços confirmados em 22/12/2026.
-- Produtos com sabores usam seletores; tamanhos usam pacotes; preços não informados não são inventados.
USE arrudas_chocolates;

START TRANSACTION;

UPDATE categorias SET ativa=FALSE
WHERE slug NOT IN ('docinhos-tradicionais','docinhos-gourmet','surpresa-de-uva','mini-delicias','pao-de-mel','trufas','cones','copo-da-felicidade','bombas','espetos','brownies');

INSERT INTO categorias (nome,slug,descricao,ativa,ordem) VALUES
('Docinhos Tradicionais','docinhos-tradicionais','Docinhos tradicionais por sabor e quantidade.',TRUE,1),
('Docinhos Gourmet','docinhos-gourmet','Docinhos gourmet por sabor e quantidade.',TRUE,2),
('Surpresa de Uva','surpresa-de-uva','Surpresa de uva por quantidade.',TRUE,3),
('Mini Delícias','mini-delicias','Mini doces vendidos em pacotes.',TRUE,4),
('Pão de Mel','pao-de-mel','Pão de mel com escolha de recheio.',TRUE,5),
('Trufas','trufas','Trufas tradicionais e gourmet.',TRUE,6),
('Cones','cones','Cones tradicionais e gourmet.',TRUE,7),
('Copo da Felicidade','copo-da-felicidade','Copos de 300 ml.',TRUE,8),
('Bombas e Coxinhas','bombas','Bombas e coxinhas artesanais.',TRUE,9),
('Espetos','espetos','Espetos de frutas com Ninho.',TRUE,10),
('Brownies','brownies','Brownies tradicionais e recheados.',TRUE,11)
ON DUPLICATE KEY UPDATE nome=VALUES(nome),descricao=VALUES(descricao),ativa=TRUE,ordem=VALUES(ordem);

-- Desativa os registros antigos do catálogo sem excluir produtos já ligados a pedidos.
UPDATE produtos SET disponivel=FALSE;

INSERT INTO produtos
(categoria_id,nome,slug,descricao,preco,disponivel,destaque,ordem,unitario,aceita_encomenda,opcoes,preco_promocional,quantidade_minima_promocional)
VALUES
((SELECT id FROM categorias WHERE slug='docinhos-tradicionais' LIMIT 1),'Docinhos Tradicionais','docinhos-tradicionais-docinhos-tradicionais','Escolha o sabor e a quantidade: 50 unidades por R$ 65,00 ou 100 unidades por R$ 95,00.',65.00,TRUE,FALSE,1,FALSE,FALSE,
 JSON_OBJECT('groups',JSON_ARRAY(JSON_OBJECT('key','sabor','label','Sabor','options',JSON_ARRAY(
 JSON_OBJECT('label','Brigadeiro','value','Brigadeiro'),JSON_OBJECT('label','Beijinho','value','Beijinho'),JSON_OBJECT('label','Ninho','value','Ninho'),JSON_OBJECT('label','Bicho de pé','value','Bicho de pé'),JSON_OBJECT('label','Paçoca','value','Paçoca')
 ))),'packages',JSON_ARRAY(JSON_OBJECT('label','50 unidades','quantity',50,'price',65),JSON_OBJECT('label','100 unidades','quantity',100,'price',95))),NULL,NULL),

((SELECT id FROM categorias WHERE slug='docinhos-gourmet' LIMIT 1),'Docinhos Gourmet','docinhos-gourmet-docinhos-gourmet','Escolha o sabor e a quantidade: 50 unidades por R$ 85,00 ou 100 unidades por R$ 120,00.',85.00,TRUE,FALSE,2,FALSE,FALSE,
 JSON_OBJECT('groups',JSON_ARRAY(JSON_OBJECT('key','sabor','label','Sabor','options',JSON_ARRAY(
 JSON_OBJECT('label','Ferrero Rocher','value','Ferrero Rocher'),JSON_OBJECT('label','Ninho com Nutella','value','Ninho com Nutella'),JSON_OBJECT('label','Nozes','value','Nozes')
 ))),'packages',JSON_ARRAY(JSON_OBJECT('label','50 unidades','quantity',50,'price',85),JSON_OBJECT('label','100 unidades','quantity',100,'price',120))),NULL,NULL),

((SELECT id FROM categorias WHERE slug='surpresa-de-uva' LIMIT 1),'Surpresa de Uva','surpresa-de-uva-surpresa-de-uva','50 unidades por R$ 90,00 ou 100 unidades por R$ 140,00.',90.00,TRUE,FALSE,3,FALSE,FALSE,
 JSON_OBJECT('packages',JSON_ARRAY(JSON_OBJECT('label','50 unidades','quantity',50,'price',90),JSON_OBJECT('label','100 unidades','quantity',100,'price',140))),NULL,NULL),

((SELECT id FROM categorias WHERE slug='mini-delicias' LIMIT 1),'Mini Trufa','mini-delicias-mini-trufa','Pacotes com 12 unidades por R$ 70,00 ou 50 unidades por R$ 250,00.',70.00,TRUE,FALSE,1,FALSE,FALSE,
 JSON_OBJECT('packages',JSON_ARRAY(JSON_OBJECT('label','12 unidades','quantity',12,'price',70),JSON_OBJECT('label','50 unidades','quantity',50,'price',250))),NULL,NULL),
((SELECT id FROM categorias WHERE slug='mini-delicias' LIMIT 1),'Mini Cone','mini-delicias-mini-cone','Pacotes com 12 unidades por R$ 70,00 ou 50 unidades por R$ 250,00.',70.00,TRUE,FALSE,2,FALSE,FALSE,
 JSON_OBJECT('packages',JSON_ARRAY(JSON_OBJECT('label','12 unidades','quantity',12,'price',70),JSON_OBJECT('label','50 unidades','quantity',50,'price',250))),NULL,NULL),
((SELECT id FROM categorias WHERE slug='mini-delicias' LIMIT 1),'Mini Pão de Mel','mini-delicias-mini-pao-de-mel','Pacotes com 12 unidades por R$ 70,00 ou 50 unidades por R$ 250,00.',70.00,TRUE,FALSE,3,FALSE,FALSE,
 JSON_OBJECT('packages',JSON_ARRAY(JSON_OBJECT('label','12 unidades','quantity',12,'price',70),JSON_OBJECT('label','50 unidades','quantity',50,'price',250))),NULL,NULL),

((SELECT id FROM categorias WHERE slug='pao-de-mel' LIMIT 1),'Pão de Mel','pao-de-mel-pao-de-mel','Escolha o recheio. R$ 8,00 a unidade; acima de 12 unidades, R$ 7,50 cada.',8.00,TRUE,FALSE,1,TRUE,FALSE,
 JSON_OBJECT('groups',JSON_ARRAY(JSON_OBJECT('key','recheio','label','Recheio','options',JSON_ARRAY(
 JSON_OBJECT('label','Doce de leite','value','Doce de leite'),JSON_OBJECT('label','Brigadeiro','value','Brigadeiro'),JSON_OBJECT('label','Prestígio','value','Prestígio')
 )))),7.50,13),

((SELECT id FROM categorias WHERE slug='trufas' LIMIT 1),'Trufas Tradicionais','trufas-trufas-tradicionais','R$ 6,00 cada. Escolha o recheio.',6.00,TRUE,FALSE,1,TRUE,FALSE,
 JSON_OBJECT('groups',JSON_ARRAY(JSON_OBJECT('key','recheio','label','Recheio','options',JSON_ARRAY(
 JSON_OBJECT('label','Maracujá','value','Maracujá'),JSON_OBJECT('label','Prestígio','value','Prestígio'),JSON_OBJECT('label','Brigadeiro','value','Brigadeiro'),JSON_OBJECT('label','Ninho','value','Ninho'),JSON_OBJECT('label','Limão','value','Limão'),JSON_OBJECT('label','Paçoca','value','Paçoca')
 )))),NULL,NULL),
((SELECT id FROM categorias WHERE slug='trufas' LIMIT 1),'Trufas Gourmet','trufas-trufas-gourmet','R$ 7,50 cada. Escolha o recheio.',7.50,TRUE,FALSE,2,TRUE,FALSE,
 JSON_OBJECT('groups',JSON_ARRAY(JSON_OBJECT('key','recheio','label','Recheio','options',JSON_ARRAY(
 JSON_OBJECT('label','Cereja','value','Cereja'),JSON_OBJECT('label','Ninho com Nutella','value','Ninho com Nutella'),JSON_OBJECT('label','Ferrero Rocher','value','Ferrero Rocher'),JSON_OBJECT('label','Crocante Ovomaltine','value','Crocante Ovomaltine'),JSON_OBJECT('label','Kit Kat','value','Kit Kat'),JSON_OBJECT('label','Trufa branca','value','Trufa branca'),JSON_OBJECT('label','Morango com geleia','value','Morango com geleia'),JSON_OBJECT('label','Ninho com geleia de morango','value','Ninho com geleia de morango'),JSON_OBJECT('label','Sonho de Valsa','value','Sonho de Valsa'),JSON_OBJECT('label','Chocolate amargo','value','Chocolate amargo')
 )))),NULL,NULL),
((SELECT id FROM categorias WHERE slug='trufas' LIMIT 1),'Nutella Pura','trufas-nutella-pura','Trufa com Nutella pura.',9.00,TRUE,FALSE,3,TRUE,FALSE,NULL,NULL,NULL),

((SELECT id FROM categorias WHERE slug='cones' LIMIT 1),'Cone Tradicional','cones-cone-tradicional','Cone tradicional.',8.00,TRUE,FALSE,1,TRUE,FALSE,NULL,NULL,NULL),
((SELECT id FROM categorias WHERE slug='cones' LIMIT 1),'Cone Gourmet','cones-cone-gourmet','Cone gourmet.',12.00,TRUE,FALSE,2,TRUE,FALSE,NULL,NULL,NULL),
((SELECT id FROM categorias WHERE slug='cones' LIMIT 1),'Cone Nutella Pura','cones-cone-nutella-pura','Cone com Nutella pura.',14.00,TRUE,FALSE,3,TRUE,FALSE,NULL,NULL,NULL),

((SELECT id FROM categorias WHERE slug='copo-da-felicidade' LIMIT 1),'Copo da Felicidade 300 ml','copo-da-felicidade-copo-da-felicidade-300ml','Copo de 300 ml por R$ 18,00. Escolha a combinação.',18.00,TRUE,FALSE,1,TRUE,FALSE,
 JSON_OBJECT('groups',JSON_ARRAY(JSON_OBJECT('key','sabor','label','Composição','options',JSON_ARRAY(
 JSON_OBJECT('label','Uva, brownie, brigadeiro branco e ganache de chocolate','value','Uva, brownie, brigadeiro branco e ganache de chocolate'),
 JSON_OBJECT('label','Geleia de morango, brownie, brigadeiro branco e ganache de chocolate','value','Geleia de morango, brownie, brigadeiro branco e ganache de chocolate'),
 JSON_OBJECT('label','Geleia de maracujá, brownie, brigadeiro branco e ganache de chocolate','value','Geleia de maracujá, brownie, brigadeiro branco e ganache de chocolate')
 )))),NULL,NULL),

((SELECT id FROM categorias WHERE slug='bombas' LIMIT 1),'Bomba de Morango com Ninho','bombas-bomba-de-morango-com-ninho','Bomba de morango com Ninho.',15.00,TRUE,FALSE,1,TRUE,FALSE,NULL,NULL,NULL),
((SELECT id FROM categorias WHERE slug='bombas' LIMIT 1),'Bomba de Uva com Ninho','bombas-bomba-de-uva-com-ninho','Bomba de uva com Ninho.',15.00,TRUE,FALSE,2,TRUE,FALSE,NULL,NULL,NULL),
((SELECT id FROM categorias WHERE slug='bombas' LIMIT 1),'Coxinha de Morango com Brigadeiro','bombas-coxinha-de-morango-com-brigadeiro','Coxinha de morango com brigadeiro.',10.00,TRUE,FALSE,3,TRUE,FALSE,NULL,NULL,NULL),

((SELECT id FROM categorias WHERE slug='espetos' LIMIT 1),'Espeto de Morango com Ninho','espetos-espeto-de-morango-com-ninho','Espeto de morango com Ninho.',25.00,TRUE,FALSE,1,TRUE,FALSE,NULL,NULL,NULL),
((SELECT id FROM categorias WHERE slug='espetos' LIMIT 1),'Espeto de Uvas com Ninho','espetos-espeto-de-uvas-com-ninho','Espeto de uvas com Ninho.',25.00,TRUE,FALSE,2,TRUE,FALSE,NULL,NULL,NULL),

((SELECT id FROM categorias WHERE slug='brownies' LIMIT 1),'Brownie Tradicional','brownies-brownie-tradicional','Brownie tradicional sem recheio.',8.00,TRUE,FALSE,1,TRUE,FALSE,NULL,NULL,NULL),
((SELECT id FROM categorias WHERE slug='brownies' LIMIT 1),'Brownie Recheado','brownies-brownie-recheado','Brownie recheado por R$ 12,00. Escolha o sabor.',12.00,TRUE,FALSE,2,TRUE,FALSE,
 JSON_OBJECT('groups',JSON_ARRAY(JSON_OBJECT('key','recheio','label','Recheio','options',JSON_ARRAY(
 JSON_OBJECT('label','Prestígio','value','Prestígio'),JSON_OBJECT('label','Ninho com Nutella','value','Ninho com Nutella'),JSON_OBJECT('label','Ninho com geleia de morango','value','Ninho com geleia de morango'),JSON_OBJECT('label','Ninho com geleia de maracujá','value','Ninho com geleia de maracujá'),JSON_OBJECT('label','Nozes','value','Nozes'),JSON_OBJECT('label','Brigadeiro','value','Brigadeiro'),JSON_OBJECT('label','Ninho','value','Ninho')
 )))),NULL,NULL)
ON DUPLICATE KEY UPDATE
 categoria_id=VALUES(categoria_id),nome=VALUES(nome),descricao=VALUES(descricao),preco=VALUES(preco),
 disponivel=TRUE,destaque=VALUES(destaque),ordem=VALUES(ordem),unitario=VALUES(unitario),
 aceita_encomenda=VALUES(aceita_encomenda),opcoes=VALUES(opcoes),
 preco_promocional=VALUES(preco_promocional),quantidade_minima_promocional=VALUES(quantidade_minima_promocional);

COMMIT;

-- Conferência: 21 produtos-base ativos, distribuídos nas 11 categorias.
SELECT COUNT(*) AS produtos_ativos FROM produtos WHERE disponivel=TRUE;
SELECT c.nome AS categoria,COUNT(p.id) AS produtos
FROM categorias c LEFT JOIN produtos p ON p.categoria_id=c.id AND p.disponivel=TRUE
WHERE c.ativa=TRUE GROUP BY c.id,c.nome ORDER BY c.ordem;
