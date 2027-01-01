# Arruda's Chocolates

Aplicação web responsiva, API Node.js/Express, painel administrativo e PWA da Arruda's Chocolates.

## Arquitetura

- **Hospedagem:** Hostless.
- **Backend:** Node.js + Express.
- **Banco:** TiDB Cloud, compatível com MySQL.
- **Frontend:** HTML, CSS e JavaScript em `src/public`.
- **Autenticação administrativa:** JWT, código OTP por e-mail e sessões revogáveis persistidas no TiDB.
- **Perfis administrativos:** Proprietário, Gerente, Atendimento e Produção; as permissões são verificadas no backend.
- **E-mail:** Resend para códigos e notificações transacionais.
- **Pagamento:** exclusivamente Pix Nubank PJ, com conferência e confirmação manual por pessoa autorizada.
- **Imagens:** armazenamento BLOB no TiDB; não depende de disco persistente pago.
- **PWA:** Service Workers separados para cliente e administração.

## Ambiente local

Requisitos: Node.js 22 LTS e acesso a uma instância MySQL compatível para desenvolvimento.

```bash
npm ci
```

Copie `.env.example` para `.env` e preencha as variáveis locais. Não use credenciais de produção no ambiente de desenvolvimento.

```bash
npm run dev
```

A aplicação inicia em `http://localhost:3000`. O health check está disponível em `GET /health` e `GET /api/health`.

## Hostless — produção

- Repositório: `kkuy0z/arrudaschocolate`.
- Branch: `main`.
- Build: Docker, conforme a configuração atual do serviço.
- Start command: `npm start`.
- Configure variáveis privadas exclusivamente em **Environment** no Hostless.
- Configure `NODE_ENV=production`, `BASE_URL=https://www.arrudaschocolates.com.br` e `CORS_ORIGIN` com as origens oficiais realmente utilizadas.
- O Hostless deve fornecer a porta por `PORT`; não fixe uma porta de produção no código.
- Não habilite `TRUST_PROXY_HOPS` sem confirmar a cadeia de proxy e impedir acesso direto à origem.
- Não publique valores de JWT, banco, Resend, VAPID, OAuth ou Pix em arquivos, issues ou mensagens.

## Variáveis de ambiente

| Variável | Finalidade |
|---|---|
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Conexão com TiDB Cloud. |
| `DB_SSL` | Ativa TLS para o banco quando configurado como `true`. |
| `DB_POOL_LIMIT` | Limite do pool; manter baixo devido ao limite de 256 MB. |
| `PORT` | Porta fornecida pelo Hostless. |
| `NODE_ENV` | `production` no Hostless. |
| `JWT_SECRET` | Segredo aleatório forte com pelo menos 32 caracteres. |
| `JWT_EXPIRES_IN` | Validade do JWT administrativo; padrão `8h`. |
| `ADMIN_EMAILS` | E-mails do fluxo legado de OTP administrativo e destinatários de alertas operacionais; não substitui o RBAC. |
| `CORS_ORIGIN` | Lista de origens permitidas separadas por vírgula. |
| `BASE_URL`, `PUBLIC_BASE_URL` | URL pública canônica. |
| `RESEND_API_KEY`, `RESEND_FROM`, `RESEND_REPLY_TO` | Envio de OTP e e-mails transacionais. |
| `ORDER_EMAILS_ENABLED` | Habilita ou pausa e-mails transacionais. |
| `NUBANK_PIX_KEY` | Chave Pix da conta PJ; segredo mantido apenas no Hostless. |
| `NUBANK_PIX_TTL_MINUTES` | Validade inicial do QR Code Pix. |
| `PIX_MERCHANT_NAME`, `PIX_MERCHANT_CITY` | Identificação exibida no payload Pix. |
| `DELIVERY_FEE` | Taxa padrão de entrega. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web Push. |
| `GMAIL_OAUTH_CLIENT_ID`, `GMAIL_OAUTH_CLIENT_SECRET`, `GMAIL_TOKEN_ENCRYPTION_KEY` | Integração de leitura de notificações Pix por Gmail, quando habilitada. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Login Google opcional de clientes. |
| `TRUST_PROXY_HOPS` | Saltos de proxy confiáveis, somente após validação da topologia. |

## Banco de dados e SQL manual

A aplicação não executa `CREATE`, `ALTER`, `DROP` ou migrations no arranque. Qualquer alteração de schema deve ser revisada, aplicada manualmente no TiDB Cloud e validada antes de publicar código que dependa dela.

O script de segurança e conformidade da Etapa 1 está em:

`sql/stage1-security-compliance.sql`

