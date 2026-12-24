USE arrudas_chocolates;

-- Reaproveita o registro legado se o novo ainda não existir (idempotente).
UPDATE payment_methods
SET name='Pix Nubank PJ'
WHERE category='pix' AND name='Pix Online'
  AND NOT EXISTS (
    SELECT 1 FROM (SELECT id FROM payment_methods WHERE name='Pix Nubank PJ') AS existing_pix
  );

-- Apenas Pix Nubank PJ fica ativo; cartões online Mercado Pago ficam desativados.
UPDATE payment_methods
SET payment_type='ONLINE', provider='manual', active=0
WHERE category='pix';

UPDATE payment_methods
SET payment_type='ONLINE', provider='manual', active=1
WHERE name='Pix Nubank PJ' AND category='pix';

UPDATE payment_methods
SET active=0
WHERE category='credit' AND provider='mercadopago';
