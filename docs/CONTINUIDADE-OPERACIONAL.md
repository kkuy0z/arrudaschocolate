# Continuidade operacional — Arruda's Chocolates

## Objetivo e limites

Este procedimento cobre indisponibilidade do TiDB Cloud, falha de conexão da aplicação Hostless e recuperação de dados. Não execute DDL, migrations ou restauração diretamente no banco de produção durante uma indisponibilidade sem avaliar o último backup e o impacto nos pedidos.

## Sinais de indisponibilidade

- O endpoint `/health` ou `/api/health` retorna HTTP 503: a aplicação não conseguiu executar `SELECT 1` no banco.
- O painel não carrega dados ou apresenta erros 5xx: registre horário UTC, rota e identificador da requisição, sem copiar tokens, cookies ou dados pessoais.
- Um erro isolado do navegador não confirma falha do banco. Compare com o endpoint de saúde e os logs do serviço Hostless.

## Resposta inicial

1. Verifique o status do serviço Hostless e os logs do processo Node.js.
2. Verifique o status, limites de conexão, armazenamento e eventos do TiDB Cloud.
3. Não reinicie repetidamente a aplicação; isso pode ampliar a indisponibilidade.
4. Não repita manualmente uma operação financeira cuja resposta tenha sido perdida. Consulte o pedido e a tentativa de pagamento antes de qualquer nova ação.
5. Preserve o estado dos pedidos e das tentativas Pix. Nunca marque um pedido como pago apenas porque o cliente enviou um comprovante ou porque uma chamada expirou.

## Backup

- Configure backups automáticos e retenção no próprio TiDB Cloud, conforme o plano e a janela de recuperação contratados.
- Defina responsáveis, frequência e retenção por escrito. Para uma operação pequena, estabeleça pelo menos um ponto de recuperação diário e avalie RPO/RTO com base no volume de pedidos.
- Restrinja o acesso aos backups. Eles contêm dados pessoais e financeiros.
- Não armazene dumps em repositórios Git, no diretório público do site ou em logs.
- Se houver exportação manual, use ferramenta compatível com MySQL/TiDB, conexão TLS e credenciais temporárias guardadas fora do código. Armazene o arquivo em local privado e criptografado.
- Registre data UTC, origem, escopo, tamanho e resultado da verificação de integridade. Um arquivo criado não é um backup validado.

## Teste de restauração

1. Restaure o backup em uma instância separada, nunca sobre a produção.
2. Verifique contagens e integridade referencial de pedidos, itens, pagamentos, tentativas Pix, administradores, lotes e movimentações.
3. Confirme que os campos `confirmed_by`, `confirmed_at`, `confirmed_amount` e `payment_recorded_at` foram preservados.
4. Confirme que os saldos de lotes correspondem ao histórico de movimentações.
5. Execute testes de leitura e fluxos operacionais em ambiente isolado. Não dispare e-mails, notificações ou confirmações financeiras reais.
6. Registre duração e problemas encontrados; só então considere o backup recuperável.

## Retorno à operação

1. Confirme que o TiDB está saudável e que a aplicação Hostless conecta com sucesso.
2. Faça uma verificação de leitura do catálogo, pedidos, tentativas Pix e lotes.
3. Compare pedidos criados durante a janela de falha com os registros existentes e procure duplicidades antes de reprocessar qualquer evento.
4. Retome a operação gradualmente e monitore erros 5xx, latência e conexões.
5. Mantenha a confirmação manual de Pix: somente a conferência administrativa no extrato Nubank PJ pode concluir o pagamento.
6. Registre incidente, duração, pedidos afetados e ações tomadas.

## Limitações e responsabilidades

A aplicação não cria backups do TiDB e não restaura o banco automaticamente. A política de backup, retenção, acesso e recuperação precisa ser configurada e testada no TiDB Cloud pelo responsável da conta. Não há failover automático nem banco secundário provisionado por este procedimento.

## Checklist de simulação

- [ ] Backup automático habilitado e retenção documentada.
- [ ] Acesso ao backup restrito e credenciais protegidas.
- [ ] Restauração de teste concluída em instância separada.
- [ ] Pedidos, pagamentos, tentativas Pix e lotes conferidos.
- [ ] Responsáveis e contatos de Hostless/TiDB registrados.
- [ ] RPO e RTO definidos e aprovados.
