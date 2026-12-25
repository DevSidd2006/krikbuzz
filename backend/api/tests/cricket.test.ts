import { describe, expect, it } from "vitest";
import {
  buildInningsScorecard,
  computeInningsState,
  computeMatchResult,
  formatDismissal,
  getPlayingXI,
  normalizeAndValidateDelivery,
  prepareNextDelivery
} from "../src/domain/cricket.js";
import { getBucketForRuns, scorePrediction } from "../src/domain/predictions.js";
import type { BallEvent, MatchRecord } from "../src/domain/types.js";

function makeDemoMatch(overrides: Partial<MatchRecord> = {}): MatchRecord {
  return {
    id: "demo",
    title: "Bengaluru XI vs Mumbai XI",
    format: "T20",
    maxOvers: 20,
    status: "live",
    cycle: 1,
    currentInnings: 1,
    team1Code: "BLR",
    team1Name: "Bengaluru XI",
    team2Code: "MUM",
    team2Name: "Mumbai XI",
    target: null,
    lastSeq: 0,
    updatedAt: new Date().toISOString(),
    ...overrides
  };
}

function applyBall(match: MatchRecord, balls: BallEvent[], raw: Parameters<typeof normalizeAndValidateDelivery>[0]) {
  const delivery = normalizeAndValidateDelivery(raw);
  const prepared = prepareNextDelivery({ match, cycleBalls: balls, delivery });
  const seq = match.lastSeq + 1;
  const ball: BallEvent = {
    seq,
    matchId: prepared.appendInput.matchId,
    cycle: prepared.appendInput.cycle,
    innings: prepared.appendInput.innings,
    over: prepared.appendInput.over,
    deliveryIndex: prepared.appendInput.deliveryIndex,
    ballInOver: prepared.appendInput.ballInOver,
    overDisplay: prepared.appendInput.overDisplay,
    runsBatter: prepared.appendInput.runsBatter,
    runsExtras: prepared.appendInput.runsExtras,
    runsTotal: prepared.appendInput.runsTotal,
    extrasType: prepared.appendInput.extrasType,
    isLegal: prepared.appendInput.isLegal,
    isWicket: prepared.appendInput.isWicket,
    dismissalType: prepared.appendInput.dismissalType,
    batter: prepared.appendInput.batter,
    nonStriker: prepared.appendInput.nonStriker,
    bowler: prepared.appendInput.bowler,
    outBatter: prepared.appendInput.outBatter,
    commentary: null,
    scoreSnapshot: prepared.appendInput.scoreSnapshot,
    createdAt: new Date().toISOString()
  };
  balls.push(ball);
  match.lastSeq = seq;
  match.status = prepared.appendInput.nextMatchStatus;
  match.currentInnings = prepared.appendInput.nextCurrentInnings;
  match.target = prepared.appendInput.nextTarget;
  return { ball, prepared };
}

