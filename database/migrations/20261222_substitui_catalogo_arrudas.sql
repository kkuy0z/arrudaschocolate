-- Catálogo Arruda's Chocolates: produtos base com variações selecionadas no cardápio.
-- Migração idempotente: desativa catálogo anterior e preserva produtos ligados a pedidos antigos.
USE arrudas_chocolates;

SET @ddl = (SELECT IF(COUNT(*)=0, 'ALTER TABLE produtos ADD COLUMN opcoes JSON NULL', 'SELECT 1') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='produtos' AND COLUMN_NAME='opcoes');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
SET @ddl = (SELECT IF(COUNT(*)=0, 'ALTER TABLE produtos ADD COLUMN preco_promocional DECIMAL(10,2) NULL', 'SELECT 1') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='produtos' AND COLUMN_NAME='preco_promocional');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
SET @ddl = (SELECT IF(COUNT(*)=0, 'ALTER TABLE produtos ADD COLUMN quantidade_minima_promocional INT UNSIGNED NULL', 'SELECT 1') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='produtos' AND COLUMN_NAME='quantidade_minima_promocional');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

START TRANSACTION;
UPDATE produtos SET disponivel=FALSE;
UPDATE categorias SET ativa=FALSE;

INSERT INTO categorias (nome,slug,descricao,ativa,ordem) VALUES
('Docinhos Tradicionais','docinhos-tradicionais',NULL,TRUE,1),
('Docinhos Gourmet','docinhos-gourmet',NULL,TRUE,2),
('Surpresa de Uva','surpresa-de-uva',NULL,TRUE,3),
('Mini Delícias','mini-delicias',NULL,TRUE,4),
('Pão de Mel','pao-de-mel',NULL,TRUE,5),
('Trufas','trufas',NULL,TRUE,6),
('Cones','cones',NULL,TRUE,7),
('Copo da Felicidade','copo-da-felicidade',NULL,TRUE,8),
('Bombas','bombas',NULL,TRUE,9),
('Espetos','espetos',NULL,TRUE,10),
('Brownies','brownies',NULL,TRUE,11)
ON DUPLICATE KEY UPDATE nome=VALUES(nome),ativa=TRUE,ordem=VALUES(ordem);

