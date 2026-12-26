import type { AppendBallInput } from "../store/types.js";
import {
  AppError,
  type BallEvent,
  type BatterStats,
  type BowlerStats,
  type DismissalType,
  type ExtrasType,
  type FallOfWicket,
  type InningsScorecard,
  type InningsState,
  type MatchRecord,
  type MatchResult,
  type OutBatterRole,
  type TossDecision,
  type TossInfo
} from "./types.js";

const TEAM_ROSTERS: Record<string, { batters: string[]; bowlers: string[] }> = {
  IND: {
    batters: [
      "R. Sharma", "Y. Jaiswal", "V. Kohli", "S. Yadav", "R. Pant",
      "H. Pandya", "S. Dube", "A. Patel", "K. Yadav", "A. Singh", "J. Bumrah"
    ],
    bowlers: ["J. Bumrah", "A. Singh", "K. Yadav", "A. Patel", "H. Pandya"]
  },
  AUS: {
    batters: [
      "T. Head", "D. Warner", "M. Marsh", "G. Maxwell", "M. Stoinis",
      "T. David", "M. Wade", "P. Cummins", "M. Starc", "A. Zampa", "J. Hazlewood"
    ],
    bowlers: ["M. Starc", "J. Hazlewood", "P. Cummins", "A. Zampa", "G. Maxwell"]
  },
  BLR: {
    batters: [
      "V. Kohli",
      "F. Du Plessis",
      "R. Patidar",
      "G. Maxwell",
      "C. Green",
      "D. Karthik",
      "M. Lomror",
      "S. Chauhan",
      "M. Siraj",
      "Y. Dayal",
      "V. Vyshak"
    ],
    bowlers: ["M. Siraj", "Y. Dayal", "V. Vyshak", "G. Maxwell", "C. Green"]
  },
  MUM: {
    batters: [
      "R. Sharma",
      "I. Kishan",
      "A. Sharma",
      "S. Yadav",
      "R. Nair",
      "T. Varma",
      "H. Pandya",
      "T. David",
      "J. Bumrah",
      "K. Patel",
      "P. Chawla"
    ],
    bowlers: ["J. Bumrah", "K. Patel", "H. Pandya", "P. Chawla", "A. Sharma"]
  }
};

function getTeamLineup(teamCode: string): { batters: string[]; bowlers: string[] } {
  return (
    TEAM_ROSTERS[teamCode] ?? {
      batters: Array.from({ length: 11 }, (_, i) => `${teamCode} Batter ${i + 1}`),
      bowlers: Array.from({ length: 5 }, (_, i) => `${teamCode} Bowler ${i + 1}`)
    }
  );
}

export function getPlayingXI(teamCode: string): string[] {
  return [...getTeamLineup(teamCode).batters];
}

export function buildTossInfo(
  winnerCode: string,
  winnerName: string,
  decision: TossDecision
): TossInfo {
  return {
    winnerCode,
    winnerName,
    decision,
    summary: `${winnerName} won the toss and elected to ${decision}`
  };
}

export function formatDismissal(dismissalType: DismissalType, bowler: string): string {
  switch (dismissalType) {
    case "run_out":
      return "run out";
    case "bowled":
      return `b ${bowler}`;
    case "caught":
      return `caught b ${bowler}`;
    case "lbw":
      return `lbw b ${bowler}`;
    case "stumped":
      return `stumped b ${bowler}`;
    case "hit_wicket":
      return `hit wicket b ${bowler}`;
    default:
      return `${dismissalType} (${bowler})`;
  }
}

