import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createAiProvider } from "../src/ai/provider.js";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/auth/security.js";
import { loadConfig } from "../src/config.js";
import {
  InMemoryRateLimiter,
  InMemoryRealtimeBus,
  MemoryStore
} from "../src/store/memoryStore.js";

async function setupTestApp() {
  const config = loadConfig({
    NODE_ENV: "test",
    STORAGE_DRIVER: "memory",
    JWT_SECRET: "test-secret-with-more-than-32-characters-ok",
    DEMO_SIMULATOR_ENABLED: "false",
    AI_PROVIDER: "none"
  });
  const store = new MemoryStore();
  const bus = new InMemoryRealtimeBus();
  const rateLimiter = new InMemoryRateLimiter();
  const aiProvider = createAiProvider(config);

  await store.ensureSeedData({
    email: "admin@krikbuzz.local",
    passwordHash: await hashPassword("test-fixture-admin-pw"),
    name: "Match Admin"
  });

  const app = createApp({ config, store, bus, rateLimiter, aiProvider });
  return { app, store, bus, rateLimiter };
}

describe("Backend reliability polish", () => {
  let ctx: Awaited<ReturnType<typeof setupTestApp>>;

  beforeEach(async () => {
    ctx = await setupTestApp();
  });

  async function adminToken(): Promise<string> {
    const admin = await request(ctx.app)
      .post("/api/auth/login")
      .send({ email: "admin@krikbuzz.local", password: "test-fixture-admin-pw" });
    expect(admin.status).toBe(200);
    return admin.body.token as string;
  }

  async function simulate(
    token: string,
    body: Record<string, unknown>
  ): Promise<request.Response> {
    return request(ctx.app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${token}`)
      .send(body);
  }

  async function ask(question: string) {
    const res = await request(ctx.app)
      .post("/api/matches/demo/ask")
      .send({ question });
    expect(res.status).toBe(200);
    return res.body as { answer: string; grounded: boolean; asOfSeq: number };
  }

  it("returns structured 413 and 400 errors for oversized bodies and malformed URL encoding", async () => {
    const huge = await request(ctx.app)
      .post("/api/matches/demo/ask")
      .send({ question: "x".repeat(70_000) });
    expect(huge.status).toBe(413);
    expect(huge.body).toEqual({
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: "Request body is too large."
      }
    });

    const malformed = await request(ctx.app).get("/api/matches/%E0%A4%A");
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("scopes Ask answers to the team named in the question", async () => {
    const token = await adminToken();

    // Innings 1: Bengaluru bat. V. Kohli scores 4, then one wide, then all out.
    expect((await simulate(token, { runsBatter: 4 })).status).toBe(201);
    expect(
      (await simulate(token, { runsBatter: 0, extrasType: "wide", runsExtras: 1 })).status
    ).toBe(201);

    // Mumbai have not batted yet, so team-specific questions must refuse.
    const mumbaiTopBefore = await ask("Who is the top scorer for Mumbai XI?");
    expect(mumbaiTopBefore.grounded).toBe(false);
    expect(mumbaiTopBefore.answer).toContain("Mumbai XI");

    const mumbaiScoreBefore = await ask("What is Mumbai XI's score?");
    expect(mumbaiScoreBefore.grounded).toBe(false);
    expect(mumbaiScoreBefore.answer).toContain("Mumbai XI");

    const bengaluruTop = await ask("Who is the top scorer for Bengaluru XI?");
    expect(bengaluruTop.grounded).toBe(true);
    expect(bengaluruTop.answer).toContain("V. Kohli");
    expect(bengaluruTop.answer).toContain("4 runs");

    for (let w = 0; w < 10; w += 1) {
      const res = await simulate(token, {
        runsBatter: 0,
        isWicket: true,
        dismissalType: "bowled"
      });
      expect(res.status).toBe(201);
    }

    // Innings 1 is over; Mumbai are 0/0 at the start of the chase.
    const matchRes = await request(ctx.app).get("/api/matches/demo");
    expect(matchRes.body.match.currentInnings).toBe(2);

    const currentScore = await ask("What is the score?");
    expect(currentScore.grounded).toBe(true);
    expect(currentScore.answer).toContain("Mumbai XI are 0/0");

    const bengaluruScore = await ask("What is Bengaluru XI's score?");
    expect(bengaluruScore.grounded).toBe(true);
    expect(bengaluruScore.answer).toContain("Bengaluru XI are 5/10");

    const bengaluruExtras = await ask("How many extras did Bengaluru XI have?");
    expect(bengaluruExtras.grounded).toBe(true);
    expect(bengaluruExtras.answer).toContain("Bengaluru XI have 1 extras in innings 1");

    const lastWicket = await ask("Who got the last wicket?");
    expect(lastWicket.grounded).toBe(true);
    expect(lastWicket.answer).toContain("No wickets have fallen yet for Mumbai XI");

    // Mumbai bowled in innings 1; Bengaluru have not bowled yet in innings 2.
    const mumbaiBowler = await ask("Who is the best bowler for Mumbai XI?");
    expect(mumbaiBowler.grounded).toBe(true);
    expect(mumbaiBowler.answer).toContain("wickets for");

    const bengaluruBowler = await ask("Who is the best bowler for Bengaluru XI?");
    expect(bengaluruBowler.grounded).toBe(false);
    expect(bengaluruBowler.answer).toContain("Bengaluru XI");
  });

  it("returns 404 NOT_FOUND when subscribing push notifications for an unknown match", async () => {
    const res = await request(ctx.app)
      .post("/api/push/subscribe")
      .send({
        matchId: "no-such-match",
        subscription: {
          endpoint: "https://fcm.googleapis.com/fcm/send/unknown-match-endpoint",
          keys: { p256dh: "p256dh-key", auth: "auth-key" }
        }
      });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });
});
