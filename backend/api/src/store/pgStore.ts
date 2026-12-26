import crypto from "node:crypto";
import { Pool } from "pg";
import { buildTossInfo } from "../domain/cricket.js";
import { scorePrediction } from "../domain/predictions.js";
import {
  AppError,
  type BallEvent,
  type ChatMessageRecord,
  type InningsSummaryRecord,
  type LeaderboardEntry,
  type MatchRecord,
  type PredictionBucket,
  type PredictionRecord,
  type PublicUser,
  type StoredUser,
  type TossDecision
} from "../domain/types.js";
import type {
  ApiStore,
  AppendBallInput,
  CreateChatInput,
  CreatePredictionInput,
  CreateUserInput,
  OverSettlementInput,
  PushSubscriptionInput
} from "./types.js";

function mapMatchRow(row: Record<string, unknown>): MatchRecord {
  const tossWinnerCode = row.toss_winner_code ? String(row.toss_winner_code) : null;
  const tossWinnerName = row.toss_winner_name ? String(row.toss_winner_name) : null;
  const tossDecision =
    row.toss_decision === "bat" || row.toss_decision === "field"
      ? (row.toss_decision as TossDecision)
      : null;

  return {
    id: String(row.id),
    title: String(row.title),
    format: String(row.format),
    maxOvers: Number(row.max_overs),
    status: row.status as MatchRecord["status"],
    cycle: Number(row.cycle),
    currentInnings: Number(row.current_innings) as 1 | 2,
    team1Code: String(row.team1_code),
    team1Name: String(row.team1_name),
    team2Code: String(row.team2_code),
    team2Name: String(row.team2_name),
    target: row.target === null ? null : Number(row.target),
    toss:
      tossWinnerCode && tossWinnerName && tossDecision
        ? buildTossInfo(tossWinnerCode, tossWinnerName, tossDecision)
        : null,
    lastSeq: Number(row.last_seq),
    updatedAt: new Date(String(row.updated_at)).toISOString()
  };
}

function mapBallRow(row: Record<string, unknown>): BallEvent {
  return {
    seq: Number(row.seq),
    matchId: String(row.match_id),
    cycle: Number(row.cycle),
    innings: Number(row.innings) as 1 | 2,
    over: Number(row.over_number),
    deliveryIndex: Number(row.delivery_index),
    ballInOver: Number(row.ball_in_over),
    overDisplay: String(row.over_display),
    runsBatter: Number(row.runs_batter),
    runsExtras: Number(row.runs_extras),
    runsTotal: Number(row.runs_total),
    extrasType: row.extras_type as BallEvent["extrasType"],
    isLegal: Boolean(row.is_legal),
    isWicket: Boolean(row.is_wicket),
    dismissalType: row.dismissal_type as BallEvent["dismissalType"],
    batter: String(row.batter),
    nonStriker: String(row.non_striker),
    bowler: String(row.bowler),
    outBatter: row.out_batter === null ? null : String(row.out_batter),
    commentary: row.commentary === null ? null : String(row.commentary),
    scoreSnapshot: row.score_snapshot as BallEvent["scoreSnapshot"],
    createdAt: new Date(String(row.created_at)).toISOString()
  };
}

function mapPredictionRow(row: Record<string, unknown>): PredictionRecord {
  return {
    id: String(row.id),
    matchId: String(row.match_id),
    cycle: Number(row.cycle),
    userId: String(row.user_id),
    innings: Number(row.innings) as 1 | 2,
    over: Number(row.over_number),
    bucket: row.bucket as PredictionBucket,
    status: row.status as PredictionRecord["status"],
    actualRuns: row.actual_runs === null ? null : Number(row.actual_runs),
    actualBucket:
      row.actual_bucket === null ? null : (String(row.actual_bucket) as PredictionBucket),
    points: row.points === null ? null : Number(row.points),
    createdAt: new Date(String(row.created_at)).toISOString(),
    settledAt: row.settled_at === null ? null : new Date(String(row.settled_at)).toISOString()
  };
}

function isPgUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "23505"
  );
}

export class PgStore implements ApiStore {
  constructor(private readonly pool: Pool) {}

