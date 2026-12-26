import type {
  BallEvent,
  InningsSummary,
  LeaderboardScope,
  MatchDetail,
  MatchListItem,
  PredictionsResponse
} from "./types";

export function formatOvers(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const balls = legalBalls % 6;
  return `${completedOvers}.${balls}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function oversToLegalBalls(overs: string): number {
  const [wholeStr = "0", fracStr = "0"] = overs.split(".");
  const whole = Number.parseInt(wholeStr, 10);
  const frac = Number.parseInt(fracStr, 10);
  if (!Number.isFinite(whole) || !Number.isFinite(frac)) return 0;
  return Math.max(0, whole * 6 + frac);
}

export function buildLeaderboardParams(
  scope: LeaderboardScope,
  innings: 1 | 2
): { scope: LeaderboardScope; innings?: 1 | 2; limit: number } {
  if (scope === "innings") {
    return { scope, innings, limit: 25 };
  }
  return { scope, limit: 25 };
}

/**
 * Scopes predictions to the active match, cycle, and innings so stale
 * previous-innings open overs or prior-cycle picks never render across rollovers.
 */
export function scopePredictionsToMatch(
  predictions: PredictionsResponse | null,
  match: (Pick<MatchDetail, "id" | "cycle" | "currentInnings" | "status"> &
    Partial<Pick<MatchDetail, "recentBalls" | "score">>) | null
): PredictionsResponse | null {
  if (!predictions || !match || predictions.matchId !== match.id) {
    return null;
  }
  const overHasStarted = predictions.openOver && match.recentBalls?.some(
    (ball) =>
      ball.cycle === match.cycle &&
      ball.innings === predictions.openOver?.innings &&
      ball.over >= predictions.openOver.over
  );
  const latestBallOver =
    match.recentBalls?.reduce(
      (max, ball) =>
        ball.cycle === match.cycle && ball.innings === match.currentInnings
          ? Math.max(max, ball.over)
          : max,
      0
    ) ?? 0;
  let overIsAheadOfScore = false;
  if (predictions.openOver && match.score) {
    const completedOvers = Math.floor(match.score.legalBalls / 6);
    const inCurrentOver = match.score.legalBalls % 6 > 0;
    const currentOrStartedOver = Math.max(
      inCurrentOver ? completedOvers + 1 : completedOvers,
      latestBallOver
    );
    overIsAheadOfScore = predictions.openOver.over > currentOrStartedOver + 1;
  }
  const openOver =
    match.status === "live" &&
    predictions.openOver &&
    predictions.openOver.innings === match.currentInnings &&
    !overHasStarted &&
    !overIsAheadOfScore
      ? predictions.openOver
      : null;
  const myPredictions = predictions.myPredictions.filter((p) => p.cycle === match.cycle);
  if (openOver === predictions.openOver && myPredictions.length === predictions.myPredictions.length) {
    return predictions;
  }
  return {
    ...predictions,
    openOver,
    myPredictions
  };
}

/**
 * Scopes innings summaries to the current match cycle and innings progress so
 * prior-cycle summaries (including same-innings summaries) never appear as current.
 */
export function scopeSummariesToMatch(
  summaries: InningsSummary[],
  match: Pick<MatchDetail, "cycle" | "currentInnings" | "status"> | null,
  responseMeta?: { cycle?: number; currentCycle?: number; isCurrentCycle?: boolean } | null
): InningsSummary[] {
  if (!match) {
    return summaries;
  }
  if (responseMeta) {
    if (responseMeta.isCurrentCycle === false) {
      return [];
    }
    if (responseMeta.cycle !== undefined && responseMeta.cycle !== match.cycle) {
      return [];
    }
    if (responseMeta.currentCycle !== undefined && responseMeta.currentCycle !== match.cycle) {
      return [];
    }
  }
  const filtered = summaries.filter((s) => {
    if (s.cycle !== undefined && s.cycle !== match.cycle) {
      return false;
    }
    if (match.status !== "completed" && s.innings > match.currentInnings) {
      return false;
    }
    return true;
  });
  return filtered.length === summaries.length ? summaries : filtered;
}

/**
 * Keeps a MatchListItem in sync with the live MatchDetail state using the same
 * battingTeam / bowlingTeam convention as GET /api/matches.
 */
export function syncMatchListItemFromDetail(item: MatchListItem, detail: MatchDetail): MatchListItem {
  if (item.id !== detail.id) return item;

  const team1Code = detail.innings1Score.teamCode;
  const team1Name = detail.innings1Score.teamName;
  const existingTeam2 =
    item.battingTeam.code !== team1Code ? item.battingTeam : item.bowlingTeam;

  const team1Score: MatchListItem["battingTeam"] = {
    code: team1Code,
    name: team1Name,
    runs: detail.currentInnings === 1 ? detail.score.runs : detail.innings1Score.runs,
    wickets: detail.currentInnings === 1 ? detail.score.wickets : detail.innings1Score.wickets,
    overs: detail.currentInnings === 1 ? detail.score.overs : detail.innings1Score.overs,
    runRate: detail.currentInnings === 1 ? detail.score.runRate : detail.innings1Score.runRate
  };

  const team2Score: MatchListItem["battingTeam"] =
    detail.currentInnings === 2
      ? {
          code: detail.innings2Score?.teamCode ?? existingTeam2.code,
          name: detail.innings2Score?.teamName ?? existingTeam2.name,
          runs: detail.score.runs,
          wickets: detail.score.wickets,
          overs: detail.score.overs,
          runRate: detail.score.runRate
        }
      : {
          code: existingTeam2.code,
          name: existingTeam2.name,
          runs: 0,
          wickets: 0,
          overs: "0.0",
          runRate: 0
        };

  return {
    ...item,
    status: detail.status,
    currentInnings: detail.currentInnings,
    target: detail.target,
    lastSeq: detail.lastSeq,
    battingTeam: detail.currentInnings === 2 ? team2Score : team1Score,
    bowlingTeam: detail.currentInnings === 2 ? team1Score : team2Score,
    toss: detail.toss !== undefined ? detail.toss : item.toss,
    result: detail.result !== undefined ? detail.result : item.result
  };
}

export interface AppliedBallResult {
  next: MatchDetail;
  needsFullRefresh: boolean;
}

/**
 * Applies a committed WebSocket BallEvent to MatchDetail in memory so normal
 * live deliveries update the scoreboard immediately without firing GET /matches/:id.
 * Requests a full refresh only on structural transitions that introduce names
 * absent from BallEvent (cycle reset, innings switch, wicket replacement batter,
 * or next over bowler).
 */
export function applyBallToMatchDetail(match: MatchDetail, ball: BallEvent): AppliedBallResult {
  if (ball.seq <= match.lastSeq && ball.cycle === match.cycle) {
    return { next: match, needsFullRefresh: false };
  }

  if (ball.cycle !== match.cycle || ball.innings !== match.currentInnings) {
    return {
      next: {
        ...match,
        lastSeq: ball.seq
      },
      needsFullRefresh: true
    };
  }

  const legalBalls = oversToLegalBalls(ball.scoreSnapshot.overs);
  const totalBalls =
    match.score.ballsRemaining !== null
      ? match.score.legalBalls + match.score.ballsRemaining
      : null;

  const ballsRemaining =
    ball.innings === 2 && totalBalls !== null ? Math.max(0, totalBalls - legalBalls) : null;
  const runsNeeded =
    ball.innings === 2 && match.target !== null
      ? Math.max(0, match.target - ball.scoreSnapshot.runs)
      : null;
  const requiredRunRate =
    ball.innings === 2 && runsNeeded !== null && ballsRemaining !== null && ballsRemaining > 0
      ? Number(((runsNeeded * 6) / ballsRemaining).toFixed(2))
      : null;

  const runningRuns =
    ball.extrasType === "wide"
      ? Math.max(0, ball.runsExtras - 1)
      : ball.extrasType === "no_ball"
        ? ball.runsBatter + Math.max(0, ball.runsExtras - 1)
        : ball.runsBatter + ball.runsExtras;

  const overEnded = ball.isLegal && ball.ballInOver === 6;
  const rotateStrike = (runningRuns % 2 === 1) !== overEnded;

  const updatedBatters = match.batters.map((batter) => {
    const isStriker = batter.name === ball.batter;
    let nextRuns = batter.runs;
    let nextBalls = batter.balls;
    let nextFours = batter.fours;
    let nextSixes = batter.sixes;

    if (isStriker) {
      if (ball.extrasType !== "wide") nextBalls += 1;
      nextRuns += ball.runsBatter;
      if (ball.runsBatter === 4) nextFours += 1;
      if (ball.runsBatter === 6) nextSixes += 1;
    }

    const nextStrikeRate = nextBalls > 0 ? Number(((nextRuns * 100) / nextBalls).toFixed(2)) : 0;
    const isOut = ball.isWicket && (ball.outBatter ?? ball.batter) === batter.name;

    return {
      ...batter,
      runs: nextRuns,
      balls: nextBalls,
      fours: nextFours,
      sixes: nextSixes,
      strikeRate: nextStrikeRate,
      out: batter.out || isOut,
      onStrike: isOut ? false : rotateStrike ? !isStriker : isStriker
    };
  });

  const bowlerChargedRuns =
    ball.extrasType === "bye" || ball.extrasType === "leg_bye"
      ? 0
      : ball.runsBatter + (ball.extrasType === "wide" || ball.extrasType === "no_ball" ? ball.runsExtras : 0);

  const updatedBowler =
    match.bowler.name === ball.bowler
      ? (() => {
          const nextLegalBalls = match.bowler.legalBalls + (ball.isLegal ? 1 : 0);
          const nextRuns = match.bowler.runs + bowlerChargedRuns;
          const nextWickets =
            match.bowler.wickets + (ball.isWicket && ball.dismissalType !== "run_out" ? 1 : 0);
          return {
            ...match.bowler,
            legalBalls: nextLegalBalls,
            overs: formatOvers(nextLegalBalls),
            runs: nextRuns,
            wickets: nextWickets,
            economy: calculateRunRate(nextRuns, nextLegalBalls)
          };
        })()
      : match.bowler;

  const recentBalls = [ball, ...match.recentBalls.filter((b) => b.seq !== ball.seq)]
    .sort((a, b) => b.seq - a.seq)
    .slice(0, 18);

  const nextInnings1Score =
    ball.innings === 1
      ? {
          ...match.innings1Score,
          runs: ball.scoreSnapshot.runs,
          wickets: ball.scoreSnapshot.wickets,
          overs: ball.scoreSnapshot.overs,
          runRate: ball.scoreSnapshot.runRate
        }
      : match.innings1Score;

  const needsFullRefresh = ball.isWicket || overEnded;

  return {
    next: {
      ...match,
      lastSeq: ball.seq,
      score: {
        runs: ball.scoreSnapshot.runs,
        wickets: ball.scoreSnapshot.wickets,
        legalBalls,
        overs: ball.scoreSnapshot.overs,
        runRate: ball.scoreSnapshot.runRate,
        requiredRunRate,
        runsNeeded,
        ballsRemaining
      },
      innings1Score: nextInnings1Score,
      batters: updatedBatters,
      bowler: updatedBowler,
      recentBalls
    },
    needsFullRefresh
  };
}
