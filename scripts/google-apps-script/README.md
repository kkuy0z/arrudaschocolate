# Monitor de Pix Nubank por e-mail — Arruda's Chocolates

## Antes de ativar

- O monitor não consulta o Nubank nem substitui o painel manual. Ele lê mensagens já entregues ao Gmail.
- A automação só confirma quando existe exatamente uma tentativa Pix pendente, não expirada e com o valor idêntico.
- Empate, divergência de pagador, data fora da janela ou e-mail sem autenticação SPF/DKIM/DMARC válida vai para revisão manual.
- O código exige a tabela `pix_email_receipts`. O SQL proposto está em `database/proposals/2026-12-24-pix-email-receipts.sql` e **não deve ser executado antes da aprovação explícita**.
- Não habilite a automação até aprovar e aplicar manualmente o SQL, configurar o segredo no Render e implantar a branch.

## 1. Criar o filtro no Gmail

Na conta `lucienejjm@gmail.com`:

1. Abra o Gmail → engrenagem → **Ver todas as configurações** → **Filtros e endereços bloqueados**.
2. Clique em **Criar novo filtro**.
3. No campo **De**, informe exatamente `todomundo@nubank.com.br`.
4. Clique em **Criar filtro** e marque **Aplicar marcador** → **Novo marcador** → `NubankPixEntrada`.
5. Não marque excluir, arquivar ou encaminhar automaticamente.

O Apps Script também verifica o remetente e os resultados SPF, DKIM e DMARC. O endereço acima é a configuração inicial observada para notificações de transferência; antes de ativar, confira no Gmail que esse é realmente o remetente das notificações recebidas nessa conta. Não amplie a lista para domínios parecidos.

## 2. Configurar o segredo no Render

1. Gere um segredo aleatório de pelo menos 32 bytes no terminal CMD com Node.js:

   ```cmd
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

2. No serviço Render `arrudas-chocolates`, abra **Environment** e crie:
   - Key: `PIX_EMAIL_WEBHOOK_SECRET`
   - Value: o segredo gerado.
3. Salve sem compartilhar ou colocar o valor no GitHub.

O endpoint retorna HTTP 401 se o header `X-Pix-Email-Secret` não corresponder.

## 3. Colar o Apps Script

1. Entre em `https://script.google.com/` usando `lucienejjm@gmail.com`.
2. Crie um projeto e substitua o conteúdo do editor pelo arquivo `scripts/google-apps-script/pix-email-monitor.gs`.
3. Abra **Configurações do projeto** → **Propriedades do script** → **Adicionar propriedade**:
   - `PIX_WEBHOOK_URL` = `https://arrudas-chocolates.onrender.com/api/webhooks/pix-email`
   - `PIX_WEBHOOK_SECRET` = o mesmo segredo configurado no Render.
4. Salve. No editor, selecione `setupPixMonitor` e clique em **Executar**.
5. Autorize acesso ao Gmail e conexões externas quando o Google solicitar.

A função cria um gatilho de tempo de 1 em 1 minuto para `scanPixEmails`. Execute `setupPixMonitor` apenas uma vez; ela substitui gatilhos anteriores da mesma função para evitar duplicidade.

## 4. Labels e comportamento

- `PixProcessado`: o backend respondeu com HTTP 2xx. Isso inclui confirmações e casos registrados para revisão manual; o mesmo e-mail não será reenviado pelo monitor.
- `PixRevisaoManual`: a mensagem não permitiu extrair um valor único ou confiável. Confira manualmente.
- Falhas HTTP não recebem label de processado, permitindo nova tentativa.
- A chave primária `email_message_id` no TiDB impede que o mesmo e-mail seja aplicado novamente, mesmo que seja reenviado manualmente.

## 5. Ativação

A sequência segura é: aprovar o SQL → aplicar a tabela manualmente no TiDB → configurar o segredo no Render → implantar a branch → configurar o Apps Script → fazer um teste controlado com um pedido de baixo valor. Até concluir todas as etapas, mantenha a confirmação manual como procedimento oficial.
