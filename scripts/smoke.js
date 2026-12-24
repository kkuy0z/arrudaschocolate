const base = String(process.argv[2] || process.env.SMOKE_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const checks = [
  ["/health", 200],
  ["/", 200],
  ["/cardapio.html", 200],
  ["/legal.html", 200],
  ["/sitemap.xml", 200],
  ["/api/storefront/me", 401],
];
(async () => {
  let failed = false;
  for (const [route, expected] of checks) {
    try {
      const response = await fetch(base + route, { redirect: "manual" });
      const ok = response.status === expected;
      console.log(JSON.stringify({ route, expected, actual: response.status, ok }));
      if (!ok) failed = true;
    } catch (error) {
      console.error(JSON.stringify({ route, error: error.name }));
      failed = true;
    }
  }
  if (failed) process.exitCode = 1;
})();