Ele prepara tabelas para sessões administrativas revogáveis, desafios OTP persistentes, auditoria, dados alimentares por produto, lotes, snapshots alimentares por item de pedido e registos de escolhas de privacidade. O script deve ser aplicado manualmente uma única vez; não o adicione ao comando de start.

Antes de executar qualquer SQL:
1. Faça backup e confirme o banco selecionado.
2. Confira se a coluna/tabelas já existem.
3. Aplique o script em janela controlada.
4. Valide as tabelas e índices no `INFORMATION_SCHEMA`.
5. Só então publique código que dependa dessas estruturas.

## Acesso administrativo e perfis

O login administrativo exige senha e OTP enviado ao e-mail cadastrado. Os desafios são persistidos com validade de cinco minutos e limite de tentativas. Sessões são armazenadas por hash do identificador JWT, verificadas no backend e revogadas no logout ou em alterações de perfil.

Perfis:
- **Proprietário:** acesso integral, incluindo contas e permissões administrativas.
- **Gerente:** gestão comercial e operacional, sem gestão de perfis administrativos.
- **Atendimento:** consulta e atendimento de pedidos e ocorrências de entrega.
- **Produção:** consulta da fila operacional e atividades de produção autorizadas.

A autorização é aplicada no backend; ocultar um botão no frontend não substitui a validação da rota. A versão inicial do SQL adicionou a coluna com perfil Proprietário para compatibilidade. Como o script já foi executado, execute manualmente apenas o último `ALTER TABLE` acrescentado ao final do arquivo para que novas contas tenham perfil padrão Atendimento; não reexecute o script inteiro. Administradores existentes continuam como Proprietário até serem reclassificados. Revise a lista e atribua explicitamente o perfil correto a cada pessoa antes de liberar o deploy. Não mantenha contas de atendimento ou produção com perfil Proprietário.

## Pagamentos Pix

A loja aceita exclusivamente Pix Nubank PJ. A criação do pedido gera a cobrança pendente; não há confirmação automática de pagamento por retorno do navegador.

A confirmação é manual e exige:
- conferência do crédito no extrato da conta PJ;
- referência do pagamento;
- valor exato do pedido;
- identificação do administrador responsável;
- revisão explícita de pagamentos expirados.

O fluxo usa transação, bloqueio `SELECT ... FOR UPDATE`, validação de estado e resposta HTTP 409 para impedir confirmação duplicada ou concorrente. Não remova nem contorne `confirmed_by`, `confirmed_at`, `confirmed_amount` ou `payment_recorded_at`.

## Segurança, dados e conformidade

- As respostas de API são configuradas para `Cache-Control: no-store`.
- CSRF valida origem e Fetch Metadata; integrações sem cookies devem usar autenticação própria.
- Upload de imagens tem limite de tamanho, assinatura de arquivo, dimensão máxima e limite de concorrência.
- A auditoria administrativa registra ações de criação, edição, exclusão e operações administrativas sem gravar senhas, tokens ou OTP.
- Dados de ingredientes, alergênicos, contato cruzado, glúten, lactose, quantidade, conservação e validade devem ser revisados pela produção antes da divulgação.
- Lotes e snapshots alimentares são registros operacionais; a aplicação não calcula automaticamente validade nem declara ausência de alergênicos.
- A matriz de bases legais e retenção está em `src/public/legal.html`. Prazos e bases precisam ser confirmados por assessoria jurídica e contabilidade conforme as operações efetivas.

## Verificações

```bash
npm run check
npm test
npm audit
```

O CI executa verificações automatizadas a cada push/PR. Antes de publicar, valide os testes, logs e comportamento em staging com banco isolado.

## Operação e rollback

- Verifique `GET /health`, login administrativo, cardápio, criação de pedido, consulta de pedidos e confirmação manual Pix.
- Confira logs por `X-Request-Id`; não copie tokens, códigos OTP ou segredos para logs ou chamados.
- Em falha de deploy, use o histórico do Hostless para retornar ao último deployment saudável.
- Antes de reverter código que depende de schema novo, confirme compatibilidade. Não reverta banco automaticamente nem remova dados de auditoria/pagamentos sem plano revisado.

## Limitações importantes

- A criação de tabelas e alterações de schema nunca deve ocorrer no startup.
- Não há gateway de cartão ou Mercado Pago: o meio de pagamento é Pix Nubank PJ com confirmação manual.
- O ambiente de produção deve permanecer dentro do limite de memória de 256 MB; evite processamento simultâneo de imagens, buffers grandes e consultas que carreguem BLOBs em relatórios.
- A aplicação não substitui validação jurídica, contábil ou técnica de rotulagem e segurança alimentar.
