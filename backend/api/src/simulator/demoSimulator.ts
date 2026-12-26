import type { AiProvider } from "../ai/provider.js";
import { buildMatchFacts } from "../domain/ask.js";
import {
  computeInningsState,
  computeMatchResult,
  normalizeAndValidateDelivery,
  prepareNextDelivery
} from "../domain/cricket.js";
import { getBucketForRuns } from "../domain/predictions.js";
import {
  AppError,
  type BallEvent,
  type DismissalType,
  type MatchRecord,
  type MatchResult,
  type SimulateBody
} from "../domain/types.js";
import type { ApiStore, RealtimeBus } from "../store/types.js";

// Serialize per-match writes inside the process before hitting the DB lock
const matchWriteQueues = new Map<string, Promise<unknown>>();

function withMatchQueue<T>(matchId: string, fn: () => Promise<T>): Promise<T> {
  const previous = matchWriteQueues.get(matchId) ?? Promise.resolve();
  const next = previous.then(fn, fn);
  const tail = next.then(
    () => undefined,
    () => undefined
  );
  matchWriteQueues.set(matchId, tail);
  return next;
}

const DEMO_OUTCOME_WEIGHTS: Array<{
  weight: number;
  delivery: Omit<SimulateBody, "reset">;
}> = [
  { weight: 30, delivery: { runsBatter: 0, extrasType: "none" } },
  { weight: 32, delivery: { runsBatter: 1, extrasType: "none" } },
  { weight: 10, delivery: { runsBatter: 2, extrasType: "none" } },
  { weight: 2, delivery: { runsBatter: 3, extrasType: "none" } },
  { weight: 11, delivery: { runsBatter: 4, extrasType: "none" } },
  { weight: 5, delivery: { runsBatter: 6, extrasType: "none" } },
  { weight: 3, delivery: { runsBatter: 0, extrasType: "wide", runsExtras: 1 } },
  { weight: 2, delivery: { runsBatter: 1, extrasType: "no_ball", runsExtras: 1 } },
  { weight: 1, delivery: { runsBatter: 0, extrasType: "leg_bye", runsExtras: 1 } },
  {
    weight: 4,
    delivery: {
      runsBatter: 0,
      extrasType: "none",
      isWicket: true,
      dismissalType: "caught"
    }
  }
];

const WICKET_TYPES: DismissalType[] = ["caught", "bowled", "lbw", "run_out", "stumped"];

export function pickRandomSimulatedDelivery(): Omit<SimulateBody, "reset"> {
  const totalWeight = DEMO_OUTCOME_WEIGHTS.reduce((acc, item) => acc + item.weight, 0);
  let roll = Math.random() * totalWeight;
  for (const item of DEMO_OUTCOME_WEIGHTS) {
    roll -= item.weight;
    if (roll <= 0) {
      if (item.delivery.isWicket) {
        const dismissalType =
          WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)] ?? "caught";
        if (dismissalType === "run_out") {
          return {
            ...item.delivery,
            dismissalType,
            outBatterRole: Math.random() < 0.5 ? "striker" : "non_striker"
          };
        }
        return { ...item.delivery, dismissalType };
      }
      return { ...item.delivery };
    }
  }
  return { runsBatter: 1, extrasType: "none" };
}

function hasExplicitDeliveryFields(body: SimulateBody): boolean {
  return (
    body.runsBatter !== undefined ||
    body.extrasType !== undefined ||
    body.runsExtras !== undefined ||
    body.isWicket !== undefined ||
    body.dismissalType !== undefined ||
    body.outBatterRole !== undefined
  );
}

async function runAsyncPostCommitAi(params: {
  matchId: string;
  ball: BallEvent;
  /** Match state as of this ball's commit, before any later demo cycle reset. */
  matchAtBall: MatchRecord;
  dismissedBatterRuns?: number;
  inningsCompleted: { innings: 1 | 2 } | null;
  store: ApiStore;
  bus: RealtimeBus;
  aiProvider: AiProvider;
}): Promise<void> {
  const { matchId, ball, matchAtBall, dismissedBatterRuns, inningsCompleted, store, bus, aiProvider } = params;
  try {
    const commentary = await aiProvider.generateBallCommentary(ball, dismissedBatterRuns);
    await store.updateBallCommentary(matchId, ball.seq, commentary);
    await bus.publish(matchId, {
      type: "commentary",
      matchId,
      seq: ball.seq,
      commentary
    });
  } catch {
    // Non-blocking AI path must never crash live delivery
  }

  if (inningsCompleted) {
    try {
      const cycleBalls = await store.getCycleBalls(matchId, ball.cycle);
      const facts = buildMatchFacts(matchAtBall, cycleBalls);
      const highlights = await aiProvider.generateInningsHighlights(
        facts,
        inningsCompleted.innings
      );
      await store.saveInningsSummary({
        matchId,
        cycle: ball.cycle,
        innings: inningsCompleted.innings,
        highlights: highlights.highlights,
        asOfSeq: ball.seq,
        source: highlights.source
      });
      await bus.publish(matchId, {
        type: "innings_summary",
        matchId,
        cycle: ball.cycle,
        innings: inningsCompleted.innings,
        highlights: highlights.highlights,
        source: highlights.source,
        asOfSeq: ball.seq
      });
    } catch {
      // Non-blocking summary generation
    }
  }
}

