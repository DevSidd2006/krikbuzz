import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AuthForm } from "../components/AuthForm";
import { PageIntro } from "../components/PageIntro";
import { api, ApiClientError } from "../lib/api";
import type { LeaderboardEntry } from "../lib/types";
import { useAuth } from "../state/AuthContext";
import { useMatch } from "../state/MatchContext";

export function AccountPage() {
  const { user, token, logout } = useAuth();
  const { match, matches, balls, summaries, predictions, selectMatch, refreshAll } = useMatch();
  const latestBall = balls[0] ?? null;
  const [matchStanding, setMatchStanding] = useState<LeaderboardEntry | null>(null);
  const [standingError, setStandingError] = useState(false);
  const [standingLoading, setStandingLoading] = useState(true);
  const predictionVersion = predictions?.myPredictions
    .map((pick) => `${pick.id}:${pick.status}:${pick.points ?? ""}`)
    .join("|") ?? "";
  const recentPicks = [...(predictions?.myPredictions ?? [])]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 3);

  useEffect(() => {
    if (!user || !token || !match) {
      return;
    }
    const controller = new AbortController();
    setStandingError(false);
    setStandingLoading(true);
    setMatchStanding(null);
    void api.getLeaderboard(match.id, { scope: "match" }, token, controller.signal)
      .then((result) => {
        setMatchStanding(result.currentUser);
        setStandingLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setMatchStanding(null);
          setStandingError(true);
          setStandingLoading(false);
        }
      });
    return () => controller.abort();
  }, [user?.id, token, match?.id, match?.cycle, predictionVersion]);

  const [simBusy, setSimBusy] = useState(false);
  const [simMessage, setSimMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const triggerSim = async (
    label: string,
    body: Parameters<typeof api.simulateBall>[1]
  ) => {
    if (!match || !token) return;
    setSimBusy(true);
    setSimMessage(null);
    try {
      await api.simulateBall(match.id, body, token);
      setSimMessage({ kind: "ok", text: `Triggered: ${label}.` });
    } catch (err) {
      setSimMessage({
        kind: "err",
        text: err instanceof ApiClientError ? err.message : "Simulation request failed."
      });
    } finally {
      setSimBusy(false);
    }
  };

  const isAdmin = user?.role === "admin";

  return (
    <main id="main" className="page stack">
      <PageIntro
        eyebrow="Your account"
        title={isAdmin ? "Account & demo controls" : "Account"}
        lede={
          isAdmin
            ? "Save your picks, join the fan chat, and — for admins — drive the live demo match."
            : "Manage your profile, saved picks, and fan chat session."
        }
      >
        <div className="context-card">
          <span className="context-label">Live match</span>
          {match ? (
            <span className="context-value">
              {match.score.runs}/{match.score.wickets}{" "}
              <span className="context-sub">({match.score.overs} ov)</span>
            </span>
          ) : (
            <span className="context-value">No match</span>
          )}
          <span className="context-sub">
            {match ? `${match.title} · ${match.status}` : "Waiting for the next live match."}
          </span>
        </div>
      </PageIntro>

      <div className="split-even">
        <section className="sheet" aria-labelledby="auth-title">
          <div className="sheet-head">
            <div>
              <h2 className="sheet-title" id="auth-title">
                {user ? "Your profile" : "Sign in or sign up"}
              </h2>
              <p className="sheet-meta">{user ? "Signed in on this device" : "Save picks and chat"}</p>
            </div>
            {user && (
              <span className={`chip ${user.role === "admin" ? "chip-amber" : "chip-blue"}`}>
                {user.role}
              </span>
            )}
          </div>

          <div className="sheet-body stack">
            {user ? (
              <>
                <table className="kv-table">
                  <tbody>
                    <tr>
                      <th scope="row">Name</th>
                      <td>
                        <strong>{user.name}</strong>
                      </td>
                    </tr>
                    <tr>
                      <th scope="row">Email</th>
                      <td>{user.email}</td>
                    </tr>
                    <tr>
                      <th scope="row">Role</th>
                      <td>{user.role}</td>
                    </tr>
                  </tbody>
                </table>
                <div className="profile-actions">
                  <button className="btn btn-sm" type="button" onClick={logout}>
                    Log out
                  </button>
                </div>
              </>
            ) : (
              <AuthForm />
            )}
          </div>
        </section>

        {user && (
          <section className="sheet" aria-labelledby="profile-predictions-title">
            <div className="sheet-head">
              <div>
                <h2 className="sheet-title" id="profile-predictions-title">Your predictions</h2>
                <p className="sheet-meta">Selected match cycle</p>
              </div>
              <Link className="btn btn-sm" to="/predictions">View all</Link>
            </div>
            <div className="sheet-body stack">
              {!match ? (
                <p className="sheet-meta">Select a match to see your points and rank.</p>
              ) : standingLoading ? (
                <p className="sheet-meta" role="status">Loading your standing...</p>
              ) : standingError ? (
                <p role="alert">Points and rank are unavailable right now.</p>
              ) : (
                <table className="kv-table">
                  <tbody>
                    <tr><th scope="row">Points</th><td>{matchStanding?.points ?? 0}</td></tr>
                    <tr><th scope="row">Rank</th><td>{matchStanding ? `#${matchStanding.rank}` : "Unranked"}</td></tr>
                  </tbody>
                </table>
              )}
              <h3 className="sheet-title">Recent picks</h3>
              {recentPicks.length === 0 ? (
                <p className="sheet-meta">No picks saved for this match cycle yet.</p>
              ) : (
                <ul className="profile-picks">
                  {recentPicks.map((pick) => (
                    <li key={pick.id}>
                      <span>Innings {pick.innings}, over {pick.over}: {pick.bucket} runs</span>
                      <span>{pick.status === "settled" ? `${pick.points ?? 0} pts` : pick.status}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )}

        {isAdmin && (
          <section className="sheet" aria-labelledby="admin-title">
            <div className="sheet-head">
              <div>
                <h2 className="sheet-title" id="admin-title">
                  Ball simulator
                </h2>
                <p className="sheet-meta">Admin only · drives the live demo</p>
              </div>
              <span className="chip chip-amber">Admin only</span>
            </div>

            <div className="table-wrap">
              <table className="kv-table">
                <tbody>
                  <tr>
                    <th scope="row">Active match</th>
                    <td>{match ? match.id : "None"}</td>
                  </tr>
                  <tr>
                    <th scope="row">Status</th>
                    <td>{match ? match.status : "—"}</td>
                  </tr>
                  <tr>
                    <th scope="row">Deliveries (seq)</th>
                    <td>{match ? match.lastSeq : 0}</td>
                  </tr>
                  {match && (
                    <>
                      <tr>
                        <th scope="row">Score</th>
                        <td>
                          Inn {match.currentInnings} · {match.score.runs}/{match.score.wickets} ({match.score.overs} ov)
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">Innings summaries</th>
                        <td>
                          {summaries.length} saved · <Link to="/" className="touch-link">View</Link>
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">Latest commentary</th>
                        <td>
                          {latestBall
                            ? `${latestBall.overDisplay}: ${latestBall.commentary ?? "Generating…"}`
                            : "—"}
                        </td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>

            <div className="sheet-body stack" style={{ borderTop: "1px solid var(--line)", gap: 10 }}>
              {match ? (
                <>
                  <div className="action-row row">
                    <button
                      className="btn btn-primary btn-sm"
                      type="button"
                      disabled={simBusy}
                      onClick={() => void triggerSim("Next ball", {})}
                    >
                      Next ball
                    </button>
                    <button
                      className="btn btn-sm"
                      type="button"
                      disabled={simBusy}
                      onClick={() => void triggerSim("Four", { runsBatter: 4 })}
                    >
                      Four
                    </button>
                    <button
                      className="btn btn-sm"
                      type="button"
                      disabled={simBusy}
                      onClick={() => void triggerSim("Wide", { extrasType: "wide", runsExtras: 1 })}
                    >
                      Wide
                    </button>
                    <button
                      className="btn btn-danger btn-sm"
                      type="button"
                      disabled={simBusy}
                      onClick={() =>
                        void triggerSim("Wicket", { isWicket: true, dismissalType: "caught" })
                      }
                    >
                      Wicket
                    </button>
                    <button
                      className="btn btn-sm"
                      type="button"
                      disabled={simBusy}
                      onClick={() => void triggerSim("Reset cycle", { reset: true })}
                    >
                      Reset
                    </button>
                  </div>
                  {simMessage && (
                    <div
                      className={`notice ${simMessage.kind === "ok" ? "notice-green" : "notice-red"}`}
                      role={simMessage.kind === "ok" ? "status" : "alert"}
                    >
                      {simMessage.text}
                    </div>
                  )}
                </>
              ) : (
                <p className="sheet-meta">
                  No active match to simulate. Wait for a match to start.
                </p>
              )}
            </div>
          </section>
        )}
      </div>

      {matches.length > 1 && (
        <section className="sheet" aria-labelledby="matches-title">
          <div className="sheet-head">
            <h2 className="sheet-title" id="matches-title">
              Matches
            </h2>
            <button className="btn btn-sm" type="button" onClick={() => void refreshAll()}>
              Refresh
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead className="sr-only">
                <tr>
                  <th scope="col">Match</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="num">Score</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {matches.map((item) => (
                  <tr key={item.id} className={match?.id === item.id ? "is-you" : undefined}>
                    <td>{item.title}</td>
                    <td>{item.status}</td>
                    <td className="num">
                      {item.battingTeam.runs}/{item.battingTeam.wickets} ({item.battingTeam.overs})
                    </td>
                    <td className="num">
                      <button
                        className="btn btn-sm"
                        type="button"
                        onClick={() => selectMatch(item.id)}
                        disabled={match?.id === item.id}
                      >
                        {match?.id === item.id ? "Active" : "Open"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <footer className="footnote">
        <span>Krikbuzz · Account &amp; preferences</span>
        <span>Protected session</span>
      </footer>
    </main>
  );
}
