const base = String(process.env.INTEGRATION_BASE_URL || "").replace(/\/+$/, "");
const customerSession = process.env.INTEGRATION_CUSTOMER_SESSION_COOKIE || "";
const adminToken = process.env.INTEGRATION_ADMIN_TOKEN || "";
if (!base || !customerSession || !adminToken) {
  console.error("Defina INTEGRATION_BASE_URL, INTEGRATION_CUSTOMER_SESSION_COOKIE (valor do cookie HttpOnly arruda_customer_session) e INTEGRATION_ADMIN_TOKEN para um staging isolado.");
  process.exit(2);
}
const host = new URL(base).hostname.toLowerCase();
if (host === "arrudaschocolates.com.br" || host === "www.arrudaschocolates.com.br" || host === "arrudas-chocolates.onrender.com") {
  console.error("O teste integrado não pode executar no domínio de produção.");
  process.exit(2);
}
async function request(route, { token, customer = false, method = "GET", body } = {}) {
  const response = await fetch(base + route, {
    method,
    headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...(customer ? { Cookie: "arruda_customer_session=" + encodeURIComponent(customerSession) } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(method + " " + route + " → " + response.status + ": " + (data.erro || "resposta inesperada"));
  return data;
}
(async () => {
  const config = await request("/api/storefront/config");
  if (config.testMode !== true) throw new Error("Ambiente não está em PAYMENT_MODE=mock. Nenhum pedido foi criado.");
  const products = await request("/api/produtos");
  if (!Array.isArray(products) || !products.length) throw new Error("Staging não possui produto disponível para o teste.");
  const productId = Number(process.env.INTEGRATION_TEST_PRODUCT_ID || products[0].id);
  const orderResult = await request("/api/storefront/orders", {
    customer: true, method: "POST",
    body: { itens: [{ produto_id: productId, quantidade: 1 }], tipo_entrega: "retirada", metodo: "pix", observacoes: "TESTE AUTOMATIZADO — ambiente mock, sem cobrança real." },
  });
  const order = orderResult.pedido;
  if (!order?.id || !order?.codigo) throw new Error("A API não retornou os dados do pedido de teste.");
  console.log("1/6 pedido criado:", order.codigo, "status:", order.status);
  const payment = await request("/api/storefront/testing/payments/" + encodeURIComponent(order.codigo) + "/status", {
    customer: true, method: "POST", body: { status: "processed" },
  });
  if (payment.simulated !== true) throw new Error("A confirmação de pagamento não foi simulada.");
  console.log("2/6 pagamento mock confirmado.");
  const stages = ["em_producao", "pronto", "saiu_entrega", "concluido"];
  for (let i = 0; i < stages.length; i++) {
    await request("/api/admin/pedidos/" + order.id + "/status", {
      token: adminToken, method: "PATCH", body: { status: stages[i] },
    });
    const current = await request("/api/storefront/orders/" + encodeURIComponent(order.codigo), { customer: true });
    if (current.pedido?.status !== stages[i]) throw new Error("Status divergente: esperado " + stages[i] + ", recebido " + current.pedido?.status);
    console.log((i + 3) + "/6 status validado:", stages[i]);
  }
  console.log("Fluxo integrado concluído. Pedido de teste preservado no banco de staging:", order.codigo);
})().catch(error => {
  console.error("Falha no teste integrado:", error.message);
  process.exitCode = 1;
});
