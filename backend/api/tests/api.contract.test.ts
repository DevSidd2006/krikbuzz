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

describe("Krikbuzz API contracts", () => {
  let ctx: Awaited<ReturnType<typeof setupTestApp>>;

  beforeEach(async () => {
    ctx = await setupTestApp();
  });

  it("returns { status: ok } from GET /api/health", async () => {
    const res = await request(ctx.app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("enforces server-side fan role on signup and protects admin simulate route", async () => {
    const signup = await request(ctx.app)
      .post("/api/auth/signup")
      .send({
        email: "fan@example.com",
        password: "password123",
        name: "Priya M.",
        role: "admin"
      });
    expect(signup.status).toBe(201);
    expect(signup.body.user.role).toBe("fan");
    expect(typeof signup.body.token).toBe("string");

    const dup = await request(ctx.app)
      .post("/api/auth/signup")
      .send({ email: "fan@example.com", password: "password123", name: "Dup" });
    expect(dup.status).toBe(409);

    const me = await request(ctx.app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${signup.body.token}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe("fan@example.com");

    const unauthSim = await request(ctx.app).post("/api/matches/demo/simulate").send({});
    expect(unauthSim.status).toBe(401);

    const fanSim = await request(ctx.app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${signup.body.token}`)
      .send({});
    expect(fanSim.status).toBe(403);

    const badLogin = await request(ctx.app)
      .post("/api/auth/login")
      .send({ email: "admin@krikbuzz.local", password: "wrong" });
    expect(badLogin.status).toBe(401);

    const adminLogin = await request(ctx.app)
      .post("/api/auth/login")
      .send({ email: "admin@krikbuzz.local", password: "test-fixture-admin-pw" });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.user.role).toBe("admin");

    const adminSim = await request(ctx.app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminLogin.body.token}`)
      .send({ runsBatter: 4 });
    expect(adminSim.status).toBe(201);
    expect(adminSim.body.ball.seq).toBe(1);
    expect(adminSim.body.ball.runsTotal).toBe(4);
  });

  it("handles predictions locking, concurrent duplicate prevention, scoring, and leaderboard", async () => {
    const fan1 = await request(ctx.app)
      .post("/api/auth/signup")
      .send({ email: "priya@example.com", password: "password123", name: "Priya M." });
    const fan2 = await request(ctx.app)
      .post("/api/auth/signup")
      .send({ email: "rohan@example.com", password: "password123", name: "Rohan K." });
    const admin = await request(ctx.app)
      .post("/api/auth/login")
      .send({ email: "admin@krikbuzz.local", password: "test-fixture-admin-pw" });

    // Concurrent duplicate picks for over 1 -> only 1 succeeds
    const [p1a, p1b] = await Promise.all([
      request(ctx.app)
        .post("/api/matches/demo/predictions")
        .set("Authorization", `Bearer ${fan1.body.token}`)
        .send({ innings: 1, over: 1, bucket: "6-10" }),
      request(ctx.app)
        .post("/api/matches/demo/predictions")
        .set("Authorization", `Bearer ${fan1.body.token}`)
        .send({ innings: 1, over: 1, bucket: "11+" })
    ]);
    const statuses = [p1a.status, p1b.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const p2 = await request(ctx.app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${fan2.body.token}`)
      .send({ innings: 1, over: 1, bucket: "11+" });
    expect(p2.status).toBe(201);

    // Bowl first ball of over 1 -> locks over 1 predictions
    await request(ctx.app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${admin.body.token}`)
      .send({ runsBatter: 4 });

    const lateFan = await request(ctx.app)
      .post("/api/auth/signup")
      .send({ email: "late@example.com", password: "password123", name: "Late" });
    const latePick = await request(ctx.app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${lateFan.body.token}`)
      .send({ innings: 1, over: 1, bucket: "6-10" });
    expect(latePick.status).toBe(409);

    // Complete over 1 with 8 total runs -> bucket "6-10"
    for (const runs of [1, 1, 0, 2, 0]) {
      await request(ctx.app)
        .post("/api/matches/demo/simulate")
        .set("Authorization", `Bearer ${admin.body.token}`)
        .send({ runsBatter: runs });
    }

    const lb = await request(ctx.app)
      .get("/api/matches/demo/leaderboard")
      .set("Authorization", `Bearer ${fan1.body.token}`);
    expect(lb.status).toBe(200);
    expect(lb.body.entries.length).toBe(2);
    expect(lb.body.entries[0].name).toBe("Priya M.");
    expect(lb.body.entries[0].points).toBe(10);
    expect(lb.body.entries[1].name).toBe("Rohan K.");
    expect(lb.body.entries[1].points).toBe(3);
  });

  it("enforces 5/10s rate limit and HTTP 422 moderation on chat", async () => {
    const fan = await request(ctx.app)
      .post("/api/auth/signup")
      .send({ email: "chatfan@example.com", password: "password123", name: "Chat Fan" });

    const abuse = await request(ctx.app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${fan.body.token}`)
      .send({ text: "You are a fucking idiot" });
    expect(abuse.status).toBe(422);

    for (let i = 1; i <= 5; i += 1) {
      const ok = await request(ctx.app)
        .post("/api/matches/demo/chat")
        .set("Authorization", `Bearer ${fan.body.token}`)
        .send({ text: `Great shot #${i}` });
      expect(ok.status).toBe(201);
    }

    const sixth = await request(ctx.app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${fan.body.token}`)
      .send({ text: "Sixth message" });
    expect(sixth.status).toBe(429);
    expect(sixth.headers["retry-after"]).toBeDefined();

    const sixthAbuse = await request(ctx.app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${fan.body.token}`)
      .send({ text: "You are an asshole" });
    expect(sixthAbuse.status).toBe(429);

    const history = await request(ctx.app).get("/api/matches/demo/chat");
    expect(history.status).toBe(200);
    expect(history.body.messages).toHaveLength(5);
  });

  it("grounds Ask the match answers in stored match data and refuses unknown questions", async () => {
    const admin = await request(ctx.app)
      .post("/api/auth/login")
      .send({ email: "admin@krikbuzz.local", password: "test-fixture-admin-pw" });

    await request(ctx.app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${admin.body.token}`)
      .send({ runsBatter: 6 });
    await request(ctx.app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${admin.body.token}`)
      .send({ runsBatter: 1 });

    const topScorer = await request(ctx.app)
      .post("/api/matches/demo/ask")
      .send({ question: "Who is the top scorer?" });
    expect(topScorer.status).toBe(200);
    expect(topScorer.body.grounded).toBe(true);
    expect(topScorer.body.answer).toContain("R. Sharma");
    expect(topScorer.body.answer).toContain("7 runs");

    const weather = await request(ctx.app)
      .post("/api/matches/demo/ask")
      .send({ question: "Will it rain in Mumbai tomorrow?" });
    expect(weather.status).toBe(200);
    expect(weather.body.grounded).toBe(false);
    expect(weather.body.answer.toLowerCase()).toContain("not available");

    const ballsSince1 = await request(ctx.app).get("/api/matches/demo/balls?since=1");
    expect(ballsSince1.status).toBe(200);
    expect(ballsSince1.body.balls).toHaveLength(1);
    expect(ballsSince1.body.balls[0].seq).toBe(2);

    for (let ball = 0; ball < 4; ball += 1) {
      await request(ctx.app)
        .post("/api/matches/demo/simulate")
        .set("Authorization", `Bearer ${admin.body.token}`)
        .send({ runsBatter: 0 });
    }
    const historicalScore = await request(ctx.app)
      .post("/api/matches/demo/ask")
      .send({ question: "What was India's score after 1 over?" });
    expect(historicalScore.body.grounded).toBe(true);
    expect(historicalScore.body.answer).toContain("India were 7/0 after 1 over");

    const playerRuns = await request(ctx.app)
      .post("/api/matches/demo/ask")
      .send({ question: "How many runs did R. Sharma score?" });
    expect(playerRuns.body.grounded).toBe(true);
    expect(playerRuns.body.answer).toContain("R. Sharma scored 7 runs");

    const scorecard = await request(ctx.app).get("/api/matches/demo");
    expect(scorecard.body.match.scorecard[0].overRunsByNumber[1]).toBe(7);
  });

  it("voids mid-over predictions on innings end, builds summary, rolls demo cycle with monotonic seq, and handles push subs", async () => {
    const fan = await request(ctx.app)
      .post("/api/auth/signup")
      .send({ email: "cycle@example.com", password: "password123", name: "Cycle Fan" });
    const admin = await request(ctx.app)
      .post("/api/auth/login")
      .send({ email: "admin@krikbuzz.local", password: "test-fixture-admin-pw" });

    // Predict over 2 of innings 1 before it starts
    const pred = await request(ctx.app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${fan.body.token}`)
      .send({ innings: 1, over: 2, bucket: "6-10" });
    expect(pred.status).toBe(201);

    const predListBefore = await request(ctx.app)
      .get("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${fan.body.token}`);
    expect(predListBefore.status).toBe(200);
    expect(predListBefore.body.openOver.over).toBe(1);

    // 6 runs + 5 wickets in over 1 (6 legal balls), then 5 wickets in over 2 (ends mid-over at 1.5)
    await request(ctx.app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${admin.body.token}`)
      .send({ runsBatter: 6 });
    for (let w = 0; w < 5; w += 1) {
      await request(ctx.app)
        .post("/api/matches/demo/simulate")
        .set("Authorization", `Bearer ${admin.body.token}`)
        .send({ runsBatter: 0, isWicket: true, dismissalType: "bowled" });
    }
    for (let w = 0; w < 5; w += 1) {
      await request(ctx.app)
        .post("/api/matches/demo/simulate")
        .set("Authorization", `Bearer ${admin.body.token}`)
        .send({ runsBatter: 0, isWicket: true, dismissalType: "bowled" });
    }

    // Check innings transition + target + full scorecard metadata
    const matchRes = await request(ctx.app).get("/api/matches/demo");
    expect(matchRes.status).toBe(200);
    expect(matchRes.body.match.currentInnings).toBe(2);
    expect(matchRes.body.match.target).toBe(7);
    expect(matchRes.body.match.toss).toEqual({
      winnerCode: "IND",
      winnerName: "India",
      decision: "bat",
      summary: "India won the toss and elected to bat"
    });
    expect(matchRes.body.match.result).toBeNull();
    expect(matchRes.body.match.playingXI.team1.players).toHaveLength(11);
    expect(matchRes.body.match.playingXI.team2.players).toHaveLength(11);
    expect(matchRes.body.match.scorecard).toHaveLength(2);
    expect(matchRes.body.match.scorecard[0].innings).toBe(1);
    expect(matchRes.body.match.scorecard[0].runs).toBe(6);
    expect(matchRes.body.match.scorecard[0].wickets).toBe(10);
    expect(matchRes.body.match.scorecard[0].fallOfWickets).toHaveLength(10);
    expect(matchRes.body.match.scorecard[0].fallOfWickets[0].wicketNumber).toBe(1);
    expect(matchRes.body.match.scorecard[0].fallOfWickets[9].score).toBe("6/10");
    expect(matchRes.body.match.scorecard[0].yetToBat).toHaveLength(0);
    expect(matchRes.body.match.scorecard[0].bowlers.length).toBeGreaterThanOrEqual(1);
    expect(matchRes.body.match.scorecard[1].innings).toBe(2);
    expect(matchRes.body.match.scorecard[1].yetToBat).toHaveLength(9);
    expect(matchRes.body.match.innings2Score).toMatchObject({
      teamCode: "AUS",
      teamName: "Australia",
      runs: 0,
      wickets: 0,
      overs: "0.0"
    });

    // Check over 2 prediction was voided since innings 1 ended mid-over 2
    const predListAfter = await request(ctx.app)
      .get("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${fan.body.token}`);
    expect(predListAfter.body.myPredictions[0].status).toBe("void");

    // Allow async innings summary microtask to flush and verify G2 endpoint
    await new Promise((r) => setTimeout(r, 40));
    const summary = await request(ctx.app).get("/api/matches/demo/summary?innings=1");
    expect(summary.status).toBe(200);
    expect(summary.body.summaries).toHaveLength(1);
    expect(summary.body.summaries[0].highlights).toHaveLength(3);

    // Chase target in innings 2 (4 + 4 = 8 >= 7) -> match completes
    await request(ctx.app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${admin.body.token}`)
      .send({ runsBatter: 4 });
    const winningSim = await request(ctx.app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${admin.body.token}`)
      .send({ runsBatter: 4 });
    expect(winningSim.body.match.status).toBe("completed");
    expect(winningSim.body.result).toEqual({
      outcome: "win",
      winnerCode: "AUS",
      winnerName: "Australia",
      winBy: "wickets",
      margin: 10,
      ballsRemaining: 118,
      summary: "Australia won by 10 wickets (118 balls remaining)"
    });
    const lastSeqBeforeRollover = winningSim.body.ball.seq as number;

    const completedMatchRes = await request(ctx.app).get("/api/matches/demo");
    expect(completedMatchRes.status).toBe(200);
    expect(completedMatchRes.body.match.result).toEqual(winningSim.body.result);
    const completedListRes = await request(ctx.app).get("/api/matches");
    expect(completedListRes.status).toBe(200);
    expect(completedListRes.body.matches[0].result).toEqual(winningSim.body.result);
    expect(completedListRes.body.matches[0].toss).toEqual({
      winnerCode: "IND",
      winnerName: "India",
      decision: "bat",
      summary: "India won the toss and elected to bat"
    });

    // Next simulated delivery on demo rolls to cycle 2 with seq strictly increasing
    const rollover = await request(ctx.app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${admin.body.token}`)
      .send({ runsBatter: 1 });
    expect(rollover.status).toBe(201);
    expect(rollover.body.ball.cycle).toBe(2);
    expect(rollover.body.ball.seq).toBe(lastSeqBeforeRollover + 1);

    const listRes = await request(ctx.app).get("/api/matches");
    expect(listRes.status).toBe(200);
    expect(listRes.body.matches[0].id).toBe("demo");

    const sub = await request(ctx.app)
      .post("/api/push/subscribe")
      .send({
        matchId: "demo",
        subscription: {
          endpoint: "https://fcm.googleapis.com/fcm/send/example-endpoint",
          keys: { p256dh: "p256dh-key", auth: "auth-key" }
        }
      });
    expect(sub.status).toBe(201);

    const unsub = await request(ctx.app)
      .delete("/api/push/subscribe")
      .send({ endpoint: "https://fcm.googleapis.com/fcm/send/example-endpoint" });
    expect(unsub.status).toBe(200);
  });

  it("scopes match and innings leaderboards to the current cycle without changing all-time scope", async () => {
    const signup = (email: string, name: string) =>
      request(ctx.app).post("/api/auth/signup").send({ email, password: "password123", name });
    const fanA = await signup("cycle-a@example.com", "Cycle A");
    const fanB = await signup("cycle-b@example.com", "Cycle B");
    const fanC = await signup("cycle-c@example.com", "Cycle C");
    const admin = await request(ctx.app)
      .post("/api/auth/login")
      .send({ email: "admin@krikbuzz.local", password: "test-fixture-admin-pw" });

    const pick = (token: string, bucket: string) =>
      request(ctx.app)
        .post("/api/matches/demo/predictions")
        .set("Authorization", `Bearer ${token}`)
        .send({ innings: 1, over: 1, bucket });

    const bowlOver = async (runs: number[]) => {
      for (const r of runs) {
        const sim = await request(ctx.app)
          .post("/api/matches/demo/simulate")
          .set("Authorization", `Bearer ${admin.body.token}`)
          .send({ runsBatter: r });
        expect(sim.status).toBe(201);
      }
    };

    // Cycle 1 over 1 scores 8 ("6-10"): A exact = 10, B and C adjacent = 3.
    expect((await pick(fanA.body.token, "6-10")).status).toBe(201);
    expect((await pick(fanB.body.token, "11+")).status).toBe(201);
    expect((await pick(fanC.body.token, "0-5")).status).toBe(201);
    await bowlOver([1, 1, 2, 1, 1, 2]);

    const cycle1 = await request(ctx.app)
      .get("/api/matches/demo/leaderboard?scope=match")
      .set("Authorization", `Bearer ${fanA.body.token}`);
    expect(cycle1.status).toBe(200);
    expect(cycle1.body.entries).toHaveLength(3);
    expect(cycle1.body.entries[0]).toMatchObject({
      rank: 1,
      name: "Cycle A",
      points: 10,
      exactCount: 1,
      predictionsCount: 1
    });

    // Cycle 2: C does not predict again; A and B settle over 1 for 12 ("11+").
    const rolled = await ctx.store.resetDemoCycle("demo");
    expect(rolled.cycle).toBe(2);
    expect((await pick(fanA.body.token, "11+")).status).toBe(201);
    expect((await pick(fanB.body.token, "6-10")).status).toBe(201);
    await bowlOver([2, 2, 2, 2, 2, 2]);

    const matchScope = await request(ctx.app)
      .get("/api/matches/demo/leaderboard?scope=match")
      .set("Authorization", `Bearer ${fanA.body.token}`);
    expect(matchScope.status).toBe(200);
    expect(matchScope.body.entries).toHaveLength(2);
    expect(matchScope.body.entries[0]).toMatchObject({
      rank: 1,
      name: "Cycle A",
      points: 10,
      exactCount: 1,
      predictionsCount: 1
    });
    expect(matchScope.body.entries[1]).toMatchObject({
      rank: 2,
      name: "Cycle B",
      points: 3,
      exactCount: 0,
      predictionsCount: 1
    });
    expect(matchScope.body.entries.some((e: { name: string }) => e.name === "Cycle C")).toBe(false);
    expect(matchScope.body.currentUser).toMatchObject({ name: "Cycle A", points: 10 });

    const inningsScope = await request(ctx.app)
      .get("/api/matches/demo/leaderboard?scope=innings&innings=1")
      .set("Authorization", `Bearer ${fanC.body.token}`);
    expect(inningsScope.status).toBe(200);
    expect(inningsScope.body.entries.map((e: { name: string }) => e.name)).toEqual([
      "Cycle A",
      "Cycle B"
    ]);
    // C only has a settled pick from cycle 1, so it is not ranked in the current cycle.
    expect(inningsScope.body.currentUser).toBeNull();

    // All-time scope still aggregates settled predictions across cycles.
    const allScope = await request(ctx.app)
      .get("/api/matches/demo/leaderboard?scope=all")
      .set("Authorization", `Bearer ${fanC.body.token}`);
    expect(allScope.status).toBe(200);
    expect(allScope.body.entries).toHaveLength(3);
    expect(allScope.body.entries[0]).toMatchObject({
      name: "Cycle A",
      points: 20,
      exactCount: 2,
      predictionsCount: 2
    });
    expect(allScope.body.entries[1]).toMatchObject({
      name: "Cycle B",
      points: 6,
      exactCount: 0,
      predictionsCount: 2
    });
    expect(allScope.body.entries[2]).toMatchObject({
      name: "Cycle C",
      points: 3,
      exactCount: 0,
      predictionsCount: 1
    });
    expect(allScope.body.currentUser).toMatchObject({ name: "Cycle C", points: 3, rank: 3 });
  });

  it("serves GET /api/matches from a version-keyed cache and refreshes after ball, cycle, and filter changes", async () => {
    const admin = await request(ctx.app)
      .post("/api/auth/login")
      .send({ email: "admin@krikbuzz.local", password: "test-fixture-admin-pw" });
    const token = admin.body.token;

    const originalGetCycleBalls = ctx.store.getCycleBalls.bind(ctx.store);
    let ballReads = 0;
    ctx.store.getCycleBalls = async (matchId, cycle) => {
      ballReads += 1;
      return originalGetCycleBalls(matchId, cycle);
    };

    try {
      // Concurrent cold requests coalesce into one cycle read.
      const cold = await Promise.all(
        Array.from({ length: 5 }, () => request(ctx.app).get("/api/matches"))
      );
      for (const res of cold) {
        expect(res.status).toBe(200);
        expect(res.body.matches).toHaveLength(1);
        expect(res.body.matches[0].battingTeam).toMatchObject({
          code: "IND",
          runs: 0,
          overs: "0.0"
        });
        expect(res.body.matches[0].lastSeq).toBe(0);
      }
      expect(ballReads).toBe(1);

      // Same match version -> cache hit, no cycle read.
      const repeated = await request(ctx.app).get("/api/matches");
      expect(repeated.status).toBe(200);
      expect(repeated.body.matches[0].lastSeq).toBe(0);
      expect(ballReads).toBe(1);

      // A new ball increments lastSeq -> one recomputation with the updated score.
      const sim = await request(ctx.app)
        .post("/api/matches/demo/simulate")
        .set("Authorization", `Bearer ${token}`)
        .send({ runsBatter: 4 });
      expect(sim.status).toBe(201);

      // Count only GET /api/matches reads from here; the simulator itself also
      // reads the current cycle before appending.
      ballReads = 0;
      const afterBall = await request(ctx.app).get("/api/matches");
      expect(afterBall.status).toBe(200);
      expect(afterBall.body.matches[0].lastSeq).toBe(1);
      expect(afterBall.body.matches[0].battingTeam).toMatchObject({
        code: "IND",
        runs: 4,
        wickets: 0,
        overs: "0.1",
        runRate: 24
      });
      expect(ballReads).toBe(1);

      const repeatedAfterBall = await request(ctx.app).get("/api/matches");
      expect(repeatedAfterBall.body).toEqual(afterBall.body);
      expect(ballReads).toBe(1);

      // A cycle reset invalidates the cached item and resets the displayed score.
      await ctx.store.resetDemoCycle("demo");
      ballReads = 0;
      const afterReset = await request(ctx.app).get("/api/matches");
      expect(afterReset.status).toBe(200);
      expect(afterReset.body.matches[0].battingTeam).toMatchObject({
        code: "IND",
        runs: 0,
        wickets: 0,
        overs: "0.0",
        runRate: 0
      });
      expect(afterReset.body.matches[0].lastSeq).toBe(1);
      expect(ballReads).toBe(1);

      const live = await request(ctx.app).get("/api/matches?status=live");
      expect(live.status).toBe(200);
      expect(live.body.matches).toHaveLength(1);
      expect(ballReads).toBe(1);
    } finally {
      ctx.store.getCycleBalls = originalGetCycleBalls;
    }
  });

  it("handles run_out outBatterRole for non-striker and striker with null FOW bowler credit, and truthful caught dismissal", async () => {
    const admin = await request(ctx.app)
      .post("/api/auth/login")
      .send({ email: "admin@krikbuzz.local", password: "test-fixture-admin-pw" });
    const token = admin.body.token;

    // Reject outBatterRole on non-run_out dismissal
    const bad = await request(ctx.app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${token}`)
      .send({ runsBatter: 0, isWicket: true, dismissalType: "bowled", outBatterRole: "non_striker" });
    expect(bad.status).toBe(400);

    // Non-striker run out
    const ro1 = await request(ctx.app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${token}`)
      .send({ runsBatter: 0, isWicket: true, dismissalType: "run_out", outBatterRole: "non_striker" });
    expect(ro1.status).toBe(201);
    expect(ro1.body.ball.outBatter).toBe("Y. Jaiswal");

    // Striker run out (R. Sharma stays on strike after Y. Jaiswal is run out)
    const ro2 = await request(ctx.app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${token}`)
      .send({ runsBatter: 0, isWicket: true, dismissalType: "run_out", outBatterRole: "striker" });
    expect(ro2.status).toBe(201);
    expect(ro2.body.ball.outBatter).toBe("R. Sharma");

    // Caught dismissal (no fielder data recorded -> must not credit bowler as catcher)
    const caught = await request(ctx.app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${token}`)
      .send({ runsBatter: 0, isWicket: true, dismissalType: "caught" });
    expect(caught.status).toBe(201);

    const detail = await request(ctx.app).get("/api/matches/demo");
    expect(detail.status).toBe(200);
    const sc = detail.body.match.scorecard[0];
    expect(sc.fallOfWickets[0]).toMatchObject({
      wicketNumber: 1,
      batter: "Y. Jaiswal",
      dismissalType: "run_out",
      bowler: null
    });
    expect(sc.fallOfWickets[1]).toMatchObject({
      wicketNumber: 2,
      batter: "R. Sharma",
      dismissalType: "run_out",
      bowler: null
    });
    expect(sc.fallOfWickets[2]).toMatchObject({
      wicketNumber: 3,
      dismissalType: "caught",
      bowler: "M. Starc"
    });
    expect(sc.bowlers[0].wickets).toBe(1);
    const caughtBatter = sc.batters.find((b: { name: string }) => b.name === caught.body.ball.outBatter);
    expect(caughtBatter.dismissal).toBe("caught b M. Starc");
  });
});
