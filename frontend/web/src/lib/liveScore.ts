import type { BallEvent, LeaderboardScope, MatchDetail } from "./types";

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
