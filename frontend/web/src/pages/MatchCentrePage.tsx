import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { BucketPicker } from "../components/BucketPicker";
import { CricketIcon } from "../components/CricketIcon";
import { RollingNumber } from "../components/RollingNumber";
import { RunsPerOverChart } from "../components/RunsPerOverChart";
import { PlayingXIPanel, ScorecardPanel } from "../components/ScorecardPanel";
import { TeamFlag } from "../components/TeamFlag";
import { api, ApiClientError } from "../lib/api";
import { describeBallBadge, formatBallHeadline, formatTime } from "../lib/cricket";
import { loadPinnedMatchIds, savePinnedMatchIds, togglePinnedMatchId } from "../lib/pinnedMatches";
import type { PredictionBucket } from "../lib/types";
import { useAuth } from "../state/AuthContext";
import { useMatch } from "../state/MatchContext";

export function MatchCentrePage() {
  const { user, token } = useAuth();
  const {
    matches,
    match,
    balls,
    predictions,
    leaderboard,
    summaries,
    selectMatch,
    loading,
    error,
    refreshAll,
    refreshMatch,
    refreshPredictions
  } = useMatch();

  const [bucket, setBucket] = useState<PredictionBucket>("6-10");
  const [pickMessage, setPickMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [showStickyScore, setShowStickyScore] = useState(false);
  const [chartInnings, setChartInnings] = useState<1 | 2>(1);
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => loadPinnedMatchIds());
  const broadcastRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (match) {
      setChartInnings(match.currentInnings);
    }
  }, [match?.id, match?.currentInnings]);

  const isPinned = match ? pinnedIds.includes(match.id) : false;
  const handleTogglePin = () => {
    if (!match) return;
    setPinnedIds((prev) => {
      const next = togglePinnedMatchId(prev, match.id);
      savePinnedMatchIds(next);
      return next;
    });
  };

  useEffect(() => {
    const el = broadcastRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry) setShowStickyScore(!entry.isIntersecting);
      },
      { threshold: 0.05 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [match?.id]);
  const [submitting, setSubmitting] = useState(false);
  const [activeTab, setActiveTab] = useState<"live" | "scorecard" | "xi">("live");
  const [commentaryFilter, setCommentaryFilter] = useState<"all" | "wickets" | "boundaries">("all");
  const liveTabRef = useRef<HTMLButtonElement | null>(null);
  const scorecardTabRef = useRef<HTMLButtonElement | null>(null);
  const xiTabRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (activeTab === "scorecard" || activeTab === "xi") {
      void refreshMatch();
    }
  }, [activeTab, match?.lastSeq, refreshMatch]);

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const order: Array<"live" | "scorecard" | "xi"> = ["live", "scorecard", "xi"];
    const refs = { live: liveTabRef, scorecard: scorecardTabRef, xi: xiTabRef };
    const idx = order.indexOf(activeTab);
    let next: "live" | "scorecard" | "xi" | null = null;
    if (e.key === "ArrowRight") next = order[(idx + 1) % order.length] ?? null;
    else if (e.key === "ArrowLeft") next = order[(idx - 1 + order.length) % order.length] ?? null;
    else if (e.key === "Home") next = "live";
    else if (e.key === "End") next = "xi";
    if (next) {
      e.preventDefault();
      setActiveTab(next);
      refs[next].current?.focus();
    }
  };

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

  const visibleBalls = useMemo(() => balls.filter((ball) => {
    if (commentaryFilter === "wickets") return ball.isWicket;
    if (commentaryFilter === "boundaries") return ball.runsBatter === 4 || ball.runsBatter === 6;
    return true;
  }), [balls, commentaryFilter]);

  const keyMoments = useMemo(() => {
    if (!match) return [];
    return balls
      .filter((ball) =>
        ball.innings === match.currentInnings &&
        (ball.isWicket || ball.runsBatter === 4 || ball.runsBatter === 6)
      )
      .slice(0, 3);
  }, [balls, match]);

  const existingPick = useMemo(() => {
    const open = predictions?.openOver;
    if (!open || !predictions) return null;
    return predictions.myPredictions.find((p) => p.innings === open.innings && p.over === open.over) ?? null;
  }, [predictions]);

  const handleQuickPick = async () => {
    if (!match || !predictions?.openOver || !token) return;
    const requestedOver = predictions.openOver;
    setSubmitting(true);
    setPickMessage(null);
    try {
      await api.createPrediction(
        match.id,
        {
          innings: requestedOver.innings,
          over: requestedOver.over,
          bucket
        },
        token
      );
      setPickMessage({ kind: "ok", text: `Saved ${bucket} for over ${requestedOver.over}.` });
      await refreshPredictions();
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) await refreshPredictions();
      setPickMessage({
        kind: "err",
        text: err instanceof ApiClientError && err.status === 409
          ? `Over ${requestedOver.over} locked while your pick was being sent. Choose the next available over.`
          : err instanceof ApiClientError ? err.message : "Could not save pick."
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !match) {
    return (
      <main id="main" className="page" aria-busy="true">
        <section className="state-panel" aria-label="Loading live match">
          <span className="sr-only" role="status">
            Loading live match data…
          </span>
          <div className="stack" style={{ gap: 12 }} aria-hidden="true">
            <div className="skel" style={{ width: "28%", height: 11 }} />
            <div className="skel" style={{ width: "56%", height: 24 }} />
            <div className="skel" style={{ width: "100%", height: 72 }} />
            <div className="skel" style={{ width: "84%" }} />
            <div className="skel" style={{ width: "64%" }} />
          </div>
        </section>
      </main>
    );
  }

  if (error && !match) {
    return (
      <main id="main" className="page">
        <section className="state-panel stack" aria-labelledby="match-error-title">
          <div>
            <p className="eyebrow">Match centre</p>
            <h1 className="page-title" id="match-error-title" style={{ fontSize: 24 }}>
              Unable to load match data
            </h1>
            <p className="page-lede" role="alert" style={{ color: "var(--text)" }}>
              {error}
            </p>
          </div>
          <div className="state-actions">
            <button className="btn btn-primary" type="button" onClick={() => void refreshAll()}>
              Try again
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (!match) {
    return (
      <main id="main" className="page">
        <section className="state-panel stack" aria-labelledby="match-empty-title">
          <div>
            <p className="eyebrow">Match centre</p>
            <h1 className="page-title" id="match-empty-title" style={{ fontSize: 24 }}>
              No live match yet
            </h1>
            <p className="page-lede">
              When a match starts, scores, at-the-crease stats and ball-by-ball commentary appear here
              automatically.
            </p>
          </div>
          <div className="state-actions">
            <button className="btn btn-primary" type="button" onClick={() => void refreshAll()}>
              Check again
            </button>
          </div>
        </section>
      </main>
    );
  }

  const chasePct =
    match.currentInnings === 2 && match.target && match.target > 0
      ? Math.min(100, (match.score.runs / match.target) * 100)
      : 0;

  const openOver = predictions?.openOver ?? null;
  const slotsRemaining = Math.max(0, 6 - legalInCurrentOver);
  const activeMatchMeta = matches.find((m) => m.id === match.id);
  const currentBattingCode =
    match.currentInnings === 2
      ? match.innings2Score?.teamCode ?? activeMatchMeta?.battingTeam.code ?? "BAT"
      : match.innings1Score.teamCode;
  const currentBattingName =
    match.currentInnings === 2
      ? match.innings2Score?.teamName ?? activeMatchMeta?.battingTeam.name ?? "Chasing side"
      : match.innings1Score.teamName;
  const statusLabel =
    match.status === "live"
      ? "Live match"
      : match.status === "completed"
        ? "Final"
        : "Upcoming";

  return (
    <>
      {showStickyScore && (
        <div className="sticky-score-bar" role="region" aria-label="Pinned live score">
          <div className="sticky-score-inner">
            <div className="row" style={{ gap: 10, minWidth: 0 }}>
              {match.status === "live" && <span className="live-pulse" aria-hidden="true" />}
              <span className="team-abbr batting" aria-hidden="true">
                {currentBattingCode}
              </span>
              <strong className="sticky-score-figure">
                {match.score.runs}/{match.score.wickets}
              </strong>
              <span className="sticky-score-overs">({match.score.overs} ov)</span>
              {match.status === "live" &&
                match.currentInnings === 2 &&
                match.score.runsNeeded !== null &&
                match.score.ballsRemaining !== null && (
                  <span className="sticky-score-chase">
                    Need {match.score.runsNeeded} off {match.score.ballsRemaining}
                  </span>
                )}
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            >
              Top
            </button>
          </div>
        </div>
      )}

      <section ref={broadcastRef} className="broadcast-band" aria-label="Live scoreboard">
        <div className="broadcast-inner">
          <h1 className="sr-only">Live match centre — {match.title}</h1>

          <div className="match-hero-topbar">
            <Link className="match-switch-link" to="/matches">
              ← Matches
            </Link>
            <nav className="match-breadcrumb" aria-label="Match context">
              <span>{match.format}</span>
              <span aria-hidden="true">·</span>
              <span>{match.title}</span>
              <span>
                · {match.currentInnings === 2 ? "2nd innings" : "1st innings"}
                {match.target !== null ? ` · Target ${match.target}` : ""}
              </span>
            </nav>
            <div className="row" style={{ gap: 8 }}>
              <span className="match-status-label">{statusLabel}</span>
              <button
                type="button"
                className={`btn btn-sm pin-btn icon-label${isPinned ? " is-pinned" : ""}`}
                aria-pressed={isPinned}
                onClick={handleTogglePin}
              >
                <CricketIcon name="pin" size={14} filled={isPinned} className={isPinned ? "icon-amber" : undefined} />
                <span>{isPinned ? "Pinned" : "Pin"}</span>
              </button>
            </div>
          </div>
          {match.toss?.summary && (
            <p className="toss-line icon-label">
              <CricketIcon name="toss" size={14} />
              <span>{match.toss.summary}</span>
            </p>
          )}

          <div className="score-grid">
            <div>
              {match.currentInnings === 2 && (
                <div className="team-line">
                  <span className="team-name muted">
                    <TeamFlag code={match.innings1Score.teamCode} />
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
                  <TeamFlag code={currentBattingCode} />
                  <span className="team-abbr batting" aria-hidden="true">
                    {currentBattingCode}
                  </span>
                  {currentBattingName}
                </span>
                <span>
                  <span className="score-figure" aria-live="polite">
                    <RollingNumber value={match.score.runs} />/<RollingNumber value={match.score.wickets} />
                  </span>
                  <span className="overs-figure">
                    <RollingNumber value={match.score.overs} /> ov
                  </span>
                </span>
              </div>

              {match.status === "completed" ? (
                <p className="result-banner icon-label" role="status">
                  <CricketIcon name="trophy" size={15} className="icon-green" />
                  <span>{match.result?.summary ?? "Match completed — official result unavailable."}</span>
                </p>
              ) : (
                match.currentInnings === 2 &&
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
                )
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
                <span className="over-strip-label icon-label" id="this-over-label">
                  <CricketIcon name="over" size={14} />
                  <span>This over</span>
                </span>
                <div className="over-balls" role="group" aria-labelledby="this-over-label">
                  {currentOverBalls.map((ball, idx) => {
                    const badge = describeBallBadge(ball);
                    const isLatest = idx === currentOverBalls.length - 1;
                    return (
                      <span
                        key={ball.seq}
                        className={`${badge.className}${isLatest ? " is-latest" : ""}`}
                        role="img"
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
        <div className="match-detail-grid">
          <div className="stack match-detail-main">
            <div className="centre-tabs" role="tablist" aria-label="Match centre views">
              <button
                ref={liveTabRef}
                id="tab-live"
                type="button"
                role="tab"
                className={`centre-tab${activeTab === "live" ? " is-active" : ""}`}
                aria-selected={activeTab === "live"}
                aria-controls="panel-live"
                tabIndex={activeTab === "live" ? 0 : -1}
                onClick={() => setActiveTab("live")}
                onKeyDown={handleTabKeyDown}
              >
                <span className="icon-label">
                  <CricketIcon name="stumps" size={15} />
                  <span>Live</span>
                </span>
              </button>
              <button
                ref={scorecardTabRef}
                id="tab-scorecard"
                type="button"
                role="tab"
                className={`centre-tab${activeTab === "scorecard" ? " is-active" : ""}`}
                aria-selected={activeTab === "scorecard"}
                aria-controls="panel-scorecard"
                tabIndex={activeTab === "scorecard" ? 0 : -1}
                onClick={() => setActiveTab("scorecard")}
                onKeyDown={handleTabKeyDown}
              >
                <span className="icon-label">
                  <CricketIcon name="bat" size={15} />
                  <span>Scorecard</span>
                </span>
              </button>
              <button
                ref={xiTabRef}
                id="tab-xi"
                type="button"
                role="tab"
                className={`centre-tab${activeTab === "xi" ? " is-active" : ""}`}
                aria-selected={activeTab === "xi"}
                aria-controls="panel-xi"
                tabIndex={activeTab === "xi" ? 0 : -1}
                onClick={() => setActiveTab("xi")}
                onKeyDown={handleTabKeyDown}
              >
                <span className="icon-label">
                  <CricketIcon name="helmet" size={15} />
                  <span>Playing XI</span>
                </span>
              </button>
            </div>

            {activeTab === "live" && (
              <div id="panel-live" role="tabpanel" aria-labelledby="tab-live" className="stack">
                <section className="sheet order-crease" aria-labelledby="crease-title">
                  <div className="sheet-head">
                    <h2 className="sheet-title" id="crease-title">
                      At the crease
                    </h2>
                    <span className="sheet-meta">Legal balls only in overs</span>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">
                            <span className="icon-label">
                              <CricketIcon name="bat" size={14} />
                              <span>Batter</span>
                            </span>
                          </th>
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
                            <td colSpan={6} className="empty-cell">
                              Waiting for first delivery.
                            </td>
                          </tr>
                        ) : (
                          match.batters.map((batter) => (
                            <tr key={batter.name}>
                              <td>
                                {batter.onStrike ? (
                                  <span className="icon-label">
                                    <strong>{batter.name}</strong>
                                    <CricketIcon name="bat" size={13} className="icon-live" />
                                  </span>
                                ) : (
                                  batter.name
                                )}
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
                    <span className="icon-label">
                      <CricketIcon name="ball" size={14} />
                      <span>
                        Bowling: <strong style={{ color: "var(--text)" }}>{match.bowler.name}</strong>
                      </span>
                    </span>
                    <span style={{ fontVariantNumeric: "tabular-nums" }}>
                      {match.bowler.overs}–{match.bowler.maidens}–{match.bowler.runs}–{match.bowler.wickets} · Econ{" "}
                      {match.bowler.economy.toFixed(2)}
                    </span>
                  </div>
                </section>

                {summaries.length > 0 && (
                  <section className="sheet order-summary" aria-labelledby="summary-title">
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
                            <span className="sheet-meta">
                              {formatTime(sum.generatedAt) ? `${formatTime(sum.generatedAt)} · ` : ""}
                              {sum.source === "llm" ? "AI summary" : "Match summary"}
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

                {keyMoments.length > 0 && (
                  <section className="sheet" aria-labelledby="key-moments-title">
                    <div className="sheet-head">
                      <h2 className="sheet-title" id="key-moments-title">Key moments</h2>
                      <span className="sheet-meta">Latest wickets and boundaries this innings</span>
                    </div>
                    <ol className="key-moments-list">
                      {keyMoments.map((ball) => {
                        const badge = describeBallBadge(ball);
                        return (
                          <li key={ball.seq} className="key-moment">
                            <span className="over-ref">{ball.overDisplay}</span>
                            <span className={badge.className} role="img" aria-label={badge.ariaLabel}>
                              {badge.label}
                            </span>
                            <span className="key-moment-copy">
                              <strong>{formatBallHeadline(ball)}</strong>
                              <span>{ball.scoreSnapshot.runs}/{ball.scoreSnapshot.wickets} after {ball.scoreSnapshot.overs} ov</span>
                            </span>
                          </li>
                        );
                      })}
                    </ol>
                  </section>
                )}

                <section className="sheet order-commentary" aria-labelledby="feed-title">
                  <div className="sheet-head">
                    <h2 className="sheet-title" id="feed-title">
                      Commentary
                    </h2>
                    <span className="sheet-meta">Latest ball first</span>
                  </div>

                  <div className="commentary-filters" role="group" aria-label="Filter commentary">
                    {(["all", "wickets", "boundaries"] as const).map((option) => (
                      <button
                        key={option}
                        type="button"
                        className={`filter-btn${commentaryFilter === option ? " is-active" : ""}`}
                        aria-pressed={commentaryFilter === option}
                        onClick={() => setCommentaryFilter(option)}
                      >
                        <span className="icon-label">
                          {option === "wickets" && <CricketIcon name="wicket" size={14} />}
                          {option === "boundaries" && <CricketIcon name="six" size={14} />}
                          <span>{option === "all" ? "All balls" : option === "wickets" ? "Wickets" : "Boundaries"}</span>
                        </span>
                      </button>
                    ))}
                  </div>

                  {balls.length === 0 ? (
                    <div className="sheet-body">
                      <div className="empty-state compact">
                        <p className="empty-title">No balls bowled yet</p>
                        <p className="sheet-meta">Live updates start automatically with the first delivery.</p>
                      </div>
                    </div>
                  ) : visibleBalls.length === 0 ? (
                    <div className="sheet-body empty-state compact">
                      <p className="empty-title">No {commentaryFilter} yet</p>
                    </div>
                  ) : (
                    visibleBalls.map((ball, idx) => {
                      const badge = describeBallBadge(ball);
                      const prev = visibleBalls[idx - 1];
                      const showInningsDivider = commentaryFilter === "all" && prev && prev.innings !== ball.innings;
                      const showOverDivider =
                        commentaryFilter === "all" && prev && prev.over !== ball.over && prev.innings === ball.innings;
                      return (
                        <div key={ball.seq}>
                          {showInningsDivider && (
                            <div className="over-divider">
                              <span>End of innings {ball.innings}</span>
                              <span style={{ fontVariantNumeric: "tabular-nums" }}>
                                {ball.scoreSnapshot.runs}/{ball.scoreSnapshot.wickets} ({ball.scoreSnapshot.overs} ov)
                              </span>
                            </div>
                          )}
                          {showOverDivider && (
                            <div className="over-divider">
                              <span>End of over {ball.over}</span>
                              <span style={{ fontVariantNumeric: "tabular-nums" }}>
                                {ball.scoreSnapshot.runs}/{ball.scoreSnapshot.wickets} ({ball.scoreSnapshot.overs} ov)
                              </span>
                            </div>
                          )}
                          <article className={`ball-row${idx === 0 ? " is-latest" : ""}`}>
                            <span className="over-ref">{ball.overDisplay}</span>
                            <span
                              className={badge.className}
                              role="img"
                              aria-label={badge.ariaLabel}
                              title={badge.ariaLabel}
                            >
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
            )}

            {activeTab === "scorecard" && (
              <div id="panel-scorecard" role="tabpanel" aria-labelledby="tab-scorecard">
                <ScorecardPanel scorecard={match.scorecard} />
              </div>
            )}

            {activeTab === "xi" && (
              <div id="panel-xi" role="tabpanel" aria-labelledby="tab-xi">
                <PlayingXIPanel playingXI={match.playingXI} />
              </div>
            )}
          </div>

          <aside className="stack match-detail-rail" aria-label="Match insights and predictions">
            <section className="sheet order-predict" aria-labelledby="prediction-title">
              <div className="sheet-head">
                <h2 className="sheet-title" id="prediction-title">
                  {openOver ? `Over ${openOver.over} prediction` : "Predictions"}
                </h2>
                {openOver && (
                  <span className="chip chip-amber icon-label">
                    <CricketIcon name="lock" size={12} />
                    <span>Locks {openOver.locksOnBall}</span>
                  </span>
                )}
              </div>
              <div className="sheet-body stack">
                {!openOver ? (
                  <div className="empty-state compact">
                    <p className="empty-title">No over open for picks</p>
                    <p className="sheet-meta">Picks open between overs. Check back after the next delivery.</p>
                  </div>
                ) : existingPick ? (
                  <div className="notice notice-green">
                    Picked <strong>{existingPick.bucket}</strong> for over {openOver.over}.
                  </div>
                ) : (
                  <>
                    <BucketPicker
                      label={`Over ${openOver.over} runs bracket`}
                      value={user ? bucket : null}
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
                  <div
                    className={`notice ${pickMessage.kind === "ok" ? "notice-green" : "notice-red"}`}
                    role={pickMessage.kind === "ok" ? "status" : "alert"}
                  >
                    {pickMessage.text}
                  </div>
                )}
              </div>
            </section>

            <section className="sheet" aria-labelledby="match-info-title">
              <div className="sheet-head">
                <h2 className="sheet-title" id="match-info-title">
                  Match info
                </h2>
                <span className="sheet-meta">{match.format}</span>
              </div>
              <div className="sheet-body">
                <dl className="match-info-list">
                  <div>
                    <dt>Status</dt>
                    <dd>{statusLabel}</dd>
                  </div>
                  <div>
                    <dt>Innings</dt>
                    <dd>Innings {match.currentInnings}</dd>
                  </div>
                  {match.target !== null && (
                    <div>
                      <dt>Target</dt>
                      <dd>{match.target} runs</dd>
                    </div>
                  )}
                  <div>
                    <dt>Run rate</dt>
                    <dd>{match.score.runRate.toFixed(2)}</dd>
                  </div>
                  {match.toss?.summary && (
                    <div>
                      <dt className="icon-label">
                        <CricketIcon name="toss" size={13} />
                        <span>Toss</span>
                      </dt>
                      <dd>{match.toss.summary}</dd>
                    </div>
                  )}
                </dl>
              </div>
            </section>

            <section className="sheet" aria-labelledby="rpo-title">
              <div className="sheet-head">
                <h2 className="sheet-title" id="rpo-title">
                  Runs per Over
                </h2>
                <div className="filter-group" role="group" aria-label="Chart innings">
                  <button
                    type="button"
                    className={`filter-btn${chartInnings === 1 ? " is-active" : ""}`}
                    aria-pressed={chartInnings === 1}
                    onClick={() => setChartInnings(1)}
                  >
                    1st Inn
                  </button>
                  <button
                    type="button"
                    className={`filter-btn${chartInnings === 2 ? " is-active" : ""}`}
                    aria-pressed={chartInnings === 2}
                    onClick={() => setChartInnings(2)}
                  >
                    2nd Inn
                  </button>
                </div>
              </div>
              <div className="sheet-body">
                <RunsPerOverChart
                  balls={balls}
                  innings={chartInnings}
                  cycle={match.cycle}
                  scorecard={match.scorecard?.find((innings) => innings.innings === chartInnings)}
                  teamCode={
                    chartInnings === 2
                      ? match.innings2Score?.teamCode ?? activeMatchMeta?.battingTeam.code ?? "INN2"
                      : match.innings1Score.teamCode
                  }
                />
              </div>
            </section>

            <section className="sheet order-lb" aria-labelledby="mini-lb">
              <div className="sheet-head">
                <h2 className="sheet-title icon-label" id="mini-lb">
                  <CricketIcon name="trophy" size={15} className="icon-green" />
                  <span>Leaderboard</span>
                </h2>
                <Link to="/predictions" className="touch-link" style={{ fontSize: 12, fontWeight: 600 }}>
                  View all
                </Link>
              </div>
              {!leaderboard || leaderboard.entries.length === 0 ? (
                <div className="sheet-body">
                  <div className="empty-state compact">
                    <p className="empty-title">No settled picks yet</p>
                    <p className="sheet-meta">Points appear once predictions are settled after an over.</p>
                  </div>
                </div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">#</th>
                        <th scope="col">Player</th>
                        <th scope="col" className="num">Pts</th>
                      </tr>
                    </thead>
                    <tbody>
                      {leaderboard.entries.slice(0, 5).map((entry) => (
                        <tr
                          key={entry.userId}
                          className={user && entry.userId === user.id ? "is-you" : undefined}
                        >
                          <td style={{ width: 44 }}>{entry.rank}</td>
                          <td>
                            {entry.name}
                            {user && entry.userId === user.id && <span className="you-tag"> (you)</span>}
                          </td>
                          <td className="num">
                            <strong>{entry.points}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="sheet order-ask" aria-labelledby="quick-ask">
              <div className="sheet-head">
                <h2 className="sheet-title" id="quick-ask">
                  Ask the match
                </h2>
                <span className="sheet-meta">Grounded in this match</span>
              </div>
              <div className="sheet-body row">
                <Link className="btn btn-sm" to="/chat?q=Top%20scorer%3F&auto=1">
                  Top scorer?
                </Link>
                <Link className="btn btn-sm" to="/chat?q=Last%20wicket%3F&auto=1">
                  Last wicket?
                </Link>
                <Link className="btn btn-sm" to="/chat?q=Extras%20this%20innings%3F&auto=1">
                  Extras?
                </Link>
              </div>
            </section>

            {matches.length > 1 && (
              <section className="sheet" aria-labelledby="rail-matches-title">
                <div className="sheet-head">
                  <h2 className="sheet-title" id="rail-matches-title">
                    Fixtures
                  </h2>
                  <Link to="/matches" className="touch-link" style={{ fontSize: 12, fontWeight: 600 }}>
                    All matches
                  </Link>
                </div>
                <div className="rail-matches-list">
                  {matches.map((item) => {
                    const isCurrent = item.id === match.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`rail-match-item${isCurrent ? " is-active" : ""}`}
                        aria-current={isCurrent ? "true" : undefined}
                        onClick={() => selectMatch(item.id)}
                      >
                        <span className="rail-match-teams">
                          {item.battingTeam.code} v {item.bowlingTeam.code}
                        </span>
                        <span className="rail-match-score">
                          {item.status === "upcoming"
                            ? "Upcoming"
                            : `${item.battingTeam.runs}/${item.battingTeam.wickets} (${item.battingTeam.overs})`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </aside>
        </div>

        <footer className="footnote">
          <span>Krikbuzz · Live Cricket Scoreboard</span>
          <nav className="footnote-links" aria-label="Footer navigation">
            <Link to="/matches">Matches</Link>
            <Link to="/predictions">Predictions</Link>
            <Link to="/chat">Chat &amp; ask</Link>
            <Link to="/account">Account</Link>
          </nav>
        </footer>
      </main>
    </>
  );
}