export async function ingestSimulatedDelivery(params: {
  matchId: string;
  body: SimulateBody;
  store: ApiStore;
  bus: RealtimeBus;
  aiProvider: AiProvider;
}): Promise<{ ball: BallEvent; match: MatchRecord; result: MatchResult | null }> {
  const { matchId, body, store, bus, aiProvider } = params;

  return withMatchQueue(matchId, async () => {
    let match = await store.getMatch(matchId);
    if (!match) {
      throw new AppError({ status: 404, code: "NOT_FOUND", message: "Match not found." });
    }

    if (body.reset) {
      match = await store.resetDemoCycle(matchId);
    }

    let cycleBalls = await store.getCycleBalls(matchId, match.cycle);

    if (match.status === "completed") {
      if (matchId === "demo") {
        match = await store.resetDemoCycle(matchId);
        cycleBalls = [];
      } else {
        throw new AppError({
          status: 409,
          code: "CONFLICT",
          message: "Match is completed. Pass reset: true to start a new cycle."
        });
      }
    }

    const chosen = hasExplicitDeliveryFields(body) ? body : pickRandomSimulatedDelivery();
    const delivery = normalizeAndValidateDelivery(chosen);

    // Ensure 1st innings target is respected before 2nd innings ball
    if (match.currentInnings === 1) {
      const i1 = computeInningsState({ match, innings: 1, cycleBalls });
      if (i1.completed && match.target === null) {
        match.target = i1.runs + 1;
      }
    }

    const prepared = prepareNextDelivery({ match, cycleBalls, delivery });
    const { ball, match: updatedMatch, lockedOver } = await store.appendBallTransaction(
      prepared.appendInput
    );

    // Publish ball immediately so WebSocket fan-out stays under 1 second
    await bus.publish(matchId, { type: "ball", ...ball });

    if (lockedOver !== null) {
      await bus.publish(matchId, {
        type: "prediction_update",
        matchId,
        innings: ball.innings,
        over: lockedOver,
        status: "locked",
        actualRuns: null,
        actualBucket: null
      });
    }

    if (prepared.completedOver) {
      const { innings, over, actualRuns } = prepared.completedOver;
      const actualBucket = getBucketForRuns(actualRuns);
      await store.settleOverPredictions({
        matchId,
        cycle: ball.cycle,
        innings,
        over,
        actualRuns,
        actualBucket
      });
      await bus.publish(matchId, {
        type: "prediction_update",
        matchId,
        innings,
        over,
        status: "settled",
        actualRuns,
        actualBucket
      });
    }

    if (prepared.inningsCompleted?.completedMidOver) {
      const voidedOvers = await store.voidOpenInningsPredictions({
        matchId,
        cycle: ball.cycle,
        innings: prepared.inningsCompleted.innings
      });
      for (const voidedOver of voidedOvers) {
        await bus.publish(matchId, {
          type: "prediction_update",
          matchId,
          innings: prepared.inningsCompleted.innings,
          over: voidedOver,
          status: "void",
          actualRuns: null,
          actualBucket: null
        });
      }
    }

    // Fire-and-forget async AI commentary & highlights so slow LLMs never stall live delivery
    void runAsyncPostCommitAi({
      matchId,
      ball,
      matchAtBall: updatedMatch,
      ...(ball.isWicket ? {
        dismissedBatterRuns: cycleBalls
          .filter((previous) => previous.innings === ball.innings && previous.batter === ball.outBatter)
          .reduce((runs, previous) => runs + previous.runsBatter, ball.batter === ball.outBatter ? ball.runsBatter : 0)
      } : {}),
      inningsCompleted: prepared.inningsCompleted,
      store,
      bus,
      aiProvider
    });

    let result: MatchResult | null = null;
    if (updatedMatch.status === "completed") {
      const updatedCycleBalls = [...cycleBalls, ball];
      const i1 = computeInningsState({
        match: updatedMatch,
        innings: 1,
        cycleBalls: updatedCycleBalls
      });
      const i2 = computeInningsState({
        match: updatedMatch,
        innings: 2,
        cycleBalls: updatedCycleBalls
      });
      result = computeMatchResult({ match: updatedMatch, innings1: i1, innings2: i2 });
    }

    return { ball, match: updatedMatch, result };
  });
}

export interface DemoLoopHandle {
  stop(): void;
}

export function startDemoSimulatorLoop(params: {
  tickMs: number;
  store: ApiStore;
  bus: RealtimeBus;
  aiProvider: AiProvider;
  onError?: (err: unknown) => void;
}): DemoLoopHandle {
  let stopped = false;
  let timer: NodeJS.Timeout | null = null;

  const scheduleNext = (): void => {
    if (stopped) return;
    timer = setTimeout(() => {
      void tick();
    }, params.tickMs);
    timer.unref();
  };

  const tick = async (): Promise<void> => {
    if (stopped) return;
    try {
      await ingestSimulatedDelivery({
        matchId: "demo",
        body: {},
        store: params.store,
        bus: params.bus,
        aiProvider: params.aiProvider
      });
    } catch (err) {
      params.onError?.(err);
    } finally {
      scheduleNext();
    }
  };

  // Emit an initial delivery shortly after startup so fresh visitors immediately see live data
  timer = setTimeout(() => {
    void tick();
  }, Math.min(500, params.tickMs));
  timer.unref();

  return {
    stop(): void {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    }
  };
}
