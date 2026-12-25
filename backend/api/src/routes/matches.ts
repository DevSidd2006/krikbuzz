import { Router } from "express";
import { z } from "zod";
import type { AiProvider } from "../ai/provider.js";
import { requireAuth, requireCurrentRole } from "../auth/security.js";
import type { AppConfig } from "../config.js";
import {
  buildInningsScorecard,
  computeInningsState,
  computeMatchResult,
  getPlayingXI
} from "../domain/cricket.js";
import { getNextOpenPredictionOver } from "../domain/predictions.js";
import {
  AppError,
  MatchStatusSchema,
  SimulateBodySchema,
  type MatchRecord,
  type MatchResult,
  type TossInfo
} from "../domain/types.js";
import { ingestSimulatedDelivery } from "../simulator/demoSimulator.js";
import type { ApiStore, RealtimeBus } from "../store/types.js";
import { asyncHandler, getMatchIdParam, parseSchema } from "./helpers.js";

const MatchesQuerySchema = z.object({
  status: MatchStatusSchema.optional()
});

const BallsQuerySchema = z.object({
  since: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(500)
});

type MatchListItem = {
  id: string;
  title: string;
  format: string;
  status: MatchRecord["status"];
  currentInnings: 1 | 2;
  target: number | null;
  toss: TossInfo | null;
  result: MatchResult | null;
  lastSeq: number;
  battingTeam: {
    code: string;
    name: string;
    runs: number;
    wickets: number;
    overs: string;
    runRate: number;
  };
  bowlingTeam: {
    code: string;
    name: string;
    runs: number;
    wickets: number;
    overs: string;
    runRate: number;
  };
};

function matchListItemVersion(match: MatchRecord): string {
  return JSON.stringify([
    match.id,
    match.title,
    match.format,
    match.maxOvers,
    match.status,
    match.cycle,
    match.currentInnings,
    match.target,
    match.toss ?? null,
    match.lastSeq,
    match.team1Code,
    match.team1Name,
    match.team2Code,
    match.team2Name,
    match.updatedAt
  ]);
}

async function buildMatchListItem(store: ApiStore, match: MatchRecord): Promise<MatchListItem> {
  const cycleBalls = await store.getCycleBalls(match.id, match.cycle);
  const i1 = computeInningsState({ match, innings: 1, cycleBalls });
  const i2 =
    match.currentInnings === 2 || cycleBalls.some((b) => b.innings === 2)
      ? computeInningsState({ match, innings: 2, cycleBalls })
      : null;

  const activeBatting = match.currentInnings === 2 && i2 ? i2 : i1;
  const otherTeam =
    match.currentInnings === 2
      ? {
          code: match.team1Code,
          name: match.team1Name,
          runs: i1.runs,
          wickets: i1.wickets,
          overs: i1.overs,
          runRate: i1.runRate
        }
      : {
          code: match.team2Code,
          name: match.team2Name,
          runs: 0,
          wickets: 0,
          overs: "0.0",
          runRate: 0
        };

  const result = computeMatchResult({ match, innings1: i1, innings2: i2 });

  return {
    id: match.id,
    title: match.title,
    format: match.format,
    status: match.status,
    currentInnings: match.currentInnings,
    target: match.target,
    toss: match.toss ?? null,
    result,
    lastSeq: match.lastSeq,
    battingTeam: {
      code: activeBatting.battingTeamCode,
      name: activeBatting.battingTeamName,
      runs: activeBatting.runs,
      wickets: activeBatting.wickets,
      overs: activeBatting.overs,
      runRate: activeBatting.runRate
    },
    bowlingTeam: otherTeam
  };
}

