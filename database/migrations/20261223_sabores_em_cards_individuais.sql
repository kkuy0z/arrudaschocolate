-- Separa sabores em cartões individuais no catálogo Arruda's Chocolates.
-- Executar depois de 20261223_catalogo_precos_confirmados.sql.
-- Mantém os preços e quantidades informados; não cria sabores/preços adicionais.
USE arrudas_chocolates;
START TRANSACTION;

-- Desativa os cartões agrupados anteriores; o histórico de pedidos é preservado.
UPDATE produtos SET disponivel=FALSE
WHERE slug IN (
 'docinhos-tradicionais-docinhos-tradicionais',
 'docinhos-gourmet-docinhos-gourmet',
 'trufas-trufas-tradicionais',
 'trufas-trufas-gourmet',
 'pao-de-mel-pao-de-mel',
 'copo-da-felicidade-copo-da-felicidade-300ml',
 'brownies-brownie-recheado'
);

INSERT INTO produtos
(categoria_id,nome,slug,descricao,preco,disponivel,destaque,ordem,unitario,aceita_encomenda,opcoes,preco_promocional,quantidade_minima_promocional)
SELECT c.id,v.nome,v.slug,v.descricao,v.preco,TRUE,FALSE,v.ordem,v.unitario,FALSE,v.opcoes,v.preco_promocional,v.quantidade_minima_promocional
FROM (
 SELECT 'docinhos-tradicionais' categoria,'Brigadeiro' nome,'docinhos-tradicionais-brigadeiro' slug,'Docinho tradicional. Pacote com 50 unidades por R$ 65,00 ou 100 unidades por R$ 95,00.' descricao,65.00 preco,1 ordem,FALSE unitario,CAST('{"groups":[{"key":"sabor","label":"Sabor","options":[{"label":"Brigadeiro","value":"Brigadeiro"}]}],"packages":[{"label":"50 unidades","quantity":50,"price":65},{"label":"100 unidades","quantity":100,"price":95}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'docinhos-tradicionais' categoria,'Beijinho' nome,'docinhos-tradicionais-beijinho' slug,'Docinho tradicional. Pacote com 50 unidades por R$ 65,00 ou 100 unidades por R$ 95,00.' descricao,65.00 preco,2 ordem,FALSE unitario,CAST('{"groups":[{"key":"sabor","label":"Sabor","options":[{"label":"Beijinho","value":"Beijinho"}]}],"packages":[{"label":"50 unidades","quantity":50,"price":65},{"label":"100 unidades","quantity":100,"price":95}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'docinhos-tradicionais' categoria,'Ninho' nome,'docinhos-tradicionais-ninho' slug,'Docinho tradicional. Pacote com 50 unidades por R$ 65,00 ou 100 unidades por R$ 95,00.' descricao,65.00 preco,3 ordem,FALSE unitario,CAST('{"groups":[{"key":"sabor","label":"Sabor","options":[{"label":"Ninho","value":"Ninho"}]}],"packages":[{"label":"50 unidades","quantity":50,"price":65},{"label":"100 unidades","quantity":100,"price":95}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'docinhos-tradicionais' categoria,'Bicho de pé' nome,'docinhos-tradicionais-bicho-de-pe' slug,'Docinho tradicional. Pacote com 50 unidades por R$ 65,00 ou 100 unidades por R$ 95,00.' descricao,65.00 preco,4 ordem,FALSE unitario,CAST('{"groups":[{"key":"sabor","label":"Sabor","options":[{"label":"Bicho de pé","value":"Bicho de pé"}]}],"packages":[{"label":"50 unidades","quantity":50,"price":65},{"label":"100 unidades","quantity":100,"price":95}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'docinhos-tradicionais' categoria,'Paçoca' nome,'docinhos-tradicionais-pacoca' slug,'Docinho tradicional. Pacote com 50 unidades por R$ 65,00 ou 100 unidades por R$ 95,00.' descricao,65.00 preco,5 ordem,FALSE unitario,CAST('{"groups":[{"key":"sabor","label":"Sabor","options":[{"label":"Paçoca","value":"Paçoca"}]}],"packages":[{"label":"50 unidades","quantity":50,"price":65},{"label":"100 unidades","quantity":100,"price":95}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'docinhos-gourmet' categoria,'Ferrero Rocher' nome,'docinhos-gourmet-ferrero-rocher' slug,'Docinho gourmet. Pacote com 50 unidades por R$ 85,00 ou 100 unidades por R$ 120,00.' descricao,85.00 preco,6 ordem,FALSE unitario,CAST('{"groups":[{"key":"sabor","label":"Sabor","options":[{"label":"Ferrero Rocher","value":"Ferrero Rocher"}]}],"packages":[{"label":"50 unidades","quantity":50,"price":85},{"label":"100 unidades","quantity":100,"price":120}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'docinhos-gourmet' categoria,'Ninho com Nutella' nome,'docinhos-gourmet-ninho-com-nutella' slug,'Docinho gourmet. Pacote com 50 unidades por R$ 85,00 ou 100 unidades por R$ 120,00.' descricao,85.00 preco,7 ordem,FALSE unitario,CAST('{"groups":[{"key":"sabor","label":"Sabor","options":[{"label":"Ninho com Nutella","value":"Ninho com Nutella"}]}],"packages":[{"label":"50 unidades","quantity":50,"price":85},{"label":"100 unidades","quantity":100,"price":120}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'docinhos-gourmet' categoria,'Nozes' nome,'docinhos-gourmet-nozes' slug,'Docinho gourmet. Pacote com 50 unidades por R$ 85,00 ou 100 unidades por R$ 120,00.' descricao,85.00 preco,8 ordem,FALSE unitario,CAST('{"groups":[{"key":"sabor","label":"Sabor","options":[{"label":"Nozes","value":"Nozes"}]}],"packages":[{"label":"50 unidades","quantity":50,"price":85},{"label":"100 unidades","quantity":100,"price":120}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'trufas' categoria,'Trufa Tradicional — Maracujá' nome,'trufa-tradicional-maracuja' slug,'Trufa tradicional. R$ 6,00 cada.' descricao,6.00 preco,9 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Maracujá","value":"Maracujá"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'trufas' categoria,'Trufa Tradicional — Prestígio' nome,'trufa-tradicional-prestigio' slug,'Trufa tradicional. R$ 6,00 cada.' descricao,6.00 preco,10 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Prestígio","value":"Prestígio"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'trufas' categoria,'Trufa Tradicional — Brigadeiro' nome,'trufa-tradicional-brigadeiro' slug,'Trufa tradicional. R$ 6,00 cada.' descricao,6.00 preco,11 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Brigadeiro","value":"Brigadeiro"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'trufas' categoria,'Trufa Tradicional — Ninho' nome,'trufa-tradicional-ninho' slug,'Trufa tradicional. R$ 6,00 cada.' descricao,6.00 preco,12 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Ninho","value":"Ninho"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'trufas' categoria,'Trufa Tradicional — Limão' nome,'trufa-tradicional-limao' slug,'Trufa tradicional. R$ 6,00 cada.' descricao,6.00 preco,13 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Limão","value":"Limão"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'trufas' categoria,'Trufa Tradicional — Paçoca' nome,'trufa-tradicional-pacoca' slug,'Trufa tradicional. R$ 6,00 cada.' descricao,6.00 preco,14 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Paçoca","value":"Paçoca"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'trufas' categoria,'Trufa Gourmet — Cereja' nome,'trufa-gourmet-cereja' slug,'Trufa gourmet. R$ 7,50 cada.' descricao,7.50 preco,15 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Cereja","value":"Cereja"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'trufas' categoria,'Trufa Gourmet — Ninho com Nutella' nome,'trufa-gourmet-ninho-com-nutella' slug,'Trufa gourmet. R$ 7,50 cada.' descricao,7.50 preco,16 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Ninho com Nutella","value":"Ninho com Nutella"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'trufas' categoria,'Trufa Gourmet — Ferrero Rocher' nome,'trufa-gourmet-ferrero-rocher' slug,'Trufa gourmet. R$ 7,50 cada.' descricao,7.50 preco,17 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Ferrero Rocher","value":"Ferrero Rocher"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'trufas' categoria,'Trufa Gourmet — Crocante Ovomaltine' nome,'trufa-gourmet-crocante-ovomaltine' slug,'Trufa gourmet. R$ 7,50 cada.' descricao,7.50 preco,18 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Crocante Ovomaltine","value":"Crocante Ovomaltine"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'trufas' categoria,'Trufa Gourmet — Kit Kat' nome,'trufa-gourmet-kit-kat' slug,'Trufa gourmet. R$ 7,50 cada.' descricao,7.50 preco,19 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Kit Kat","value":"Kit Kat"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'trufas' categoria,'Trufa Gourmet — Trufa branca' nome,'trufa-gourmet-trufa-branca' slug,'Trufa gourmet. R$ 7,50 cada.' descricao,7.50 preco,20 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Trufa branca","value":"Trufa branca"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'trufas' categoria,'Trufa Gourmet — Morango com geleia' nome,'trufa-gourmet-morango-com-geleia' slug,'Trufa gourmet. R$ 7,50 cada.' descricao,7.50 preco,21 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Morango com geleia","value":"Morango com geleia"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'trufas' categoria,'Trufa Gourmet — Ninho com geleia de morango' nome,'trufa-gourmet-ninho-com-geleia-de-morango' slug,'Trufa gourmet. R$ 7,50 cada.' descricao,7.50 preco,22 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Ninho com geleia de morango","value":"Ninho com geleia de morango"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'trufas' categoria,'Trufa Gourmet — Sonho de Valsa' nome,'trufa-gourmet-sonho-de-valsa' slug,'Trufa gourmet. R$ 7,50 cada.' descricao,7.50 preco,23 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Sonho de Valsa","value":"Sonho de Valsa"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'trufas' categoria,'Trufa Gourmet — Chocolate amargo' nome,'trufa-gourmet-chocolate-amargo' slug,'Trufa gourmet. R$ 7,50 cada.' descricao,7.50 preco,24 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Chocolate amargo","value":"Chocolate amargo"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'pao-de-mel' categoria,'Pão de Mel — Doce de leite' nome,'pao-de-mel-doce-de-leite' slug,'Pão de mel: R$ 8,00 cada ou R$ 7,50 cada acima de 12 unidades.' descricao,8.00 preco,25 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Doce de leite","value":"Doce de leite"}]}]}' AS JSON) opcoes,7.50 preco_promocional,13 quantidade_minima_promocional
 UNION ALL
 SELECT 'pao-de-mel' categoria,'Pão de Mel — Brigadeiro' nome,'pao-de-mel-brigadeiro' slug,'Pão de mel: R$ 8,00 cada ou R$ 7,50 cada acima de 12 unidades.' descricao,8.00 preco,26 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Brigadeiro","value":"Brigadeiro"}]}]}' AS JSON) opcoes,7.50 preco_promocional,13 quantidade_minima_promocional
 UNION ALL
 SELECT 'pao-de-mel' categoria,'Pão de Mel — Prestígio' nome,'pao-de-mel-prestigio' slug,'Pão de mel: R$ 8,00 cada ou R$ 7,50 cada acima de 12 unidades.' descricao,8.00 preco,27 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Prestígio","value":"Prestígio"}]}]}' AS JSON) opcoes,7.50 preco_promocional,13 quantidade_minima_promocional
 UNION ALL
 SELECT 'copo-da-felicidade' categoria,'Copo da Felicidade — Uva' nome,'copo-felicidade-uva' slug,'Copo da felicidade de 300 ml. R$ 18,00.' descricao,18.00 preco,28 ordem,TRUE unitario,NULL opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'copo-da-felicidade' categoria,'Copo da Felicidade — Geleia de morango' nome,'copo-felicidade-geleia-de-morango' slug,'Copo da felicidade de 300 ml. R$ 18,00.' descricao,18.00 preco,29 ordem,TRUE unitario,NULL opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'copo-da-felicidade' categoria,'Copo da Felicidade — Geleia de maracujá' nome,'copo-felicidade-geleia-de-maracuja' slug,'Copo da felicidade de 300 ml. R$ 18,00.' descricao,18.00 preco,30 ordem,TRUE unitario,NULL opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'brownies' categoria,'Brownie Recheado — Prestígio' nome,'brownie-recheado-prestigio' slug,'Brownie recheado. R$ 12,00 cada.' descricao,12.00 preco,31 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Prestígio","value":"Prestígio"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'brownies' categoria,'Brownie Recheado — Ninho com Nutella' nome,'brownie-recheado-ninho-com-nutella' slug,'Brownie recheado. R$ 12,00 cada.' descricao,12.00 preco,32 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Ninho com Nutella","value":"Ninho com Nutella"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'brownies' categoria,'Brownie Recheado — Ninho com geleia de morango' nome,'brownie-recheado-ninho-com-geleia-de-morango' slug,'Brownie recheado. R$ 12,00 cada.' descricao,12.00 preco,33 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Ninho com geleia de morango","value":"Ninho com geleia de morango"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'brownies' categoria,'Brownie Recheado — Ninho com geleia de maracujá' nome,'brownie-recheado-ninho-com-geleia-de-maracuja' slug,'Brownie recheado. R$ 12,00 cada.' descricao,12.00 preco,34 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Ninho com geleia de maracujá","value":"Ninho com geleia de maracujá"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'brownies' categoria,'Brownie Recheado — Nozes' nome,'brownie-recheado-nozes' slug,'Brownie recheado. R$ 12,00 cada.' descricao,12.00 preco,35 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Nozes","value":"Nozes"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'brownies' categoria,'Brownie Recheado — Brigadeiro' nome,'brownie-recheado-brigadeiro' slug,'Brownie recheado. R$ 12,00 cada.' descricao,12.00 preco,36 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Brigadeiro","value":"Brigadeiro"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
 UNION ALL
 SELECT 'brownies' categoria,'Brownie Recheado — Ninho' nome,'brownie-recheado-ninho' slug,'Brownie recheado. R$ 12,00 cada.' descricao,12.00 preco,37 ordem,TRUE unitario,CAST('{"groups":[{"key":"recheio","label":"Recheio","options":[{"label":"Ninho","value":"Ninho"}]}]}' AS JSON) opcoes,NULL preco_promocional,NULL quantidade_minima_promocional
) v
JOIN categorias c ON c.slug=v.categoria
ON DUPLICATE KEY UPDATE
 categoria_id=VALUES(categoria_id),nome=VALUES(nome),descricao=VALUES(descricao),preco=VALUES(preco),
 disponivel=TRUE,ordem=VALUES(ordem),unitario=VALUES(unitario),opcoes=VALUES(opcoes),
 preco_promocional=VALUES(preco_promocional),quantidade_minima_promocional=VALUES(quantidade_minima_promocional);

COMMIT;

SELECT c.nome categoria,COUNT(p.id) produtos_ativos
FROM categorias c LEFT JOIN produtos p ON p.categoria_id=c.id AND p.disponivel=TRUE
WHERE c.ativa=TRUE GROUP BY c.id,c.nome ORDER BY c.ordem;
