import assert from "node:assert/strict";
import { WebSocket } from "ws";

const httpBase = requiredUrl("HTTP_BASE_URL");
const wsBase = new URL(
  process.env.WS_BASE_URL ?? httpBase.href.replace(/^http/, "ws").replace(/\/$/, "")
);
const adminEmail = required("ADMIN_EMAIL");
const adminPassword = required("ADMIN_PASSWORD");
const matchId = process.env.MATCH_ID?.trim() || "demo";
const clientCount = integerEnv("CLIENT_COUNT", 50, 1, 100);
const slaMs = integerEnv("SLA_MS", 1000, 100, 30_000);

assertPublicTransport(httpBase, wsBase);

function required(name) {
  const value = process.env[name]?.trim();
  assert(value, `${name} is required.`);
  return value;
}

function requiredUrl(name) {
  const value = required(name);
  const url = new URL(value);
  url.pathname = url.pathname.replace(/\/$/, "");
  return url;
}

function integerEnv(name, fallback, min, max) {
  const raw = process.env[name];
  const value = raw === undefined ? fallback : Number(raw);
  assert(Number.isInteger(value) && value >= min && value <= max, `${name} must be ${min}-${max}.`);
  return value;
}

function assertPublicTransport(httpUrl, websocketUrl) {
  const localHosts = new Set(["127.0.0.1", "localhost", "::1"]);
  const local = localHosts.has(httpUrl.hostname) && localHosts.has(websocketUrl.hostname);
  if (!local) {
    assert.equal(httpUrl.protocol, "https:", "Public HTTP_BASE_URL must use HTTPS.");
    assert.equal(websocketUrl.protocol, "wss:", "Public WS_BASE_URL must use WSS.");
  }
}

function endpoint(base, path) {
  return new URL(path.replace(/^\//, ""), `${base.href.replace(/\/$/, "")}/`).href;
}

async function requestJson(path, options = {}) {
  const response = await fetch(endpoint(httpBase, path), {
    ...options,
    headers: { "content-type": "application/json", ...options.headers }
  });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body };
}

function connect(since) {
  const url = new URL(wsBase);
  url.searchParams.set("matchId", matchId);
  url.searchParams.set("since", String(since));
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    const waiters = new Set();
    const fail = (error) => {
      for (const waiter of waiters) waiter.reject(error);
      waiters.clear();
    };
    ws.on("message", (raw) => {
      const message = JSON.parse(raw.toString());
      messages.push({ message, receivedAt: Date.now() });
      for (const waiter of [...waiters]) {
        if (waiter.predicate(messages)) {
          clearTimeout(waiter.timer);
          waiters.delete(waiter);
          waiter.resolve();
        }
      }
    });
    ws.once("error", reject);
    ws.once("open", () => {
      resolve({
        ws,
        messages,
        waitFor(predicate, timeoutMs = 10_000) {
          if (predicate(messages)) return Promise.resolve();
          return new Promise((resolveWait, rejectWait) => {
            const waiter = {
              predicate,
              resolve: resolveWait,
              reject: rejectWait,
              timer: setTimeout(() => {
                waiters.delete(waiter);
                rejectWait(new Error("Timed out waiting for WebSocket message."));
              }, timeoutMs)
            };
            waiters.add(waiter);
          });
        }
      });
    });
    ws.once("close", () => fail(new Error("WebSocket closed before the check completed.")));
  });
}

async function simulate(token, runsBatter) {
  const response = await requestJson(`/api/matches/${encodeURIComponent(matchId)}/simulate`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify({ runsBatter })
  });
  assert.equal(response.status, 201, `Simulate failed with HTTP ${response.status}.`);
  assert(Number.isInteger(response.body.ball?.seq), "Simulate response did not contain ball.seq.");
  return response.body.ball.seq;
}

function closeSocket(ws) {
  if (ws.readyState === WebSocket.CLOSED) return Promise.resolve();
  return new Promise((resolve) => {
    ws.once("close", resolve);
    ws.close();
    setTimeout(() => {
      if (ws.readyState !== WebSocket.CLOSED) ws.terminate();
    }, 1000).unref();
  });
}

