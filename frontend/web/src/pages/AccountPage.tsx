import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { PageIntro } from "../components/PageIntro";
import { api, ApiClientError } from "../lib/api";
import { useAuth } from "../state/AuthContext";
import { useMatch } from "../state/MatchContext";

type AuthMode = "login" | "signup";

export function AccountPage() {
  const { user, token, login, signup, logout } = useAuth();
  const { match, matches, balls, summaries, selectMatch, refreshAll } = useMatch();
  const latestBall = balls[0] ?? null;

  const [mode, setMode] = useState<AuthMode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [simBusy, setSimBusy] = useState(false);
  const [simMessage, setSimMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const loginTabRef = useRef<HTMLButtonElement | null>(null);
  const signupTabRef = useRef<HTMLButtonElement | null>(null);

  const selectMode = (next: AuthMode, focus = false) => {
    setMode(next);
    setAuthError(null);
    if (focus) {
      (next === "login" ? loginTabRef : signupTabRef).current?.focus();
    }
  };

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      selectMode(mode === "login" ? "signup" : "login", true);
    } else if (e.key === "Home") {
      e.preventDefault();
      selectMode("login", true);
    } else if (e.key === "End") {
      e.preventDefault();
      selectMode("signup", true);
    }
  };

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
              <>
                <div className="tab-strip" role="tablist" aria-label="Authentication mode">
                  <button
                    ref={loginTabRef}
                    className="tab-btn"
                    id="auth-tab-login"
                    type="button"
                    role="tab"
                    aria-selected={mode === "login"}
                    aria-controls="auth-panel"
                    tabIndex={mode === "login" ? 0 : -1}
                    onClick={() => selectMode("login")}
                    onKeyDown={handleTabKeyDown}
                  >
                    Log in
                  </button>
                  <button
                    ref={signupTabRef}
                    className="tab-btn"
                    id="auth-tab-signup"
                    type="button"
                    role="tab"
                    aria-selected={mode === "signup"}
                    aria-controls="auth-panel"
                    tabIndex={mode === "signup" ? 0 : -1}
                    onClick={() => selectMode("signup")}
                    onKeyDown={handleTabKeyDown}
                  >
                    Sign up
                  </button>
                </div>

                <div
                  className="auth-panel stack"
                  id="auth-panel"
                  role="tabpanel"
                  aria-labelledby={mode === "login" ? "auth-tab-login" : "auth-tab-signup"}
                >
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
                          name="name"
                          type="text"
                          autoComplete="nickname"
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
                        name="email"
                        type="email"
                        autoComplete="email"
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
                        name="password"
                        type="password"
                        autoComplete={mode === "login" ? "current-password" : "new-password"}
                        required
                        minLength={mode === "signup" ? 8 : 1}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
                      />
                      {mode === "signup" && (
                        <p className="field-hint">Use at least 8 characters.</p>
                      )}
                    </div>

                    <button className="btn btn-primary" type="submit" disabled={busy}>
                      {busy ? "Please wait..." : mode === "login" ? "Log in" : "Create account"}
                    </button>
                  </form>
                </div>
              </>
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
        <span>Server-verified JWT sessions</span>
        <span className="mono">/api/auth/* · POST /api/matches/:id/simulate</span>
      </footer>
    </main>
  );
}
