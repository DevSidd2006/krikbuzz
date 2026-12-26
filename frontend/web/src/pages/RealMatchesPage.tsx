import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiClientError } from "../lib/api";
import {
  countRealMatchesByStatus,
  filterRealMatches,
  formatCacheSummary,
  getAutoRefreshIntervalMs,
  getSafeRealStatusText,
  getVisibleRealFilters,
  isRealDetailIdentityMatch,
  shouldRefreshOnVisibilityReturn,
  type RealStatusFilter
} from "../lib/realMatches";
import type {
  RealMatchDetailResponse,
  RealMatchesResponse,
  RealMatchInningsTotal,
  RealMatchStatus,
  RealMatchSummary
} from "../lib/types";

function realStatusTag(status: RealMatchStatus): { label: string; className: string } {
  switch (status) {
    case "live":
      return { label: "Live", className: "live-tag" };
    case "upcoming":
      return { label: "Upcoming", className: "chip chip-blue" };
    case "completed":
      return { label: "Completed", className: "chip chip-green" };
    case "postponed":
      return { label: "Postponed", className: "chip chip-amber" };
    case "cancelled":
      return { label: "Cancelled", className: "chip" };
    case "unknown":
      return { label: "Status unknown", className: "chip" };
  }
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return "Unavailable";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unavailable";
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  });
}

function formatRealTeamScore(score: string | null, status: RealMatchStatus): string {
  if (score && score.trim().length > 0) return score;
  if (status === "upcoming") return "Yet to start";
  if (status === "postponed") return "Postponed";
  if (status === "cancelled") return "Cancelled";
  return "Score unavailable";
}

function formatInningsTotal(innings: RealMatchInningsTotal | null): string {
  if (!innings) return "Unavailable on this feed";
  const hasRuns = innings.runs !== null;
  const hasWickets = innings.wickets !== null;
  const hasOvers = innings.overs !== null && innings.overs.trim().length > 0;
  if (!hasRuns && !hasWickets && !hasOvers) return "Unavailable on this feed";
  const scorePart = hasRuns
    ? `${innings.runs}${hasWickets ? `/${innings.wickets}` : ""}`
    : "Runs unavailable";
  return hasOvers ? `${scorePart} (${innings.overs} ov)` : scorePart;
}

function SportScoreCredit() {
  return (
    <span className="provider-credit">
      <a href="https://sportscore.com/" rel="dofollow" title="Sports data by SportScore">
        Powered by SportScore
      </a>
    </span>
  );
}

