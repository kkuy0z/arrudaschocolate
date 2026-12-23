-- Estrutura correta do catálogo: cada doce aparece em seu próprio card.
-- Sabores do mesmo doce são opções no mesmo produto. Produtos sem preço confirmado
-- ficam visíveis como "Preço a confirmar" e não podem ser adicionados ao carrinho.
USE arrudas_chocolates;
START TRANSACTION;

UPDATE categorias SET ativa=FALSE
WHERE slug NOT IN ('docinhos-tradicionais','docinhos-gourmet','surpresa-de-uva','mini-delicias','brownies');

INSERT INTO categorias (nome,slug,descricao,ativa,ordem) VALUES
('Docinhos Tradicionais','docinhos-tradicionais','Docinhos tradicionais com escolha de sabor.',TRUE,1),
('Docinhos Gourmet','docinhos-gourmet','Docinhos gourmet com escolha de sabor.',TRUE,2),
('Surpresa de Uva','surpresa-de-uva','Surpresa de uva com escolha de cobertura.',TRUE,3),
('Mini Delícias','mini-delicias','Mini doces e itens individuais.',TRUE,4),
('Brownies','brownies','Brownies tradicionais e minis.',TRUE,5)
ON DUPLICATE KEY UPDATE nome=VALUES(nome),descricao=VALUES(descricao),ativa=TRUE,ordem=VALUES(ordem);

UPDATE produtos SET disponivel=FALSE;

-- Três cards com sabores selecionáveis.
UPDATE produtos SET
 categoria_id=(SELECT id FROM categorias WHERE slug='docinhos-tradicionais' LIMIT 1),
 nome='Docinhos Tradicionais',
 descricao='Escolha o sabor: brigadeiro, beijinho, bicho de pé, caramelo, chocolate branco ou paçoca.',
 disponivel=TRUE, ordem=1,
 opcoes=JSON_OBJECT('groups',JSON_ARRAY(JSON_OBJECT('key','sabor','label','Sabor','options',JSON_ARRAY(
 JSON_OBJECT('label','Brigadeiro','value','Brigadeiro'),
 JSON_OBJECT('label','Beijinho','value','Beijinho'),
 JSON_OBJECT('label','Bicho de pé','value','Bicho de pé'),
 JSON_OBJECT('label','Caramelo','value','Caramelo'),
 JSON_OBJECT('label','Chocolate branco','value','Chocolate branco'),
 JSON_OBJECT('label','Paçoca','value','Paçoca')
 ))))
WHERE slug='docinhos-tradicionais-docinhos-tradicionais';

UPDATE produtos SET
 categoria_id=(SELECT id FROM categorias WHERE slug='docinhos-gourmet' LIMIT 1),
 nome='Docinhos Gourmet',
 descricao='Escolha o sabor: caramelo salgado, churros, Raffaello, Ovomaltine ou Oreo.',
 disponivel=TRUE, ordem=2,
 opcoes=JSON_OBJECT('groups',JSON_ARRAY(JSON_OBJECT('key','sabor','label','Sabor','options',JSON_ARRAY(
 JSON_OBJECT('label','Caramelo salgado','value','Caramelo salgado'),
 JSON_OBJECT('label','Churros','value','Churros'),
 JSON_OBJECT('label','Raffaello','value','Raffaello'),
 JSON_OBJECT('label','Ovomaltine','value','Ovomaltine'),
 JSON_OBJECT('label','Oreo','value','Oreo')
 ))))
WHERE slug='docinhos-gourmet-docinhos-gourmet';

UPDATE produtos SET
 categoria_id=(SELECT id FROM categorias WHERE slug='surpresa-de-uva' LIMIT 1),
 nome='Surpresa de Uva',
 descricao='Escolha a versão: Ninho, coco, chocolate branco ou beijinho.',
 disponivel=TRUE, ordem=3,
 opcoes=JSON_OBJECT('groups',JSON_ARRAY(JSON_OBJECT('key','sabor','label','Cobertura','options',JSON_ARRAY(
 JSON_OBJECT('label','Ninho','value','Ninho'),
 JSON_OBJECT('label','Coco','value','Coco'),
 JSON_OBJECT('label','Chocolate branco','value','Chocolate branco'),
 JSON_OBJECT('label','Beijinho','value','Beijinho')
 ))))
WHERE slug='surpresa-de-uva-surpresa-de-uva';

