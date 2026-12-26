import { useMemo } from "react";
import type { BallEvent } from "../lib/types";

interface RunsPerOverChartProps {
  balls: BallEvent[];
  innings: 1 | 2;
  cycle: number;
  teamCode: string;
}

interface OverPoint {
  over: number;
  cumulativeRuns: number;
  wicketsInOver: number;
}

/**
 * Compact inline SVG "Runs per Over" cumulative worm chart inspired by Sofascore's
 * cricket match panel. Uses locked theme CSS variables and requires zero chart libraries.
 */
export function RunsPerOverChart({ balls, innings, cycle, teamCode }: RunsPerOverChartProps) {
  const points = useMemo<OverPoint[]>(() => {
    const scoped = balls
      .filter((b) => b.cycle === cycle && b.innings === innings)
      .slice()
      .sort((a, b) => a.seq - b.seq);

    if (scoped.length === 0) return [];

    const byOver = new Map<number, { runs: number; wickets: number }>();
    for (const b of scoped) {
      const prev = byOver.get(b.over) ?? { runs: 0, wickets: 0 };
      byOver.set(b.over, {
        runs: b.scoreSnapshot.runs,
        wickets: prev.wickets + (b.isWicket ? 1 : 0)
      });
    }

    return Array.from(byOver.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([over, data]) => ({
        over,
        cumulativeRuns: data.runs,
        wicketsInOver: data.wickets
      }));
  }, [balls, cycle, innings]);

  if (points.length === 0) {
    return (
      <div className="rpo-empty">
        Runs per Over chart appears once deliveries are bowled in Innings {innings}.
      </div>
    );
  }

  const width = 296;
  const height = 128;
  const padLeft = 28;
  const padRight = 10;
  const padTop = 10;
  const padBottom = 22;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const minOver = points[0]?.over ?? 1;
  const maxOver = Math.max(minOver + 1, points[points.length - 1]?.over ?? minOver + 1);
  const maxRuns = Math.max(20, ...points.map((p) => p.cumulativeRuns));
  const yCeiling = Math.ceil(maxRuns / 30) * 30;

  const toX = (over: number) =>
    padLeft + ((over - minOver) / Math.max(1, maxOver - minOver)) * plotW;
  const toY = (runs: number) => padTop + plotH - (runs / yCeiling) * plotH;

  const polylinePoints = points.map((p) => `${toX(p.over).toFixed(1)},${toY(p.cumulativeRuns).toFixed(1)}`).join(" ");
  const yTicks = [0, Math.round(yCeiling / 2), yCeiling];
  const latest = points[points.length - 1];

  return (
    <div className="rpo-chart-wrap">
      <div className="between" style={{ marginBottom: 6 }}>
        <span className="rpo-legend">
          <span className="rpo-dot" aria-hidden="true" />
          <span>
            {teamCode} · Inn {innings}
          </span>
        </span>
        {latest && (
          <span className="sheet-meta">
            Ov {latest.over} · {latest.cumulativeRuns} runs
          </span>
        )}
      </div>

      <svg
        className="rpo-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Runs per Over for ${teamCode} Innings ${innings}: ${latest?.cumulativeRuns ?? 0} runs after over ${latest?.over ?? 0}`}
      >
        {yTicks.map((tick) => {
          const y = toY(tick);
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="var(--line)"
                strokeDasharray={tick === 0 ? undefined : "2 3"}
                strokeWidth="1"
              />
              <text x={padLeft - 6} y={y + 3} textAnchor="end" className="rpo-axis-text">
                {tick}
              </text>
            </g>
          );
        })}

        <polyline
          fill="none"
          stroke="var(--green)"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={polylinePoints}
        />

        {points.map((p) => {
          const cx = toX(p.over);
          const cy = toY(p.cumulativeRuns);
          return (
            <g key={p.over}>
              <circle
                cx={cx}
                cy={cy}
                r={p.wicketsInOver > 0 ? 3.5 : 2.2}
                fill={p.wicketsInOver > 0 ? "var(--live)" : "var(--green)"}
              />
            </g>
          );
        })}

        <text x={padLeft} y={height - 5} textAnchor="start" className="rpo-axis-text">
          Ov {minOver}
        </text>
        <text x={width - padRight} y={height - 5} textAnchor="end" className="rpo-axis-text">
          Ov {maxOver}
        </text>
      </svg>
    </div>
  );
}
