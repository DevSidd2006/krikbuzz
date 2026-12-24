import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiClientError } from "../lib/api";
import { useAuth } from "../state/AuthContext";
import { useMatch } from "../state/MatchContext";

export function AccountPage() {
  const { user, token, login, signup, logout } = useAuth();
  const { match, matches, balls, summaries, selectMatch, refreshAll } = useMatch();
  const latestBall = balls[0] ?? null;

  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [simBusy, setSimBusy] = useState(false);
  const [simMessage, setSimMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const handleAuth = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setAuthError(null);
    try {
      if (mode === "login") {
        await login(email.trim(), password);
      } else {
        await signup(name.trim(), email.trim(), password);
      }
      setPassword("");
    } catch (err) {
      setAuthError(err instanceof ApiClientError ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  };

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
      <div className="split-even">
        <section className="sheet" aria-labelledby="auth-title">
          <div className="sheet-head">
            <h1 className="sheet-title" id="auth-title">
              Account
            </h1>
            <span className="sheet-meta">Save picks and chat</span>
          </div>

          <div className="sheet-body stack">
            {user ? (
              <>
                <table>
                  <tbody>
                    <tr>
                      <td>Name</td>
                      <td className="num">
                        <strong>{user.name}</strong>
                      </td>
                    </tr>
                    <tr>
                      <td>Email</td>
                      <td className="num">{user.email}</td>
                    </tr>
                    <tr>
                      <td>Role</td>
                      <td className="num">
                        <span className={`chip ${user.role === "admin" ? "chip-amber" : "chip-blue"}`}>
                          {user.role}
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
                <div>
                  <button className="btn btn-sm" type="button" onClick={logout}>
                    Log out
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="tab-strip" role="tablist" aria-label="Authentication mode">
                  <button
                    className="tab-btn"
                    type="button"
                    role="tab"
                    aria-selected={mode === "login"}
                    onClick={() => {
                      setMode("login");
                      setAuthError(null);
                    }}
                  >
                    Log in
                  </button>
                  <button
                    className="tab-btn"
                    type="button"
                    role="tab"
                    aria-selected={mode === "signup"}
                    onClick={() => {
                      setMode("signup");
                      setAuthError(null);
                    }}
                  >
                    Sign up
                  </button>
                </div>

                {authError && (
                  <div className="notice notice-red" role="alert">
                    {authError}
                  </div>
                )}

                <form className="stack" onSubmit={(e) => void handleAuth(e)}>
                  {mode === "signup" && (
                    <div className="field">
                      <label htmlFor="fullName">Display name</label>
                      <input
                        className="input"
                        id="fullName"
                        type="text"
                        required
                        maxLength={60}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Shown in chat and leaderboard"
                      />
                    </div>
                  )}

                  <div className="field">
                    <label htmlFor="email">Email</label>
                    <input
                      className="input"
                      id="email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="fan@example.com"
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="password">Password</label>
                    <input
                      className="input"
                      id="password"
                      type="password"
                      required
                      minLength={mode === "signup" ? 8 : 1}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
                    />
                  </div>

                  <button className="btn btn-primary" type="submit" disabled={busy}>
                    {busy ? "Please wait..." : mode === "login" ? "Log in" : "Create account"}
                  </button>
                </form>
              </>
            )}
          </div>
        </section>

        <section className="sheet" aria-labelledby="admin-title">
          <div className="sheet-head">
            <h2 className="sheet-title" id="admin-title">
              Ball simulator
            </h2>
            <span className="chip chip-amber">Admin only</span>
          </div>

          <table>
            <tbody>
              <tr>
                <td>Active match</td>
                <td className="num">{match ? match.id : "None"}</td>
              </tr>
              <tr>
                <td>Status</td>
                <td className="num">{match ? match.status : "—"}</td>
              </tr>
              <tr>
                <td>Deliveries (seq)</td>
                <td className="num">{match ? match.lastSeq : 0}</td>
              </tr>
              {match && (
                <>
                  <tr>
                    <td>Score</td>
                    <td className="num">
                      Inn {match.currentInnings} · {match.score.runs}/{match.score.wickets} ({match.score.overs} ov)
                    </td>
                  </tr>
                  <tr>
                    <td>Innings summaries</td>
                    <td className="num">
                      {summaries.length} saved · <Link to="/">View</Link>
                    </td>
                  </tr>
                  <tr>
                    <td>Latest commentary</td>
                    <td className="num" style={{ maxWidth: 260, whiteSpace: "normal" }}>
                      {latestBall
                        ? `${latestBall.overDisplay}: ${latestBall.commentary ?? "Generating…"}`
                        : "—"}
                    </td>
                  </tr>
                </>
              )}
            </tbody>
          </table>

          <div className="sheet-body stack" style={{ borderTop: "1px solid var(--line)" }}>
            {user?.role === "admin" && match ? (
              <>
                <div className="row">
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
                  <div className={`notice ${simMessage.kind === "ok" ? "notice-green" : "notice-red"}`}>
                    {simMessage.text}
                  </div>
                )}
              </>
            ) : (
              <p className="sheet-meta">
                Sign in with an admin account to inject deliveries or reset the demo match cycle.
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
        <span>Server-verified JWT sessions</span>
        <span className="mono">/api/auth/* · POST /api/matches/:id/simulate</span>
      </footer>
    </main>
  );
}
