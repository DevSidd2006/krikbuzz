import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { WebSocket } from "ws";

const db = process.env.DATABASE_URL;
const redis = process.env.REDIS_URL;
assert(db && redis, "Set DATABASE_URL and REDIS_URL for local integration.");
const processes = [];
const basePort = 4301;

async function start(port) {
  const child = spawn(process.execPath, ["dist/server.js"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: "development",
      STORAGE_DRIVER: "postgres",
      DATABASE_URL: db,
      REDIS_URL: redis,
      AI_PROVIDER: "none",
      DEMO_SIMULATOR_ENABLED: "false",
      ADMIN_EMAIL: "local-integration@krikbuzz.test",
      ADMIN_PASSWORD: "local-integration-password"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  processes.push(child);
  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`API exited: ${stderr}`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (response.ok) return child;
    } catch {}
    await delay(100);
  }
  throw new Error(`API did not become healthy: ${stderr}`);
}

async function stop(child) {
  if (child.exitCode !== null) return;
  child.kill("SIGTERM");
  for (let i = 0; i < 30 && child.exitCode === null; i++) await delay(100);
  if (child.exitCode === null) child.kill("SIGKILL");
}

async function api(port, path, options = {}) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    ...options,
    headers: { "content-type": "application/json", ...options.headers }
  });
  const body = await response.json();
  return { status: response.status, body };
}

async function connect(port, since) {
  const url = `ws://127.0.0.1:${port}/ws?matchId=demo${since === undefined ? "" : `&since=${since}`}`;
  const ws = new WebSocket(url);
  const messages = [];
  ws.on("message", (raw) => messages.push(JSON.parse(raw.toString())));
  await new Promise((resolve, reject) => { ws.once("open", resolve); ws.once("error", reject); });
  return { ws, messages };
}

async function waitFor(check, label) {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await delay(50);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

try {
  const first = await start(basePort);
  await start(basePort + 1);
  const login = await api(basePort, "/api/auth/login", {
    method: "POST", body: JSON.stringify({ email: "local-integration@krikbuzz.test", password: "local-integration-password" })
  });
  assert.equal(login.status, 200);
  const token = login.body.token;
  const fanEmail = `local-${Date.now()}@krikbuzz.test`;
  const signup = await api(basePort, "/api/auth/signup", {
    method: "POST", body: JSON.stringify({ email: fanEmail, password: "local-test-password", name: "Local Fan" })
  });
  assert.equal(signup.status, 201);
  const initial = await api(basePort, "/api/matches/demo");
  const seq = initial.body.match.lastSeq;
  const prediction = await api(basePort, "/api/matches/demo/predictions", {
    method: "POST", headers: { authorization: `Bearer ${signup.body.token}` },
    body: JSON.stringify({ innings: initial.body.match.currentInnings, over: initial.body.match.openPredictionOver.over, bucket: "6-10" })
  });
  assert.equal(prediction.status, 201, JSON.stringify(prediction.body));
  const otherInstance = await connect(basePort + 1);
  const ball = await api(basePort, "/api/matches/demo/simulate", {
    method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ runsBatter: 4 })
  });
  assert.equal(ball.status, 201, JSON.stringify(ball.body));
  await waitFor(() => otherInstance.messages.some((m) => m.type === "ball" && m.seq === seq + 1), "Redis cross-instance ball");
  otherInstance.ws.close();
  await stop(first);
  await start(basePort);
  const after = await api(basePort, "/api/matches/demo");
  assert.equal(after.body.match.lastSeq, seq + 1);
  const predictions = await api(basePort, "/api/matches/demo/predictions", { headers: { authorization: `Bearer ${signup.body.token}` } });
  assert.equal(predictions.status, 200);
  assert(predictions.body.myPredictions.some((p) => p.id === prediction.body.prediction.id));
  const replay = await connect(basePort, seq);
  await waitFor(() => replay.messages.some((m) => m.type === "replay_complete"), "replay completion");
  assert.deepEqual(replay.messages.filter((m) => m.type === "ball").map((m) => m.seq), [seq + 1]);
  replay.ws.close();
  console.log(JSON.stringify({ status: "PASS", postgresPersistence: true, predictionPersistence: true, redisCrossInstance: true, wsReplay: true, seq: seq + 1 }));
} finally {
  await Promise.all(processes.map(stop));
}
