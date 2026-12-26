import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CricketIcon } from "../components/CricketIcon";
import { RunsPerOverChart } from "../components/RunsPerOverChart";
import { TeamFlag } from "../components/TeamFlag";
import {
  groupMatchesByFormat,
  loadPinnedMatchIds,
  savePinnedMatchIds,
  togglePinnedMatchId
} from "../lib/pinnedMatches";
import type { MatchListItem, MatchStatus } from "../lib/types";
import { useMatch } from "../state/MatchContext";

type StatusFilter = "all" | MatchStatus;
type PreviewTab = "overview" | "chart";

const FILTERS: ReadonlyArray<{ id: StatusFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "live", label: "Live" },
  { id: "upcoming", label: "Upcoming" },
  { id: "completed", label: "Completed" }
];

function statusTag(status: MatchStatus): { label: string; className: string } {
  switch (status) {
    case "live":
      return { label: "Live", className: "live-tag" };
    case "upcoming":
      return { label: "Upcoming", className: "chip chip-blue" };
    case "completed":
      return { label: "Completed", className: "chip chip-green" };
  }
}

function formatTeamScore(team: MatchListItem["battingTeam"], status: MatchStatus) {
  if (status === "upcoming") return "Yet to start";
  if (team.overs === "0.0" && team.runs === 0 && team.wickets === 0) {
    return "Yet to bat";
  }
  return `${team.runs}/${team.wickets} (${team.overs})`;
}

