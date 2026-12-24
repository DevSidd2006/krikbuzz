import { describe, expect, it } from "vitest";
import {
  computeInningsState,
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
