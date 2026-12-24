import { computeInningsState } from "./cricket.js";
import type { BallEvent, InningsState, MatchRecord } from "./types.js";

export interface MatchFacts {
  matchId: string;
  title: string;
  status: MatchRecord["status"];
  currentInnings: 1 | 2;
  target: number | null;
  asOfSeq: number;
  innings1: {
    team: string;
    runs: number;
    wickets: number;
    overs: string;
    runRate: number;
    extras: InningsState["extras"];
    topScorer: { name: string; runs: number; balls: number; fours: number; sixes: number; strikeRate: number } | null;
    topBowler: { name: string; wickets: number; runs: number; overs: string; economy: number } | null;
    lastWicket: InningsState["lastWicket"];
    batters: InningsState["batters"];
    bowlers: InningsState["bowlers"];
    overRunsByNumber: Record<number, number>;
  };
  innings2: {
    team: string;
    runs: number;
    wickets: number;
    overs: string;
    runRate: number;
    requiredRunRate: number | null;
    runsNeeded: number | null;
    ballsRemaining: number | null;
    extras: InningsState["extras"];
    topScorer: { name: string; runs: number; balls: number; fours: number; sixes: number; strikeRate: number } | null;
    topBowler: { name: string; wickets: number; runs: number; overs: string; economy: number } | null;
    lastWicket: InningsState["lastWicket"];
    batters: InningsState["batters"];
    bowlers: InningsState["bowlers"];
    overRunsByNumber: Record<number, number>;
  } | null;
  lastBall: BallEvent | null;
}

function summarizeInnings(match: MatchRecord, state: InningsState) {
  const sortedBatters = [...state.batters].sort(
    (a, b) => b.runs - a.runs || a.balls - b.balls
  );
  const topBat = sortedBatters[0] ?? null;

  const sortedBowlers = [...state.bowlers].sort(
    (a, b) => b.wickets - a.wickets || a.runs - b.runs
  );
  const topBowl = sortedBowlers[0] ?? null;

  const totalBalls = match.maxOvers * 6;
  const ballsRemaining =
    state.innings === 2 ? Math.max(0, totalBalls - state.legalBalls) : null;
  const runsNeeded =
    state.innings === 2 && match.target !== null
      ? Math.max(0, match.target - state.runs)
      : null;
  const requiredRunRate =
    state.innings === 2 && runsNeeded !== null && ballsRemaining !== null && ballsRemaining > 0
      ? Number(((runsNeeded * 6) / ballsRemaining).toFixed(2))
      : null;

  return {
    team: state.battingTeamName,
    runs: state.runs,
    wickets: state.wickets,
    overs: state.overs,
    runRate: state.runRate,
    requiredRunRate,
    runsNeeded,
    ballsRemaining,
    extras: state.extras,
    topScorer: topBat
      ? {
          name: topBat.name,
          runs: topBat.runs,
          balls: topBat.balls,
          fours: topBat.fours,
          sixes: topBat.sixes,
          strikeRate: topBat.strikeRate
        }
      : null,
    topBowler: topBowl
      ? {
          name: topBowl.name,
          wickets: topBowl.wickets,
          runs: topBowl.runs,
          overs: topBowl.overs,
          economy: topBowl.economy
        }
      : null,
    lastWicket: state.lastWicket,
    batters: state.batters,
    bowlers: state.bowlers,
    overRunsByNumber: state.overRunsByNumber
  };
}

export function buildMatchFacts(match: MatchRecord, cycleBalls: BallEvent[]): MatchFacts {
  const i1 = computeInningsState({ match, innings: 1, cycleBalls });
  const hasInnings2 =
    match.currentInnings === 2 || cycleBalls.some((b) => b.innings === 2);
  const i2 = hasInnings2 ? computeInningsState({ match, innings: 2, cycleBalls }) : null;

  const lastBall =
    cycleBalls.length > 0 ? cycleBalls[cycleBalls.length - 1] ?? null : null;

  return {
    matchId: match.id,
    title: match.title,
    status: match.status,
    currentInnings: match.currentInnings,
    target: match.target,
    asOfSeq: match.lastSeq,
    innings1: summarizeInnings(match, i1),
    innings2: i2 ? summarizeInnings(match, i2) : null,
    lastBall
  };
}

const REFUSAL_PATTERNS: RegExp[] = [
  /\b(weather|rain|forecast|temperature|pitch report|tickets|salary|contract|wife|girlfriend|net worth|betting|odds|dream11|who will win|predict the winner|tomorrow|next match)\b/i
];

export interface AskResolution {
  answer: string;
  grounded: boolean;
}