export function createMatchesRouter(params: {
  store: ApiStore;
  bus: RealtimeBus;
  aiProvider: AiProvider;
  config: AppConfig;
}): Router {
  const { store, bus, aiProvider, config } = params;
  const router = Router();

  // GET /matches is polled between deliveries. Cache each match's computed list
  // item under a version fingerprint of every mutable match field: a new ball
  // (lastSeq), a cycle reset (cycle), or a metadata/status change invalidates it,
  // including changes written by another API instance.
  const listItemCache = new Map<string, { version: string; item: Promise<MatchListItem> }>();

  function getMatchListItem(match: MatchRecord): Promise<MatchListItem> {
    const snapshot: MatchRecord = { ...match };
    const version = matchListItemVersion(snapshot);
    const cached = listItemCache.get(snapshot.id);
    if (cached && cached.version === version) {
      return cached.item;
    }
    const item = buildMatchListItem(store, snapshot);
    listItemCache.set(snapshot.id, { version, item });
    item.catch(() => {
      if (listItemCache.get(snapshot.id)?.item === item) {
        listItemCache.delete(snapshot.id);
      }
    });
    return item;
  }

  router.get(
    "/matches",
    asyncHandler(async (req, res) => {
      const query = parseSchema(MatchesQuerySchema, req.query);
      const matches = await store.listMatches(query.status);
      const listedIds = new Set(matches.map((match) => match.id));
      for (const cachedId of listItemCache.keys()) {
        if (!listedIds.has(cachedId)) {
          listItemCache.delete(cachedId);
        }
      }
      const items = await Promise.all(matches.map((match) => getMatchListItem(match)));
      res.status(200).json({ matches: items });
    })
  );

  router.get(
    "/matches/:id",
    asyncHandler(async (req, res) => {
      const matchId = getMatchIdParam(req);
      const match = await store.getMatch(matchId);
      if (!match) {
        throw new AppError({ status: 404, code: "NOT_FOUND", message: "Match not found." });
      }

      const cycleBalls = await store.getCycleBalls(match.id, match.cycle);
      const i1 = computeInningsState({ match, innings: 1, cycleBalls });
      const i2 =
        match.currentInnings === 2 || cycleBalls.some((b) => b.innings === 2)
          ? computeInningsState({ match, innings: 2, cycleBalls })
          : null;
      const active = match.currentInnings === 2 && i2 ? i2 : i1;

      const totalBalls = match.maxOvers * 6;
      const ballsRemaining =
        active.innings === 2 ? Math.max(0, totalBalls - active.legalBalls) : null;
      const runsNeeded =
        active.innings === 2 && match.target !== null
          ? Math.max(0, match.target - active.runs)
          : null;
      const requiredRunRate =
        active.innings === 2 &&
        runsNeeded !== null &&
        ballsRemaining !== null &&
        ballsRemaining > 0
          ? Number(((runsNeeded * 6) / ballsRemaining).toFixed(2))
          : null;

      const activeBatters = active.batters.filter(
        (b) => !b.out && (b.name === active.striker || b.name === active.nonStriker)
      );
      const activeBowler =
        active.bowlers.find((b) => b.name === active.currentBowler) ?? {
          name: active.currentBowler,
          overs: "0.0",
          legalBalls: 0,
          maidens: 0,
          runs: 0,
          wickets: 0,
          economy: 0
        };

      const openPredictionOver = getNextOpenPredictionOver({
        match,
        inningsState: active,
        cycleBalls
      });

      const scorecard = [buildInningsScorecard(i1)];
      if (i2) {
        scorecard.push(buildInningsScorecard(i2));
      }

      const result = computeMatchResult({ match, innings1: i1, innings2: i2 });

      res.status(200).json({
        match: {
          id: match.id,
          title: match.title,
          format: match.format,
          status: match.status,
          cycle: match.cycle,
          currentInnings: match.currentInnings,
          target: match.target,
          toss: match.toss ?? null,
          result,
          playingXI: {
            team1: {
              code: match.team1Code,
              name: match.team1Name,
              players: getPlayingXI(match.team1Code)
            },
            team2: {
              code: match.team2Code,
              name: match.team2Name,
              players: getPlayingXI(match.team2Code)
            }
          },
          lastSeq: match.lastSeq,
          score: {
            runs: active.runs,
            wickets: active.wickets,
            legalBalls: active.legalBalls,
            overs: active.overs,
            runRate: active.runRate,
            requiredRunRate,
            runsNeeded,
            ballsRemaining
          },
          innings1Score: {
            teamCode: i1.battingTeamCode,
            teamName: i1.battingTeamName,
            runs: i1.runs,
            wickets: i1.wickets,
            overs: i1.overs,
            runRate: i1.runRate
          },
          innings2Score: i2
            ? {
                teamCode: i2.battingTeamCode,
                teamName: i2.battingTeamName,
                runs: i2.runs,
                wickets: i2.wickets,
                overs: i2.overs,
                runRate: i2.runRate
              }
            : null,
          scorecard,
          batters: activeBatters,
          bowler: activeBowler,
          openPredictionOver,
          recentBalls: cycleBalls.slice(-18).reverse()
        }
      });
    })
  );

  router.get(
    "/matches/:id/balls",
    asyncHandler(async (req, res) => {
      const matchId = getMatchIdParam(req);
      const match = await store.getMatch(matchId);
      if (!match) {
        throw new AppError({ status: 404, code: "NOT_FOUND", message: "Match not found." });
      }
      const query = parseSchema(BallsQuerySchema, req.query);
      const balls = await store.getBallsSince(matchId, query.since, query.limit);
      res.status(200).json({ balls });
    })
  );

  router.post(
    "/matches/:id/simulate",
    requireAuth(config),
    requireCurrentRole(store, "admin"),
    asyncHandler(async (req, res) => {
      const matchId = getMatchIdParam(req);
      const body = parseSchema(SimulateBodySchema, req.body ?? {});
      const result = await ingestSimulatedDelivery({
        matchId,
        body,
        store,
        bus,
        aiProvider
      });
      res.status(201).json(result);
    })
  );

  return router;
}