-- Brownie tradicional e mini brownie em cards distintos.
UPDATE produtos SET
 categoria_id=(SELECT id FROM categorias WHERE slug='brownies' LIMIT 1),
 nome='Brownie Tradicional', descricao='Brownie tradicional.', preco=12.00,
 disponivel=TRUE, ordem=1, opcoes=NULL
WHERE slug='brownies-brownie-tradicional';

INSERT INTO produtos
(categoria_id,nome,slug,descricao,preco,disponivel,destaque,ordem,unitario,aceita_encomenda,opcoes,preco_promocional,quantidade_minima_promocional)
VALUES
((SELECT id FROM categorias WHERE slug='mini-delicias' LIMIT 1),'Mini brownie','mini-delicias-mini-brownie','Mini brownie.',0,TRUE,FALSE,2,FALSE,FALSE,NULL,NULL,NULL),
((SELECT id FROM categorias WHERE slug='mini-delicias' LIMIT 1),'Mini tortinha','mini-delicias-mini-tortinha','Mini tortinha.',0,TRUE,FALSE,2,FALSE,FALSE,NULL,NULL,NULL),
((SELECT id FROM categorias WHERE slug='mini-delicias' LIMIT 1),'Mini banoffee','mini-delicias-mini-banoffee','Mini banoffee.',0,TRUE,FALSE,3,FALSE,FALSE,NULL,NULL,NULL),
((SELECT id FROM categorias WHERE slug='mini-delicias' LIMIT 1),'Pirulitos de chocolate','mini-delicias-pirulitos-chocolate','Escolha entre chocolate ao leite e chocolate branco.',0,TRUE,FALSE,4,FALSE,FALSE,JSON_OBJECT('groups',JSON_ARRAY(JSON_OBJECT('key','chocolate','label','Tipo de chocolate','options',JSON_ARRAY(JSON_OBJECT('label','Ao leite','value','Ao leite'),JSON_OBJECT('label','Branco','value','Branco'))))),NULL,NULL),
((SELECT id FROM categorias WHERE slug='mini-delicias' LIMIT 1),'Mini trufa','mini-delicias-mini-trufa','Mini trufa. Pacotes: 12 unidades por R$ 70,00 ou 50 unidades por R$ 250,00.',70.00,TRUE,FALSE,5,FALSE,FALSE,JSON_OBJECT('packages',JSON_ARRAY(JSON_OBJECT('label','12 unidades','quantity',12,'price',70),JSON_OBJECT('label','50 unidades','quantity',50,'price',250))),NULL,NULL),
((SELECT id FROM categorias WHERE slug='mini-delicias' LIMIT 1),'Mini cone','mini-delicias-mini-cone','Mini cone. Pacotes: 12 unidades por R$ 70,00 ou 50 unidades por R$ 250,00.',70.00,TRUE,FALSE,6,FALSE,FALSE,JSON_OBJECT('packages',JSON_ARRAY(JSON_OBJECT('label','12 unidades','quantity',12,'price',70),JSON_OBJECT('label','50 unidades','quantity',50,'price',250))),NULL,NULL),
((SELECT id FROM categorias WHERE slug='mini-delicias' LIMIT 1),'Mini pão de mel','mini-delicias-mini-pao-de-mel','Mini pão de mel. Pacotes: 12 unidades por R$ 70,00 ou 50 unidades por R$ 250,00.',70.00,TRUE,FALSE,7,FALSE,FALSE,JSON_OBJECT('packages',JSON_ARRAY(JSON_OBJECT('label','12 unidades','quantity',12,'price',70),JSON_OBJECT('label','50 unidades','quantity',50,'price',250))),NULL,NULL),
((SELECT id FROM categorias WHERE slug='mini-delicias' LIMIT 1),'Brigadeiro recheado (cento)','mini-delicias-brigadeiro-recheado-cento','Cento de brigadeiros recheados.',0,TRUE,FALSE,8,FALSE,FALSE,NULL,NULL,NULL)
ON DUPLICATE KEY UPDATE
 categoria_id=VALUES(categoria_id),nome=VALUES(nome),descricao=VALUES(descricao),
 disponivel=TRUE,ordem=VALUES(ordem),opcoes=VALUES(opcoes);

COMMIT;

SELECT c.nome AS categoria,p.nome AS produto,p.preco,p.opcoes
FROM categorias c JOIN produtos p ON p.categoria_id=c.id
WHERE c.ativa=TRUE AND p.disponivel=TRUE
ORDER BY c.ordem,p.ordem,p.nome;