export function answerFromMatchFactsDeterministic(
  question: string,
  facts: MatchFacts
): AskResolution | null {
  const q = question.trim().toLowerCase();

  for (const pat of REFUSAL_PATTERNS) {
    if (pat.test(q)) {
      return {
        answer:
          "That information is not available in the recorded match data. Ask about recorded scores, batters, bowlers, overs, extras, or wickets.",
        grounded: false
      };
    }
  }

  if (facts.asOfSeq === 0 && !facts.lastBall) {
    return {
      answer: "No deliveries have been recorded in this match cycle yet.",
      grounded: false
    };
  }

  const active = facts.innings2 ?? facts.innings1;

  if (/\b(top scorer|highest scorer|most runs|leading run)\b/.test(q)) {
    const allBatters = [
      ...facts.innings1.batters.map((b) => ({ ...b, team: facts.innings1.team })),
      ...(facts.innings2?.batters.map((b) => ({ ...b, team: facts.innings2!.team })) ?? [])
    ].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
    const leader = allBatters[0];
    if (!leader || leader.balls === 0) {
      return {
        answer: "No batter runs have been recorded yet in this match cycle.",
        grounded: false
      };
    }
    return {
      answer: `${leader.name} (${leader.team}) is the top scorer with ${leader.runs} runs off ${leader.balls} balls (${leader.fours} fours, ${leader.sixes} sixes, strike rate ${leader.strikeRate}).`,
      grounded: true
    };
  }

  if (/\b(top bowler|best bowler|most wickets|leading wicket)\b/.test(q)) {
    const allBowlers = [
      ...facts.innings1.bowlers.map((b) => ({ ...b, team: facts.innings1.team })),
      ...(facts.innings2?.bowlers.map((b) => ({ ...b, team: facts.innings2!.team })) ?? [])
    ].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);
    const leader = allBowlers[0];
    if (!leader || leader.legalBalls === 0) {
      return {
        answer: "No bowling figures have been recorded yet in this match cycle.",
        grounded: false
      };
    }
    return {
      answer: `${leader.name} has the best recorded figures with ${leader.wickets} wickets for ${leader.runs} runs in ${leader.overs} overs (economy ${leader.economy}).`,
      grounded: true
    };
  }

  if (/\b(last wicket|recent wicket|who got out|latest wicket)\b/.test(q)) {
    const lw = facts.innings2?.lastWicket ?? facts.innings1.lastWicket;
    if (!lw) {
      return {
        answer: "No wickets have fallen yet in the recorded deliveries.",
        grounded: true
      };
    }
    return {
      answer: `The last recorded wicket was ${lw.batter} (${lw.dismissalType} off ${lw.bowler}) at ${lw.overDisplay} overs with the score at ${lw.teamScore}.`,
      grounded: true
    };
  }

  if (/\b(extras|wides|no[- ]?balls|byes)\b/.test(q)) {
    const ex = active.extras;
    return {
      answer: `${active.team} have ${ex.total} extras in the current innings (${ex.wides} wides, ${ex.noBalls} no-balls, ${ex.byes} byes, ${ex.legByes} leg-byes).`,
      grounded: true
    };
  }

  const overMatch = /\bover\s+(\d+)\b/.exec(q);
  if (overMatch?.[1]) {
    const overNum = Number(overMatch[1]);
    const overRuns = active.overRunsByNumber[overNum];
    if (overRuns === undefined) {
      return {
        answer: `Over ${overNum} has not been recorded yet in the current innings.`,
        grounded: false
      };
    }
    return {
      answer: `${active.team} scored ${overRuns} runs in over ${overNum} of innings ${facts.currentInnings}.`,
      grounded: true
    };
  }

  if (/\b(score|scorecard|run rate|required|target|overs|how many runs|wickets)\b/.test(q)) {
    const chaseNote =
      facts.innings2 && facts.target !== null
        ? ` Target is ${facts.target}; ${facts.innings2.runsNeeded} runs needed from ${facts.innings2.ballsRemaining} balls (RRR ${facts.innings2.requiredRunRate ?? 0}).`
        : "";
    return {
      answer: `${active.team} are ${active.runs}/${active.wickets} in ${active.overs} overs (CRR ${active.runRate}).${chaseNote}`,
      grounded: true
    };
  }

  if (/\b(last ball|latest ball|last delivery)\b/.test(q) && facts.lastBall) {
    const b = facts.lastBall;
    return {
      answer: `Last recorded ball (${b.overDisplay}, seq ${b.seq}): ${b.bowler} to ${b.batter}, ${b.runsTotal} runs (${b.extrasType}${b.isWicket ? `, wicket: ${b.dismissalType}` : ""}).`,
      grounded: true
    };
  }

  return null;
}
