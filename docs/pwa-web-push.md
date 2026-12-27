# PWA duplo e Web Push

## Configuração do servidor

Instale as dependências com `npm install` (inclui `web-push`) e gere um par VAPID uma única vez:

```bash
npx web-push generate-vapid-keys
```

Configure no ambiente do servidor:

- `VAPID_PUBLIC_KEY`: chave pública VAPID em base64url.
- `VAPID_PRIVATE_KEY`: chave privada VAPID em base64url.
- `VAPID_SUBJECT`: identificador de contato, por exemplo `mailto:suporte@arrudaschocolates.com.br`.

Mantenha a chave privada apenas no ambiente do backend. Não a publique no frontend. A chave pública é entregue por `GET /api/push/public-key`.

## Banco de dados (execução manual)

Antes de ativar as notificações, execute manualmente o arquivo `database/sql/push_subscriptions.sql` no TiDB Cloud. O backend não cria nem altera tabelas em runtime. Se a tabela não existir, os endpoints de gravação retornarão erro de banco e nenhuma migração automática será tentada.

## Aplicativos instaláveis

- Cliente: `/manifest.webmanifest`, escopo `/`, início `/`, service worker `/sw.js`.
- Admin: `/admin/manifest.webmanifest`, escopo `/admin/`, início `/admin/gestao.html`, service worker `/admin/sw.js`.

Os service workers não interceptam nem armazenam respostas de `/api/`, autenticação, checkout, pedidos ou saldo. O cache contém somente arquivos estáticos explicitamente listados e versionados.

## Eventos

- Pedido criado: notifica assinaturas com role `admin`.
- Atualização de pedido e confirmação Pix: notifica a assinatura do cliente dono do pedido.
- Respostas push `404` e `410`: removem a assinatura inválida.

Endpoints autenticados: `POST /api/push/subscriptions`, `DELETE /api/push/subscriptions` e `GET /api/push/status`. A chave pública é disponibilizada em `GET /api/push/public-key`.

## Compatibilidade

O navegador precisa oferecer Service Worker, Push API e Notifications. No iPhone/iPad, o Web Push depende de o site estar instalado na Tela de Início e de permissão concedida. A interface informa quando o navegador não oferece suporte.
