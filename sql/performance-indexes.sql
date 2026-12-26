-- Arruda's Chocolates — índices candidatos para TiDB.
-- EXECUÇÃO MANUAL: não é importado pelo Node e não roda em runtime.
-- Antes de executar, confira SHOW INDEX FROM <tabela> e EXPLAIN dos SELECTs.
-- Não crie um índice se já existir outro com o mesmo prefixo de colunas.

-- Histórico de pedidos do cliente: WHERE cliente_id + origem, ORDER BY criado_em.
CREATE INDEX idx_pedidos_cliente_origem_criado
  ON pedidos (cliente_id, origem, criado_em);

-- Listagem de ocorrências de entrega.
CREATE INDEX idx_pedidos_delivery_issue_opened
  ON pedidos (delivery_status, delivery_issue_opened_at);

-- Associação de tentativas Pix com pedido/cliente e busca da última tentativa.
CREATE INDEX idx_pix_attempts_pedido_cliente_id
  ON storefront_payment_attempts (pedido_id, cliente_id, id);

-- Agregação de itens por pedido (JSON_ARRAYAGG).
CREATE INDEX idx_pedido_itens_pedido
  ON pedido_itens (pedido_id);

-- Autenticação e revogação de sessão de cliente via jti.
CREATE INDEX idx_customer_sessions_jti_cliente
  ON storefront_customer_sessions (jti, cliente_id, revoked_at, expires_at);

-- Após cada índice, valide o plano com EXPLAIN no endpoint correspondente.