  async ensureSeedData(
    adminSeed: { email: string; passwordHash: string; name: string } | null
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO matches (
        id, title, format, max_overs, status, cycle, current_innings,
        team1_code, team1_name, team2_code, team2_name, target, last_seq,
        toss_winner_code, toss_winner_name, toss_decision
      ) VALUES (
        'demo', 'India vs Australia (Demo)', 'T20', 20, 'live', 1, 1,
        'IND', 'India', 'AUS', 'Australia', NULL, 0,
        'IND', 'India', 'bat'
      )
      ON CONFLICT (id) DO NOTHING;`
    );

    if (adminSeed) {
      await this.pool.query(
        `INSERT INTO users (id, email, name, password_hash, role)
         VALUES ($1, $2, $3, $4, 'admin')
         ON CONFLICT (email) DO NOTHING;`,
        [
          crypto.randomUUID(),
          adminSeed.email.toLowerCase(),
          adminSeed.name,
          adminSeed.passwordHash
        ]
      );
    }
  }

  async healthCheck(): Promise<boolean> {
    const res = await this.pool.query("SELECT 1 AS ok;");
    return (res.rowCount ?? 0) === 1;
  }

  async createUser(input: CreateUserInput): Promise<PublicUser> {
    const id = crypto.randomUUID();
    const email = input.email.toLowerCase();
    try {
      const res = await this.pool.query(
        `INSERT INTO users (id, email, name, password_hash, role)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, email, name, role;`,
        [id, email, input.name, input.passwordHash, input.role]
      );
      const row = res.rows[0] as Record<string, unknown>;
      return {
        id: String(row.id),
        email: String(row.email),
        name: String(row.name),
        role: row.role as PublicUser["role"]
      };
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw new AppError({
          status: 409,
          code: "CONFLICT",
          message: "An account with this email already exists."
        });
      }
      throw err;
    }
  }

  async findUserByEmail(email: string): Promise<StoredUser | null> {
    const res = await this.pool.query(
      `SELECT id, email, name, password_hash, role, created_at
       FROM users WHERE email = $1;`,
      [email.toLowerCase()]
    );
    const row = res.rows[0] as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      passwordHash: String(row.password_hash),
      role: row.role as StoredUser["role"],
      createdAt: new Date(String(row.created_at)).toISOString()
    };
  }

  async findUserById(id: string): Promise<PublicUser | null> {
    const res = await this.pool.query(
      "SELECT id, email, name, role FROM users WHERE id = $1;",
      [id]
    );
    const row = res.rows[0] as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: row.role as PublicUser["role"]
    };
  }

  async listMatches(status?: MatchRecord["status"]): Promise<MatchRecord[]> {
    const res = status
      ? await this.pool.query("SELECT * FROM matches WHERE status = $1 ORDER BY id ASC;", [
          status
        ])
      : await this.pool.query("SELECT * FROM matches ORDER BY id ASC;");
    return res.rows.map((r) => mapMatchRow(r as Record<string, unknown>));
  }

  async getMatch(matchId: string): Promise<MatchRecord | null> {
    const res = await this.pool.query("SELECT * FROM matches WHERE id = $1;", [matchId]);
    const row = res.rows[0] as Record<string, unknown> | undefined;
    return row ? mapMatchRow(row) : null;
  }

  async getCycleBalls(matchId: string, cycle: number): Promise<BallEvent[]> {
    const res = await this.pool.query(
      `SELECT * FROM balls WHERE match_id = $1 AND cycle = $2 ORDER BY seq ASC;`,
      [matchId, cycle]
    );
    return res.rows.map((r) => mapBallRow(r as Record<string, unknown>));
  }

  async getBallsSince(matchId: string, sinceSeq: number, limit = 500): Promise<BallEvent[]> {
    const res = await this.pool.query(
      `SELECT * FROM balls
       WHERE match_id = $1 AND seq > $2
       ORDER BY seq ASC
       LIMIT $3;`,
      [matchId, sinceSeq, limit]
    );
    return res.rows.map((r) => mapBallRow(r as Record<string, unknown>));
  }

  async appendBallTransaction(input: AppendBallInput): Promise<{
    ball: BallEvent;
    match: MatchRecord;
    lockedOver: number | null;
  }> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");

      const lockRes = await client.query(
        "SELECT * FROM matches WHERE id = $1 FOR UPDATE;",
        [input.matchId]
      );
      const matchRow = lockRes.rows[0] as Record<string, unknown> | undefined;
      if (!matchRow) {
        throw new AppError({ status: 404, code: "NOT_FOUND", message: "Match not found." });
      }
      const nextSeq = Number(matchRow.last_seq) + 1;

      const ballRes = await client.query(
        `INSERT INTO balls (
          id, match_id, seq, cycle, innings, over_number, delivery_index, ball_in_over,
          over_display, runs_batter, runs_extras, runs_total, extras_type, is_legal,
          is_wicket, dismissal_type, batter, non_striker, bowler, out_batter,
          commentary, score_snapshot
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8,
          $9, $10, $11, $12, $13, $14,
          $15, $16, $17, $18, $19, $20,
          NULL, $21::jsonb
        ) RETURNING *;`,
        [
          crypto.randomUUID(),
          input.matchId,
          nextSeq,
          input.cycle,
          input.innings,
          input.over,
          input.deliveryIndex,
          input.ballInOver,
          input.overDisplay,
          input.runsBatter,
          input.runsExtras,
          input.runsTotal,
          input.extrasType,
          input.isLegal,
          input.isWicket,
          input.dismissalType,
          input.batter,
          input.nonStriker,
          input.bowler,
          input.outBatter,
          JSON.stringify(input.scoreSnapshot)
        ]
      );

      const updatedMatchRes = await client.query(
        `UPDATE matches
         SET last_seq = $2,
             status = $3,
             current_innings = $4,
             target = $5,
             updated_at = NOW()
         WHERE id = $1
         RETURNING *;`,
        [
          input.matchId,
          nextSeq,
          input.nextMatchStatus,
          input.nextCurrentInnings,
          input.nextTarget
        ]
      );

      let lockedOver: number | null = null;
      if (input.deliveryIndex === 1) {
        const lockPredRes = await client.query(
          `UPDATE predictions
           SET status = 'locked'
           WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_number = $4 AND status = 'open';`,
          [input.matchId, input.cycle, input.innings, input.over]
        );
        if ((lockPredRes.rowCount ?? 0) > 0) {
          lockedOver = input.over;
        }
      }

      await client.query("COMMIT");

      return {
        ball: mapBallRow(ballRes.rows[0] as Record<string, unknown>),
        match: mapMatchRow(updatedMatchRes.rows[0] as Record<string, unknown>),
        lockedOver
      };
    } catch (err) {
      await client.query("ROLLBACK");
      if (isPgUniqueViolation(err)) {
        throw new AppError({
          status: 409,
          code: "CONFLICT",
          message: "Duplicate delivery sequence in match."
        });
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async resetDemoCycle(matchId: string): Promise<MatchRecord> {
    const indiaWonToss = Math.random() < 0.5;
    const res = await this.pool.query(
      `UPDATE matches
       SET cycle = cycle + 1,
           status = 'live',
           current_innings = 1,
           target = NULL,
           title = CASE WHEN id = 'demo' THEN 'India vs Australia (Demo)' ELSE title END,
           team1_code = CASE WHEN id = 'demo' THEN 'IND' ELSE team1_code END,
           team1_name = CASE WHEN id = 'demo' THEN 'India' ELSE team1_name END,
           team2_code = CASE WHEN id = 'demo' THEN 'AUS' ELSE team2_code END,
           team2_name = CASE WHEN id = 'demo' THEN 'Australia' ELSE team2_name END,
           toss_winner_code = CASE WHEN id = 'demo' THEN $2 ELSE toss_winner_code END,
           toss_winner_name = CASE WHEN id = 'demo' THEN $3 ELSE toss_winner_name END,
           toss_decision = CASE WHEN id = 'demo' THEN $4 ELSE toss_decision END,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *;`,
      [matchId, indiaWonToss ? "IND" : "AUS", indiaWonToss ? "India" : "Australia", indiaWonToss ? "bat" : "field"]
    );
    const row = res.rows[0] as Record<string, unknown> | undefined;
    if (!row) {
      throw new AppError({ status: 404, code: "NOT_FOUND", message: "Match not found." });
    }
    return mapMatchRow(row);
  }

  async updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string
  ): Promise<boolean> {
    const res = await this.pool.query(
      `UPDATE balls SET commentary = $3 WHERE match_id = $1 AND seq = $2;`,
      [matchId, seq, commentary]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async createPrediction(input: CreatePredictionInput): Promise<PredictionRecord> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");

      const matchRes = await client.query(
        "SELECT id FROM matches WHERE id = $1 FOR SHARE;",
        [input.matchId]
      );
      if ((matchRes.rowCount ?? 0) === 0) {
        throw new AppError({ status: 404, code: "NOT_FOUND", message: "Match not found." });
      }

      const ballRes = await client.query(
        `SELECT 1 FROM balls
         WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_number = $4
         LIMIT 1;`,
        [input.matchId, input.cycle, input.innings, input.over]
      );
      if ((ballRes.rowCount ?? 0) > 0) {
        throw new AppError({
          status: 409,
          code: "CONFLICT",
          message: `Over ${input.over} has already started and is locked.`
        });
      }

      const insertRes = await client.query(
        `INSERT INTO predictions (
          id, match_id, cycle, user_id, innings, over_number, bucket, status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'open')
        RETURNING *;`,
        [
          crypto.randomUUID(),
          input.matchId,
          input.cycle,
          input.userId,
          input.innings,
          input.over,
          input.bucket
        ]
      );

      await client.query("COMMIT");
      return mapPredictionRow(insertRes.rows[0] as Record<string, unknown>);
    } catch (err) {
      await client.query("ROLLBACK");
      if (isPgUniqueViolation(err)) {
        throw new AppError({
          status: 409,
          code: "CONFLICT",
          message: "Only one prediction per over is allowed."
        });
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async lockOverPredictions(params: {
    matchId: string;
    cycle: number;
    innings: 1 | 2;
    over: number;
  }): Promise<number> {
    const res = await this.pool.query(
      `UPDATE predictions
       SET status = 'locked'
       WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_number = $4 AND status = 'open';`,
      [params.matchId, params.cycle, params.innings, params.over]
    );
    return res.rowCount ?? 0;
  }

  async settleOverPredictions(input: OverSettlementInput): Promise<number> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const openRows = await client.query(
        `SELECT id, bucket FROM predictions
         WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_number = $4
           AND status IN ('open', 'locked')
         FOR UPDATE;`,
        [input.matchId, input.cycle, input.innings, input.over]
      );

      for (const row of openRows.rows as Array<{ id: string; bucket: PredictionBucket }>) {
        const pts = scorePrediction(row.bucket, input.actualBucket);
        await client.query(
          `UPDATE predictions
           SET status = 'settled',
               actual_runs = $2,
               actual_bucket = $3,
               points = $4,
               settled_at = NOW()
           WHERE id = $1;`,
          [row.id, input.actualRuns, input.actualBucket, pts]
        );
      }

      await client.query("COMMIT");
      return openRows.rowCount ?? 0;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async voidOpenInningsPredictions(params: {
    matchId: string;
    cycle: number;
    innings: 1 | 2;
  }): Promise<number[]> {
    const res = await this.pool.query(
      `UPDATE predictions
       SET status = 'void', points = 0, settled_at = NOW()
       WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND status IN ('open', 'locked')
       RETURNING over_number;`,
      [params.matchId, params.cycle, params.innings]
    );
    const set = new Set(res.rows.map((r) => Number((r as { over_number: unknown }).over_number)));
    return Array.from(set).sort((a, b) => a - b);
  }

  async getUserPredictions(params: {
    matchId: string;
    cycle: number;
    userId: string;
  }): Promise<PredictionRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM predictions
       WHERE match_id = $1 AND cycle = $2 AND user_id = $3
       ORDER BY innings ASC, over_number ASC;`,
      [params.matchId, params.cycle, params.userId]
    );
    return res.rows.map((r) => mapPredictionRow(r as Record<string, unknown>));
  }

  async getOverBucketDistribution(params: {
    matchId: string;
    cycle: number;
    innings: 1 | 2;
    over: number;
  }): Promise<{ totalPicks: number; counts: Record<PredictionBucket, number> }> {
    const res = await this.pool.query(
      `SELECT bucket, COUNT(*)::int AS cnt
       FROM predictions
       WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_number = $4
       GROUP BY bucket;`,
      [params.matchId, params.cycle, params.innings, params.over]
    );
    const counts: Record<PredictionBucket, number> = { "0-5": 0, "6-10": 0, "11+": 0 };
    let totalPicks = 0;
    for (const row of res.rows as Array<{ bucket: PredictionBucket; cnt: number }>) {
      counts[row.bucket] = Number(row.cnt);
      totalPicks += Number(row.cnt);
    }
    return { totalPicks, counts };
  }

  async getLeaderboard(params: {
    matchId: string;
    scope: "match" | "innings" | "all";
    innings?: 1 | 2;
    limit: number;
    currentUserId?: string;
  }): Promise<{ entries: LeaderboardEntry[]; currentUser: LeaderboardEntry | null }> {
    const conditions: string[] = ["p.status = 'settled'"];
    const values: unknown[] = [];
    let scopeJoin = "";

    if (params.scope !== "all") {
      values.push(params.matchId);
      conditions.push(`p.match_id = $${values.length}`);
      conditions.push("p.cycle = m.cycle");
      scopeJoin = "JOIN matches m ON m.id = p.match_id";
    }
    if (params.scope === "innings" && params.innings) {
      values.push(params.innings);
      conditions.push(`p.innings = $${values.length}`);
    }

    const sql = `
      SELECT
        ROW_NUMBER() OVER (
          ORDER BY SUM(COALESCE(p.points, 0)) DESC,
                   SUM(CASE WHEN p.points = 10 THEN 1 ELSE 0 END) DESC,
                   u.id ASC
        )::int AS rank,
        u.id AS user_id,
        u.name AS name,
        SUM(COALESCE(p.points, 0))::int AS points,
        SUM(CASE WHEN p.points = 10 THEN 1 ELSE 0 END)::int AS exact_count,
        COUNT(*)::int AS predictions_count
      FROM predictions p
      JOIN users u ON u.id = p.user_id
      ${scopeJoin}
      WHERE ${conditions.join(" AND ")}
      GROUP BY u.id, u.name
      ORDER BY rank ASC;
    `;

    const res = await this.pool.query(sql, values);
    const ranked: LeaderboardEntry[] = res.rows.map((r) => {
      const row = r as Record<string, unknown>;
      return {
        rank: Number(row.rank),
        userId: String(row.user_id),
        name: String(row.name),
        points: Number(row.points),
        exactCount: Number(row.exact_count),
        predictionsCount: Number(row.predictions_count)
      };
    });

    const currentUser = params.currentUserId
      ? ranked.find((r) => r.userId === params.currentUserId) ?? null
      : null;

    return {
      entries: ranked.slice(0, params.limit),
      currentUser
    };
  }

  async createChatMessage(input: CreateChatInput): Promise<ChatMessageRecord> {
    const id = crypto.randomUUID();
    try {
      const res = await this.pool.query(
        `INSERT INTO chat_messages (id, match_id, user_id, user_name, text, over_display)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *;`,
        [id, input.matchId, input.userId, input.userName, input.text, input.overDisplay]
      );
      const row = res.rows[0] as Record<string, unknown>;
      return {
        id: String(row.id),
        matchId: String(row.match_id),
        userId: String(row.user_id),
        userName: String(row.user_name),
        text: String(row.text),
        overDisplay: row.over_display === null ? null : String(row.over_display),
        createdAt: new Date(String(row.created_at)).toISOString()
      };
    } catch (err) {
      if (
        typeof err === "object" &&
        err !== null &&
        "code" in err &&
        (err as { code?: unknown }).code === "23503"
      ) {
        throw new AppError({ status: 404, code: "NOT_FOUND", message: "Match not found." });
      }
      throw err;
    }
  }

  async listChatMessages(params: {
    matchId: string;
    limit: number;
    before?: string;
  }): Promise<ChatMessageRecord[]> {
    const res = params.before
      ? await this.pool.query(
          `SELECT * FROM chat_messages
           WHERE match_id = $1 AND created_at < $2
           ORDER BY created_at DESC, id DESC
           LIMIT $3;`,
          [params.matchId, params.before, params.limit]
        )
      : await this.pool.query(
          `SELECT * FROM chat_messages
           WHERE match_id = $1
           ORDER BY created_at DESC, id DESC
           LIMIT $2;`,
          [params.matchId, params.limit]
        );

    return res.rows
      .map((r) => {
        const row = r as Record<string, unknown>;
        return {
          id: String(row.id),
          matchId: String(row.match_id),
          userId: String(row.user_id),
          userName: String(row.user_name),
          text: String(row.text),
          overDisplay: row.over_display === null ? null : String(row.over_display),
          createdAt: new Date(String(row.created_at)).toISOString()
        };
      })
      .reverse();
  }

  async saveInningsSummary(params: {
    matchId: string;
    cycle: number;
    innings: 1 | 2;
    highlights: [string, string, string];
    asOfSeq: number;
    source: "llm" | "fallback";
  }): Promise<InningsSummaryRecord> {
    const res = await this.pool.query(
      `INSERT INTO innings_summaries (id, match_id, cycle, innings, highlights, as_of_seq, source)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
       ON CONFLICT (match_id, cycle, innings) DO UPDATE
         SET highlights = EXCLUDED.highlights,
             as_of_seq = EXCLUDED.as_of_seq,
             source = EXCLUDED.source,
             generated_at = NOW()
       RETURNING *;`,
      [
        crypto.randomUUID(),
        params.matchId,
        params.cycle,
        params.innings,
        JSON.stringify(params.highlights),
        params.asOfSeq,
        params.source
      ]
    );
    const row = res.rows[0] as Record<string, unknown>;
    return {
      cycle: Number(row.cycle),
      innings: Number(row.innings) as 1 | 2,
      highlights: row.highlights as [string, string, string],
      asOfSeq: Number(row.as_of_seq),
      generatedAt: new Date(String(row.generated_at)).toISOString(),
      source: row.source as "llm" | "fallback"
    };
  }

  async getInningsSummaries(params: {
    matchId: string;
    cycle?: number;
    innings?: 1 | 2;
  }): Promise<InningsSummaryRecord[]> {
    // With no cycle supplied, select the newest cycle that has any summary for
    // this match. With no summaries at all, the comparison yields no rows.
    const res = await this.pool.query(
      `SELECT * FROM innings_summaries
       WHERE match_id = $1
         AND cycle = COALESCE(
           $2::int,
           (SELECT MAX(cycle) FROM innings_summaries WHERE match_id = $1)
         )
         AND ($3::int IS NULL OR innings = $3)
       ORDER BY innings ASC;`,
      [params.matchId, params.cycle ?? null, params.innings ?? null]
    );
    return res.rows.map((r) => {
      const row = r as Record<string, unknown>;
      return {
        cycle: Number(row.cycle),
        innings: Number(row.innings) as 1 | 2,
        highlights: row.highlights as [string, string, string],
        asOfSeq: Number(row.as_of_seq),
        generatedAt: new Date(String(row.generated_at)).toISOString(),
        source: (row.source as "llm" | "fallback") ?? "fallback"
      };
    });
  }

  async listSummaryCycles(matchId: string): Promise<number[]> {
    const res = await this.pool.query(
      `SELECT DISTINCT cycle FROM innings_summaries
       WHERE match_id = $1
       ORDER BY cycle ASC;`,
      [matchId]
    );
    return res.rows.map((r) => Number((r as { cycle: unknown }).cycle));
  }

  async upsertPushSubscription(input: PushSubscriptionInput): Promise<void> {
    await this.pool.query(
      `INSERT INTO push_subscriptions (id, match_id, user_id, endpoint, p256dh, auth)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (endpoint) DO UPDATE
         SET match_id = EXCLUDED.match_id,
             user_id = EXCLUDED.user_id,
             p256dh = EXCLUDED.p256dh,
             auth = EXCLUDED.auth;`,
      [
        crypto.randomUUID(),
        input.matchId,
        input.userId,
        input.endpoint,
        input.p256dh,
        input.auth
      ]
    );
  }

  async deletePushSubscription(endpoint: string): Promise<boolean> {
    const res = await this.pool.query(
      "DELETE FROM push_subscriptions WHERE endpoint = $1;",
      [endpoint]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
