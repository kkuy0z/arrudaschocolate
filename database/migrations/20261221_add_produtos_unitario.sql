-- Permite identificar produtos vendidos individualmente.
ALTER TABLE produtos
  ADD COLUMN unitario BOOLEAN NOT NULL DEFAULT FALSE;
