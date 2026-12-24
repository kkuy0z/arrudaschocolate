USE arrudas_chocolates;

-- Pix passa a usar chave CNPJ Nubank PJ com confirmação manual.
UPDATE payment_methods
SET name='Pix Nubank PJ', payment_type='ONLINE', provider='manual', active=1
WHERE id=(SELECT id FROM (SELECT MIN(id) AS id FROM payment_methods WHERE category='pix') AS pix_method);

-- Desativa possíveis registros Pix antigos duplicados e o cartão online Mercado Pago.
UPDATE payment_methods
SET active=0
WHERE category='pix' AND name<>'Pix Nubank PJ';

UPDATE payment_methods
SET active=0
WHERE category='credit' AND provider='mercadopago';