export function formatOvers(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const balls = legalBalls % 6;
  return `${completedOvers}.${balls}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) {
    return 0;
  }
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function isLegalDelivery(extrasType: ExtrasType): boolean {
  return extrasType !== "wide" && extrasType !== "no_ball";
}

export interface NormalizedDeliveryInput {
  runsBatter: number;
  extrasType: ExtrasType;
  runsExtras: number;
  isWicket: boolean;
  dismissalType: DismissalType;
  outBatterRole?: OutBatterRole;
}

export function normalizeAndValidateDelivery(raw: {
  runsBatter?: number;
  extrasType?: ExtrasType;
  runsExtras?: number;
  isWicket?: boolean;
  dismissalType?: DismissalType;
  outBatterRole?: OutBatterRole;
}): NormalizedDeliveryInput {
  const extrasType: ExtrasType = raw.extrasType ?? "none";
  const runsBatter = raw.runsBatter ?? 0;
  const defaultExtras = extrasType === "wide" || extrasType === "no_ball" ? 1 : 0;
  const runsExtras = raw.runsExtras ?? defaultExtras;
  const isWicket = raw.isWicket ?? false;
  const dismissalType: DismissalType = raw.dismissalType ?? (isWicket ? "caught" : "none");
  const outBatterRole = raw.outBatterRole;

  if (extrasType === "none" && runsExtras > 0) {
    throw new AppError({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "runsExtras must be 0 when extrasType is none."
    });
  }
  if ((extrasType === "wide" || extrasType === "no_ball") && runsExtras < 1) {
    throw new AppError({
      status: 400,
      code: "VALIDATION_ERROR",
      message: `extrasType ${extrasType} requires at least 1 extra run.`
    });
  }
  if (extrasType === "wide" && runsBatter > 0) {
    throw new AppError({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Batter cannot score runs off the bat on a wide."
    });
  }
  if ((extrasType === "bye" || extrasType === "leg_bye") && (runsBatter > 0 || runsExtras < 1)) {
    throw new AppError({
      status: 400,
      code: "VALIDATION_ERROR",
      message: `${extrasType} requires runsBatter to be 0 and runsExtras >= 1.`
    });
  }
  if (isWicket && dismissalType === "none") {
    throw new AppError({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "A wicket delivery requires a dismissalType other than none."
    });
  }
  if (!isWicket && dismissalType !== "none") {
    throw new AppError({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "dismissalType must be none when isWicket is false."
    });
  }
  if (extrasType === "no_ball" && dismissalType === "lbw") {
    throw new AppError({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "LBW cannot occur off a no-ball."
    });
  }
  if (
    extrasType === "wide" &&
    (dismissalType === "bowled" || dismissalType === "caught" || dismissalType === "lbw")
  ) {
    throw new AppError({
      status: 400,
      code: "VALIDATION_ERROR",
      message: `${dismissalType} cannot occur off a wide.`
    });
  }

  if (outBatterRole !== undefined && (!isWicket || dismissalType !== "run_out")) {
    throw new AppError({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "outBatterRole is only valid for run_out dismissals."
    });
  }

  return {
    runsBatter,
    extrasType,
    runsExtras,
    isWicket,
    dismissalType,
    ...(outBatterRole !== undefined ? { outBatterRole } : {})
  };
}

export function computeInningsState(params: {
  match: MatchRecord;
  innings: 1 | 2;
  cycleBalls: BallEvent[];
}): InningsState {
  const { match, innings, cycleBalls } = params;
  const inningsBalls = cycleBalls
    .filter((b) => b.innings === innings)
    .sort((a, b) => a.seq - b.seq);

  const battingCode = innings === 1 ? match.team1Code : match.team2Code;
  const battingName = innings === 1 ? match.team1Name : match.team2Name;
  const bowlingCode = innings === 1 ? match.team2Code : match.team1Code;
  const bowlingName = innings === 1 ? match.team2Name : match.team1Name;

  const battingLineup = getTeamLineup(battingCode).batters;
  const bowlingLineup = getTeamLineup(bowlingCode).bowlers;

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras = { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };
  const overRunsByNumber: Record<number, number> = {};
  const overBowlerRunsByNumber: Record<number, number> = {};
  const overLegalCountByNumber: Record<number, number> = {};
  const fallOfWickets: FallOfWicket[] = [];

  let striker = battingLineup[0] ?? `${battingCode} Batter 1`;
  let nonStriker = battingLineup[1] ?? `${battingCode} Batter 2`;
  let nextBatterIndex = 2;
  let currentBowler = bowlingLineup[0] ?? `${bowlingCode} Bowler 1`;
  let lastWicket: InningsState["lastWicket"] = null;

  const batterMap = new Map<string, BatterStats>();
  const ensureBatter = (name: string): BatterStats => {
    let existing = batterMap.get(name);
    if (!existing) {
      existing = {
        name,
        onStrike: false,
        out: false,
        dismissal: null,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0
      };
      batterMap.set(name, existing);
    }
    return existing;
  };
  ensureBatter(striker);
  ensureBatter(nonStriker);

  const bowlerMap = new Map<string, BowlerStats>();
  const ensureBowler = (name: string): BowlerStats => {
    let existing = bowlerMap.get(name);
    if (!existing) {
      existing = {
        name,
        overs: "0.0",
        legalBalls: 0,
        maidens: 0,
        runs: 0,
        wickets: 0,
        economy: 0
      };
      bowlerMap.set(name, existing);
    }
    return existing;
  };

  let currentOverDeliveries = 0;
  let legalBallsInCurrentOver = 0;

  for (const ball of inningsBalls) {
    runs += ball.runsTotal;
    extras.total += ball.runsExtras;
    if (ball.extrasType === "wide") extras.wides += ball.runsExtras;
    if (ball.extrasType === "no_ball") extras.noBalls += ball.runsExtras;
    if (ball.extrasType === "bye") extras.byes += ball.runsExtras;
    if (ball.extrasType === "leg_bye") extras.legByes += ball.runsExtras;

    overRunsByNumber[ball.over] = (overRunsByNumber[ball.over] ?? 0) + ball.runsTotal;

    const bat = ensureBatter(ball.batter);
    ensureBatter(ball.nonStriker);
    if (ball.extrasType !== "wide") {
      bat.balls += 1;
    }
    bat.runs += ball.runsBatter;
    if (ball.runsBatter === 4) bat.fours += 1;
    if (ball.runsBatter === 6) bat.sixes += 1;
    bat.strikeRate = bat.balls > 0 ? Number(((bat.runs * 100) / bat.balls).toFixed(2)) : 0;

    const bowl = ensureBowler(ball.bowler);
    const bowlerChargedRuns =
      ball.extrasType === "bye" || ball.extrasType === "leg_bye"
        ? 0
        : ball.runsBatter + (ball.extrasType === "wide" || ball.extrasType === "no_ball" ? ball.runsExtras : 0);
    bowl.runs += bowlerChargedRuns;
    overBowlerRunsByNumber[ball.over] = (overBowlerRunsByNumber[ball.over] ?? 0) + bowlerChargedRuns;

    if (ball.isLegal) {
      legalBalls += 1;
      bowl.legalBalls += 1;
      overLegalCountByNumber[ball.over] = (overLegalCountByNumber[ball.over] ?? 0) + 1;
      legalBallsInCurrentOver += 1;
    }
    bowl.overs = formatOvers(bowl.legalBalls);
    bowl.economy = calculateRunRate(bowl.runs, bowl.legalBalls);

    striker = ball.batter;
    nonStriker = ball.nonStriker;

    if (ball.isWicket) {
      wickets += 1;
      if (ball.dismissalType !== "run_out") {
        bowl.wickets += 1;
      }
      const outName = ball.outBatter ?? ball.batter;
      const outStat = ensureBatter(outName);
      outStat.out = true;
      outStat.dismissal = formatDismissal(ball.dismissalType, ball.bowler);
      const teamScore = `${runs}/${wickets}`;
      fallOfWickets.push({
        wicketNumber: wickets,
        batter: outName,
        dismissalType: ball.dismissalType,
        bowler: ball.dismissalType === "run_out" ? null : ball.bowler,
        runs,
        score: teamScore,
        overDisplay: ball.overDisplay,
        legalBalls
      });
      lastWicket = {
        batter: outName,
        dismissalType: ball.dismissalType,
        bowler: ball.bowler,
        overDisplay: ball.overDisplay,
        teamScore
      };

      if (wickets < 10) {
        const replacement =
          battingLineup[nextBatterIndex] ?? `${battingCode} Batter ${nextBatterIndex + 1}`;
        nextBatterIndex += 1;
        ensureBatter(replacement);
        if (outName === nonStriker) {
          nonStriker = replacement;
        } else {
          striker = replacement;
        }
      }
    }

    // Strike rotation from completed runs
    const runningRuns =
      ball.extrasType === "wide"
        ? Math.max(0, ball.runsExtras - 1)
        : ball.extrasType === "no_ball"
          ? ball.runsBatter + Math.max(0, ball.runsExtras - 1)
          : ball.runsBatter + ball.runsExtras;

    if (runningRuns % 2 === 1) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    currentOverDeliveries += 1;
    if (ball.isLegal && legalBallsInCurrentOver === 6) {
      if ((overBowlerRunsByNumber[ball.over] ?? 0) === 0) {
        bowl.maidens += 1;
      }
      [striker, nonStriker] = [nonStriker, striker];
      currentOverDeliveries = 0;
      legalBallsInCurrentOver = 0;
      const nextOverIdx = Math.floor(legalBalls / 6);
      currentBowler = bowlingLineup[nextOverIdx % bowlingLineup.length] ?? currentBowler;
    }
  }

  const completedOvers = Object.entries(overLegalCountByNumber)
    .filter(([, count]) => count >= 6)
    .map(([overStr]) => Number(overStr))
    .sort((a, b) => a - b);

  let completionReason: InningsState["completionReason"] = null;
  if (innings === 2 && match.target !== null && runs >= match.target) {
    completionReason = "target_reached";
  } else if (wickets >= 10) {
    completionReason = "all_out";
  } else if (legalBalls >= match.maxOvers * 6) {
    completionReason = "overs_completed";
  }
  const completed = completionReason !== null;

  for (const b of batterMap.values()) {
    b.onStrike = !completed && !b.out && b.name === striker;
  }

  const currentOver = completed
    ? Math.max(1, Math.ceil(legalBalls / 6))
    : Math.floor(legalBalls / 6) + 1;

  const batters = Array.from(batterMap.values());
  const battedNames = new Set(batters.map((b) => b.name));
  const yetToBat = battingLineup.filter((name) => !battedNames.has(name));

  return {
    innings,
    battingTeamCode: battingCode,
    battingTeamName: battingName,
    bowlingTeamCode: bowlingCode,
    bowlingTeamName: bowlingName,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
    extras,
    currentOver,
    currentOverDeliveries,
    legalBallsInCurrentOver,
    overRunsByNumber,
    completedOvers,
    striker,
    nonStriker,
    currentBowler,
    nextBatterIndex,
    batters,
    yetToBat,
    bowlers: Array.from(bowlerMap.values()),
    fallOfWickets,
    lastWicket,
    completed,
    completionReason
  };
}

export function buildInningsScorecard(state: InningsState): InningsScorecard {
  return {
    innings: state.innings,
    battingTeamCode: state.battingTeamCode,
    battingTeamName: state.battingTeamName,
    bowlingTeamCode: state.bowlingTeamCode,
    bowlingTeamName: state.bowlingTeamName,
    runs: state.runs,
    wickets: state.wickets,
    legalBalls: state.legalBalls,
    overs: state.overs,
    runRate: state.runRate,
    overRunsByNumber: state.overRunsByNumber,
    extras: state.extras,
    batters: state.batters,
    yetToBat: state.yetToBat,
    bowlers: state.bowlers,
    fallOfWickets: state.fallOfWickets,
    completed: state.completed,
    completionReason: state.completionReason
  };
}

export function computeMatchResult(params: {
  match: MatchRecord;
  innings1: InningsState;
  innings2: InningsState | null;
}): MatchResult | null {
  const { match, innings1, innings2 } = params;
  if (match.status !== "completed" || !innings2) {
    return null;
  }

  if (innings2.runs > innings1.runs) {
    const margin = Math.max(0, 10 - innings2.wickets);
    const ballsRemaining = Math.max(0, match.maxOvers * 6 - innings2.legalBalls);
    const wicketLabel = margin === 1 ? "wicket" : "wickets";
    const ballLabel = ballsRemaining === 1 ? "ball" : "balls";
    const summary =
      ballsRemaining > 0
        ? `${match.team2Name} won by ${margin} ${wicketLabel} (${ballsRemaining} ${ballLabel} remaining)`
        : `${match.team2Name} won by ${margin} ${wicketLabel}`;
    return {
      outcome: "win",
      winnerCode: match.team2Code,
      winnerName: match.team2Name,
      winBy: "wickets",
      margin,
      ballsRemaining,
      summary
    };
  }

  if (innings1.runs > innings2.runs) {
    const margin = innings1.runs - innings2.runs;
    const runLabel = margin === 1 ? "run" : "runs";
    return {
      outcome: "win",
      winnerCode: match.team1Code,
      winnerName: match.team1Name,
      winBy: "runs",
      margin,
      ballsRemaining: null,
      summary: `${match.team1Name} won by ${margin} ${runLabel}`
    };
  }

  return {
    outcome: "tie",
    winnerCode: null,
    winnerName: null,
    winBy: null,
    margin: null,
    ballsRemaining: null,
    summary: "Match tied"
  };
}

export interface PreparedDelivery {
  appendInput: AppendBallInput;
  completedOver: { innings: 1 | 2; over: number; actualRuns: number } | null;
  inningsCompleted: { innings: 1 | 2; completedMidOver: boolean; incompleteOver: number | null } | null;
  matchCompleted: boolean;
}

export function prepareNextDelivery(params: {
  match: MatchRecord;
  cycleBalls: BallEvent[];
  delivery: NormalizedDeliveryInput;
}): PreparedDelivery {
  const { match, cycleBalls, delivery } = params;

  const innings1 = computeInningsState({ match, innings: 1, cycleBalls });
  let target = match.target;
  let activeInnings: 1 | 2 = match.currentInnings;
  let activeState = activeInnings === 1 ? innings1 : computeInningsState({ match, innings: 2, cycleBalls });

  if (activeInnings === 1 && innings1.completed) {
    activeInnings = 2;
    target = innings1.runs + 1;
    activeState = computeInningsState({ match, innings: 2, cycleBalls });
  }

  if (activeState.completed) {
    throw new AppError({
      status: 409,
      code: "CONFLICT",
      message: "Match has already completed. Pass reset: true to start a new match cycle."
    });
  }

  const legal = isLegalDelivery(delivery.extrasType);
  const nextOver = activeState.currentOver;
  const nextDeliveryIndex = activeState.currentOverDeliveries + 1;
  const nextBallInOver = activeState.legalBallsInCurrentOver + (legal ? 1 : 0);
  const nextLegalBalls = activeState.legalBalls + (legal ? 1 : 0);
  const overDisplay = `${nextOver - 1}.${nextBallInOver}`;

  const runsTotal = delivery.runsBatter + delivery.runsExtras;
  const nextRuns = activeState.runs + runsTotal;
  const nextWickets = activeState.wickets + (delivery.isWicket ? 1 : 0);
  const nextOversStr = formatOvers(nextLegalBalls);
  const nextRunRate = calculateRunRate(nextRuns, nextLegalBalls);

  const overCompletedNow = legal && nextBallInOver === 6;
  const overRunsAfter = (activeState.overRunsByNumber[nextOver] ?? 0) + runsTotal;

  const targetReached = activeInnings === 2 && target !== null && nextRuns >= target;
  const allOut = nextWickets >= 10;
  const oversExhausted = nextLegalBalls >= match.maxOvers * 6;
  const inningsEndedNow = targetReached || allOut || oversExhausted;

  let nextCurrentInnings: 1 | 2 = activeInnings;
  let nextMatchStatus: MatchRecord["status"] = "live";
  let nextTarget = target;

  if (activeInnings === 1 && inningsEndedNow) {
    nextTarget = nextRuns + 1;
    nextCurrentInnings = 2;
  } else if (activeInnings === 2 && inningsEndedNow) {
    nextMatchStatus = "completed";
  }

  return {
    appendInput: {
      matchId: match.id,
      cycle: match.cycle,
      innings: activeInnings,
      over: nextOver,
      deliveryIndex: nextDeliveryIndex,
      ballInOver: nextBallInOver,
      overDisplay,
      runsBatter: delivery.runsBatter,
      runsExtras: delivery.runsExtras,
      runsTotal,
      extrasType: delivery.extrasType,
      isLegal: legal,
      isWicket: delivery.isWicket,
      dismissalType: delivery.dismissalType,
      batter: activeState.striker,
      nonStriker: activeState.nonStriker,
      bowler: activeState.currentBowler,
      outBatter: !delivery.isWicket
        ? null
        : delivery.dismissalType === "run_out" && delivery.outBatterRole === "non_striker"
          ? activeState.nonStriker
          : activeState.striker,
      scoreSnapshot: {
        runs: nextRuns,
        wickets: nextWickets,
        overs: nextOversStr,
        runRate: nextRunRate
      },
      nextMatchStatus,
      nextCurrentInnings,
      nextTarget
    },
    completedOver: overCompletedNow
      ? { innings: activeInnings, over: nextOver, actualRuns: overRunsAfter }
      : null,
    inningsCompleted: inningsEndedNow
      ? {
          innings: activeInnings,
          completedMidOver: !overCompletedNow,
          incompleteOver: !overCompletedNow ? nextOver : null
        }
      : null,
    matchCompleted: activeInnings === 2 && inningsEndedNow
  };
}
