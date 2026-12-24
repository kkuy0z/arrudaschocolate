/**
 * Arruda's Chocolates — monitor de avisos Pix do Nubank.
 * Configure PIX_WEBHOOK_URL e PIX_WEBHOOK_SECRET nas propriedades do script.
 * O segredo deve ser igual ao PIX_EMAIL_WEBHOOK_SECRET do Render.
 */
const CONFIG = {
  SENDER: "todomundo@nubank.com.br",
  LABEL: "PixProcessado",
  REVIEW_LABEL: "PixRevisaoManual",
  SEARCH: 'from:(todomundo@nubank.com.br) {subject:pix subject:transferência subject:transferencia} -label:PixProcessado -label:PixRevisaoManual',
  MAX_THREADS: 30
};

function setupPixMonitor() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty("PIX_WEBHOOK_URL") || !props.getProperty("PIX_WEBHOOK_SECRET")) {
    throw new Error("Configure PIX_WEBHOOK_URL e PIX_WEBHOOK_SECRET nas propriedades do script.");
  }
  let label = GmailApp.getUserLabelByName(CONFIG.LABEL);
  if (!label) label = GmailApp.createLabel(CONFIG.LABEL);
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === "scanPixEmails").forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("scanPixEmails").timeBased().everyMinutes(1).create();
}

function scanPixEmails() {
  const props = PropertiesService.getScriptProperties();
  const url = props.getProperty("PIX_WEBHOOK_URL");
  const secret = props.getProperty("PIX_WEBHOOK_SECRET");
  if (!url || !secret) throw new Error("URL ou segredo não configurado.");

  let label = GmailApp.getUserLabelByName(CONFIG.LABEL);
  if (!label) label = GmailApp.createLabel(CONFIG.LABEL);
  const threads = GmailApp.search(CONFIG.SEARCH, 0, CONFIG.MAX_THREADS);

  threads.forEach(thread => {
    const labels = thread.getLabels().map(item => item.getName());
    if (labels.includes(CONFIG.LABEL) || labels.includes(CONFIG.REVIEW_LABEL)) return;

    const messages = thread.getMessages();
    for (let index = 0; index < messages.length; index += 1) {
      const message = messages[index];
      const from = extractEmail(message.getFrom());
      if (from !== CONFIG.SENDER) continue;

      const authResults = message.getHeader("Authentication-Results") || "";
      if (!hasTrustedAuthentication(authResults)) {
        console.warn("Pix email sem autenticação SPF/DKIM/DMARC válida. ID " + message.getId());
        continue;
      }

      const parsed = parsePixEmail(message);
      if (!parsed) {
        let reviewLabel = GmailApp.getUserLabelByName(CONFIG.REVIEW_LABEL);
        if (!reviewLabel) reviewLabel = GmailApp.createLabel(CONFIG.REVIEW_LABEL);
        thread.addLabel(reviewLabel);
        console.warn("Pix email marcado para revisão: extração ambígua. ID " + message.getId());
        break;
      }

      const payload = {
        email_message_id: message.getId(),
        sender_email: from,
        authentication_results: authResults,
        amount: parsed.amount,
        payer_name: parsed.payerName,
        received_at: message.getDate().toISOString(),
        subject: message.getSubject()
      };

      const response = UrlFetchApp.fetch(url, {
        method: "post",
        contentType: "application/json",
        headers: { "X-Pix-Email-Secret": secret },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });
      const status = response.getResponseCode();
      if (status >= 200 && status < 300) {
        thread.addLabel(label);
      } else {
        console.error("Webhook Pix retornou HTTP " + status + " para mensagem " + message.getId());
      }
      break;
    }
  });
