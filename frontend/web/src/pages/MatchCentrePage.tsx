import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { BucketPicker } from "../components/BucketPicker";
import { api, ApiClientError } from "../lib/api";
import { describeBallBadge, formatBallHeadline, formatTime } from "../lib/cricket";
import type { PredictionBucket } from "../lib/types";
import { useAuth } from "../state/AuthContext";
import { useMatch } from "../state/MatchContext";

export function MatchCentrePage() {
  const { user, token } = useAuth();
  const {
    match,
    balls,
    predictions,
    leaderboard,
    summaries,
    loading,
    error,
    refreshAll,
    refreshPredictions,
    connection
  } = useMatch();

  const [bucket, setBucket] = useState<PredictionBucket>("6-10");
  const [pickMessage, setPickMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const currentOverBalls = useMemo(() => {
    if (!match || balls.length === 0) return [];
    const activeInningsBalls = balls.filter((b) => b.innings === match.currentInnings);
    const latest = activeInningsBalls[0];
    if (!latest) return [];
    return activeInningsBalls.filter((b) => b.over === latest.over).reverse();
  }, [match, balls]);

  const legalInCurrentOver = useMemo(
    () => currentOverBalls.filter((b) => b.isLegal).length,
    [currentOverBalls]
  );

  const lastTwelveStats = useMemo(() => {
    if (!match) return "0/0";
    const legal = balls.filter((b) => b.innings === match.currentInnings && b.isLegal).slice(0, 12);
    if (legal.length === 0) return "0/0";
    const runs = legal.reduce((sum, b) => sum + b.runsTotal, 0);
    const wkts = legal.filter((b) => b.isWicket).length;
    return `${runs}/${wkts}`;
  }, [match, balls]);

  const existingPick = useMemo(() => {
    const open = predictions?.openOver;
    if (!open || !predictions) return null;
    return predictions.myPredictions.find((p) => p.innings === open.innings && p.over === open.over) ?? null;
  }, [predictions]);

  const handleQuickPick = async () => {
    if (!match || !predictions?.openOver || !token) return;
    setSubmitting(true);
    setPickMessage(null);
    try {
      await api.createPrediction(
        match.id,
        {
          innings: predictions.openOver.innings,
          over: predictions.openOver.over,
          bucket
        },
        token
      );
      setPickMessage({ kind: "ok", text: `Saved ${bucket} for over ${predictions.openOver.over}.` });
      await refreshPredictions();
    } catch (err) {
      setPickMessage({
        kind: "err",
        text: err instanceof ApiClientError ? err.message : "Could not save pick."
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !match) {
    return (
      <main id="main" className="page stack" aria-busy="true">
        <section className="sheet">
          <div className="sheet-body stack" style={{ gap: 10 }}>
            <div className="skel" style={{ width: "38%", height: 18 }} />
            <div className="skel" style={{ width: "100%", height: 24 }} />
            <div className="skel" style={{ width: "70%" }} />
          </div>
        </section>
      </main>
    );
  }

  if (error && !match) {
    return (
      <main id="main" className="page">
        <div className="notice notice-red stack" role="alert" style={{ gap: 10 }}>
          <span>
            <strong>Unable to load match data.</strong> {error}
          </span>
          <div>
            <button className="btn btn-sm" type="button" onClick={() => void refreshAll()}>
              Try again
            </button>
          </div>
        </div>
      </main>
    );
  }

  if (!match) {
    return (
      <main id="main" className="page">
        <div className="notice">
          <strong>No live matches yet.</strong> When a match starts, scores and commentary appear here automatically.
        </div>
      </main>
    );
  }

  const chasePct =
    match.currentInnings === 2 && match.target && match.target > 0
      ? Math.min(100, (match.score.runs / match.target) * 100)
      : 0;

  const openOver = predictions?.openOver ?? null;
  const slotsRemaining = Math.max(0, 6 - legalInCurrentOver);
  const currentBattingCode =
    match.currentInnings === 2 ? "2nd inn" : match.innings1Score.teamCode;

  return (
    <>
      <section className="broadcast-band" aria-label="Live scoreboard">
        <div className="broadcast-inner">
          <div className="match-meta">
            <span>
              {match.title} · {match.format} · {match.currentInnings === 2 ? "2nd innings" : "1st innings"}
              {match.target !== null ? ` · Target ${match.target}` : ""}
            </span>
            <span className="mono" style={{ color: "var(--hdr-text-2)" }}>
              seq {connection.kind === "live" || connection.kind === "syncing" ? connection.lastSeq : match.lastSeq}
            </span>
          </div>

          <div className="score-grid">
            <div>
              {match.currentInnings === 2 && (
                <div className="team-line">
                  <span className="team-name muted">
                    <span className="team-abbr" aria-hidden="true">
                      {match.innings1Score.teamCode}
                    </span>
                    {match.innings1Score.teamName}
                  </span>
                  <span>
                    <span className="score-figure muted">
                      {match.innings1Score.runs}/{match.innings1Score.wickets}
                    </span>
                    <span className="overs-figure">{match.innings1Score.overs} ov</span>
                  </span>
                </div>
              )}

              <div className="team-line">
                <span className="team-name">
                  <span className="team-abbr batting" aria-hidden="true">
                    {match.currentInnings === 2 ? "BAT" : currentBattingCode}
                  </span>
                  {match.currentInnings === 2 ? "Chasing side" : match.innings1Score.teamName}
                </span>
                <span>
                  <span className="score-figure" aria-live="polite">
                    {match.score.runs}/{match.score.wickets}
                  </span>
                  <span className="overs-figure">{match.score.overs} ov</span>
                </span>
              </div>

              {match.currentInnings === 2 &&
                match.score.runsNeeded !== null &&
                match.score.ballsRemaining !== null && (
                  <>
                    <p className="chase-summary">
                      {match.score.runsNeeded === 0
                        ? "Target reached"
                        : `Need ${match.score.runsNeeded} run${match.score.runsNeeded === 1 ? "" : "s"} from ${match.score.ballsRemaining} ball${match.score.ballsRemaining === 1 ? "" : "s"}`}
                    </p>
                    <div
                      className="chase-bar"
                      role="progressbar"
                      aria-valuenow={match.score.runs}
                      aria-valuemin={0}
                      aria-valuemax={match.target ?? 1}
                      aria-label="Target chase progress"
                    >
                      <span style={{ width: `${chasePct.toFixed(1)}%` }} />
                    </div>
                  </>
                )}
            </div>

            <div>
              <div className="plate-stats">
                <div>
                  <div className="plate-stat-label">CRR</div>
                  <div className="plate-stat-val">{match.score.runRate.toFixed(2)}</div>
                </div>
                <div>
                  <div className="plate-stat-label">RRR</div>
                  <div className="plate-stat-val">
                    {match.score.requiredRunRate !== null ? match.score.requiredRunRate.toFixed(2) : "—"}
                  </div>
                </div>
                <div>
                  <div className="plate-stat-label">Last 12</div>
                  <div className="plate-stat-val">{lastTwelveStats}</div>
                </div>
              </div>

              <div className="over-strip">
                <span className="over-strip-label">This over</span>
                <div className="over-balls" aria-label="Deliveries in current over">
                  {currentOverBalls.map((ball) => {
                    const badge = describeBallBadge(ball);
                    return (
                      <span
                        key={ball.seq}
                        className={badge.className}
                        title={badge.ariaLabel}
                        aria-label={badge.ariaLabel}
                      >
                        {badge.label}
                      </span>
                    );
                  })}
                  {Array.from({ length: slotsRemaining }).map((_, i) => (
                    <span key={`slot-${i}`} className="ball-slot" aria-hidden="true" />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <main id="main" className="page">
        <div className="split">
          <div className="stack">
            <section className="sheet" aria-labelledby="crease-title">
              <div className="sheet-head">
                <h1 className="sheet-title" id="crease-title">
                  At the crease
                </h1>
                <span className="sheet-meta">Legal balls only in overs</span>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Batter</th>
                      <th scope="col" className="num">R</th>
                      <th scope="col" className="num">B</th>
                      <th scope="col" className="num">4s</th>
                      <th scope="col" className="num">6s</th>
                      <th scope="col" className="num">SR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {match.batters.length === 0 ? (
                      <tr>
                        <td colSpan={6} style={{ color: "var(--text-3)" }}>
                          Waiting for first delivery.
                        </td>
                      </tr>
                    ) : (
                      match.batters.map((batter) => (
                        <tr key={batter.name}>
                          <td>
                            {batter.onStrike ? <strong>{batter.name}*</strong> : batter.name}
                          </td>
                          <td className="num">
                            <strong>{batter.runs}</strong>
                          </td>
                          <td className="num">{batter.balls}</td>
                          <td className="num">{batter.fours}</td>
                          <td className="num">{batter.sixes}</td>
                          <td className="num">{batter.strikeRate.toFixed(1)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="table-foot">
                <span>
                  Bowling: <strong style={{ color: "var(--text)" }}>{match.bowler.name}</strong>
                </span>
                <span style={{ fontVariantNumeric: "tabular-nums" }}>
                  {match.bowler.overs}–{match.bowler.maidens}–{match.bowler.runs}–{match.bowler.wickets} · Econ{" "}
                  {match.bowler.economy.toFixed(2)}
                </span>
              </div>
            </section>

            {summaries.length > 0 && (
              <section className="sheet" aria-labelledby="summary-title">
                <div className="sheet-head">
                  <h2 className="sheet-title" id="summary-title">
                    Innings summary
                  </h2>
                  <span className="sheet-meta">Generated from recorded balls</span>
                </div>
                <div className="sheet-body stack" style={{ gap: 10 }}>
                  {summaries.map((sum) => (
                    <div key={sum.innings}>
                      <div className="between" style={{ marginBottom: 4 }}>
                        <span style={{ fontWeight: 600, fontSize: 12.5 }}>
                          Innings {sum.innings}
                        </span>
                        <span className="sheet-meta mono">
                          seq {sum.asOfSeq}
                          {formatTime(sum.generatedAt) ? ` · ${formatTime(sum.generatedAt)}` : ""}
                          {` · ${sum.source === "llm" ? "AI" : "Fallback"}`}
                        </span>
                      </div>
                      <ul className="summary-list">
                        {sum.highlights.map((h, idx) => (
                          <li key={idx}>{h}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="sheet" aria-labelledby="feed-title">
              <div className="sheet-head">
                <h2 className="sheet-title" id="feed-title">
                  Commentary
                </h2>
                <span className="sheet-meta">Latest ball first</span>
              </div>

              {balls.length === 0 ? (
                <div className="sheet-body">
                  <p className="sheet-meta">No balls bowled yet. Live updates start automatically.</p>
                </div>
              ) : (
                balls.map((ball, idx) => {
                  const badge = describeBallBadge(ball);
                  const prev = balls[idx - 1];
                  const showOverDivider = prev && prev.over !== ball.over && prev.innings === ball.innings;
                  return (
                    <div key={ball.seq}>
                      {showOverDivider && (
                        <div className="over-divider">
                          <span>End of over {ball.over}</span>
                          <span style={{ fontVariantNumeric: "tabular-nums" }}>
                            {ball.scoreSnapshot.runs}/{ball.scoreSnapshot.wickets} ({ball.scoreSnapshot.overs} ov)
                          </span>
                        </div>
                      )}
                      <article className="ball-row">
                        <span className="over-ref">{ball.overDisplay}</span>
                        <span className={badge.className} aria-label={badge.ariaLabel}>
                          {badge.label}
                        </span>
                        <div>
                          <p className="ball-copy">
                            <strong>{formatBallHeadline(ball)}</strong>
                          </p>
                          {ball.commentary ? (
                            <p className="ball-note">{ball.commentary}</p>
                          ) : (
                            <p className="ball-note" aria-live="polite">
                              Generating commentary…
                            </p>
                          )}
                        </div>
                      </article>
                    </div>
                  );
                })
              )}
            </section>
          </div>

          <aside className="stack" aria-label="Match sidebar">
            <section className="sheet">
              <div className="sheet-head">
                <h2 className="sheet-title">
                  {openOver ? `Over ${openOver.over} prediction` : "Predictions"}
                </h2>
                {openOver && <span className="chip chip-amber">Locks {openOver.locksOnBall}</span>}
              </div>
              <div className="sheet-body stack">
                {!openOver ? (
                  <p className="sheet-meta">No over is open for picks right now.</p>
                ) : existingPick ? (
                  <div className="notice notice-green">
                    Picked <strong>{existingPick.bucket}</strong> for over {openOver.over}.
                  </div>
                ) : (
                  <>
                    <BucketPicker
                      label={`Over ${openOver.over} runs bracket`}
                      value={bucket}
                      onChange={setBucket}
                      distribution={openOver.distribution}
                      disabled={!user || submitting}
                    />
                    <div className="between">
                      <span className="sheet-meta">10 pts exact, 3 adjacent</span>
                      {user ? (
                        <button
                          className="btn btn-primary btn-sm"
                          type="button"
                          onClick={() => void handleQuickPick()}
                          disabled={submitting}
                        >
                          {submitting ? "Saving..." : "Save pick"}
                        </button>
                      ) : (
                        <Link className="btn btn-primary btn-sm" to="/account">
                          Log in to pick
                        </Link>
                      )}
                    </div>
                  </>
                )}
                {pickMessage && (
                  <div className={`notice ${pickMessage.kind === "ok" ? "notice-green" : "notice-red"}`}>
                    {pickMessage.text}
                  </div>
                )}
              </div>
            </section>

            <section className="sheet" aria-labelledby="mini-lb">
              <div className="sheet-head">
                <h2 className="sheet-title" id="mini-lb">
                  Leaderboard
                </h2>
                <Link to="/predictions" style={{ fontSize: 12, fontWeight: 600 }}>
                  View all
                </Link>
              </div>
              <table>
                <tbody>
                  {!leaderboard || leaderboard.entries.length === 0 ? (
                    <tr>
                      <td style={{ color: "var(--text-3)" }}>No settled picks yet.</td>
                    </tr>
                  ) : (
                    leaderboard.entries.slice(0, 5).map((entry) => (
                      <tr
                        key={entry.userId}
                        className={user && entry.userId === user.id ? "is-you" : undefined}
                      >
                        <td style={{ width: 32 }}>{entry.rank}</td>
                        <td>{user && entry.userId === user.id ? `${entry.name} (you)` : entry.name}</td>
                        <td className="num">
                          <strong>{entry.points}</strong>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </section>

            <section className="sheet" aria-labelledby="quick-ask">
              <div className="sheet-head">
                <h2 className="sheet-title" id="quick-ask">
                  Ask the match
                </h2>
              </div>
              <div className="sheet-body row">
                <Link className="btn btn-sm" to="/chat?q=Top%20scorer%3F">
                  Top scorer?
                </Link>
                <Link className="btn btn-sm" to="/chat?q=Last%20wicket%3F">
                  Last wicket?
                </Link>
                <Link className="btn btn-sm" to="/chat?q=Extras%20this%20innings%3F">
                  Extras?
                </Link>
              </div>
            </section>
          </aside>
        </div>

        <footer className="footnote">
          <span>Live data from Krikbuzz API</span>
          <span className="mono">
            /ws?matchId={match.id}&amp;since={match.lastSeq}
          </span>
        </footer>
      </main>
    </>
  );
}
