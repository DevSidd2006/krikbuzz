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
    scoreAfterOverByNumber: Record<number, { runs: number; wickets: number }>;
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
    scoreAfterOverByNumber: Record<number, { runs: number; wickets: number }>;
  } | null;
  lastBall: BallEvent | null;
}

function summarizeInnings(match: MatchRecord, state: InningsState, cycleBalls: BallEvent[]) {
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

  let legalBalls = 0;
  const scoreAfterOverByNumber: Record<number, { runs: number; wickets: number }> = {};
  for (const ball of cycleBalls.filter((item) => item.innings === state.innings).sort((a, b) => a.seq - b.seq)) {
    if (!ball.isLegal) continue;
    legalBalls += 1;
    if (legalBalls % 6 === 0) {
      scoreAfterOverByNumber[legalBalls / 6] = {
        runs: ball.scoreSnapshot.runs,
        wickets: ball.scoreSnapshot.wickets
      };
    }
  }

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
    overRunsByNumber: state.overRunsByNumber,
    scoreAfterOverByNumber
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
    innings1: summarizeInnings(match, i1, cycleBalls),
    innings2: i2 ? summarizeInnings(match, i2, cycleBalls) : null,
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

type InningsFacts = MatchFacts["innings1"];

interface RequestedTeam {
  name: string;
  innings: 1 | 2 | null;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function titleTeams(facts: MatchFacts): string[] {
  return (typeof facts.title === "string" ? facts.title : "")
    .split(/\s+vs\.?\s+/i)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function getTeamRefs(facts: MatchFacts): RequestedTeam[] {
  const first = facts.innings1.team;
  const refs: RequestedTeam[] = [{ name: first, innings: 1 }];
  const second =
    facts.innings2?.team ??
    titleTeams(facts).find((team) => team.toLowerCase() !== first.toLowerCase());
  if (second && !refs.some((ref) => ref.name.toLowerCase() === second.toLowerCase())) {
    refs.push({ name: second, innings: facts.innings2 ? 2 : null });
  }
  return refs;
}

/** Return the single team explicitly named in the question, if any. */
function detectRequestedTeam(questionLower: string, facts: MatchFacts): RequestedTeam | null {
  const refs = getTeamRefs(facts);
  const firstTokenCounts = new Map<string, number>();
  for (const ref of refs) {
    const token = ref.name.toLowerCase().split(/\s+/)[0] ?? "";
    firstTokenCounts.set(token, (firstTokenCounts.get(token) ?? 0) + 1);
  }
  const matches = refs.filter((ref) => {
    const name = ref.name.toLowerCase();
    if (questionLower.includes(name)) {
      return true;
    }
    const token = name.split(/\s+/)[0] ?? "";
    return (
      token.length >= 3 &&
      firstTokenCounts.get(token) === 1 &&
      new RegExp(`\\b${escapeRegExp(token)}\\b`).test(questionLower)
    );
  });
  return matches.length === 1 ? matches[0]! : null;
}

function inningsForTeam(
  facts: MatchFacts,
  team: RequestedTeam
): { innings: 1 | 2; data: InningsFacts } | null {
  if (team.innings === 2 && facts.innings2) {
    return { innings: 2, data: facts.innings2 };
  }
  if (team.innings === 1) {
    return { innings: 1, data: facts.innings1 };
  }
  return null;
}

/** Bowlers in an innings spell for the opposing team. */
function bowlingTeamFor(facts: MatchFacts, innings: 1 | 2): string | null {
  if (innings === 1) {
    return (
      facts.innings2?.team ??
      titleTeams(facts).find(
        (team) => team.toLowerCase() !== facts.innings1.team.toLowerCase()
      ) ??
      null
    );
  }
  return facts.innings1.team;
}

function teamDataUnavailable(team: RequestedTeam): AskResolution {
  return {
    answer: `No recorded match data is available for ${team.name} yet in this match cycle.`,
    grounded: false
  };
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
  const activeInnings: 1 | 2 = facts.innings2 ? 2 : 1;
  const requestedTeam = detectRequestedTeam(q, facts);
  const requestedInnings = requestedTeam ? inningsForTeam(facts, requestedTeam) : null;
  const explicitInnings = /\b(?:innings|inning)\s*(1|2)\b|\b(first|second)\s+innings\b/.exec(q);
  const inningsNumber = explicitInnings
    ? explicitInnings[1] === "1" || explicitInnings[2] === "first" ? 1 : 2
    : null;
  if (inningsNumber === 2 && !facts.innings2) {
    return {
      answer: "Innings 2 has not been recorded yet in this match cycle.",
      grounded: false
    };
  }
  if (requestedTeam && !requestedInnings) {
    return teamDataUnavailable(requestedTeam);
  }

  if (/\b(top scorer|highest scorer|most runs|leading run)\b/.test(q)) {
    const allBatters = [
      ...facts.innings1.batters.map((b) => ({ ...b, team: facts.innings1.team })),
      ...(facts.innings2?.batters.map((b) => ({ ...b, team: facts.innings2!.team })) ?? [])
    ]
      .filter((b) => !requestedTeam || b.team === requestedTeam.name)
      .sort((a, b) => b.runs - a.runs || a.balls - b.balls);
    const leader = allBatters[0];
    if (!leader || leader.balls === 0) {
      return {
        answer: requestedTeam
          ? `No batter runs have been recorded yet for ${requestedTeam.name} in this match cycle.`
          : "No batter runs have been recorded yet in this match cycle.",
        grounded: false
      };
    }
    return {
      answer: `${leader.name} (${leader.team}) is the top scorer with ${leader.runs} runs off ${leader.balls} balls (${leader.fours} fours, ${leader.sixes} sixes, strike rate ${leader.strikeRate}).`,
      grounded: true
    };
  }

  if (/\b(top bowler|best bowler|most wickets|leading wicket)\b/.test(q)) {
    const innings1BowlingTeam = bowlingTeamFor(facts, 1) ?? "";
    const allBowlers = [
      ...facts.innings1.bowlers.map((b) => ({ ...b, team: innings1BowlingTeam })),
      ...(facts.innings2?.bowlers.map((b) => ({ ...b, team: facts.innings1.team })) ?? [])
    ]
      .filter((b) => !requestedTeam || b.team === requestedTeam.name)
      .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);
    const leader = allBowlers[0];
    if (!leader || leader.legalBalls === 0) {
      return {
        answer: requestedTeam
          ? `No bowling figures have been recorded yet for ${requestedTeam.name} in this match cycle.`
          : "No bowling figures have been recorded yet in this match cycle.",
        grounded: false
      };
    }
    return {
      answer: `${leader.name} has the best recorded figures with ${leader.wickets} wickets for ${leader.runs} runs in ${leader.overs} overs (economy ${leader.economy}).`,
      grounded: true
    };
  }

  const currentView: { innings: 1 | 2; data: InningsFacts } = {
    innings: activeInnings,
    data: active
  };
  const selected = inningsNumber === 1
    ? { innings: 1 as const, data: facts.innings1 }
    : inningsNumber === 2
      ? facts.innings2 ? { innings: 2 as const, data: facts.innings2 } : null
      : requestedTeam ? requestedInnings : currentView;

  if (/\b(last wicket|recent wicket|who got out|latest wicket)\b/.test(q)) {
    if (!selected) {
      return teamDataUnavailable(requestedTeam!);
    }
    const lw = selected.data.lastWicket;
    if (!lw) {
      return {
        answer: `No wickets have fallen yet for ${selected.data.team} in this match cycle.`,
        grounded: true
      };
    }
    return {
      answer: `The last recorded wicket was ${lw.batter} (${lw.dismissalType} off ${lw.bowler}) at ${lw.overDisplay} overs with the score at ${lw.teamScore}.`,
      grounded: true
    };
  }

  if (/\b(extras|wides|no[- ]?balls|byes)\b/.test(q)) {
    if (!selected) {
      return teamDataUnavailable(requestedTeam!);
    }
    const ex = selected.data.extras;
    return {
      answer: `${selected.data.team} have ${ex.total} extras in innings ${selected.innings} (${ex.wides} wides, ${ex.noBalls} no-balls, ${ex.byes} byes, ${ex.legByes} leg-byes).`,
      grounded: true
    };
  }

  if (/\b(runs|score|scored)\b/.test(q)) {
    const namedBatters = [
      ...facts.innings1.batters.map((batter) => ({ batter, team: facts.innings1.team, innings: 1 })),
      ...(facts.innings2?.batters.map((batter) => ({ batter, team: facts.innings2!.team, innings: 2 })) ?? [])
    ].filter(({ batter }) => q.includes(batter.name.toLowerCase()));
    if (namedBatters.length === 1) {
      const { batter, team, innings } = namedBatters[0]!;
      return {
        answer: `${batter.name} scored ${batter.runs} runs off ${batter.balls} balls for ${team} in innings ${innings}.`,
        grounded: true
      };
    }
    if (/\bhow many runs did\b/.test(q) && !requestedTeam) {
      return {
        answer: "That batter's runs are not available in the recorded match data.",
        grounded: false
      };
    }
  }

  const completedOverMatch = /\b(?:after|at the end of)\s+(\d+)\s+overs?\b/.exec(q);
  if (completedOverMatch?.[1]) {
    if (!selected) return teamDataUnavailable(requestedTeam!);
    const overNum = Number(completedOverMatch[1]);
    const score = selected.data.scoreAfterOverByNumber[overNum];
    if (!score) {
      return {
        answer: `${selected.data.team}'s score after ${overNum} ${overNum === 1 ? "over" : "overs"} is not available in this match cycle.`,
        grounded: false
      };
    }
    return {
      answer: `${selected.data.team} were ${score.runs}/${score.wickets} after ${overNum} ${overNum === 1 ? "over" : "overs"} in innings ${selected.innings}.`,
      grounded: true
    };
  }

  const overMatch = /\bover\s+(\d+)\b/.exec(q);
  if (overMatch?.[1]) {
    if (!selected) {
      return teamDataUnavailable(requestedTeam!);
    }
    const overNum = Number(overMatch[1]);
    const overRuns = selected.data.overRunsByNumber[overNum];
    if (overRuns === undefined) {
      return {
        answer: `Over ${overNum} has not been recorded yet for ${selected.data.team} in this match cycle.`,
        grounded: false
      };
    }
    return {
      answer: `${selected.data.team} scored ${overRuns} runs in over ${overNum} of innings ${selected.innings}.`,
      grounded: true
    };
  }

  if (/\b(score|scorecard|run rate|required|target|overs|how many runs|wickets)\b/.test(q)) {
    if (!selected) {
      return teamDataUnavailable(requestedTeam!);
    }
    const chaseNote =
      selected.innings === 2 && facts.innings2 && facts.target !== null
        ? ` Target is ${facts.target}; ${facts.innings2.runsNeeded} runs needed from ${facts.innings2.ballsRemaining} balls (RRR ${facts.innings2.requiredRunRate ?? 0}).`
        : "";
    return {
      answer: `${selected.data.team} are ${selected.data.runs}/${selected.data.wickets} in ${selected.data.overs} overs (CRR ${selected.data.runRate}).${chaseNote}`,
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
