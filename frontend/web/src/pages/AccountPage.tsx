import { useState } from "react";
import { Link } from "react-router-dom";
import { AuthForm } from "../components/AuthForm";
import { PageIntro } from "../components/PageIntro";
import { api, ApiClientError } from "../lib/api";
import { useAuth } from "../state/AuthContext";
import { useMatch } from "../state/MatchContext";

export function AccountPage() {
  const { user, token, logout } = useAuth();
  const { match, matches, balls, summaries, selectMatch, refreshAll } = useMatch();
  const latestBall = balls[0] ?? null;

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

  return (
    <main id="main" className="page stack">
      <PageIntro
        eyebrow="Your account"
        title="Account & demo controls"
        lede="Save your picks, join the fan chat, and — for admins — drive the live demo match."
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
            {user?.role === "admin" && match ? (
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
                {user?.role === "admin"
                  ? "No active match to simulate. Wait for a match to start."
                  : "Sign in with an admin account to inject deliveries or reset the demo match cycle."}
              </p>
            )}
          </div>
        </section>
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