export function MatchesPage() {
  const { matches, matchId, match, balls, selectMatch, loading, error, refreshAll, refreshMatches } =
    useMatch();
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [formatFilter, setFormatFilter] = useState<string>("all");
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => loadPinnedMatchIds());
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [previewId, setPreviewId] = useState<string | null>(matchId);
  const [previewTab, setPreviewTab] = useState<PreviewTab>("overview");
  const navigate = useNavigate();

  useEffect(() => {
    void refreshMatches();
  }, [refreshMatches]);

  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);

  const handleTogglePin = (id: string) => {
    setPinnedIds((prev) => {
      const next = togglePinnedMatchId(prev, id);
      savePinnedMatchIds(next);
      return next;
    });
  };

  const toggleGroup = (groupId: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const counts = useMemo(() => {
    const out: Record<StatusFilter, number> = {
      all: matches.length,
      live: 0,
      upcoming: 0,
      completed: 0
    };
    for (const m of matches) {
      out[m.status] += 1;
    }
    return out;
  }, [matches]);

  const formats = useMemo(() => {
    const set = new Set<string>();
    for (const m of matches) {
      if (m.format) set.add(m.format);
    }
    return ["all", ...Array.from(set)];
  }, [matches]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return matches.filter((m) => {
      if (filter !== "all" && m.status !== filter) return false;
      if (formatFilter !== "all" && m.format !== formatFilter) return false;
      if (pinnedOnly && !pinnedSet.has(m.id)) return false;
      if (q) {
        const hay = `${m.title} ${m.format} ${m.battingTeam.name} ${m.battingTeam.code} ${m.bowlingTeam.name} ${m.bowlingTeam.code}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [filter, formatFilter, matches, pinnedOnly, pinnedSet, searchQuery]);

  const groups = useMemo(() => groupMatchesByFormat(filtered, pinnedSet), [filtered, pinnedSet]);

  const previewMatch = useMemo(() => {
    if (filtered.length === 0) return matches[0] ?? null;
    return filtered.find((m) => m.id === previewId) ?? filtered[0] ?? null;
  }, [filtered, matches, previewId]);

  const handleOpenMatch = (id: string) => {
    selectMatch(id);
    navigate("/");
  };

  if (loading && matches.length === 0) {
    return (
      <main id="main" className="page" aria-busy="true">
        <section className="state-panel" aria-label="Loading fixtures">
          <span className="sr-only" role="status">
            Loading matches…
          </span>
          <div className="stack" style={{ gap: 12 }} aria-hidden="true">
            <div className="skel" style={{ width: "30%", height: 12 }} />
            <div className="skel" style={{ width: "52%", height: 24 }} />
            <div className="skel" style={{ width: "100%", height: 88 }} />
            <div className="skel" style={{ width: "100%", height: 88 }} />
          </div>
        </section>
      </main>
    );
  }

  if (error && matches.length === 0) {
    return (
      <main id="main" className="page">
        <section className="state-panel stack" aria-labelledby="matches-error-title">
          <div>
            <p className="eyebrow">Fixtures</p>
            <h1 className="page-title" id="matches-error-title" style={{ fontSize: 24 }}>
              Unable to load matches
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

  const previewIsLiveLoaded = Boolean(previewMatch && match && previewMatch.id === match.id);
  const previewTag = previewMatch ? statusTag(previewMatch.status) : null;

  const competitionRail = (
    <aside className="sheet competition-rail" aria-label="Competitions and formats">
      <div className="sheet-head">
        <span className="sheet-title">Competitions</span>
      </div>
      <div className="competition-rail-list" role="group" aria-label="Filter by format">
        {formats.map((fmt) => {
          const active = formatFilter === fmt && !pinnedOnly;
          const count =
            fmt === "all" ? matches.length : matches.filter((m) => m.format === fmt).length;
          return (
            <button
              key={fmt}
              type="button"
              className={`competition-rail-btn${active ? " is-active" : ""}`}
              aria-pressed={active}
              onClick={() => {
                setFormatFilter(fmt);
                setPinnedOnly(false);
              }}
            >
              <span>{fmt === "all" ? "All formats" : fmt}</span>
              <span className="filter-count">{count}</span>
            </button>
          );
        })}
        <button
          type="button"
          className={`competition-rail-btn${pinnedOnly ? " is-active" : ""}`}
          aria-pressed={pinnedOnly}
          onClick={() => setPinnedOnly((v) => !v)}
        >
          <span className="icon-label">
            <CricketIcon name="pin" size={13} filled={pinnedOnly} />
            <span>Pinned</span>
          </span>
          <span className="filter-count">{pinnedIds.length}</span>
        </button>
      </div>
    </aside>
  );

  return (
    <main id="main" className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Cricket scores</p>
          <h1 className="page-title">Matches</h1>
          <p className="page-lede">
            Browse live, upcoming, and completed fixtures. Select any match to preview or open full ball-by-ball coverage.
          </p>
          <nav className="feed-switch" aria-label="Score source">
            <span aria-current="page">Demo match</span>
            <Link to="/real-matches">Real match</Link>
          </nav>
        </div>

        <div className="filter-group" role="group" aria-label="Filter matches by status">
          {FILTERS.map((item) => {
            const active = filter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`filter-btn${active ? " is-active" : ""}`}
                aria-pressed={active}
                onClick={() => setFilter(item.id)}
              >
                <span>{item.label}</span>
                <span className="filter-count">{counts[item.id]}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="matches-toolbar">
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <div className="filter-group" role="group" aria-label="Filter matches by format">
            {formats.map((fmt) => {
              const active = formatFilter === fmt;
              return (
                <button
                  key={fmt}
                  type="button"
                  className={`filter-btn${active ? " is-active" : ""}`}
                  aria-pressed={active}
                  onClick={() => setFormatFilter(fmt)}
                >
                  <span>{fmt === "all" ? "All formats" : fmt}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className={`filter-btn${pinnedOnly ? " is-active" : ""}`}
            aria-pressed={pinnedOnly}
            onClick={() => setPinnedOnly((v) => !v)}
          >
            <span className="icon-label">
            <CricketIcon name="pin" size={13} filled={pinnedOnly} />
            <span>Pinned</span>
          </span>
            <span className="filter-count">{pinnedIds.length}</span>
          </button>
        </div>

        <label className="sr-only" htmlFor="matchesSearch">
          Filter teams or match
        </label>
        <input
          id="matchesSearch"
          type="search"
          className="input matches-search-input"
          placeholder="Filter teams or match..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

      <div className="matches-split">
        {competitionRail}

        {filtered.length === 0 ? (
          <section className="sheet" aria-label="No matching fixtures">
            <div className="sheet-body">
              <div className="empty-state">
                <p className="empty-title">
                  {matches.length === 0
                    ? "No fixtures available"
                    : pinnedOnly && pinnedIds.length === 0
                      ? "No pinned matches yet"
                      : searchQuery.trim()
                        ? "No matches match your search"
                      : `No ${filter === "all" ? "" : `${filter} `}matches right now`}
                </p>
                <p className="sheet-meta">
                  {matches.length === 0
                    ? "Fixtures will appear here as soon as the schedule is published."
                    : "Adjust status, format, or search filters above to view other fixtures."}
                </p>
              </div>
            </div>
          </section>
        ) : (
          <>
            <div className="stack" style={{ gap: 12 }}>
            {groups.map((group) => {
              const isCollapsed = Boolean(collapsedGroups[group.id]);
              return (
                <section key={group.id} className="sheet fixture-group" aria-label={group.label}>
                  <button
                    type="button"
                    className="fixture-group-head"
                    aria-expanded={!isCollapsed}
                    onClick={() => toggleGroup(group.id)}
                  >
                    <span className="row" style={{ gap: 8 }}>
                      <span className="sheet-title">{group.label}</span>
                      <span className="filter-count">{group.items.length}</span>
                    </span>
                    <span className="fixture-group-chevron" aria-hidden="true">
                      {isCollapsed ? "▸" : "▾"}
                    </span>
                  </button>

                  {!isCollapsed && (
                    <div className="fixture-rows">
                      {group.items.map((item) => {
                        const tag = statusTag(item.status);
                        const isSelected = item.id === previewMatch?.id;
                        const isActiveLive = item.id === matchId;
                        const isPinned = pinnedSet.has(item.id);

                        return (
                          <article
                            key={item.id}
                            className={`fixture-row fixture-row-compact${isSelected ? " is-selected" : ""}`}
                            aria-labelledby={`fixture-title-${item.id}`}
                          >
                            <button
                              type="button"
                              className="fixture-row-select"
                              onClick={() => setPreviewId(item.id)}
                              aria-current={isSelected ? "true" : undefined}
                            >
                              <div className="fixture-row-meta">
                                <span className={tag.className}>{tag.label}</span>
                                <span className="sheet-meta">{item.format}</span>
                                <h2 className="fixture-row-title" id={`fixture-title-${item.id}`}>
                                  {item.title}
                                </h2>
                                {isActiveLive && <span className="chip">Live feed</span>}
                              </div>

                              <div className="fixture-row-teams">
                                <div className="fixture-team-row">
                                  <span className="fixture-team-name">
                                    <TeamFlag code={item.battingTeam.code} />
                                    <span className="team-abbr" aria-hidden="true">
                                      {item.battingTeam.code}
                                    </span>
                                    <span>{item.battingTeam.name}</span>
                                  </span>
                                  <span className="fixture-team-score">
                                    {formatTeamScore(item.battingTeam, item.status)}
                                  </span>
                                </div>

                                <div className="fixture-team-row">
                                  <span className="fixture-team-name">
                                    <TeamFlag code={item.bowlingTeam.code} />
                                    <span className="team-abbr" aria-hidden="true">
                                      {item.bowlingTeam.code}
                                    </span>
                                    <span>{item.bowlingTeam.name}</span>
                                  </span>
                                  <span className="fixture-team-score">
                                    {formatTeamScore(item.bowlingTeam, item.status)}
                                  </span>
                                </div>
                              </div>
                            </button>

                            <div className="fixture-row-actions">
                              <button
                                type="button"
                                className={`btn btn-sm pin-btn${isPinned ? " is-pinned" : ""}`}
                                aria-pressed={isPinned}
                                aria-label={isPinned ? `Unpin ${item.title}` : `Pin ${item.title}`}
                                onClick={() => handleTogglePin(item.id)}
                              >
                                <CricketIcon name="pin" size={14} filled={isPinned} className={isPinned ? "icon-amber" : undefined} />
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>

          {previewMatch && (
            <aside className="sheet match-preview-panel" aria-label="Selected match preview">
              <div className="sheet-head">
                <div className="row" style={{ gap: 8 }}>
                  {previewTag && <span className={previewTag.className}>{previewTag.label}</span>}
                  <span className="sheet-meta">{previewMatch.format}</span>
                </div>
                <button
                  type="button"
                  className={`btn btn-sm pin-btn icon-label${pinnedSet.has(previewMatch.id) ? " is-pinned" : ""}`}
                  aria-pressed={pinnedSet.has(previewMatch.id)}
                  onClick={() => handleTogglePin(previewMatch.id)}
                >
                  <CricketIcon
                    name="pin"
                    size={14}
                    filled={pinnedSet.has(previewMatch.id)}
                    className={pinnedSet.has(previewMatch.id) ? "icon-amber" : undefined}
                  />
                  <span>{pinnedSet.has(previewMatch.id) ? "Pinned" : "Pin"}</span>
                </button>
              </div>

              <div className="sheet-body stack" style={{ gap: 16 }}>
                <div className="hero-matchup hero-matchup-compact">
                  <div className="hero-side">
                    <TeamFlag code={previewMatch.battingTeam.code} />
                    <span className="hero-code">{previewMatch.battingTeam.code}</span>
                    <span className="hero-name">{previewMatch.battingTeam.name}</span>
                  </div>

                  <div className="hero-center">
                    <strong className="hero-score">
                      {previewMatch.status === "upcoming"
                        ? "vs"
                        : `${previewMatch.battingTeam.runs}/${previewMatch.battingTeam.wickets}`}
                    </strong>
                    <span className="hero-overs">
                      {previewMatch.status === "upcoming"
                        ? "Scheduled"
                        : `${previewMatch.battingTeam.overs} ov`}
                    </span>
                  </div>

                  <div className="hero-side">
                    <TeamFlag code={previewMatch.bowlingTeam.code} />
                    <span className="hero-code">{previewMatch.bowlingTeam.code}</span>
                    <span className="hero-name">{previewMatch.bowlingTeam.name}</span>
                  </div>
                </div>

                <div className="between" style={{ gap: 10, flexWrap: "wrap" }}>
                  <span className="sheet-meta">{previewMatch.title}</span>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => handleOpenMatch(previewMatch.id)}
                  >
                    Full page view
                  </button>
                </div>

                <div className="tabs" role="tablist" aria-label="Preview sections">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={previewTab === "overview"}
                    className={`tab${previewTab === "overview" ? " is-active" : ""}`}
                    onClick={() => setPreviewTab("overview")}
                  >
                    Details
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={previewTab === "chart"}
                    className={`tab${previewTab === "chart" ? " is-active" : ""}`}
                    onClick={() => setPreviewTab("chart")}
                  >
                    Runs per Over
                  </button>
                </div>

                {previewTab === "overview" ? (
                  <div className="stack" style={{ gap: 10 }}>
                    {previewMatch.toss?.summary && (
                      <div className="notice icon-label">
                        <CricketIcon name="toss" size={14} />
                        <span>{previewMatch.toss.summary}</span>
                      </div>
                    )}
                    {previewMatch.status === "completed" && previewMatch.result && (
                      <div className="notice notice-green icon-label">
                        <CricketIcon name="trophy" size={14} className="icon-green" />
                        <span>{previewMatch.result.summary}</span>
                      </div>
                    )}
                    <dl className="match-info-list">
                      <div>
                        <dt>Format</dt>
                        <dd>{previewMatch.format}</dd>
                      </div>
                      <div>
                        <dt>Innings</dt>
                        <dd>Innings {previewMatch.currentInnings}</dd>
                      </div>
                      {previewMatch.target !== null && (
                        <div>
                          <dt>Target</dt>
                          <dd>{previewMatch.target} runs</dd>
                        </div>
                      )}
                      <div>
                        <dt>Run rate</dt>
                        <dd>{previewMatch.battingTeam.runRate.toFixed(2)}</dd>
                      </div>
                    </dl>
                  </div>
                ) : previewIsLiveLoaded && match ? (
                  <RunsPerOverChart
                    balls={balls}
                    innings={match.currentInnings}
                    cycle={match.cycle}
                    scorecard={match.scorecard?.find((innings) => innings.innings === match.currentInnings)}
                    teamCode={previewMatch.battingTeam.code}
                  />
                ) : (
                  <div className="notice">
                    Open full page view to load live ball-by-ball deliveries and Runs per Over chart for this fixture.
                  </div>
                )}
              </div>
            </aside>
          )}
          </>
        )}
      </div>

      <footer className="footnote">
        <span>Krikbuzz · Fixtures</span>
        <span>
          {filter === "all"
            ? `${filtered.length} match${filtered.length === 1 ? "" : "es"} listed`
            : `${filtered.length} ${filter} match${filtered.length === 1 ? "" : "es"} (${matches.length} total)`}
        </span>
      </footer>
    </main>
  );
}
