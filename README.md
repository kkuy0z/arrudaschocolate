# Arruda's Chocolates

Aplicação web responsiva, API Node.js/Express e painel administrativo da Arruda's Chocolates.

## Arquitetura

- **Backend:** Node.js + Express.
- **Banco:** TiDB Cloud (MySQL compatível).
- **Frontend:** HTML, CSS e JavaScript servidos pelo Express a partir de `src/public`.
- **Autenticação administrativa:** JWT com papel `admin`.
- **Conta do cliente:** OTP por e-mail via Resend e Google OAuth opcional; tokens JWT de cliente.
- **Pagamentos:** Mercado Pago (checkout e webhook).
- **Hospedagem:** Hostless.
- **Arquivos:** imagens de catálogo em `src/assets`; uploads operacionais no diretório `uploads/` (em produção, avaliar armazenamento persistente/objeto).

## Executar localmente

Requisitos: Node.js 22 LTS e MySQL 8.

```bash
npm ci
```

Copie `.env.example` para `.env`, preencha as variáveis locais e crie o banco indicado em `DB_NAME`. Execute as migrações SQL em `database/migrations` na ordem aplicável ao ambiente.

```bash
npm run dev
```

A aplicação inicia em `http://localhost:3000`. O health check é `GET /health` (também disponível em `/api/health`).

## Variáveis de ambiente

| Variável | Obrigatória | Uso |
|---|---:|---|
| `NODE_ENV` | Produção | Defina `production` no Hostless. |
| `PORT` | Hostless | Porta fornecida automaticamente pela plataforma. |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Sim | Conexão MySQL/TiDB Cloud. |
| `DB_SSL` | Conforme banco | Use `true` quando a conexão exigir TLS. |
| `JWT_SECRET` | Sim | Segredo aleatório forte com pelo menos 32 caracteres. |
| `JWT_EXPIRES_IN` | Não | Validade do token administrativo (padrão `8h`). |
| `CORS_ORIGIN` | Sim em produção | Origens web permitidas, separadas por vírgula; inclua `https://www.arrudaschocolates.com.br`. |
| `BASE_URL` | Sim | URL pública canônica, atualmente `https://www.arrudaschocolates.com.br`. |
| `RESEND_API_KEY` | Sim para OTP e notificações | Chave da API Resend, somente nas variáveis de ambiente do servidor Hostless. |
| `RESEND_FROM` | Não | Remetente verificado no Resend; padrão `Arruda's Chocolates <contato@arrudaschocolates.com.br>`. |
| `RESEND_REPLY_TO` | Não | Endereço para respostas; padrão `contato@arrudaschocolates.com.br`. |
| `ORDER_EMAILS_ENABLED` | Não | Ativa notificações transacionais; padrão `true`. Use `false` para pausar sem alterar pedidos. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Não | OAuth Google; configure ambos ou deixe ambos vazios. |
| `MERCADOPAGO_ACCESS_TOKEN` | Sim para cobrança Pix | Token privado do Mercado Pago, somente no backend. O nome legado `MERCADO_PAGO_ACCESS_TOKEN` continua aceito temporariamente. |
| `MERCADO_PAGO_PUBLIC_KEY` | Sim para checkout no navegador | Chave pública do Mercado Pago. |
| `MERCADOPAGO_WEBHOOK_SECRET` | Sim para validar webhook | Segredo de assinatura do webhook. O nome legado `MERCADO_PAGO_WEBHOOK_SECRET` continua aceito temporariamente. |
| `PAYMENT_MODE` | Não | Use `mock` somente em staging isolado com `NODE_ENV=staging`; nunca em produção. |
| `DELIVERY_FEE` | Não | Taxa de entrega padrão; padrão zero. |
| `GATEWAY_PORT` | Não | Porta HTTP adicional opcional, normalmente vazia no Hostless. |
| `NODE_ENV` | Não local | Use `development` localmente. |

Nunca coloque segredos em HTML/JavaScript público, commits, issues ou mensagens. O arquivo `.env` está no `.gitignore`; mantenha somente placeholders em `.env.example`.

### Mercado Pago — Sandbox e produção

No serviço Node.js do Hostless, configure `MERCADOPAGO_ACCESS_TOKEN` e `MERCADOPAGO_WEBHOOK_SECRET` em **Environment**. Nunca configure o Access Token no frontend, em variáveis Vite ou em arquivos públicos. A chave pública, quando necessária para o SDK de cartão, é separada e não substitui o token privado.

- **Sandbox:** use o Access Token de teste gerado no painel de desenvolvedores do Mercado Pago e valide com usuários/contas de teste. Mantenha o serviço e os dados de teste isolados.
- **Produção:** substitua pelo Access Token de produção da conta da loja e configure o segredo de webhook correspondente à URL de produção.
- URL do webhook Pix: `https://www.arrudaschocolates.com.br/api/webhooks/mercadopago`.
- O webhook valida a assinatura e consulta `GET /v1/payments/:id` na API antes de persistir a situação.
- Após alterar variáveis no Hostless, aguarde o deploy/restart e confira os logs sem expor valores secretos.

Execute a migration `database/migrations/20261224_payment_methods.sql` depois das migrations de pedidos e checkout. O seed de formas de pagamento é idempotente.

## Verificações

```bash
npm run check
npm test
npm audit --audit-level=critical
```

O GitHub Actions executa verificações de sintaxe, testes estáticos de segurança e auditoria de dependências a cada push/PR.

Para smoke tests contra produção:

```bash
npm run smoke:prod
```

