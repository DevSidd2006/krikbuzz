import {
  AppError,
  type BallEvent,
  type InningsState,
  type MatchRecord,
  type PredictionBucket
} from "./types.js";

const BUCKET_INDEX: Record<PredictionBucket, number> = {
  "0-5": 0,
  "6-10": 1,
  "11+": 2
};

export function getBucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) {
    return "0-5";
  }
  if (runs <= 10) {
    return "6-10";
  }
  return "11+";
}

export function scorePrediction(pick: PredictionBucket, actual: PredictionBucket): number {
  const diff = Math.abs(BUCKET_INDEX[pick] - BUCKET_INDEX[actual]);
  if (diff === 0) {
    return 10;
  }
  if (diff === 1) {
    return 3;
  }
  return 0;
}

export function assertOverOpenForPrediction(params: {
  match: MatchRecord;
  inningsState: InningsState;
  cycleBalls: BallEvent[];
  requestedInnings: 1 | 2;
  requestedOver: number;
}): void {
  const { match, inningsState, cycleBalls, requestedInnings, requestedOver } = params;

  if (match.status === "completed") {
    throw new AppError({
      status: 409,
      code: "CONFLICT",
      message: "Cannot submit predictions after the match is completed."
    });
  }
  if (requestedOver < 1 || requestedOver > match.maxOvers) {
    throw new AppError({
      status: 400,
      code: "VALIDATION_ERROR",
      message: `Over must be between 1 and ${match.maxOvers}.`
    });
  }
  if (requestedInnings < match.currentInnings) {
    throw new AppError({
      status: 409,
      code: "CONFLICT",
      message: `Innings ${requestedInnings} has already finished.`
    });
  }
  if (inningsState.completed) {
    throw new AppError({
      status: 409,
      code: "CONFLICT",
      message: `Innings ${requestedInnings} has already completed.`
    });
  }

  const overAlreadyStarted = cycleBalls.some(
    (b) => b.innings === requestedInnings && b.over === requestedOver
  );
  if (overAlreadyStarted) {
    throw new AppError({
      status: 409,
      code: "CONFLICT",
      message: `Over ${requestedOver} of innings ${requestedInnings} has already started and is locked.`
    });
  }
}

export function getNextOpenPredictionOver(params: {
  match: MatchRecord;
  inningsState: InningsState;
  cycleBalls: BallEvent[];
}): { innings: 1 | 2; over: number; locksOnBall: string } | null {
  const { match, inningsState, cycleBalls } = params;
  if (match.status === "completed" || inningsState.completed) {
    return null;
  }

  const startedOvers = new Set(
    cycleBalls.filter((b) => b.innings === inningsState.innings).map((b) => b.over)
  );
  let candidate = inningsState.currentOver;
  while (startedOvers.has(candidate) && candidate <= match.maxOvers) {
    candidate += 1;
  }
  if (candidate > match.maxOvers) {
    return null;
  }
  return {
    innings: inningsState.innings,
    over: candidate,
    locksOnBall: `${candidate - 1}.1`
  };
}