const sockets = [];
try {
  const login = await requestJson("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: adminEmail, password: adminPassword })
  });
  assert.equal(login.status, 200, `Admin login failed with HTTP ${login.status}.`);
  assert.equal(login.body.user?.role, "admin", "The supplied account is not an admin.");
  const token = login.body.token;

  const detail = await requestJson(`/api/matches/${encodeURIComponent(matchId)}`);
  assert.equal(detail.status, 200, `Match lookup failed with HTTP ${detail.status}.`);
  const startSeq = detail.body.match?.lastSeq;
  assert(Number.isInteger(startSeq), "Match response did not contain match.lastSeq.");

  const clients = await Promise.all(Array.from({ length: clientCount }, () => connect(startSeq)));
  sockets.push(...clients.map((client) => client.ws));
  await Promise.all(
    clients.map((client) =>
      client.waitFor((messages) => messages.some(({ message }) => message.type === "replay_complete"))
    )
  );

  const fanoutStartedAt = Date.now();
  const fanoutSeq = await simulate(token, 1);
  await Promise.all(
    clients.map((client) =>
      client.waitFor(
        (messages) => messages.some(({ message }) => message.type === "ball" && message.seq === fanoutSeq),
        slaMs
      )
    )
  );
  const latencies = clients
    .map((client) =>
      client.messages.find(({ message }) => message.type === "ball" && message.seq === fanoutSeq)?.receivedAt
    )
    .map((receivedAt) => receivedAt - fanoutStartedAt)
    .sort((a, b) => a - b);
  const maxLatencyMs = latencies.at(-1);
  const p95LatencyMs = latencies[Math.max(0, Math.ceil(latencies.length * 0.95) - 1)];
  assert(maxLatencyMs < slaMs, `Fan-out exceeded SLA: ${maxLatencyMs}ms >= ${slaMs}ms.`);

  const disconnected = clients[0];
  await closeSocket(disconnected.ws);
  const missedSeqs = [];
  for (const runs of [2, 3, 4]) missedSeqs.push(await simulate(token, runs));

  const reconnect = await connect(fanoutSeq);
  sockets.push(reconnect.ws);
  await reconnect.waitFor(
    (messages) => messages.some(({ message }) => message.type === "replay_complete")
  );
  const replayComplete = reconnect.messages.find(({ message }) => message.type === "replay_complete")?.message;
  const replaySeqs = reconnect.messages
    .filter(({ message }) => message.type === "ball" && message.seq <= replayComplete.lastSeq)
    .map(({ message }) => message.seq);
  const expectedReplaySeqs = Array.from(
    { length: replayComplete.lastSeq - fanoutSeq },
    (_, index) => fanoutSeq + index + 1
  );
  assert.deepEqual(replaySeqs, expectedReplaySeqs, "Reconnect replay was missing, duplicated, or reordered.");
  assert(missedSeqs.every((seq) => replaySeqs.includes(seq)), "Triggered balls were absent from replay.");

  const liveSeq = await simulate(token, 1);
  await reconnect.waitFor(
    (messages) => messages.some(({ message }) => message.type === "ball" && message.seq === liveSeq)
  );
  const orderedSeqs = reconnect.messages
    .filter(({ message }) => message.type === "ball" && message.seq <= liveSeq)
    .map(({ message }) => message.seq);
  const expectedOrderedSeqs = Array.from(
    { length: liveSeq - fanoutSeq },
    (_, index) => fanoutSeq + index + 1
  );
  assert.deepEqual(orderedSeqs, expectedOrderedSeqs, "Live delivery did not follow replay in order.");

  console.log(
    JSON.stringify({
      status: "PASS",
      clients: clientCount,
      slaMs,
      p95LatencyMs,
      maxLatencyMs,
      replayedSeqs: missedSeqs,
      liveSeq
    })
  );
} finally {
  await Promise.allSettled(sockets.map(closeSocket));
}
