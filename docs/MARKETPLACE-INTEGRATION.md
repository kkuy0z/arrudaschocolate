# Centralização de pedidos — iFood, 99Food e Keeta

## O que foi adicionado

- Modelo unificado em `channel_orders`, separado da tabela legada `pedidos`.
- Deduplicação por `(channel, external_order_id)`.
- Eventos de clique em `channel_redirect_events`, com parâmetros UTM/origem.
- Links públicos lidos diretamente de `empresa_config` (`link_ifood`, `link_99`, `link_keeta`), usando os campos já existentes em **Dados da empresa → 03 Canais e redes sociais**.
- Endpoints de webhook, simulação, consulta administrativa e avanço de status.
- Adapters isolados em `src/services/channels/`.

## Banco de dados

A aplicação cria as tabelas necessárias na primeira chamada ao módulo. Para provisionar antes do deploy, execute no banco da aplicação:

```sql
SOURCE database/migrations/2026-12-22-channel-orders.sql;
```

## Rotas

- `POST /api/webhooks/ifood`
- `POST /api/webhooks/99food`
- `POST /api/webhooks/keeta`
- `POST /api/webhooks/simulate` — requer JWT de administrador.
- `POST /api/tracking/redirect`
- `GET /api/channels/public`
- `GET /api/admin/channel-orders` — autenticado.
- `PATCH /api/admin/channel-orders/:id/status` — autenticado.
- `GET/PUT /api/admin/channel-settings` — autenticado.

## Variáveis de ambiente

Copie os nomes de `.env.example` para o ambiente seguro do servidor (Render/Railway/etc.). Nunca publique tokens no frontend nem no Git.

| Canal | Segredo do webhook | Token de saída | URL de saída |
|---|---|---|---|
| iFood | `IFOOD_WEBHOOK_SECRET` | `IFOOD_ACCESS_TOKEN` | `IFOOD_STATUS_API_URL` |
| 99Food | `FOOD99_WEBHOOK_SECRET` | `FOOD99_ACCESS_TOKEN` | `FOOD99_STATUS_API_URL` |
| Keeta | `KEETA_WEBHOOK_SECRET` | `KEETA_ACCESS_TOKEN` | `KEETA_STATUS_API_URL` |

Em produção, cada webhook exige `x-webhook-timestamp` (Unix em segundos, tolerância de 5 minutos) e `x-webhook-signature: sha256=<hex>`. A assinatura é HMAC-SHA256 do conteúdo bruto no formato `timestamp.corpo`, usando o segredo do canal. O segredo é comparado em tempo constante e a deduplicação usa a chave única `(channel, external_order_id)`. Fora de produção, o header legado `x-webhook-token`/`x-webhook-secret` continua aceito para testes locais. Configure segredos fortes e não habilite webhooks reais até adaptar o formato de assinatura ao contrato oficial de cada marketplace.

Os adapters atuais normalizam os formatos comuns de payload e enviam a atualização de status para a URL de saída configurada usando `PATCH {URL}/{externalOrderId}/status`, com `Authorization: Bearer {TOKEN}` e JSON `{ status, channel, externalOrderId }`. **Esse endereço é um contrato de integração configurável, não uma URL oficial presumida das plataformas.** Após a aprovação, adapte o arquivo específico ao endpoint, autenticação, assinatura, enumeração de status e formato oficial fornecidos por cada marketplace. Não habilite sincronização de produção antes de validar esses contratos e a assinatura/autenticidade dos webhooks.

## Links públicos das lojas

Cadastre os links em **Dados da empresa → 03 Canais e redes sociais**. Esse é o único local de configuração e a única fonte de verdade: tanto o cardápio quanto o redirecionamento consultam diretamente `empresa_config` pelos campos `link_ifood`, `link_99` e `link_keeta`. Os endpoints públicos existentes (`GET /api/channels/public` e `POST /api/tracking/redirect`) foram preservados; `GET/PUT /api/admin/channel-settings` também permanece compatível, mas grava nos mesmos campos de `empresa_config`.

Ao clicar no app no drawer, o navegador abre uma janela provisória, registra o canal e os parâmetros da URL em `channel_redirect_events` e só então navega para o link da loja. Parâmetros como `utm_source`, `utm_medium` e `utm_campaign` são preservados no JSON de origem. O carrinho não é enviado à plataforma automaticamente: a conclusão do pedido ocorre no aplicativo do marketplace.

## Portas 3000 e 3001

O backend usa `PORT` (padrão 3000). Para disponibilizar a mesma aplicação também na porta 3001 no ambiente local, configure `GATEWAY_PORT=3001`; o processo abre dois listeners Express com as mesmas rotas e o mesmo pool MySQL. Em produção, mantenha `GATEWAY_PORT` vazio se a plataforma aceitar somente uma porta pública. Se houver um reverse-proxy/gateway externo, encaminhe `/api/webhooks/*`, `/api/tracking/*` e `/api/admin/channel-*` ao backend. Não exponha o serviço administrativo sem TLS e autenticação.

## Teste visual

1. Entre no painel e abra **Pedidos**.
2. Clique em **Simular pedido (Teste)** e informe `ifood`, `99food` ou `keeta`.
3. O pedido fictício deve aparecer na central, com código TEST e status `new`.
4. Avance pelas etapas e confira a atualização. Pedidos TEST não disparam chamadas externas.
5. Configure os links em **Dados da empresa → 03 Canais e redes sociais** e teste os botões no drawer do cardápio com parâmetros UTM na URL.

A simulação valida o fluxo interno, não a conectividade nem a conformidade das APIs oficiais.
