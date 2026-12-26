import type { BallEvent } from "./types";

export interface BallBadge {
  label: string;
  className: string;
  ariaLabel: string;
}

export function describeBallBadge(ball: BallEvent): BallBadge {
  if (ball.isWicket) {
    return {
      label: "W",
      className: "ball ball-wicket",
      ariaLabel: `Wicket, ${ball.dismissalType.replace("_", " ")}`
    };
  }
  if (ball.extrasType === "wide") {
    const label = ball.runsTotal > 1 ? `WD${ball.runsTotal}` : "WD";
    return {
      label,
      className: "ball ball-extra",
      ariaLabel: `Wide ball, ${ball.runsTotal} extra run${ball.runsTotal === 1 ? "" : "s"}`
    };
  }
  if (ball.extrasType === "no_ball") {
    const label = ball.runsTotal > 1 ? `NB${ball.runsTotal}` : "NB";
    return {
      label,
      className: "ball ball-extra",
      ariaLabel: `No ball, ${ball.runsTotal} run${ball.runsTotal === 1 ? "" : "s"}`
    };
  }
  if (ball.extrasType === "bye") {
    return {
      label: `B${ball.runsExtras}`,
      className: "ball ball-extra",
      ariaLabel: `${ball.runsExtras} bye${ball.runsExtras === 1 ? "" : "s"}`
    };
  }
  if (ball.extrasType === "leg_bye") {
    return {
      label: `LB${ball.runsExtras}`,
      className: "ball ball-extra",
      ariaLabel: `${ball.runsExtras} leg bye${ball.runsExtras === 1 ? "" : "s"}`
    };
  }
  if (ball.runsBatter === 6) {
    return { label: "6", className: "ball ball-six", ariaLabel: "Six runs" };
  }
  if (ball.runsBatter === 4) {
    return { label: "4", className: "ball ball-four", ariaLabel: "Four runs" };
  }
  if (ball.runsTotal === 0) {
    return { label: "0", className: "ball ball-dot", ariaLabel: "Dot ball" };
  }
  return {
    label: String(ball.runsTotal),
    className: "ball ball-run",
    ariaLabel: `${ball.runsTotal} run${ball.runsTotal === 1 ? "" : "s"}`
  };
}

export function formatBallHeadline(ball: BallEvent): string {
  const pair = `${ball.bowler} to ${ball.batter}`;
  if (ball.isWicket) {
    const how = ball.dismissalType !== "none" ? ` (${ball.dismissalType.replace("_", " ")})` : "";
    const dismissed = ball.outBatter && ball.outBatter !== ball.batter ? `, ${ball.outBatter} out` : "";
    return `${pair}, OUT${how}${dismissed}.`;
  }
  if (ball.extrasType === "wide") {
    return `${pair}, wide.`;
  }
  if (ball.extrasType === "no_ball") {
    return `${pair}, no ball.`;
  }
  if (ball.extrasType === "bye") {
    return `${pair}, ${ball.runsExtras} bye${ball.runsExtras === 1 ? "" : "s"}.`;
  }
  if (ball.extrasType === "leg_bye") {
    return `${pair}, ${ball.runsExtras} leg bye${ball.runsExtras === 1 ? "" : "s"}.`;
  }
  if (ball.runsBatter === 6) return `${pair}, SIX.`;
  if (ball.runsBatter === 4) return `${pair}, FOUR.`;
  if (ball.runsTotal === 0) return `${pair}, no run.`;
  return `${pair}, ${ball.runsTotal} run${ball.runsTotal === 1 ? "" : "s"}.`;
}

export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
