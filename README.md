# Arruda's Chocolates

Aplicação web responsiva, API Node.js/Express e painel administrativo da Arruda's Chocolates.

## Arquitetura

- **Backend:** Node.js + Express.
- **Banco:** MySQL 8 (Railway em produção).
- **Frontend:** HTML, CSS e JavaScript servidos pelo Express a partir de `src/public`.
- **Autenticação administrativa:** JWT com papel `admin`.
- **Conta do cliente:** OTP por e-mail via Resend e Google OAuth opcional; tokens JWT de cliente.
- **Pagamentos:** Mercado Pago (checkout e webhook).
- **Hospedagem:** Render Web Service.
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
| `NODE_ENV` | Produção | Defina `production` no Render. |
| `PORT` | Render | Porta fornecida automaticamente pelo Render. |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Sim | Conexão MySQL/Railway. |
| `DB_SSL` | Conforme banco | Use `true` quando a conexão exigir TLS. |
| `JWT_SECRET` | Sim | Segredo aleatório forte com pelo menos 32 caracteres. |
| `JWT_EXPIRES_IN` | Não | Validade do token administrativo (padrão `8h`). |
| `CORS_ORIGIN` | Sim em produção | Origens web permitidas, separadas por vírgula; inclua `https://arrudaschocolates.com.br`. |
| `BASE_URL` | Sim | URL pública canônica, atualmente `https://arrudaschocolates.com.br`. |
| `RESEND_API_KEY` | Sim para OTP | Chave da API Resend, somente no ambiente do servidor. |
| `RESEND_FROM` | Não | Remetente verificado no Resend; padrão `Arruda's Chocolates <contato@arrudaschocolates.com.br>`. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Não | OAuth Google; configure ambos ou deixe ambos vazios. |
| `MERCADO_PAGO_ACCESS_TOKEN` | Sim para cobrança | Token privado do Mercado Pago. |
| `MERCADO_PAGO_PUBLIC_KEY` | Sim para checkout no navegador | Chave pública do Mercado Pago. |
| `MERCADO_PAGO_WEBHOOK_SECRET` | Sim para validar webhook | Segredo de assinatura de webhook. |
| `DELIVERY_FEE` | Não | Taxa de entrega padrão; padrão zero. |
| `GATEWAY_PORT` | Não | Porta HTTP adicional opcional, normalmente vazia no Render. |
| `NODE_ENV` | Não local | Use `development` localmente. |

Nunca coloque segredos em HTML/JavaScript público, commits, issues ou mensagens. O arquivo `.env` está no `.gitignore`; mantenha somente placeholders em `.env.example`.

## Verificações

```bash
npm run check
npm test
npm audit --audit-level=critical
```

O GitHub Actions executa verificações de sintaxe, testes estáticos de segurança e auditoria de dependências a cada push/PR.

Para smoke tests contra uma instância já iniciada:

```bash
SMOKE_BASE_URL=https://arrudaschocolates.com.br npm run smoke
```

O smoke test valida health check, páginas públicas, sitemap e bloqueio de uma rota privada sem token.

## Render — configuração

1. Build/install command: `npm ci`.
2. Start command: `npm start`.
3. Configure as variáveis da tabela em **Environment**. Não copie valores secretos para o repositório.
4. Configure `CORS_ORIGIN=https://arrudaschocolates.com.br` (preserve outras origens realmente necessárias).
5. Configure `BASE_URL=https://arrudaschocolates.com.br`.
6. Confirme que `RESEND_API_KEY` está presente e que o domínio remetente está verificado no Resend.
7. Confirme a conexão TLS do Railway conforme a configuração real do banco.

## Cloudflare / DNS

O site deve apontar para o domínio configurado no Render. Não altere MX, SPF, DKIM ou registros de e-mail ao ajustar o site. Verifique HTTPS e o redirecionamento entre domínio raiz e www conforme a configuração escolhida.

## Rollback

1. Abra o serviço no Render → **Deploys**.
2. Selecione o último deploy conhecido como saudável.
3. Use **Rollback** / **Redeploy this commit** conforme a opção exibida.
4. Verifique `GET /health`, página inicial, cardápio, login e criação/consulta de pedido.
5. Se o deploy ruim incluiu migração SQL, avalie a compatibilidade do schema antes de reverter o código. Não reverta banco automaticamente sem backup e plano de migração reversa.

## Limitações e operações sensíveis

- O login de cliente atual é passwordless (OTP/Google); não existe senha convencional para redefinir.
- Exclusão de conta/dados precisa de política de retenção e tratamento das referências de pedidos/pagamentos antes de habilitar remoção definitiva.
- Alterações de variáveis, DNS, credenciais OAuth/Resend/Mercado Pago e migrações de produção exigem validação no respectivo painel.