Para apontar o smoke test a outro ambiente, informe a URL:

```bash
npm run smoke -- https://staging.exemplo.com
```

### Teste integrado de pedidos e pagamentos (staging)

O fluxo de integração usa somente `PAYMENT_MODE=mock`, sem chamadas ao Mercado Pago e sem cobranças. Configure um serviço de staging separado, com banco de staging isolado, `NODE_ENV=staging` e `PAYMENT_MODE=mock`. Não copie o banco de produção e não configure credenciais de pagamento reais nesse serviço.

O teste precisa de um token de cliente e um token administrativo de staging, além de ao menos um produto disponível:

```bash
set INTEGRATION_BASE_URL=https://seu-staging.exemplo.com
set INTEGRATION_CUSTOMER_TOKEN=token-de-cliente-staging
set INTEGRATION_ADMIN_TOKEN=token-admin-staging
npm run test:integration
```

O script cria um pedido de teste com retirada, simula a confirmação do pagamento e percorre os estados `pendente → confirmado → em_producao → pronto → saiu_entrega → concluido`. Ele interrompe a execução se a API não declarar `testMode: true`. Execute apenas em staging: o teste cria um pedido real no banco de teste.

Para voltar à produção, remova `PAYMENT_MODE` (ou deixe-o vazio), defina `NODE_ENV=production` e configure as credenciais reais do Mercado Pago somente no serviço de produção. O servidor recusa iniciar se `PAYMENT_MODE=mock` estiver combinado com `NODE_ENV=production`.

O smoke test valida health check, páginas públicas, sitemap e bloqueio de uma rota privada sem token.

## Hostless — configuração

1. Build/install command: `npm ci`.
2. Start command: `npm start`.
3. Configure as variáveis da tabela em **Environment**. Não copie valores secretos para o repositório.
4. Configure `CORS_ORIGIN=https://www.arrudaschocolates.com.br` (preserve outras origens realmente necessárias).
5. Configure `BASE_URL=https://www.arrudaschocolates.com.br`.
6. Confirme que `RESEND_API_KEY` está presente e que o domínio remetente está verificado no Resend.
7. Confirme a conexão TLS do Railway conforme a configuração TLS do TiDB Cloud.

## Cloudflare / DNS

O site deve apontar para o domínio personalizado configurado no Hostless. Não altere MX, SPF, DKIM ou registros de e-mail ao ajustar o site. Verifique HTTPS e o redirecionamento entre domínio raiz e www conforme a configuração escolhida.

## Rollback

1. Abra o aplicativo no Hostless e consulte o histórico de deployments.
2. Selecione o último deploy conhecido como saudável.
3. Use **Rollback** / **Redeploy this commit** conforme a opção exibida.
4. Verifique `GET /health`, página inicial, cardápio, login e criação/consulta de pedido.
5. Se o deploy ruim incluiu migração SQL, avalie a compatibilidade do schema antes de reverter o código. Não reverta banco automaticamente sem backup e plano de migração reversa.

## Limitações e operações sensíveis

- O login de cliente atual é passwordless (OTP/Google); não existe senha convencional para redefinir.
- A exclusão da conta exige OTP por e-mail e confirmação textual. A conta é desativada; endereços, métodos de acesso e dados de contato em pedidos históricos são removidos/anonimizados. Pedidos financeiros são preservados. Pedidos em andamento bloqueiam a exclusão até conclusão ou cancelamento. A remoção de dados mantidos pelo processador de pagamento é tentada pela API; falhas externas são sinalizadas para acompanhamento.
- Alterações de variáveis, DNS, credenciais OAuth/Resend/Mercado Pago e migrações de produção exigem validação no respectivo painel.


## E-mails transacionais

O backend envia notificações pelo endpoint HTTPS da Resend, reutilizando a integração de OTP já existente. O envio é assíncrono e best-effort: erros são registrados sem reverter pedidos, cancelamentos ou confirmações Pix já persistidos.

Eventos enviados:
- Pedido criado: resumo, total e Pix aguardando confirmação manual.
- Pix confirmado manualmente: valor confirmado, registro de data e link para `/minha-conta.html`.
- Status alterado, pedido cancelado e Pix expirado.

Configuração no Hostless:
- `RESEND_API_KEY`: segredo da API, armazenado somente em Environment.
- `RESEND_FROM`: remetente verificado, por exemplo `Arruda's Chocolates <contato@arrudaschocolates.com.br>`.
- `RESEND_REPLY_TO`: `contato@arrudaschocolates.com.br`.
- `ORDER_EMAILS_ENABLED`: `true` ou `false`.
- `BASE_URL`: `https://www.arrudaschocolates.com.br`.

O domínio remetente precisa estar verificado no Resend. Não publique uma segunda entrada SPF: combine os mecanismos de todos os remetentes em um único TXT SPF. Os valores de SPF/DKIM/DMARC da Polpo Mail devem ser copiados literalmente de Admin console → Domain & DNS; os registros adicionais do Resend devem ser copiados do painel de domínio do Resend. Nunca substitua um DKIM ou SPF existente por um valor presumido.

Não há migration nem DDL automático novo para notificações. A rotina de expiração atualiza apenas o status de tentativas Pix já existentes, usando `expires_at`, `confirmed_at` e `payment_recorded_at`.

## PWA e notificações Web Push

Consulte [docs/pwa-web-push.md](docs/pwa-web-push.md) para configurar as duas instalações, as chaves VAPID e executar manualmente o SQL de subscriptions no TiDB Cloud.
