# Gmail API — integração Pix Nubank

## Google Cloud
- Ative a Gmail API no projeto OAuth.
- Tipo de cliente: Aplicativo da Web.
- URI de redirecionamento autorizada: `https://www.arrudaschocolates.com.br/api/integrations/gmail/oauth/callback`.
- Escopo solicitado: `https://www.googleapis.com/auth/gmail.readonly`.
- Mantenha a conta de recebimento Nubank como a conta Gmail autorizada.

## Migração e variáveis
1. Faça backup do banco e aplique manualmente `database/migrations/20261225_gmail_api_pix_integration.sql`.
2. Configure no backend: `GMAIL_OAUTH_CLIENT_ID`, `GMAIL_OAUTH_CLIENT_SECRET`, `GMAIL_TOKEN_ENCRYPTION_KEY`, `PIX_EMAIL_WEBHOOK_SECRET` e `PUBLIC_BASE_URL`.
3. Gere a chave AES-256 com 32 bytes aleatórios. Aceita 64 caracteres hexadecimais ou Base64. Nunca use o Client Secret como chave de criptografia.
4. Mantenha `GMAIL_PIX_POLLING_ENABLED=false` até validar OAuth e sincronização manual.
5. Faça login no painel, solicite `POST /api/admin/integrations/gmail/oauth/start`, abra a `authorization_url` retornada e autorize a conta Gmail que recebe os avisos do Nubank.
6. Consulte `GET /api/admin/integrations/gmail/status` e teste `POST /api/admin/integrations/gmail/sync`.
7. Só então habilite `GMAIL_PIX_POLLING_ENABLED=true` e reinicie o serviço.

## Segurança e operação
- OAuth usa state aleatório de uso único, com validade de 10 minutos.
- Refresh token armazenado criptografado com AES-256-GCM; não é retornado ao navegador nem escrito em logs.
- O leitor usa Gmail API somente leitura e consulta avisos do remetente Nubank nos últimos 180 dias.
- A confirmação financeira continua exclusivamente no endpoint Pix já existente. Só registra sincronização como confirmada quando o webhook responde HTTP 200 com `confirmed: true`; HTTP 202 e duplicatas ficam como revisão manual.
- Mensagens com falha transitória permanecem em retry.
- A tabela `gmail_pix_message_sync` registra o estado técnico; `pix_email_receipts` permanece a autoridade de idempotência financeira.
- Não execute simultaneamente o Apps Script antigo e o polling novo durante a migração. Desative o gatilho antigo antes de habilitar o polling.
- Nenhuma migration é executada automaticamente pelo servidor.