INSERT INTO produtos (categoria_id,nome,slug,descricao,preco,disponivel,destaque,ordem,unitario,aceita_encomenda,opcoes,preco_promocional,quantidade_minima_promocional)
VALUES
( (SELECT id FROM categorias WHERE slug='docinhos-tradicionais' LIMIT 1), 'Docinhos Tradicionais', 'docinhos-tradicionais-docinhos-tradicionais', 'Docinhos artesanais. Escolha o sabor e o tamanho do pacote.', 65.00, TRUE, FALSE, 1, FALSE, FALSE, '{"groups":[{"key":"sabor","label":"Sabor","options":[{"label":"Brigadeiro","value":"Brigadeiro"},{"label":"Beijinho","value":"Beijinho"},{"label":"Ninho","value":"Ninho"},{"label":"Bicho de pé","value":"Bicho de pé"},{"label":"Paçoca","value":"Paçoca"}]}],"packages":[{"label":"50 unidades","quantity":50,"price":65},{"label":"100 unidades","quantity":100,"price":95}]}', NULL, NULL ),
( (SELECT id FROM categorias WHERE slug='docinhos-gourmet' LIMIT 1), 'Docinhos Gourmet', 'docinhos-gourmet-docinhos-gourmet', 'Docinhos gourmet. Escolha o sabor e o tamanho do pacote.', 85.00, TRUE, FALSE, 2, FALSE, FALSE, '{"groups":[{"key":"sabor","label":"Sabor","options":[{"label":"Ferrero Rocher","value":"Ferrero Rocher"},{"label":"Ninho com Nutella","value":"Ninho com Nutella"},{"label":"Nozes","value":"Nozes"}]}],"packages":[{"label":"50 unidades","quantity":50,"price":85},{"label":"100 unidades","quantity":100,"price":120}]}', NULL, NULL ),
( (SELECT id FROM categorias WHERE slug='surpresa-de-uva' LIMIT 1), 'Surpresa de Uva', 'surpresa-de-uva-surpresa-de-uva', 'Docinhos de surpresa de uva. Escolha o tamanho do pacote.', 90.00, TRUE, FALSE, 3, FALSE, FALSE, '{"packages":[{"label":"50 unidades","quantity":50,"price":90},{"label":"100 unidades","quantity":100,"price":140}]}', NULL, NULL ),
( (SELECT id FROM categorias WHERE slug='mini-delicias' LIMIT 1), 'Mini Delícias', 'mini-delicias-mini-delicias', 'Escolha o tipo de mini doce e o tamanho do pacote.', 70.00, TRUE, FALSE, 4, FALSE, FALSE, '{"groups":[{"key":"tipo","label":"Tipo de mini delícia","options":[{"label":"Mini trufa","value":"Mini trufa"},{"label":"Mini cone","value":"Mini cone"},{"label":"Mini pão de mel","value":"Mini pão de mel"}]}],"packages":[{"label":"12 unidades","quantity":12,"price":70},{"label":"50 unidades","quantity":50,"price":250}]}', NULL, NULL ),
( (SELECT id FROM categorias WHERE slug='pao-de-mel' LIMIT 1), 'Pão de Mel', 'pao-de-mel-pao-de-mel', 'Pão de mel artesanal. A partir de 13 unidades, cada unidade sai por R$ 7,50.', 8.80, TRUE, FALSE, 5, TRUE, FALSE, '{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Doce de leite","value":"Doce de leite"},{"label":"Brigadeiro","value":"Brigadeiro"},{"label":"Prestígio","value":"Prestígio"}]}]}', 7.50, 13 ),
( (SELECT id FROM categorias WHERE slug='trufas' LIMIT 1), 'Trufa Tradicional', 'trufas-trufa-tradicional', 'Trufa tradicional. Escolha o recheio.', 6.00, TRUE, FALSE, 6, TRUE, FALSE, '{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Maracujá","value":"Maracujá"},{"label":"Prestígio","value":"Prestígio"},{"label":"Brigadeiro","value":"Brigadeiro"},{"label":"Ninho","value":"Ninho"},{"label":"Limão","value":"Limão"},{"label":"Paçoca","value":"Paçoca"}]}]}', NULL, NULL ),
( (SELECT id FROM categorias WHERE slug='trufas' LIMIT 1), 'Trufa Gourmet', 'trufas-trufa-gourmet', 'Trufa gourmet. Escolha o recheio.', 7.50, TRUE, FALSE, 7, TRUE, FALSE, '{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Cereja","value":"Cereja"},{"label":"Ninho com Nutella","value":"Ninho com Nutella"},{"label":"Ferrero Rocher","value":"Ferrero Rocher"},{"label":"Crocante Ovomaltine","value":"Crocante Ovomaltine"},{"label":"Kit Kat","value":"Kit Kat"},{"label":"Trufa branca","value":"Trufa branca"},{"label":"Morango com geleia","value":"Morango com geleia"},{"label":"Ninho com geleia de morango","value":"Ninho com geleia de morango"},{"label":"Sonho de Valsa","value":"Sonho de Valsa"},{"label":"Chocolate amargo","value":"Chocolate amargo"}]}]}', NULL, NULL ),
( (SELECT id FROM categorias WHERE slug='trufas' LIMIT 1), 'Trufa Nutella Pura', 'trufas-trufa-nutella-pura', 'Trufa com Nutella pura.', 9.00, TRUE, FALSE, 8, TRUE, FALSE, NULL, NULL, NULL ),
( (SELECT id FROM categorias WHERE slug='cones' LIMIT 1), 'Cone Tradicional', 'cones-cone-tradicional', 'Cone tradicional.', 8.00, TRUE, FALSE, 9, TRUE, FALSE, NULL, NULL, NULL ),
( (SELECT id FROM categorias WHERE slug='cones' LIMIT 1), 'Cone Gourmet', 'cones-cone-gourmet', 'Cone gourmet.', 12.00, TRUE, FALSE, 10, TRUE, FALSE, NULL, NULL, NULL ),
( (SELECT id FROM categorias WHERE slug='cones' LIMIT 1), 'Cone Nutella Pura', 'cones-cone-nutella-pura', 'Cone com Nutella pura.', 14.00, TRUE, FALSE, 11, TRUE, FALSE, NULL, NULL, NULL ),
( (SELECT id FROM categorias WHERE slug='copo-da-felicidade' LIMIT 1), 'Copo da Felicidade 300ml', 'copo-da-felicidade-copo-da-felicidade-300ml', 'Copo de 300 ml. Escolha a versão.', 18.00, TRUE, FALSE, 12, TRUE, FALSE, '{"groups":[{"key":"versao","label":"Versão","options":[{"label":"Uva, brownie, brigadeiro branco e ganache","value":"Uva, brownie, brigadeiro branco e ganache"},{"label":"Geleia de morango, brownie, brigadeiro branco e ganache","value":"Geleia de morango, brownie, brigadeiro branco e ganache"},{"label":"Geleia de maracujá, brownie, brigadeiro branco e ganache","value":"Geleia de maracujá, brownie, brigadeiro branco e ganache"}]}]}', NULL, NULL ),
( (SELECT id FROM categorias WHERE slug='bombas' LIMIT 1), 'Bomba de Morango com Ninho', 'bombas-bomba-de-morango-com-ninho', 'Bomba de morango com Ninho.', 15.00, TRUE, FALSE, 13, TRUE, FALSE, NULL, NULL, NULL ),
( (SELECT id FROM categorias WHERE slug='bombas' LIMIT 1), 'Bomba de Uva com Ninho', 'bombas-bomba-de-uva-com-ninho', 'Bomba de uva com Ninho.', 15.00, TRUE, FALSE, 14, TRUE, FALSE, NULL, NULL, NULL ),
( (SELECT id FROM categorias WHERE slug='bombas' LIMIT 1), 'Coxinha de Morango com Brigadeiro', 'bombas-coxinha-de-morango-com-brigadeiro', 'Coxinha de morango com brigadeiro.', 10.00, TRUE, FALSE, 15, TRUE, FALSE, NULL, NULL, NULL ),
( (SELECT id FROM categorias WHERE slug='espetos' LIMIT 1), 'Espeto de Morango com Ninho', 'espetos-espeto-de-morango-com-ninho', 'Espeto de morango com Ninho.', 25.00, TRUE, FALSE, 16, TRUE, FALSE, NULL, NULL, NULL ),
( (SELECT id FROM categorias WHERE slug='espetos' LIMIT 1), 'Espeto de Uva com Ninho', 'espetos-espeto-de-uva-com-ninho', 'Espeto de uva com Ninho.', 25.00, TRUE, FALSE, 17, TRUE, FALSE, NULL, NULL, NULL ),
( (SELECT id FROM categorias WHERE slug='brownies' LIMIT 1), 'Brownie Tradicional', 'brownies-brownie-tradicional', 'Brownie tradicional sem recheio.', 8.00, TRUE, FALSE, 18, TRUE, FALSE, NULL, NULL, NULL ),
( (SELECT id FROM categorias WHERE slug='brownies' LIMIT 1), 'Brownie Recheado', 'brownies-brownie-recheado', 'Brownie recheado. Escolha o recheio.', 12.00, TRUE, FALSE, 19, TRUE, FALSE, '{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Prestígio","value":"Prestígio"},{"label":"Ninho com Nutella","value":"Ninho com Nutella"},{"label":"Ninho com geleia de morango","value":"Ninho com geleia de morango"},{"label":"Ninho com geleia de maracujá","value":"Ninho com geleia de maracujá"},{"label":"Nozes","value":"Nozes"},{"label":"Brigadeiro","value":"Brigadeiro"},{"label":"Ninho","value":"Ninho"}]}]}', NULL, NULL )
ON DUPLICATE KEY UPDATE categoria_id=VALUES(categoria_id),nome=VALUES(nome),descricao=VALUES(descricao),preco=VALUES(preco),disponivel=TRUE,destaque=FALSE,ordem=VALUES(ordem),unitario=VALUES(unitario),opcoes=VALUES(opcoes),preco_promocional=VALUES(preco_promocional),quantidade_minima_promocional=VALUES(quantidade_minima_promocional);

COMMIT;

-- Conferência: o catálogo ativo deve conter 19 produtos base.
SELECT COUNT(*) AS produtos_base_ativos FROM produtos WHERE disponivel=TRUE;
SELECT c.nome AS categoria, COUNT(p.id) AS produtos FROM categorias c LEFT JOIN produtos p ON p.categoria_id=c.id AND p.disponivel=TRUE WHERE c.ativa=TRUE GROUP BY c.id,c.nome ORDER BY c.ordem;
