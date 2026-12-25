import request from "supertest";
import { describe, expect, it } from "vitest";
import type { AiProvider } from "../src/ai/provider.js";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/auth/security.js";
import { loadConfig } from "../src/config.js";
import type { MatchFacts } from "../src/domain/ask.js";
import type { WsServerMessage } from "../src/domain/types.js";
import {
  InMemoryRateLimiter,
  InMemoryRealtimeBus,
  MemoryStore
} from "../src/store/memoryStore.js";

async function waitFor<T>(
  check: () => T | Promise<T>,
  label: string,
  timeoutMs = 2000
): Promise<NonNullable<T>> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value as NonNullable<T>;
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${label}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function summaryHighlights(
  facts: MatchFacts,
  innings: 1 | 2
): [string, string, string] {
  const inn = innings === 2 && facts.innings2 ? facts.innings2 : facts.innings1;
  return [
    `${inn.team} scored ${inn.runs}/${inn.wickets} in ${inn.overs} overs.`,
    `Innings ${innings} closed at seq ${facts.asOfSeq} with target ${facts.target ?? 0}.`,
    `Match status when written: ${facts.status}.`
  ];
}

describe("Demo summary visibility across cycle resets", () => {
  it("keeps completed-cycle summaries retrievable and cycle-labelled after the demo auto-resets", async () => {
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

    await store.ensureSeedData({
      email: "admin@krikbuzz.local",
      passwordHash: await hashPassword("test-fixture-admin-pw"),
      name: "Match Admin"
    });

    // Hold the final-ball commentary and the innings-2 summary so the test can
    // force the demo cycle reset to happen between commit, facts building, and
    // the summary write. The old code fetched the match after the reset and
    // queried /summary only for the new cycle.
    let commentaryHeld = false;
    let releaseCommentary: (() => void) | null = null;
    let releasedCommentary = false;
    let summaryHeld = false;
    let releaseSummary: (() => void) | null = null;
    let releasedSummary = false;
    let innings2Facts: MatchFacts | null = null;

    const aiProvider: AiProvider = {
      async generateBallCommentary(ball) {
        if (
          !releasedCommentary &&
          ball.cycle === 1 &&
          ball.innings === 2 &&
          ball.scoreSnapshot.runs >= 8
        ) {
          await new Promise<void>((resolve) => {
            releaseCommentary = () => {
              releasedCommentary = true;
              resolve();
            };
            commentaryHeld = true;
          });
        }
        return "Stub commentary.";
      },
      async generateInningsHighlights(facts, innings) {
        if (innings === 2 && !releasedSummary) {
          innings2Facts = facts;
          await new Promise<void>((resolve) => {
            releaseSummary = () => {
              releasedSummary = true;
              resolve();
            };
            summaryHeld = true;
          });
        }
        return { highlights: summaryHighlights(facts, innings), source: "fallback" };
      },
      async answerMatchQuestion() {
        return { answer: "Stub answer.", grounded: false };
      },
      async moderateChat() {
        return { allowed: true, reason: null };
      }
    };

    const events: WsServerMessage[] = [];
    bus.subscribe("demo", (event) => events.push(event));

    const app = createApp({ config, store, bus, rateLimiter, aiProvider });
    const admin = await request(app)
      .post("/api/auth/login")
      .send({ email: "admin@krikbuzz.local", password: "test-fixture-admin-pw" });
    expect(admin.status).toBe(200);
    const token = admin.body.token as string;

    const simulate = async (body: Record<string, unknown>) => {
      const res = await request(app)
        .post("/api/matches/demo/simulate")
        .set("Authorization", `Bearer ${token}`)
        .send(body);
      expect(res.status).toBe(201);
      return res;
    };

    try {
      // Cycle 1, innings 1: 6 runs then 10 wickets -> 6 all out in 1.5 overs, target 7.
      await simulate({ runsBatter: 6 });
      for (let i = 0; i < 10; i += 1) {
        await simulate({ runsBatter: 0, isWicket: true, dismissalType: "bowled" });
      }
      await waitFor(
        async () =>
          (await store.getInningsSummaries({ matchId: "demo", cycle: 1, innings: 1 })).length === 1,
        "cycle 1 innings 1 summary"
      );

      const midCycle = await request(app).get("/api/matches/demo/summary");
      expect(midCycle.status).toBe(200);
      expect(midCycle.body).toMatchObject({
        matchId: "demo",
        cycle: 1,
        currentCycle: 1,
        isCurrentCycle: true,
        availableCycles: [1]
      });
      expect(midCycle.body.summaries).toHaveLength(1);
      expect(midCycle.body.summaries[0]).toMatchObject({ cycle: 1, innings: 1, source: "fallback" });

      // Cycle 1, innings 2: 4 + 4 chases the target of 7 on the second ball.
      const chaseFirst = await simulate({ runsBatter: 4 });
      expect(chaseFirst.body.match.status).toBe("live");
      expect(chaseFirst.body.match.currentInnings).toBe(2);

      const chaseWon = await simulate({ runsBatter: 4 });
      expect(chaseWon.body.match.status).toBe("completed");
      expect(chaseWon.body.match.target).toBe(7);
      expect(chaseWon.body.match.currentInnings).toBe(2);
      expect(chaseWon.body.ball.cycle).toBe(1);
      const finalSeq = chaseWon.body.ball.seq as number;

      await waitFor(() => commentaryHeld, "final-ball commentary to start");

      // Demo auto-reset: the next delivery advances to cycle 2 before the
      // cycle 1 innings 2 summary has been written.
      const rollover = await simulate({ runsBatter: 1 });
      expect(rollover.body.ball.cycle).toBe(2);
      expect(rollover.body.match.cycle).toBe(2);
      expect(rollover.body.match.currentInnings).toBe(1);

      // The completed innings-1 summary from cycle 1 stays visible and is
      // clearly labelled as belonging to an earlier cycle.
      const afterReset = await request(app).get("/api/matches/demo/summary");
      expect(afterReset.status).toBe(200);
      expect(afterReset.body).toMatchObject({
        matchId: "demo",
        cycle: 1,
        currentCycle: 2,
        isCurrentCycle: false,
        availableCycles: [1]
      });
      expect(afterReset.body.summaries).toHaveLength(1);
      expect(afterReset.body.summaries[0]).toMatchObject({ cycle: 1, innings: 1 });

      const explicitNewCycle = await request(app).get("/api/matches/demo/summary?cycle=2");
      expect(explicitNewCycle.status).toBe(200);
      expect(explicitNewCycle.body).toMatchObject({
        matchId: "demo",
        cycle: 2,
        currentCycle: 2,
        isCurrentCycle: true,
        availableCycles: [1]
      });
      expect(explicitNewCycle.body.summaries).toEqual([]);

      // Let the delayed post-commit AI path continue after the reset.
      expect(releaseCommentary).not.toBeNull();
      releaseCommentary!();
      await waitFor(() => summaryHeld, "innings 2 summary generation to start after reset");

      // Facts for the summary must describe the completed cycle 1 match, not
      // the freshly reset cycle 2 match state.
      expect(innings2Facts).not.toBeNull();
      expect(innings2Facts!.status).toBe("completed");
      expect(innings2Facts!.currentInnings).toBe(2);
      expect(innings2Facts!.target).toBe(7);
      expect(innings2Facts!.asOfSeq).toBe(finalSeq);
      expect(innings2Facts!.innings2?.runs).toBe(8);

      // Nothing from the pending summary has been mislabelled as cycle 2.
      const stillNoCycle2 = await request(app).get("/api/matches/demo/summary?cycle=2");
      expect(stillNoCycle2.body.summaries).toEqual([]);

      expect(releaseSummary).not.toBeNull();
      releaseSummary!();
      await waitFor(
        async () =>
          (await store.getInningsSummaries({ matchId: "demo", cycle: 1, innings: 2 })).length === 1,
        "cycle 1 innings 2 summary"
      );

      const afterLateSummary = await request(app).get("/api/matches/demo/summary");
      expect(afterLateSummary.status).toBe(200);
      expect(afterLateSummary.body).toMatchObject({
        matchId: "demo",
        cycle: 1,
        currentCycle: 2,
        isCurrentCycle: false,
        availableCycles: [1]
      });
      expect(afterLateSummary.body.summaries.map((s: { innings: number }) => s.innings)).toEqual([
        1, 2
      ]);
      for (const summary of afterLateSummary.body.summaries as Array<{ cycle: number }>) {
        expect(summary.cycle).toBe(1);
      }
      expect(afterLateSummary.body.summaries[1]).toMatchObject({ cycle: 1, innings: 2, asOfSeq: finalSeq });
      expect(afterLateSummary.body.summaries[1].highlights[0]).toContain("8/0");
      expect(afterLateSummary.body.summaries[1].highlights[2]).toContain("completed");

      const explicitOldInnings2 = await request(app).get(
        "/api/matches/demo/summary?cycle=1&innings=2"
      );
      expect(explicitOldInnings2.status).toBe(200);
      expect(explicitOldInnings2.body.cycle).toBe(1);
      expect(explicitOldInnings2.body.summaries).toHaveLength(1);
      expect(explicitOldInnings2.body.summaries[0]).toMatchObject({
        cycle: 1,
        innings: 2,
        asOfSeq: finalSeq
      });

      // The live summary event carries its cycle so clients can tell a late
      // cycle 1 summary apart from the now-current cycle 2.
      const summaryEvents = events.filter(
        (event): event is Extract<WsServerMessage, { type: "innings_summary" }> =>
          event.type === "innings_summary"
      );
      expect(summaryEvents.map((event) => [event.cycle, event.innings])).toEqual([
        [1, 1],
        [1, 2]
      ]);

      // Once cycle 2 produces its own summary, the default view moves to the
      // new cycle while cycle 1 remains available at ?cycle=1 unchanged.
      for (let i = 0; i < 10; i += 1) {
        await simulate({ runsBatter: 0, isWicket: true, dismissalType: "bowled" });
      }
      await waitFor(
        async () =>
          (await store.getInningsSummaries({ matchId: "demo", cycle: 2, innings: 1 })).length === 1,
        "cycle 2 innings 1 summary"
      );

      const latest = await request(app).get("/api/matches/demo/summary");
      expect(latest.status).toBe(200);
      expect(latest.body).toMatchObject({
        matchId: "demo",
        cycle: 2,
        currentCycle: 2,
        isCurrentCycle: true,
        availableCycles: [1, 2]
      });
      expect(latest.body.summaries).toHaveLength(1);
      expect(latest.body.summaries[0]).toMatchObject({ cycle: 2, innings: 1 });

      const cycle1Again = await request(app).get("/api/matches/demo/summary?cycle=1");
      expect(cycle1Again.status).toBe(200);
      expect(cycle1Again.body).toMatchObject({
        matchId: "demo",
        cycle: 1,
        currentCycle: 2,
        isCurrentCycle: false,
        availableCycles: [1, 2]
      });
      expect(cycle1Again.body.summaries.map((s: { innings: number }) => s.innings)).toEqual([1, 2]);
      expect(cycle1Again.body.summaries[1].asOfSeq).toBe(finalSeq);
      expect(cycle1Again.body.summaries[1].highlights[0]).toContain("8/0");

      expect((await request(app).get("/api/matches/demo/summary?cycle=0")).status).toBe(400);
      expect((await request(app).get("/api/matches/demo/summary?cycle=abc")).status).toBe(400);
      expect((await request(app).get("/api/matches/demo/summary?innings=3")).status).toBe(400);
      expect((await request(app).get("/api/matches/does-not-exist/summary")).status).toBe(404);
    } finally {
      releaseCommentary?.();
      releaseSummary?.();
      await bus.close();
      await rateLimiter.close();
      await store.close();
    }
  });

  it("MemoryStore selects the latest cycle with summaries while keeping explicit cycles separate", async () => {
    const store = new MemoryStore();
    await store.ensureSeedData(null);

    const saved1 = await store.saveInningsSummary({
      matchId: "demo",
      cycle: 1,
      innings: 2,
      highlights: ["Old cycle one", "Old cycle two", "Old cycle three"],
      asOfSeq: 13,
      source: "fallback"
    });
    expect(saved1.cycle).toBe(1);

    await store.saveInningsSummary({
      matchId: "demo",
      cycle: 2,
      innings: 1,
      highlights: ["New cycle one", "New cycle two", "New cycle three"],
      asOfSeq: 24,
      source: "llm"
    });

    expect(await store.listSummaryCycles("demo")).toEqual([1, 2]);

    const latest = await store.getInningsSummaries({ matchId: "demo" });
    expect(latest).toHaveLength(1);
    expect(latest[0]).toMatchObject({ cycle: 2, innings: 1, asOfSeq: 24, source: "llm" });

    const cycle1 = await store.getInningsSummaries({ matchId: "demo", cycle: 1 });
    expect(cycle1).toHaveLength(1);
    expect(cycle1[0]).toMatchObject({ cycle: 1, innings: 2, asOfSeq: 13, source: "fallback" });

    // The innings filter applies within the selected latest cycle, so cycle 2
    // being latest (and having no innings 2 yet) yields an empty list.
    expect(await store.getInningsSummaries({ matchId: "demo", innings: 2 })).toEqual([]);
    expect(await store.getInningsSummaries({ matchId: "demo", cycle: 1, innings: 1 })).toEqual([]);
    expect(await store.getInningsSummaries({ matchId: "other" })).toEqual([]);
    expect(await store.listSummaryCycles("other")).toEqual([]);

    await store.close();
  });
});
