# Monitor de Pix Nubank por e-mail — Arruda's Chocolates

## Antes de ativar

- O monitor não consulta o Nubank nem substitui o painel manual. Ele lê mensagens já entregues ao Gmail.
- A automação só confirma quando existe exatamente uma tentativa Pix pendente, não expirada e com o valor idêntico.
- Empate, divergência de pagador, data fora da janela ou e-mail sem autenticação SPF/DKIM/DMARC válida vai para revisão manual.
- O código exige a tabela `pix_email_receipts`, já aplicada manualmente no TiDB.
- Não habilite o monitor até confirmar que o endpoint está implantado no Hostless e que `PIX_EMAIL_WEBHOOK_SECRET` está configurado.

## 1. Criar o filtro no Gmail

Na conta `lucienejjm@gmail.com`:

1. Abra Gmail → configurações → filtros e endereços bloqueados.
2. Crie filtro com remetente `todomundo@nubank.com.br`.
3. Opcionalmente, aplique o marcador `NubankPixEntrada` para organização visual.
4. Não marque excluir, arquivar ou encaminhar automaticamente.

A busca do Apps Script usa o remetente e a janela dos últimos 90 dias; ela não depende desse marcador nem de palavras específicas no assunto. Isso evita que notificações sejam ignoradas por diferenças no título ou por marcadores aplicados à conversa inteira.

O Apps Script também verifica o remetente e os resultados SPF, DKIM e DMARC. Antes de ativar, confira em uma notificação real que esse é o remetente efetivo. Não amplie a lista para domínios parecidos.

## 2. Configurar propriedades do Apps Script

Em Configurações do projeto → Propriedades do script:

- `PIX_WEBHOOK_URL` = `https://www.arrudaschocolates.com.br/api/webhooks/pix-email`
- `PIX_WEBHOOK_SECRET` = o mesmo segredo de `PIX_EMAIL_WEBHOOK_SECRET` nas variáveis de ambiente do Hostless.

Não coloque o segredo no código ou no GitHub.

## 3. Instalar o monitor

1. Cole o conteúdo completo de `scripts/google-apps-script/pix-email-monitor.gs` no editor.
2. Salve.
3. Selecione `setupPixMonitor` e clique em Executar.
4. Autorize Gmail e conexões externas quando solicitado.

A função cria um gatilho de 1 minuto e substitui gatilhos anteriores de `scanPixEmails` para evitar duplicidade.

## 4. Idempotência por mensagem (correção de conversas)

O Gmail aplica marcadores à conversa inteira, não a cada mensagem individual. Portanto:

- `PixProcessado` e `PixRevisaoManual` são apenas indicadores visuais; nunca são usados para excluir uma conversa da busca.
- A consulta busca mensagens recentes do remetente configurado e verifica no conteúdo se há referência a Pix ou transferência.
- Cada ID de mensagem é registrado separadamente nas Propriedades do Script.
- Se uma nova notificação chegar na mesma conversa, ela será examinada mesmo que a conversa já tenha um dos marcadores.
- Mensagens com falha transitória (401, 429, 5xx ou erro de conexão) não são marcadas como concluídas e serão tentadas novamente.
- Mensagens aceitas pelo backend (2xx) não são reenviadas pelo monitor. O banco também mantém `email_message_id` como chave de idempotência.
- Registros locais de mensagens processadas são limpos após 90 dias; a tabela do TiDB preserva a idempotência permanente.

## 5. Cuidados operacionais

- `PixProcessado`: conversa cujas mensagens elegíveis foram tratadas pelo backend.
- `PixRevisaoManual`: conversa com pelo menos uma mensagem que exige revisão.
- HTTP 202 significa que o backend registrou revisão manual, não que o pedido foi pago.
- O monitor não substitui a conferência do extrato nem a confirmação manual quando houver ambiguidade.
- Faça primeiro um teste controlado e confira o pedido no painel administrativo. Nunca use um pagamento real de cliente como teste técnico.