export function RealMatchesPage() {
  const [data, setData] = useState<RealMatchesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clockMs, setClockMs] = useState(() => Date.now());
  const [filter, setFilter] = useState<RealStatusFilter>("all");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [tabVisible, setTabVisible] = useState(() =>
    typeof document === "undefined" ? true : document.visibilityState !== "hidden"
  );

  const [selectedMatch, setSelectedMatch] = useState<RealMatchSummary | null>(null);
  const [detail, setDetail] = useState<RealMatchDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const listAbortRef = useRef<AbortController | null>(null);
  const detailAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setClockMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const clearDetail = useCallback(() => {
    detailAbortRef.current?.abort();
    detailAbortRef.current = null;
    setSelectedMatch(null);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(false);
  }, []);

  const loadMatches = useCallback(async (isRefresh = false) => {
    listAbortRef.current?.abort();
    const controller = new AbortController();
    listAbortRef.current = controller;

    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await api.getRealMatches({ limit: 50 }, controller.signal);
      setData(res);
      setSelectedMatch((prev) => {
        if (!prev) return null;
        const updated = res.matches.find(
          (m) => m.id === prev.id && m.startTime === prev.startTime
        );
        if (!updated) {
          detailAbortRef.current?.abort();
          setDetail(null);
          setDetailError(null);
          setDetailLoading(false);
          return null;
        }
        return updated;
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (err instanceof ApiClientError) {
        const retryNote = err.retryAfterSeconds
          ? ` Try again in ${err.retryAfterSeconds}s.`
          : "";
        setError(`${err.message}${retryNote}`);
      } else {
        setError("Unable to load real cricket scores right now.");
      }
    } finally {
      if (listAbortRef.current === controller) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadMatches(false);
    return () => {
      listAbortRef.current?.abort();
      detailAbortRef.current?.abort();
    };
  }, [loadMatches]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVisibilityChange = () => {
      const visible = document.visibilityState !== "hidden";
      setTabVisible(visible);
      if (visible && autoRefresh) {
        const hasLive = (data?.matches ?? []).some((m) => m.status === "live");
        const minAge = getAutoRefreshIntervalMs(hasLive, data?.cache.ttlSeconds);
        if (shouldRefreshOnVisibilityReturn(data?.fetchedAt, Date.now(), minAge)) {
          void loadMatches(true);
        }
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [autoRefresh, data?.cache.ttlSeconds, data?.fetchedAt, data?.matches, loadMatches]);

  const handleFilterChange = useCallback(
    (nextFilter: RealStatusFilter) => {
      setFilter(nextFilter);
      clearDetail();
    },
    [clearDetail]
  );

  const handleSelectMatch = useCallback(async (item: RealMatchSummary) => {
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;

    setSelectedMatch(item);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const res = await api.getRealMatch(item.id, item.startTime, controller.signal);
      if (!isRealDetailIdentityMatch(item, res.match)) {
        setDetailError(
          "Match detail unavailable: the provider returned a different fixture for this slug."
        );
        return;
      }
      setDetail(res);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (err instanceof ApiClientError) {
        if (err.code === "IDENTITY_MISMATCH") {
          setDetailError(
            err.message ||
              "Match detail unavailable: the provider returned a different fixture for this slug."
          );
        } else {
          const retryNote = err.retryAfterSeconds
            ? ` Try again in ${err.retryAfterSeconds}s.`
            : "";
          setDetailError(`${err.message}${retryNote}`);
        }
      } else {
        setDetailError("Unable to load match details from SportScore.");
      }
    } finally {
      if (detailAbortRef.current === controller) {
        setDetailLoading(false);
      }
    }
  }, []);

  const matches = data?.matches ?? [];

  const counts = useMemo(() => countRealMatchesByStatus(matches), [matches]);
  const visibleFilters = useMemo(() => getVisibleRealFilters(counts), [counts]);
  const filtered = useMemo(() => filterRealMatches(matches, filter), [matches, filter]);
  const autoRefreshMs = useMemo(
    () => getAutoRefreshIntervalMs(counts.live > 0, data?.cache.ttlSeconds),
    [counts.live, data?.cache.ttlSeconds]
  );

  useEffect(() => {
    if (!autoRefresh || !tabVisible || loading) return;
    const timer = window.setInterval(() => {
      void loadMatches(true);
    }, autoRefreshMs);
    return () => window.clearInterval(timer);
  }, [autoRefresh, autoRefreshMs, loadMatches, loading, tabVisible]);

  const detailStatusText = detail ? getSafeRealStatusText(detail.match) : null;

  return (
    <main id="main" className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Cricket scores · Read-only external feed</p>
          <h1 className="page-title">Real Matches</h1>
          <p className="page-lede">
            Live, upcoming, and completed cricket scores sourced from SportScore. Team totals and status only — ball-by-ball commentary, scorecards, and Playing XI are not provided.{" "}
            Switch to the demo match for those features.
          </p>
          <nav className="feed-switch" aria-label="Score source">
            <Link to="/matches">Demo match</Link>
            <span aria-current="page">Real match</span>
          </nav>
        </div>

        <div className="real-controls">
          <div className="filter-group" role="group" aria-label="Filter real matches by status">
            {visibleFilters.map((item) => {
              const active = filter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`filter-btn${active ? " is-active" : ""}`}
                  aria-pressed={active}
                  onClick={() => handleFilterChange(item.id)}
                >
                  <span>{item.label}</span>
                  <span className="filter-count">{counts[item.id]}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className="btn btn-sm"
            aria-pressed={autoRefresh}
            onClick={() => setAutoRefresh((prev) => !prev)}
          >
            {autoRefresh
              ? `Auto: ${Math.round(autoRefreshMs / 1000)}s`
              : "Auto: Off"}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={loading || refreshing}
            onClick={() => void loadMatches(true)}
          >
            {refreshing ? "Refreshing…" : "Refresh feed"}
          </button>
        </div>
      </div>

      <section className="sheet real-meta-bar" aria-label="Feed status and attribution">
        <div className="sheet-body real-meta-inner">
          <div className="real-meta-items">
            <span className="chip">Read-only</span>
            <span className="sheet-meta">
              Source updated: <strong>{formatTimestamp(data?.providerUpdatedAt ?? null)}</strong>
            </span>
            {data && (
              <span className="sheet-meta">
                Fetched: {formatTimestamp(data.fetchedAt)} · {formatCacheSummary({
                  ...data.cache,
                  status: error || data.stale ? "stale" : data.cache.status,
                  ageSeconds: Math.max(0, Math.floor((clockMs - Date.parse(data.fetchedAt)) / 1000))
                })}
              </span>
            )}
          </div>
          <SportScoreCredit />
        </div>
      </section>

      {data?.stale && (
        <div className="notice notice-amber" role="status">
          <strong>Showing cached scores.</strong>{" "}
          {data.warning ?? "Live upstream refresh is temporarily unavailable; displaying the latest cached snapshot."}
        </div>
      )}

      {loading && !data ? (
        <section className="state-panel" aria-busy="true" aria-label="Loading real matches">
          <span className="sr-only" role="status">
            Loading real cricket matches…
          </span>
          <div className="stack" style={{ gap: 12 }} aria-hidden="true">
            <div className="skel" style={{ width: "35%", height: 14 }} />
            <div className="skel" style={{ width: "100%", height: 96 }} />
            <div className="skel" style={{ width: "100%", height: 96 }} />
          </div>
        </section>
      ) : error && !data ? (
        <section className="state-panel stack" aria-labelledby="real-matches-error-title">
          <div>
            <p className="eyebrow">Real feed unavailable</p>
            <h2 className="page-title" id="real-matches-error-title" style={{ fontSize: 22 }}>
              Unable to load SportScore matches
            </h2>
            <p className="page-lede" role="alert" style={{ color: "var(--text)" }}>
              {error}
            </p>
            <p className="sheet-meta" style={{ marginTop: 8 }}>
              Demo scoring remains separate on <Link to="/">Match centre</Link> and <Link to="/matches">Demo matches</Link>.
            </p>
          </div>
          <div className="state-actions between">
            <button className="btn btn-primary" type="button" onClick={() => void loadMatches(false)}>
              Try again
            </button>
            <SportScoreCredit />
          </div>
        </section>
      ) : (
        <>
          {error && (
            <div className="notice notice-red between" role="alert">
              <span>Refresh failed: {error}</span>
              <button
                type="button"
                className="btn btn-sm"
                disabled={refreshing}
                onClick={() => void loadMatches(true)}
              >
                Retry
              </button>
            </div>
          )}

          {selectedMatch && (
            <section className="sheet real-detail-panel" aria-labelledby="real-detail-title">
              <div className="sheet-head">
                <div className="row" style={{ gap: 8 }}>
                  <span className="chip">Match detail · Read-only</span>
                  <span className={realStatusTag((detail?.match ?? selectedMatch).status).className}>
                    {realStatusTag((detail?.match ?? selectedMatch).status).label}
                  </span>
                </div>
                <button type="button" className="btn btn-sm" onClick={clearDetail}>
                  Close
                </button>
              </div>

              <div className="sheet-body stack" style={{ gap: 12 }}>
                <div className="between">
                  <div>
                    <h2 className="fixture-title" id="real-detail-title">
                      {(detail?.match ?? selectedMatch).home.name} vs{" "}
                      {(detail?.match ?? selectedMatch).away.name}
                    </h2>
                    <p className="sheet-meta">
                      {[
                        (detail?.match ?? selectedMatch).competition,
                        (detail?.match ?? selectedMatch).country
                      ]
                        .filter(Boolean)
                        .join(" · ") || "Competition details unavailable"}
                    </p>
                  </div>
                  <SportScoreCredit />
                </div>

                {detailLoading ? (
                  <div className="stack" style={{ gap: 8 }} aria-busy="true">
                    <span className="sr-only" role="status">
                      Loading match details…
                    </span>
                    <div className="skel" style={{ width: "45%", height: 18 }} />
                    <div className="skel" style={{ width: "100%", height: 56 }} />
                  </div>
                ) : detailError ? (
                  <div className="notice notice-amber" role="alert">
                    <strong>Detail unavailable.</strong> {detailError}
                  </div>
                ) : detail ? (
                  <>
                    {detail.stale && (
                      <div className="notice notice-amber" role="status">
                        <strong>Cached detail.</strong>{" "}
                        {detail.warning ?? "Showing cached match details while upstream refresh is unavailable."}
                      </div>
                    )}

                    <div className="real-innings-grid">
                      <div className="real-innings-box">
                        <span className="eyebrow">{detail.match.home.name}</span>
                        <strong>{formatInningsTotal(detail.match.innings.home)}</strong>
                      </div>
                      <div className="real-innings-box">
                        <span className="eyebrow">{detail.match.away.name}</span>
                        <strong>{formatInningsTotal(detail.match.innings.away)}</strong>
                      </div>
                    </div>

                    {detailStatusText ? (
                      <p className="sheet-meta" style={{ margin: 0, color: "var(--text)" }}>
                        Status: {detailStatusText}
                      </p>
                    ) : detail.match.status === "live" ? (
                      <p className="sheet-meta" style={{ margin: 0 }}>
                        Status: Innings in progress (provider side label unavailable)
                      </p>
                    ) : null}

                    <div className="notice">
                      <strong>Feed scope:</strong> Ball-by-ball commentary, full scorecards, Playing XI, result margins, and team flags are not provided by SportScore on this endpoint.
                    </div>
                  </>
                ) : null}
              </div>
            </section>
          )}

          {filtered.length === 0 ? (
            <section className="sheet" aria-label="No matching real fixtures">
              <div className="sheet-body">
                <div className="empty-state">
                  <p className="empty-title">
                    {matches.length === 0
                      ? "No real cricket matches returned right now"
                      : `No ${filter} real matches right now`}
                  </p>
                  <p className="sheet-meta">
                    {matches.length === 0
                      ? "Check back shortly or refresh the feed."
                      : "Switch filters above to view other fixtures."}
                  </p>
                </div>
              </div>
            </section>
          ) : (
            <div className="fixtures-grid">
              {filtered.map((item) => {
                const tag = realStatusTag(item.status);
                const isSelected =
                  selectedMatch !== null &&
                  selectedMatch.id === item.id &&
                  selectedMatch.startTime === item.startTime;
                const safeStatusText = getSafeRealStatusText(item);
                return (
                  <article
                    key={`${item.id}:${item.startTime ?? "no-time"}`}
                    className={`sheet fixture-card${isSelected ? " is-selected" : ""}`}
                    aria-labelledby={`real-fixture-${item.id}-${item.startTime ?? "na"}`}
                  >
                    <div className="sheet-head">
                      <div className="row" style={{ gap: 8 }}>
                        <span className={tag.className}>{tag.label}</span>
                        <span className="sheet-meta">
                          {[item.competition, item.country].filter(Boolean).join(" · ") || "Cricket"}
                        </span>
                      </div>
                      <span className="chip">Real</span>
                    </div>

                    <div className="sheet-body stack" style={{ gap: 12 }}>
                      <h2
                        className="fixture-title"
                        id={`real-fixture-${item.id}-${item.startTime ?? "na"}`}
                      >
                        {item.home.name} vs {item.away.name}
                      </h2>

                      <div className="fixture-teams">
                        <div className="fixture-team-row">
                          <span className="fixture-team-name">{item.home.name}</span>
                          <span className="fixture-team-score">
                            {formatRealTeamScore(item.home.score, item.status)}
                          </span>
                        </div>
                        <div className="fixture-team-row">
                          <span className="fixture-team-name">{item.away.name}</span>
                          <span className="fixture-team-score">
                            {formatRealTeamScore(item.away.score, item.status)}
                          </span>
                        </div>
                      </div>

                      {safeStatusText ? (
                        <p className="sheet-meta" style={{ margin: 0 }}>
                          {safeStatusText}
                        </p>
                      ) : item.status === "live" ? (
                        <p className="sheet-meta" style={{ margin: 0 }}>
                          Innings in progress
                        </p>
                      ) : null}

                      <div className="between">
                        <span className="sheet-meta">
                          {item.startTime ? `Start: ${formatTimestamp(item.startTime)}` : "Time unavailable"}
                        </span>
                        <button
                          type="button"
                          className={`btn btn-sm ${isSelected ? "" : "btn-primary"}`}
                          onClick={() => void handleSelectMatch(item)}
                        >
                          {isSelected ? "Viewing details" : "View details"}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      <footer className="footnote">
        <span>
          Krikbuzz · Read-only Real Matches · <SportScoreCredit />
        </span>
        <span>
          {filter === "all"
            ? `${matches.length} real match${matches.length === 1 ? "" : "es"} listed`
            : `${filtered.length} ${filter} match${filtered.length === 1 ? "" : "es"} (${matches.length} total)`}
        </span>
      </footer>
    </main>
  );
}
