# Checkout online — Arruda's Chocolates

## Estado desta implementação

Esta branch adiciona cadastro/login obrigatório, criação de pedidos autenticados, checkout Pix/cartão com Mercado Pago, registro de pagamento confirmado por webhook e atualização periódica da fila administrativa.

**A gestão de cartões salvos ainda não está conectada à interface do checkout.** As rotas de criação/listagem/exclusão e as tabelas de referência foram preparadas, mas falta concluir o fluxo de tokenização e cobrança com cartão salvo (incluindo nova captura segura do CVV). Não habilite a opção de salvar cartão na interface até essa etapa estar concluída e validada no Sandbox.

## Ordem de instalação

1. Faça backup do banco.
2. Confirme que `database/migrations/002_management_modules.sql` já foi executada (ela cria `pedidos`, `pedido_itens` e `pagamentos`).
3. Execute uma única vez `database/migrations/20261223_checkout_online_mercado_pago.sql`.
4. Configure as variáveis abaixo no ambiente do backend.
5. Reinicie o serviço.

## Variáveis de ambiente

- `MERCADO_PAGO_ACCESS_TOKEN`: chave privada, somente no servidor.
- `MERCADO_PAGO_PUBLIC_KEY`: chave pública usada pelo SDK no navegador.
- `MERCADO_PAGO_WEBHOOK_SECRET`: segredo de assinatura dos Webhooks.
- `DELIVERY_FEE`: taxa fixa em reais para entrega. Retirada não cobra essa taxa.

Nunca coloque o Access Token ou o segredo do Webhook no HTML, JavaScript público, Git ou mensagens. Não envie credenciais pelo chat.

## Webhook

Configure no painel de integrações do Mercado Pago a URL pública:

`https://SEU-DOMINIO/api/payments/mercado-pago/webhook`

Ative notificações de Orders e configure o segredo de assinatura correspondente a `MERCADO_PAGO_WEBHOOK_SECRET`. A rota valida `x-signature` e consulta a order diretamente na API antes de registrar o pagamento como recebido.

## Fluxo de pedidos

- O site exige cadastro/login antes de criar pedido.
- O backend recalcula preços e tiers usando o catálogo MySQL; não confia nos valores enviados pelo navegador.
- O pedido nasce como `pendente`.
- O pagamento só é lançado em `pagamentos` e o pedido passa a `confirmado` após a confirmação consultada no Mercado Pago.
- A fila administrativa atualiza a cada 5 segundos enquanto a aba Pedidos está visível.
- O cliente acompanha o pedido autenticado com consulta periódica de status.

## Antes de produção

- Validar Pix e cartão no Sandbox com usuários/cartões de teste oficiais.
- Validar webhook com assinatura real de teste e eventos duplicados.
- Validar cenários de recusa, expiração, timeout e tentativa repetida.
- Concluir e testar o fluxo de cartões salvos; hoje ele não está exposto no checkout.
- Definir política de entrega por região/taxa variável se a taxa fixa não atender a operação.
- A titularidade da conta Mercado Pago e a ativação de credenciais de produção devem ficar com a responsável legal pela loja.