describe("Cricket rules engine", () => {
  it("handles five legal deliveries, a wide with a stumping, and keeps five legal deliveries", () => {
    const match = makeDemoMatch();
    const balls: BallEvent[] = [];

    for (let i = 0; i < 5; i += 1) {
      applyBall(match, balls, { runsBatter: 1, extrasType: "none" });
    }

    const { ball, prepared } = applyBall(match, balls, {
      extrasType: "wide",
      runsExtras: 1,
      isWicket: true,
      dismissalType: "stumped"
    });

    expect(ball.isLegal).toBe(false);
    expect(ball.overDisplay).toBe("0.5");
    expect(ball.scoreSnapshot.runs).toBe(6);
    expect(ball.scoreSnapshot.wickets).toBe(1);
    expect(ball.scoreSnapshot.overs).toBe("0.5");
    expect(prepared.completedOver).toBeNull();

    const next = applyBall(match, balls, { runsBatter: 0, extrasType: "none" });
    expect(next.ball.scoreSnapshot.overs).toBe("1.0");
    expect(next.prepared.completedOver).toEqual({ innings: 1, over: 1, actualRuns: 6 });
  });

  it("does not advance legal balls on a no-ball and bars LBW off a no-ball", () => {
    const match = makeDemoMatch();
    const balls: BallEvent[] = [];

    for (let i = 0; i < 5; i += 1) {
      applyBall(match, balls, { runsBatter: 0, extrasType: "none" });
    }

    const nb = applyBall(match, balls, {
      runsBatter: 4,
      extrasType: "no_ball",
      runsExtras: 1
    });
    expect(nb.ball.isLegal).toBe(false);
    expect(nb.ball.scoreSnapshot.runs).toBe(5);
    expect(nb.ball.scoreSnapshot.overs).toBe("0.5");
    expect(nb.prepared.completedOver).toBeNull();

    expect(() =>
      normalizeAndValidateDelivery({
        extrasType: "no_ball",
        runsExtras: 1,
        isWicket: true,
        dismissalType: "lbw"
      })
    ).toThrow(/LBW cannot occur off a no-ball/i);
  });

  it("credits byes and leg-byes to team total and legal overs without batter or bowler runs", () => {
    const match = makeDemoMatch();
    const balls: BallEvent[] = [];

    applyBall(match, balls, { extrasType: "bye", runsExtras: 2 });
    applyBall(match, balls, { extrasType: "leg_bye", runsExtras: 1 });

    const state = computeInningsState({ match, innings: 1, cycleBalls: balls });
    expect(state.runs).toBe(3);
    expect(state.overs).toBe("0.2");
    expect(state.extras.byes).toBe(2);
    expect(state.extras.legByes).toBe(1);
    expect(state.batters.every((b) => b.runs === 0)).toBe(true);
    expect(state.bowlers[0]?.runs).toBe(0);
    expect(state.bowlers[0]?.legalBalls).toBe(2);
  });

  it("ends a chase immediately when the target is reached mid-over", () => {
    const match = makeDemoMatch({ currentInnings: 2, target: 10 });
    const balls: BallEvent[] = [];

    applyBall(match, balls, { runsBatter: 4 });
    applyBall(match, balls, { runsBatter: 0 });
    const winning = applyBall(match, balls, { runsBatter: 6 });

    expect(winning.ball.scoreSnapshot.overs).toBe("0.3");
    expect(winning.prepared.inningsCompleted).toEqual({
      innings: 2,
      completedMidOver: true,
      incompleteOver: 1
    });
    expect(winning.prepared.matchCompleted).toBe(true);
    expect(match.status).toBe("completed");

    expect(() => applyBall(match, balls, { runsBatter: 1 })).toThrow(/completed/i);
  });

  it("tracks fall of wickets, yetToBat, truthful dismissals, and playing XI consistency", () => {
    const blrXI = getPlayingXI("BLR");
    const mumXI = getPlayingXI("MUM");
    expect(blrXI).toHaveLength(11);
    expect(mumXI).toHaveLength(11);
    expect(new Set(blrXI).size).toBe(11);
    expect(new Set(mumXI).size).toBe(11);

    // Defensive copy check
    blrXI.pop();
    expect(getPlayingXI("BLR")).toHaveLength(11);

    const match = makeDemoMatch();
    const balls: BallEvent[] = [];

    applyBall(match, balls, { runsBatter: 4 });
    applyBall(match, balls, { runsBatter: 0, isWicket: true, dismissalType: "bowled" });
    applyBall(match, balls, { runsBatter: 1 });
    applyBall(match, balls, { runsBatter: 0, isWicket: true, dismissalType: "run_out" });

    const state = computeInningsState({ match, innings: 1, cycleBalls: balls });
    const scorecard = buildInningsScorecard(state);

    expect(scorecard.battingTeamCode).toBe("BLR");
    expect(scorecard.bowlingTeamCode).toBe("MUM");
    expect(scorecard.batters.length + scorecard.yetToBat.length).toBe(11);
    expect(scorecard.bowlers).toHaveLength(1);
    expect(mumXI).toContain(scorecard.bowlers[0]?.name);
    expect(scorecard.bowlers[0]?.wickets).toBe(1); // bowled only, not run_out

    expect(scorecard.batters.find((b) => b.name === "V. Kohli")?.dismissal).toBe("b J. Bumrah");
    expect(scorecard.batters.find((b) => b.name === "F. Du Plessis")?.dismissal).toBe("run out");

    expect(scorecard.fallOfWickets).toEqual([
      {
        wicketNumber: 1,
        batter: "V. Kohli",
        dismissalType: "bowled",
        bowler: "J. Bumrah",
        runs: 4,
        score: "4/1",
        overDisplay: "0.2",
        legalBalls: 2
      },
      {
        wicketNumber: 2,
        batter: "F. Du Plessis",
        dismissalType: "run_out",
        bowler: null,
        runs: 5,
        score: "5/2",
        overDisplay: "0.4",
        legalBalls: 4
      }
    ]);
  });

  it("does not label bowler as catcher on caught dismissal without fielder data", () => {
    expect(formatDismissal("caught", "J. Bumrah")).toBe("c (fielder not recorded) b J. Bumrah");
    expect(formatDismissal("caught", "J. Bumrah")).not.toContain("c (J. Bumrah)");
  });

  it("supports run out for both striker and non-striker without crediting the bowler in FOW", () => {
    const match = makeDemoMatch();
    const balls: BallEvent[] = [];

    // Ball 1: run out non-striker (F. Du Plessis); striker (V. Kohli) stays
    const nonStrikerOut = applyBall(match, balls, {
      runsBatter: 0,
      isWicket: true,
      dismissalType: "run_out",
      outBatterRole: "non_striker"
    });
    expect(nonStrikerOut.ball.outBatter).toBe("F. Du Plessis");

    const afterFirst = computeInningsState({ match, innings: 1, cycleBalls: balls });
    expect(afterFirst.striker).toBe("V. Kohli");
    expect(afterFirst.nonStriker).toBe("R. Patidar");
    expect(afterFirst.batters.find((b) => b.name === "F. Du Plessis")?.out).toBe(true);
    expect(afterFirst.batters.find((b) => b.name === "F. Du Plessis")?.dismissal).toBe("run out");
    expect(afterFirst.bowlers[0]?.wickets).toBe(0);
    expect(afterFirst.fallOfWickets[0]?.bowler).toBeNull();

    // Ball 2: run out striker (V. Kohli); replacement (G. Maxwell) comes in on strike
    const strikerOut = applyBall(match, balls, {
      runsBatter: 0,
      isWicket: true,
      dismissalType: "run_out",
      outBatterRole: "striker"
    });
    expect(strikerOut.ball.outBatter).toBe("V. Kohli");

    const afterSecond = computeInningsState({ match, innings: 1, cycleBalls: balls });
    expect(afterSecond.striker).toBe("G. Maxwell");
    expect(afterSecond.nonStriker).toBe("R. Patidar");
    expect(afterSecond.batters.find((b) => b.name === "V. Kohli")?.out).toBe(true);
    expect(afterSecond.batters.find((b) => b.name === "V. Kohli")?.dismissal).toBe("run out");
    expect(afterSecond.bowlers[0]?.wickets).toBe(0);
    expect(afterSecond.fallOfWickets).toEqual([
      {
        wicketNumber: 1,
        batter: "F. Du Plessis",
        dismissalType: "run_out",
        bowler: null,
        runs: 0,
        score: "0/1",
        overDisplay: "0.1",
        legalBalls: 1
      },
      {
        wicketNumber: 2,
        batter: "V. Kohli",
        dismissalType: "run_out",
        bowler: null,
        runs: 0,
        score: "0/2",
        overDisplay: "0.2",
        legalBalls: 2
      }
    ]);

    expect(() =>
      normalizeAndValidateDelivery({
        runsBatter: 0,
        isWicket: true,
        dismissalType: "bowled",
        outBatterRole: "non_striker"
      })
    ).toThrow(/outBatterRole is only valid for run_out/i);
  });

  it("computes truthful match result margins for runs, wickets, tie, and in-progress", () => {
    const match = makeDemoMatch({ maxOvers: 1 });
    const balls: BallEvent[] = [];

    // Innings 1: 12 runs in 1 over
    for (let i = 0; i < 6; i += 1) {
      applyBall(match, balls, { runsBatter: 2 });
    }
    const i1 = computeInningsState({ match, innings: 1, cycleBalls: balls });
    expect(computeMatchResult({ match, innings1: i1, innings2: null })).toBeNull();

    // Case A: chasing team wins by wickets with balls remaining
    const chaseWin = makeDemoMatch({ ...match, currentInnings: 2, target: 13 });
    const chaseWinBalls = [...balls];
    applyBall(chaseWin, chaseWinBalls, { runsBatter: 6 });
    applyBall(chaseWin, chaseWinBalls, { runsBatter: 6 });
    applyBall(chaseWin, chaseWinBalls, { runsBatter: 4 });
    const i2Win = computeInningsState({ match: chaseWin, innings: 2, cycleBalls: chaseWinBalls });
    expect(computeMatchResult({ match: chaseWin, innings1: i1, innings2: i2Win })).toEqual({
      outcome: "win",
      winnerCode: "MUM",
      winnerName: "Mumbai XI",
      winBy: "wickets",
      margin: 10,
      ballsRemaining: 3,
      summary: "Mumbai XI won by 10 wickets (3 balls remaining)"
    });

    // Case B: batting-first team wins by runs
    const defendWin = makeDemoMatch({ ...match, currentInnings: 2, target: 13 });
    const defendWinBalls = [...balls];
    for (let i = 0; i < 6; i += 1) {
      applyBall(defendWin, defendWinBalls, { runsBatter: 1 });
    }
    const i2Loss = computeInningsState({ match: defendWin, innings: 2, cycleBalls: defendWinBalls });
    expect(computeMatchResult({ match: defendWin, innings1: i1, innings2: i2Loss })).toEqual({
      outcome: "win",
      winnerCode: "BLR",
      winnerName: "Bengaluru XI",
      winBy: "runs",
      margin: 6,
      ballsRemaining: null,
      summary: "Bengaluru XI won by 6 runs"
    });

    // Case C: tie
    const tieMatch = makeDemoMatch({ ...match, currentInnings: 2, target: 13 });
    const tieBalls = [...balls];
    for (let i = 0; i < 6; i += 1) {
      applyBall(tieMatch, tieBalls, { runsBatter: 2 });
    }
    const i2Tie = computeInningsState({ match: tieMatch, innings: 2, cycleBalls: tieBalls });
    expect(computeMatchResult({ match: tieMatch, innings1: i1, innings2: i2Tie })).toEqual({
      outcome: "tie",
      winnerCode: null,
      winnerName: null,
      winBy: null,
      margin: null,
      ballsRemaining: null,
      summary: "Match tied"
    });
  });
});

describe("Prediction buckets and scoring", () => {
  it("maps run totals into buckets and scores 10, 3, and 0 accurately", () => {
    expect(getBucketForRuns(0)).toBe("0-5");
    expect(getBucketForRuns(5)).toBe("0-5");
    expect(getBucketForRuns(6)).toBe("6-10");
    expect(getBucketForRuns(10)).toBe("6-10");
    expect(getBucketForRuns(11)).toBe("11+");

    expect(scorePrediction("6-10", "6-10")).toBe(10);
    expect(scorePrediction("0-5", "6-10")).toBe(3);
    expect(scorePrediction("11+", "6-10")).toBe(3);
    expect(scorePrediction("0-5", "11+")).toBe(0);
  });
});
