// Portable read-only smoke check for a running Krikbuzz API.
// Usage: node infra/scripts/smoke-check.mjs [baseUrl]
// Example: node infra/scripts/smoke-check.mjs http://127.0.0.1:4000

const baseUrl = (process.argv[2] ?? process.env.API_BASE_URL ?? "http://127.0.0.1:4000").replace(/\/+$/, "");
const checkRealMatches = process.env.CHECK_REAL_MATCHES === "true";

async function fetchJson(path, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}${path}`, { signal: controller.signal });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, ok: res.ok, json, text };
  } finally {
    clearTimeout(timer);
  }
}

let failed = false;

function record(label, ok, detail) {
  const tag = ok ? "PASS" : "FAIL";
  console.log(`[${tag}] ${label}: ${detail}`);
  if (!ok) failed = true;
}

try {
  const health = await fetchJson("/api/health");
  record(
    "GET /api/health",
    health.status === 200 && health.json?.status === "ok",
    `HTTP ${health.status} body=${health.text.slice(0, 120)}`
  );

  const ready = await fetchJson("/api/ready");
  if (ready.status === 404) {
    record("GET /api/ready", false, "HTTP 404 (server may be running an older build before /api/ready was added)");
  } else {
    const dbOk = ready.json?.checks?.database === "ok";
    const ss = ready.json?.checks?.sportscore;
    const ssDetail = ss
      ? `sportscore enabled=${ss.enabled} used24h=${ss.requestsUsed24h}/${ss.requestBudget24h} cooldown=${ss.cooldownActive}`
      : "sportscore=null";
    record(
      "GET /api/ready",
      ready.status === 200 && ready.json?.status === "ready" && dbOk,
      `HTTP ${ready.status} status=${ready.json?.status} db=${ready.json?.checks?.database} ${ssDetail}`
    );
  }

  if (checkRealMatches) {
    const real = await fetchJson("/api/real-matches");
    const count = Array.isArray(real.json?.matches) ? real.json.matches.length : -1;
    record(
      "GET /api/real-matches",
      real.status === 200 && count >= 0,
      `HTTP ${real.status} matches=${count} stale=${Boolean(real.json?.stale)}`
    );
  }
} catch (err) {
  record("Smoke check request", false, err instanceof Error ? err.message : String(err));
}

if (failed) {
  process.exit(1);
}
