USE arrudas_chocolates;

-- LEGACY MIGRATION DEPRECATED.
-- The checkout now accepts online payments exclusively through Mercado Pago.
-- Keep this compatibility file safe if a deployment script still references it.
UPDATE payment_methods
SET name='Pix Online',payment_type='ONLINE',provider='mercadopago',active=1,max_installments=1
WHERE name='Pix Nubank PJ' AND category='pix'
  AND NOT EXISTS(SELECT 1 FROM (SELECT id FROM payment_methods WHERE name='Pix Online') AS existing_pix);

UPDATE payment_methods SET active=0 WHERE category='pix' AND name<>'Pix Online';
UPDATE payment_methods SET active=0 WHERE payment_type='OFFLINE' OR provider='manual' OR category='cash';
