-- Arruda's Chocolates — permite cancelamento pelo cliente no status operacional.
-- EXECUÇÃO MANUAL NO TiDB. O backend não executa esta migration.
-- Preserva os valores existentes, a nulabilidade e não altera pedidos ou pagamentos.
ALTER TABLE pedidos
  MODIFY COLUMN fulfillment_status
    ENUM('em_preparo','pronto','saiu_para_entrega','entregue','cancelado')
    NULL DEFAULT NULL;
