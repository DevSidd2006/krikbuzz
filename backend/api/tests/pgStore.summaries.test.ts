import crypto from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runMigrations } from "../src/store/migrate.js";
import { PgStore } from "../src/store/pgStore.js";

// Opt-in real-PostgreSQL test. Run with PG_TEST_DATABASE_URL set to a disposable
// or local test database; normal `npm test` skips this file.
const pgTestUrl = process.env.PG_TEST_DATABASE_URL?.trim() || "";

describe.skipIf(!pgTestUrl)("PgStore innings summaries across cycles", () => {
  let pool: Pool;
  let store: PgStore;
  let matchId: string;

  beforeAll(async () => {
    pool = new Pool({ connectionString: pgTestUrl });
    await runMigrations(pool);
    store = new PgStore(pool);
    matchId = `pg-summary-${crypto.randomUUID()}`;
    await pool.query(
      `INSERT INTO matches (
        id, title, format, max_overs, status, cycle, current_innings,
        team1_code, team1_name, team2_code, team2_name, target, last_seq
      ) VALUES (
        $1, 'Pg Summary Cycle', 'T20', 20, 'completed', 1, 2,
        'BLR', 'Bengaluru XI', 'MUM', 'Mumbai XI', 7, 13
      );`,
      [matchId]
    );
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query("DELETE FROM matches WHERE id = $1;", [matchId]);
    await pool.end();
  });

  it("keeps completed summaries per cycle, defaults to the latest cycle, and never relabels older rows", async () => {
    const save = (
      cycle: number,
      innings: 1 | 2,
      label: string,
      source: "llm" | "fallback",
      asOfSeq: number
    ) =>
      store.saveInningsSummary({
        matchId,
        cycle,
        innings,
        highlights: [
          `${label} highlight 1`,
          `${label} highlight 2`,
          `${label} highlight 3`
        ],
        asOfSeq,
        source
      });

    const first = await save(1, 1, "Cycle one innings one", "fallback", 11);
    expect(first.cycle).toBe(1);
    expect(first.innings).toBe(1);
    await save(1, 2, "Cycle one innings two", "llm", 13);
    await save(2, 1, "Cycle two innings one", "fallback", 24);

    const reset = await store.resetDemoCycle(matchId);
    expect(reset.cycle).toBe(2);
    expect(reset.status).toBe("live");
    expect(reset.currentInnings).toBe(1);

    expect(await store.listSummaryCycles(matchId)).toEqual([1, 2]);

    // Completed cycle 1 summaries remain intact after the auto-reset and are
    // explicitly tagged with cycle 1.
    const cycle1 = await store.getInningsSummaries({ matchId, cycle: 1 });
    expect(cycle1.map((s) => [s.cycle, s.innings])).toEqual([
      [1, 1],
      [1, 2]
    ]);
    expect(cycle1[1]).toMatchObject({
      cycle: 1,
      innings: 2,
      asOfSeq: 13,
      source: "llm"
    });
    expect(cycle1[1]?.highlights[0]).toBe("Cycle one innings two highlight 1");

    // Without an explicit cycle, the store serves the newest cycle that has
    // summaries (cycle 2 here), not cycle 1 and not a merged view.
    const latest = await store.getInningsSummaries({ matchId });
    expect(latest).toHaveLength(1);
    expect(latest[0]).toMatchObject({
      cycle: 2,
      innings: 1,
      asOfSeq: 24,
      source: "fallback"
    });
    expect(latest[0]?.highlights[0]).toBe("Cycle two innings one highlight 1");

    // The innings filter applies inside the selected latest cycle.
    expect(await store.getInningsSummaries({ matchId, innings: 2 })).toEqual([]);
    expect(await store.getInningsSummaries({ matchId, cycle: 1, innings: 2 })).toHaveLength(1);

    // Upserting an old-cycle summary never steals the default from cycle 2.
    await save(1, 2, "Cycle one innings two revised", "fallback", 13);
    expect((await store.getInningsSummaries({ matchId })).map((s) => s.cycle)).toEqual([2]);
    expect(
      (await store.getInningsSummaries({ matchId, cycle: 1, innings: 2 }))[0]
    ).toMatchObject({ cycle: 1, asOfSeq: 13, source: "fallback" });

    // Completing cycle 2 moves the default there and keeps cycle 1 queryable.
    await save(2, 2, "Cycle two innings two", "llm", 31);
    const cycle2 = await store.getInningsSummaries({ matchId });
    expect(cycle2.map((s) => [s.cycle, s.innings])).toEqual([
      [2, 1],
      [2, 2]
    ]);
    const oldCycleAgain = await store.getInningsSummaries({ matchId, cycle: 1 });
    expect(oldCycleAgain.map((s) => [s.cycle, s.innings])).toEqual([
      [1, 1],
      [1, 2]
    ]);
    expect(oldCycleAgain[1]?.highlights[0]).toBe("Cycle one innings two revised highlight 1");

    // Unknown cycles and matches return empty instead of another cycle's rows.
    expect(await store.getInningsSummaries({ matchId, cycle: 99 })).toEqual([]);
    expect(await store.listSummaryCycles(`${matchId}-missing`)).toEqual([]);
    expect(await store.getInningsSummaries({ matchId: `${matchId}-missing` })).toEqual([]);
  });
});
