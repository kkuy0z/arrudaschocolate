USE arrudas_chocolates;
ALTER TABLE produtos ADD COLUMN aceita_encomenda BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE produtos ADD COLUMN custo_producao DECIMAL(12,4) NOT NULL DEFAULT 0;
ALTER TABLE produtos ADD COLUMN preco_sugerido DECIMAL(12,2) NULL;
