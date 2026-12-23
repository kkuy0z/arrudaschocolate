-- Imagens em alta resolução para os 19 produtos-base da Arruda's Chocolates.
-- Fontes: fotografias do Pexels, disponíveis sob a Pexels License.
-- Esta migração altera somente a coluna imagem dos produtos do catálogo novo.
USE arrudas_chocolates;

UPDATE produtos
SET imagem = CASE slug
  WHEN 'docinhos-tradicionais-docinhos-tradicionais' THEN 'https://images.pexels.com/photos/37181422/pexels-photo-37181422.jpeg?cs=srgb&dl=pexels-jonathanborba-37181422.jpg&fm=jpg'
  WHEN 'docinhos-gourmet-docinhos-gourmet' THEN 'https://images.pexels.com/photos/17836527/pexels-photo-17836527.jpeg?cs=srgb&dl=pexels-ali-dashti-506667798-17836527.jpg&fm=jpg'
  WHEN 'surpresa-de-uva-surpresa-de-uva' THEN 'https://images.pexels.com/photos/28642948/pexels-photo-28642948.jpeg?cs=srgb&dl=pexels-guvo59-28642948.jpg&fm=jpg'
  WHEN 'mini-delicias-mini-delicias' THEN 'https://images.pexels.com/photos/4823096/pexels-photo-4823096.jpeg?cs=srgb&dl=pexels-henrybcreative-4823096.jpg&fm=jpg'
  WHEN 'pao-de-mel-pao-de-mel' THEN 'https://images.pexels.com/photos/20105546/pexels-photo-20105546.jpeg?cs=srgb&dl=pexels-eduardo-krajan-424982200-20105546.jpg&fm=jpg'
  WHEN 'trufas-trufa-tradicional' THEN 'https://images.pexels.com/photos/9285191/pexels-photo-9285191.jpeg?cs=srgb&dl=pexels-palomaclaricefotografia-9285191.jpg&fm=jpg'
  WHEN 'trufas-trufa-gourmet' THEN 'https://images.pexels.com/photos/17836527/pexels-photo-17836527.jpeg?cs=srgb&dl=pexels-ali-dashti-506667798-17836527.jpg&fm=jpg'
  WHEN 'trufas-trufa-nutella-pura' THEN 'https://images.pexels.com/photos/4823096/pexels-photo-4823096.jpeg?cs=srgb&dl=pexels-henrybcreative-4823096.jpg&fm=jpg'
  WHEN 'cones-cone-tradicional' THEN 'https://images.pexels.com/photos/34964931/pexels-photo-34964931.jpeg?cs=srgb&dl=pexels-kunal-lakhotia-781256899-34964931.jpg&fm=jpg'
  WHEN 'cones-cone-gourmet' THEN 'https://images.pexels.com/photos/24963005/pexels-photo-24963005.jpeg?cs=srgb&dl=pexels-nandamends-24963005.jpg&fm=jpg'
  WHEN 'cones-cone-nutella-pura' THEN 'https://images.pexels.com/photos/34964931/pexels-photo-34964931.jpeg?cs=srgb&dl=pexels-kunal-lakhotia-781256899-34964931.jpg&fm=jpg'
  WHEN 'copo-da-felicidade-copo-da-felicidade-300ml' THEN 'https://images.pexels.com/photos/30822780/pexels-photo-30822780.jpeg?cs=srgb&dl=pexels-esra-afsar-123882149-30822780.jpg&fm=jpg'
  WHEN 'bombas-bomba-de-morango-com-ninho' THEN 'https://images.pexels.com/photos/36845222/pexels-photo-36845222.jpeg?cs=srgb&dl=pexels-nadin-sh-78971847-36845222.jpg&fm=jpg'
  WHEN 'bombas-bomba-de-uva-com-ninho' THEN 'https://images.pexels.com/photos/14805315/pexels-photo-14805315.jpeg?cs=srgb&dl=pexels-caio-mantovani-97605853-14805315.jpg&fm=jpg'
  WHEN 'bombas-coxinha-de-morango-com-brigadeiro' THEN 'https://images.pexels.com/photos/13918181/pexels-photo-13918181.jpeg?cs=srgb&dl=pexels-raffaele-giordano-137431371-13918181.jpg&fm=jpg'
  WHEN 'espetos-espeto-de-morango-com-ninho' THEN 'https://images.pexels.com/photos/19863275/pexels-photo-19863275.jpeg?cs=srgb&dl=pexels-jonathanborba-19863275.jpg&fm=jpg'
  WHEN 'espetos-espeto-de-uva-com-ninho' THEN 'https://images.pexels.com/photos/28642948/pexels-photo-28642948.jpeg?cs=srgb&dl=pexels-guvo59-28642948.jpg&fm=jpg'
  WHEN 'brownies-brownie-tradicional' THEN 'https://images.pexels.com/photos/36500581/pexels-photo-36500581.jpeg?cs=srgb&dl=pexels-fernando-capetillo-94107723-36500581.jpg&fm=jpg'
  WHEN 'brownies-brownie-recheado' THEN 'https://images.pexels.com/photos/6441836/pexels-photo-6441836.jpeg?cs=srgb&dl=pexels-peg1997-6441836.jpg&fm=jpg'
  ELSE imagem
END
WHERE slug IN (
  'docinhos-tradicionais-docinhos-tradicionais',
  'docinhos-gourmet-docinhos-gourmet',
  'surpresa-de-uva-surpresa-de-uva',
  'mini-delicias-mini-delicias',
  'pao-de-mel-pao-de-mel',
  'trufas-trufa-tradicional',
  'trufas-trufa-gourmet',
  'trufas-trufa-nutella-pura',
  'cones-cone-tradicional',
  'cones-cone-gourmet',
  'cones-cone-nutella-pura',
  'copo-da-felicidade-copo-da-felicidade-300ml',
  'bombas-bomba-de-morango-com-ninho',
  'bombas-bomba-de-uva-com-ninho',
  'bombas-coxinha-de-morango-com-brigadeiro',
  'espetos-espeto-de-morango-com-ninho',
  'espetos-espeto-de-uva-com-ninho',
  'brownies-brownie-tradicional',
  'brownies-brownie-recheado'
);

-- Conferência: deve retornar 19 produtos com imagem preenchida.
SELECT COUNT(*) AS produtos_com_imagem
FROM produtos
WHERE disponivel = TRUE
  AND slug IN (
    'docinhos-tradicionais-docinhos-tradicionais',
    'docinhos-gourmet-docinhos-gourmet',
    'surpresa-de-uva-surpresa-de-uva',
    'mini-delicias-mini-delicias',
    'pao-de-mel-pao-de-mel',
    'trufas-trufa-tradicional',
    'trufas-trufa-gourmet',
    'trufas-trufa-nutella-pura',
    'cones-cone-tradicional',
    'cones-cone-gourmet',
    'cones-cone-nutella-pura',
    'copo-da-felicidade-copo-da-felicidade-300ml',
    'bombas-bomba-de-morango-com-ninho',
    'bombas-bomba-de-uva-com-ninho',
    'bombas-coxinha-de-morango-com-brigadeiro',
    'espetos-espeto-de-morango-com-ninho',
    'espetos-espeto-de-uva-com-ninho',
    'brownies-brownie-tradicional',
    'brownies-brownie-recheado'
  )
  AND imagem IS NOT NULL AND imagem <> '';
