const BASE = "http://localhost:4000";
const results = [];
const startAll = Date.now();

function bench(label, fn) {
  return async () => {
    const t0 = Date.now();
    let status, body, error;
    try {
      const res = await fn();
      status = res.status;
      body = res.body;
    } catch (e) {
      status = null;
      error = e.message;
      body = {};
    }
    const elapsed = Date.now() - t0;
    results.push({ label, status, elapsed, body, error });
    console.log(`${label.padEnd(40)} | ${status ?? "ERR"} | ${elapsed.toString().padStart(4)}ms | ${error ?? JSON.stringify(body).slice(0, 120)}`);
  };
}

async function api(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: { "content-type": "application/json", ...opts.headers }
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

async function main() {
  const { status, body: matchBody } = await api("/api/matches/demo");
  const match = matchBody.matches?.[0] ?? matchBody;
  console.log("Match state:", match.status, "seq", match.lastSeq, "innings", match.currentInnings, "target", match.target);

  const email = `ai-bench-${Date.now()}@krikbuzz.test`;
  await api("/api/auth/signup", { method: "POST", body: JSON.stringify({ email, password: "bench-password", name: "AI Bench User" }) });
  const { body: login } = await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password: "bench-password" }) });
  const token = login.token;
  const authHeaders = { authorization: `Bearer ${token}` };

  await bench("ask: grounded top scorer", async () => api("/api/matches/demo/ask", {
    method: "POST", body: JSON.stringify({ question: "Who is the top scorer?" })
  }))();

  await bench("ask: grounded score", async () => api("/api/matches/demo/ask", {
    method: "POST", body: JSON.stringify({ question: "What is the current score?" })
  }))();

  await bench("ask: grounded last wicket", async () => api("/api/matches/demo/ask", {
    method: "POST", body: JSON.stringify({ question: "What was the last wicket?" })
  }))();

  await bench("ask: refusal weather", async () => api("/api/matches/demo/ask", {
    method: "POST", body: JSON.stringify({ question: "Will it rain in Mumbai tomorrow?" })
  }))();

  await bench("ask: LLM batting style", async () => api("/api/matches/demo/ask", {
    method: "POST", body: JSON.stringify({ question: "Describe F. Du Plessis's batting approach" })
  }))();

  await bench("chat: benign", async () => api("/api/matches/demo/chat", {
    method: "POST", headers: authHeaders, body: JSON.stringify({ text: "Great cover drive!" })
  }))();

  await bench("chat: severe abuse (baseline block)", async () => api("/api/matches/demo/chat", {
    method: "POST", headers: authHeaders, body: JSON.stringify({ text: "You are a fucking idiot" })
  }))();

  await bench("chat: borderline abuse (LLM decides)", async () => api("/api/matches/demo/chat", {
    method: "POST", headers: authHeaders, body: JSON.stringify({ text: "You suck at cricket" })
  }))();

  await bench("chat: hate speech (baseline block)", async () => api("/api/matches/demo/chat", {
    method: "POST", headers: authHeaders, body: JSON.stringify({ text: "Go die in a fire" })
  }))();

  const adminEmail = process.env.ADMIN_EMAIL ?? "admin@krikbuzz.local";
  const adminPassword = process.env.ADMIN_PASSWORD;
  const { body: adminLogin } = adminPassword
    ? await api("/api/auth/login", {
        method: "POST", body: JSON.stringify({ email: adminEmail, password: adminPassword })
      })
    : { body: {} };
  if (adminLogin.token) {
    await bench("simulate+commentary: 6 runs", async () => api("/api/matches/demo/simulate", {
      method: "POST", headers: { authorization: `Bearer ${adminLogin.token}` }, body: JSON.stringify({ runsBatter: 6 })
    }))();
  } else {
    console.log("Admin login failed or ADMIN_PASSWORD unset — skipping commentary test via simulate");
  }

  const total = Date.now() - startAll;
  console.log(`\nTOTAL: ${results.length} AI checks in ${total}ms`);
  const fails = results.filter((r) => (r.status ?? 0) >= 400 || (r.status === null && !r.error?.includes("401")));
  console.log(`Passed: ${results.length - fails.length}, Failed/errors: ${fails.length}`);
  for (const f of fails) console.log(`  FAIL: ${f.label} -> ${f.error ?? f.status}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
