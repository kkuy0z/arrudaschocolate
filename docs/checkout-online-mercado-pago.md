# Checkout online — Arruda's Chocolates

## Estado desta implementação

Esta branch adiciona cadastro/login obrigatório, criação de pedidos autenticados, checkout Pix/cartão com Mercado Pago, registro de pagamento confirmado por webhook e atualização periódica da fila administrativa.

A interface de cartões salvos está conectada no checkout: listagem mascarada, exclusão, opção desmarcada para salvar cartão novo e nova captura de CVV em campo seguro do Mercado Pago para reutilização. O backend valida a titularidade do cartão e só persiste o identificador do cartão, bandeira e últimos quatro dígitos. A implementação está pronta para homologação; ainda depende dos testes manuais no Sandbox.

## Ordem de instalação

1. Faça backup do banco.
2. Confirme que `database/migrations/002_management_modules.sql` já foi executada (ela cria `pedidos`, `pedido_itens` e `pagamentos`).
3. Execute `database/migrations/20261223_checkout_online_mercado_pago.sql` após a migration 002. Os DDLs desta migration verificam `information_schema` para permitir reexecução sem duplicar colunas, índice ou chave estrangeira.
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


## Cartões salvos

- O checkbox “Salvar cartão para próximas compras” começa desmarcado.
- O navegador envia somente o token gerado pelo SDK do Mercado Pago para `POST /api/storefront/cards`.
- A loja não armazena número completo, CVV ou validade do cartão.
- A listagem consulta os cartões do customer Mercado Pago autenticado e filtra pelos IDs associados ao cliente local.
- A página `/minha-conta.html` permite autenticação, consulta de cartões salvos, exclusão e visualização do histórico de pedidos do próprio cliente. O cadastro de um cartão novo acontece no checkout ao marcar a opção de salvar.
- A exclusão exige autenticação e correspondência entre cliente local e ID do cartão.
- Ao reutilizar, o cliente seleciona o cartão e informa novamente o CVV em um campo seguro criado por `mp.fields.create("securityCode")`; o SDK gera um token novo com `mp.fields.createCardToken({ cardId })`.
- O backend exige que o ID do cartão reutilizado pertença ao cliente autenticado.

## Checklist de homologação

1. **Migrations:** executar 002 e depois checkout; reexecutar a migration do checkout e confirmar que não há erro de coluna, índice ou FK duplicada.
2. **Pix:** criar conta, gerar pedido, copiar código/QR, confirmar no Sandbox e observar a entrada no Admin (até 5 s) e a atualização do cliente (até 4 s).
3. **Cartão novo:** testar aprovação e recusa; conferir no MySQL que não existem PAN, CVV ou validade sensível.
4. **Salvar cartão:** marcar o checkbox, concluir a tokenização, confirmar a nova captura do CVV e o pagamento.
5. **Cartão salvo:** selecionar, capturar CVV novamente, testar aprovação e recusa, excluir e confirmar que deixa de aparecer.
6. **IDOR:** com duas contas distintas, tentar listar/excluir cartão e consultar pedido da outra conta; as respostas devem negar acesso ou retornar 404.
7. **Webhook:** reenviar a mesma notificação assinada e confirmar que existe apenas um lançamento em `pagamentos` e que o pedido não sofre transições duplicadas.
8. **Responsividade/acessibilidade:** testar 1280 px, 390 px e 360 px; percorrer com Tab e fechar com Esc; confirmar foco visível e ausência de rolagem horizontal.

Use apenas credenciais de Sandbox configuradas pela responsável legal diretamente no ambiente do servidor. Não compartilhe Access Token ou segredo de Webhook em chats, commits ou capturas de tela.

## Antes de produção

- Validar Pix e cartão no Sandbox com usuários/cartões de teste oficiais.
- Validar webhook com assinatura real de teste e eventos duplicados.
- Validar cenários de recusa, expiração, timeout e tentativa repetida.
- Testar no Sandbox o cadastro, listagem, exclusão e reutilização de cartões salvos, incluindo nova captura segura do CVV.
- Definir política de entrega por região/taxa variável se a taxa fixa não atender a operação.
- A titularidade da conta Mercado Pago e a ativação de credenciais de produção devem ficar com a responsável legal pela loja.
