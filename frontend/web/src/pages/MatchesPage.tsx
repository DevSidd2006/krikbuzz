import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { TeamFlag } from "../components/TeamFlag";
import type { MatchListItem, MatchStatus } from "../lib/types";
import { useMatch } from "../state/MatchContext";

type StatusFilter = "all" | MatchStatus;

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
  return `${team.runs}/${team.wickets} (${team.overs} ov)`;
}

export function MatchesPage() {
  const { matches, matchId, selectMatch, loading, error, refreshAll, refreshMatches } = useMatch();
  const [filter, setFilter] = useState<StatusFilter>("all");
  const navigate = useNavigate();

  useEffect(() => {
    void refreshMatches();
  }, [refreshMatches]);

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

  const filtered = useMemo(() => {
    if (filter === "all") return matches;
    return matches.filter((m) => m.status === filter);
  }, [matches, filter]);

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

  return (
    <main id="main" className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Cricket scores</p>
          <h1 className="page-title">Matches</h1>
          <p className="page-lede">
            Browse live, upcoming, and completed fixtures. Demo matches include ball-by-ball commentary and predictions.
          </p>
          <nav className="feed-switch" aria-label="Score source">
            <span aria-current="page">Demo simulator</span>
            <Link to="/real-matches">Real scores</Link>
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

      {filtered.length === 0 ? (
        <section className="sheet" aria-label="No matching fixtures">
          <div className="sheet-body">
            <div className="empty-state">
              <p className="empty-title">
                {matches.length === 0
                  ? "No fixtures available"
                  : `No ${filter} matches right now`}
              </p>
              <p className="sheet-meta">
                {matches.length === 0
                  ? "Fixtures will appear here as soon as the schedule is published."
                  : "Switch filters above to view other fixtures."}
              </p>
            </div>
          </div>
        </section>
      ) : (
        <div className="fixtures-grid">
          {filtered.map((item) => {
            const tag = statusTag(item.status);
            const isSelected = item.id === matchId;
            return (
              <article
                key={item.id}
                className={`sheet fixture-card${isSelected ? " is-selected" : ""}`}
                aria-labelledby={`fixture-title-${item.id}`}
              >
                <div className="sheet-head">
                  <div className="row" style={{ gap: 8 }}>
                    <span className={tag.className}>{tag.label}</span>
                    <span className="sheet-meta">{item.format}</span>
                  </div>
                  {isSelected && <span className="chip">Active</span>}
                </div>

                <div className="sheet-body stack" style={{ gap: 12 }}>
                  <h2 className="fixture-title" id={`fixture-title-${item.id}`}>
                    {item.title}
                  </h2>

                  <div className="fixture-teams">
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

                  {item.toss?.summary && (
                    <p className="sheet-meta" style={{ margin: 0 }}>
                      {item.toss.summary}
                    </p>
                  )}

                  {item.status === "completed" && (
                    <div className={`notice ${item.result ? "notice-green" : ""}`}>
                      {item.result ? item.result.summary : "Match completed — result details unavailable."}
                    </div>
                  )}

                  <div className="between">
                    <span className="sheet-meta">
                      {item.target !== null && item.status === "live"
                        ? `Target ${item.target}`
                        : item.status === "live"
                          ? `Innings ${item.currentInnings}`
                          : ""}
                    </span>
                    <button
                      type="button"
                      className={`btn btn-sm ${isSelected ? "" : "btn-primary"}`}
                      onClick={() => handleOpenMatch(item.id)}
                    >
                      {isSelected ? "Open scoreboard" : "Select match"}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <footer className="footnote">
        <span>Krikbuzz · Fixtures</span>
        <span>
          {filter === "all"
            ? `${matches.length} match${matches.length === 1 ? "" : "es"} listed`
            : `${filtered.length} ${filter} match${filtered.length === 1 ? "" : "es"} (${matches.length} total)`}
        </span>
      </footer>
    </main>
  );
}
