# Performance em instância Node.js de 256 MB

## Aplicado nesta branch

- Pool mysql2 limitado a 3 conexões por padrão (configurável até 4 por `DB_POOL_LIMIT`), com até 2 conexões ociosas, timeout de conexão de 8 s e fila limitada a 20.
- Buffer do body-parser reutilizado para HMAC dos webhooks, sem cópia adicional em cada request. O limite de payload existente foi preservado.
- Log de duração restrito a requests acima de 500 ms ou respostas 5xx.
- WebSocket limpa heartbeat, listeners de upgrade e listeners por cliente no encerramento do servidor.
- Notificações de novo pedido processadas fora do request (já disparadas com `void`), com concorrência máxima 2, fila de até 20 e histórico de deduplicação limitado. Chamadas externas mantêm timeout de 10 s.
- Endpoint administrativo de pedidos com paginação por `limit`/ `offset`; a interface carrega 50 por página, coalesce refreshes durante requests em voo e faz atualização otimista com rollback.
- Helper local de Web Vitals/latência de API disponível em `window.ArrudaPerformanceMetrics.getSnapshot()`; não envia métricas nem dados do cliente.
- Cardápio já usa imagens lazy fora da primeira dobra; conta do cliente já usa Promise.all e deduplicação de GET. Esses fluxos foram mantidos.

## Deliberadamente não aplicado

- Compressão Node: o proxy Hostless/CDN pode comprimir; ativar também no Express poderia duplicar trabalho e elevar CPU/RAM. Configure no proxy/CDN após verificar o cabeçalho Content-Encoding.
- AVIF/WebP automático: não há pipeline de imagens nem biblioteca leve instalada; conversão no runtime consumiria memória. O upload já aceita WebP. Converter imagens existentes offline e publicar arquivos separados.
- Fontes auto-hospedadas: requer obter/validar os arquivos e licenças dos pesos atuais; evitar baixar/substituir fontes sem assets licenciados.
- Virtualização: não há evidência de listas de milhares de registros no fluxo público; paginação reduz a carga do painel administrativo.
- Mais alterações em N+1: consultas de pedidos já agregam itens em subconsulta e não foi encontrada uma repetição por linha no fluxo de checkout. A precificação administrativa tem cálculos dependentes por componente; reescrevê-los sem schema/plano de execução poderia mudar resultados.
- Remoção de dependências: não removi pacotes sem prova de uso zero; a alteração do lockfile sem auditoria de todos os módulos seria arriscada.
- Compressão de terceiros e scripts de analytics: não foram adicionados. Scripts externos do painel administrativo exigem verificar dependências globais antes de atrasá-los.

## SQL manual

O arquivo `sql/performance-indexes.sql` contém índices candidatos. Não execute em produção sem comparar com `SHOW INDEX` e `EXPLAIN`; não há migrations nem DDL automático.

## QA manual recomendado

1. Rodar `npm run check` e `npm test` em ambiente local/CI.
2. Conferir checkout Pix: QR/copia-e-cola, animação de confirmação, etapas Pagamento pendente -> Pagamento confirmado, redirect e modal em 320 px, 390 px, tablet e desktop.
3. Conferir `Cache-Control: no-store` nas rotas de pedido, histórico, acompanhamento e checkout.
4. Conferir painel admin: busca, paginação, atualização otimista, rollback com API offline e eventos WebSocket.
5. Simular Slow 3G e Fast/Slow 4G; verificar imagens lazy, TTFB, LCP, CLS e latência API via `window.ArrudaPerformanceMetrics.getSnapshot()`.
6. Monitorar RSS e conexões TiDB antes/depois; ajustar `DB_POOL_LIMIT` entre 2 e 4 conforme a carga observada.
