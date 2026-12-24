import crypto from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runMigrations } from "../src/store/migrate.js";
import { PgStore } from "../src/store/pgStore.js";

// Opt-in real-PostgreSQL test. Run with PG_TEST_DATABASE_URL set to a disposable
// or local test database; normal `npm test` skips this file.
const pgTestUrl = process.env.PG_TEST_DATABASE_URL?.trim() || "";

describe.skipIf(!pgTestUrl)("PgStore leaderboard cycle isolation", () => {
  let pool: Pool;
  let store: PgStore;
  let matchId: string;
  const userIds: string[] = [];

  beforeAll(async () => {
    pool = new Pool({ connectionString: pgTestUrl });
    await runMigrations(pool);
    store = new PgStore(pool);
    matchId = `pg-lb-${crypto.randomUUID()}`;
    await pool.query(
      `INSERT INTO matches (
        id, title, format, max_overs, status, cycle, current_innings,
        team1_code, team1_name, team2_code, team2_name, target, last_seq
      ) VALUES ($1, 'Pg Leaderboard Cycle', 'T20', 20, 'live', 1, 1,
        'BLR', 'Bengaluru XI', 'MUM', 'Mumbai XI', NULL, 0);`,
      [matchId]
    );
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query("DELETE FROM matches WHERE id = $1;", [matchId]);
    if (userIds.length > 0) {
      await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[]);", [userIds]);
    }
    await pool.end();
  });

  it("filters match and innings scopes to the current cycle while keeping all-time totals", async () => {
    const tag = crypto.randomUUID().slice(0, 8);
    const fanA = await store.createUser({
      email: `pg-lb-a-${tag}@krikbuzz.test`,
      name: "Pg Cycle A",
      passwordHash: "test-hash",
      role: "fan"
    });
    const fanB = await store.createUser({
      email: `pg-lb-b-${tag}@krikbuzz.test`,
      name: "Pg Cycle B",
      passwordHash: "test-hash",
      role: "fan"
    });
    const fanC = await store.createUser({
      email: `pg-lb-c-${tag}@krikbuzz.test`,
      name: "Pg Cycle C",
      passwordHash: "test-hash",
      role: "fan"
    });
    userIds.push(fanA.id, fanB.id, fanC.id);

    const predict = async (
      userId: string,
      cycle: number,
      innings: 1 | 2,
      bucket: "0-5" | "6-10" | "11+"
    ) => {
      const prediction = await store.createPrediction({
        matchId,
        cycle,
        userId,
        innings,
        over: 1,
        bucket
      });
      expect(prediction.status).toBe("open");
    };

    const settle = async (
      cycle: number,
      innings: 1 | 2,
      actualRuns: number,
      actualBucket: "0-5" | "6-10" | "11+"
    ) => {
      const settled = await store.settleOverPredictions({
        matchId,
        cycle,
        innings,
        over: 1,
        actualRuns,
        actualBucket
      });
      expect(settled).toBeGreaterThan(0);
    };

    // Cycle 1: innings 1 -> A exact 10, B adjacent 3; innings 2 -> A exact 10, C adjacent 3.
    await predict(fanA.id, 1, 1, "6-10");
    await predict(fanB.id, 1, 1, "11+");
    await predict(fanA.id, 1, 2, "0-5");
    await predict(fanC.id, 1, 2, "6-10");
    await settle(1, 1, 8, "6-10");
    await settle(1, 2, 4, "0-5");

    // Cycle 2: C does not predict; innings 1 -> A exact 10, B adjacent 3;
    // innings 2 -> A exact 10, B adjacent 3.
    const reset = await store.resetDemoCycle(matchId);
    expect(reset.cycle).toBe(2);
    await predict(fanA.id, 2, 1, "11+");
    await predict(fanB.id, 2, 1, "6-10");
    await predict(fanA.id, 2, 2, "6-10");
    await predict(fanB.id, 2, 2, "11+");
    await settle(2, 1, 12, "11+");
    await settle(2, 2, 8, "6-10");

    const matchBoard = await store.getLeaderboard({
      matchId,
      scope: "match",
      limit: 10,
      currentUserId: fanA.id
    });
    expect(matchBoard.entries).toEqual([
      {
        rank: 1,
        userId: fanA.id,
        name: "Pg Cycle A",
        points: 20,
        exactCount: 2,
        predictionsCount: 2
      },
      {
        rank: 2,
        userId: fanB.id,
        name: "Pg Cycle B",
        points: 6,
        exactCount: 0,
        predictionsCount: 2
      }
    ]);
    expect(matchBoard.currentUser).toEqual(matchBoard.entries[0]);

    const matchBoardForC = await store.getLeaderboard({
      matchId,
      scope: "match",
      limit: 10,
      currentUserId: fanC.id
    });
    expect(matchBoardForC.entries.map((e) => e.userId)).toEqual([fanA.id, fanB.id]);
    expect(matchBoardForC.currentUser).toBeNull();

    const innings1 = await store.getLeaderboard({
      matchId,
      scope: "innings",
      innings: 1,
      limit: 10
    });
    expect(innings1.entries).toEqual([
      {
        rank: 1,
        userId: fanA.id,
        name: "Pg Cycle A",
        points: 10,
        exactCount: 1,
        predictionsCount: 1
      },
      {
        rank: 2,
        userId: fanB.id,
        name: "Pg Cycle B",
        points: 3,
        exactCount: 0,
        predictionsCount: 1
      }
    ]);

    const innings2 = await store.getLeaderboard({
      matchId,
      scope: "innings",
      innings: 2,
      limit: 10
    });
    expect(innings2.entries).toEqual([
      {
        rank: 1,
        userId: fanA.id,
        name: "Pg Cycle A",
        points: 10,
        exactCount: 1,
        predictionsCount: 1
      },
      {
        rank: 2,
        userId: fanB.id,
        name: "Pg Cycle B",
        points: 3,
        exactCount: 0,
        predictionsCount: 1
      }
    ]);

    // All-time scope aggregates both cycles. Filter entries to this test's users
    // so unrelated rows in a shared test database cannot affect assertions.
    const testUserIds = new Set([fanA.id, fanB.id, fanC.id]);
    const allBoard = await store.getLeaderboard({
      matchId,
      scope: "all",
      limit: 100,
      currentUserId: fanC.id
    });
    const ours = allBoard.entries
      .filter((e) => testUserIds.has(e.userId))
      .map((e) => ({
        userId: e.userId,
        points: e.points,
        exactCount: e.exactCount,
        predictionsCount: e.predictionsCount
      }));
    expect(ours).toEqual([
      { userId: fanA.id, points: 40, exactCount: 4, predictionsCount: 4 },
      { userId: fanB.id, points: 9, exactCount: 0, predictionsCount: 3 },
      { userId: fanC.id, points: 3, exactCount: 0, predictionsCount: 1 }
    ]);
    expect(allBoard.currentUser).toMatchObject({
      userId: fanC.id,
      points: 3,
      exactCount: 0,
      predictionsCount: 1
    });

    const missing = await store.getLeaderboard({
      matchId: `${matchId}-missing`,
      scope: "match",
      limit: 10
    });
    expect(missing.entries).toEqual([]);
    expect(missing.currentUser).toBeNull();
  });
});
