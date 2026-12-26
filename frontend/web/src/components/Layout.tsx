import { useEffect, useLayoutEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../state/AuthContext";
import { useMatch } from "../state/MatchContext";
import { useTheme } from "../state/ThemeContext";
import { CricketIcon } from "./CricketIcon";
import { KrikbuzzLogo } from "./KrikbuzzLogo";
import { QuickJumpModal } from "./QuickJumpModal";
import { RollingNumber } from "./RollingNumber";

function connectionBadge(state: ReturnType<typeof useMatch>["connection"]) {
  switch (state.kind) {
    case "live":
      return { label: "Live", className: "live-tag" };
    case "syncing":
      return { label: "Syncing", className: "live-tag is-replaying" };
    case "reconnecting":
      return { label: "Reconnecting", className: "live-tag is-replaying" };
    case "connecting":
      return { label: "Connecting", className: "live-tag is-offline" };
    case "offline":
      return { label: "Offline", className: "live-tag is-offline" };
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
}

function NavIcon({ name }: { name: "match" | "matches" | "real" | "predict" | "chat" | "account" }) {
  if (name === "match") {
    return <CricketIcon name="ball" size={20} className="nav-icon" />;
  }
  return (
    <svg
      className="nav-icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {name === "matches" && (
        <>
          <rect x="3" y="5" width="18" height="4" rx="1" />
          <rect x="3" y="12" width="18" height="4" rx="1" />
          <path d="M3 19h12" />
        </>
      )}
      {name === "real" && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18" />
          <path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z" />
        </>
      )}
      {name === "predict" && (
        <>
          <circle cx="12" cy="12" r="9" />
          <circle cx="12" cy="12" r="5" />
          <circle cx="12" cy="12" r="1" fill="currentColor" />
        </>
      )}
      {name === "chat" && <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />}
      {name === "account" && (
        <>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5" />
        </>
      )}
    </svg>
  );
}

function ThemeIcon({ dark }: { dark: boolean }) {
  return (
    <svg
      className="theme-icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {dark ? (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </>
      ) : (
        <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />
      )}
    </svg>
  );
}

export function Layout() {
  const { theme, toggleTheme } = useTheme();
  const { user } = useAuth();
  const { matches, matchId, selectMatch, match, connection, replayedBanner, dismissReplayBanner } =
    useMatch();
  const [jumpOpen, setJumpOpen] = useState(false);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const badge = connectionBadge(connection);
  const nextTheme = theme === "dark" ? "light" : "dark";
  const liveCount = matches.filter((m) => m.status === "live").length;

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setJumpOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>

      <aside className="sidebar" aria-label="Workspace navigation">
        <div className="sidebar-brand">
          <NavLink className="brand" to="/" aria-label="Krikbuzz Live home">
            <KrikbuzzLogo className="brand-logo" />
          </NavLink>
          <span className={badge.className} aria-live="polite">
            {connection.kind === "live" && <span className="live-pulse" aria-hidden="true" />}
            {badge.label}
          </span>
        </div>

        <nav className="sidebar-nav" aria-label="Main navigation">
          <button
            type="button"
            className="sidebar-search-btn"
            onClick={() => setJumpOpen(true)}
            aria-label="Quick jump (Ctrl+K)"
          >
            <span>Quick jump</span>
            <kbd className="kbd-hint">Ctrl+K</kbd>
          </button>
          <NavLink to="/" end className="sidebar-link">
            <NavIcon name="match" />
            <span>Match centre</span>
          </NavLink>
          <NavLink to="/matches" className="sidebar-link">
            <NavIcon name="matches" />
            <span>Matches</span>
            {liveCount > 0 && <span className="sidebar-badge">{liveCount}</span>}
          </NavLink>
          <NavLink to="/predictions" className="sidebar-link">
            <NavIcon name="predict" />
            <span>Predictions</span>
          </NavLink>
          <NavLink to="/chat" className="sidebar-link">
            <NavIcon name="chat" />
            <span>Chat &amp; ask</span>
          </NavLink>
          <NavLink to="/account" className="sidebar-link">
            <NavIcon name="account" />
            <span>Account</span>
          </NavLink>
        </nav>

        {match && (
          <div className="sidebar-match" aria-label="Active match summary">
            <div className="between">
              <span className="sidebar-match-kicker">Active match</span>
              <Link className="sidebar-match-switch" to="/matches">
                Switch
              </Link>
            </div>
            <div className="sidebar-match-title">{match.title}</div>
            <div
              key={`${match.id}-${match.cycle}-${match.currentInnings}`}
              className="sidebar-match-score"
            >
              <strong>
                <RollingNumber value={match.score.runs} />/<RollingNumber value={match.score.wickets} />
              </strong>{" "}
              <span>
                (<RollingNumber value={match.score.overs} /> ov · Inn {match.currentInnings})
              </span>
            </div>
          </div>
        )}

        <div className="sidebar-foot">
          <Link to="/account" className="sidebar-user">
            <span className="sidebar-avatar" aria-hidden="true">
              {user ? user.name.slice(0, 1).toUpperCase() : "G"}
            </span>
            <span className="sidebar-user-meta">
              <span className="sidebar-user-name">{user ? user.name : "Guest fan"}</span>
              <span className="sidebar-user-sub">{user ? "Signed in" : "Sign in to pick"}</span>
            </span>
          </Link>
          <button
            className="theme-btn sidebar-theme-btn"
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${nextTheme} theme`}
            title={`Switch to ${nextTheme} theme`}
          >
            <ThemeIcon dark={theme === "dark"} />
            <span aria-hidden="true">{theme === "dark" ? "Light" : "Dark"}</span>
          </button>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="topbar-inner">
            <NavLink className="brand" to="/" aria-label="Krikbuzz Live home">
              <KrikbuzzLogo className="brand-logo" />
            </NavLink>

            <div className="topbar-actions">
              <button
                className="theme-btn"
                type="button"
                onClick={() => setJumpOpen(true)}
                aria-label="Quick jump (Ctrl+K)"
                title="Quick jump (Ctrl+K)"
              >
                <span>Search</span>
              </button>
              <span className={badge.className} aria-live="polite">
                {connection.kind === "live" && <span className="live-pulse" aria-hidden="true" />}
                {badge.label}
              </span>
              <button
                className="theme-btn"
                type="button"
                onClick={toggleTheme}
                aria-label={`Switch to ${nextTheme} theme`}
                title={`Switch to ${nextTheme} theme`}
              >
                <ThemeIcon dark={theme === "dark"} />
                <span aria-hidden="true">{theme === "dark" ? "Light" : "Dark"}</span>
              </button>
            </div>
          </div>
        </header>

        {connection.kind === "reconnecting" && (
          <div className="page banner-page">
            <div className="notice notice-amber" role="status">
              <strong>Reconnecting (attempt {connection.attempt}).</strong> Catching up from seq{" "}
              {connection.lastSeq} in order before live updates resume.
            </div>
          </div>
        )}

        {replayedBanner !== null && connection.kind === "live" && (
          <div className="page banner-page">
            <div className="notice notice-green between" role="status">
              <span>
                Caught up {replayedBanner} missed deliver{replayedBanner === 1 ? "y" : "ies"} in order.
              </span>
              <button className="btn btn-sm" type="button" onClick={dismissReplayBanner}>
                Dismiss
              </button>
            </div>
          </div>
        )}

        {matches.length > 0 && (
          <nav className="match-ticker" aria-label="Quick switch matches">
            <div className="match-ticker-inner">
              <span className="match-ticker-label">Matches</span>
              <div className="match-ticker-list">
                {matches.map((m) => {
                  const isActive = m.id === matchId;
                  const scoreText =
                    m.status === "upcoming"
                      ? "Upcoming"
                      : `${m.battingTeam.runs}/${m.battingTeam.wickets} (${m.battingTeam.overs})`;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className={`match-ticker-pill${isActive ? " is-active" : ""}`}
                      aria-current={isActive ? "true" : undefined}
                      onClick={() => {
                        selectMatch(m.id);
                        navigate("/");
                      }}
                    >
                      {m.status === "live" && (
                        <span className="live-pulse" aria-hidden="true" />
                      )}
                      <span className="match-ticker-teams">
                        {m.battingTeam.code} v {m.bowlingTeam.code}
                      </span>
                      <span className="match-ticker-score">{scoreText}</span>
                    </button>
                  );
                })}
              </div>
              <Link className="match-ticker-all" to="/matches">
                All
              </Link>
            </div>
          </nav>
        )}

        <Outlet />
      </div>

      <QuickJumpModal
        open={jumpOpen}
        onClose={() => setJumpOpen(false)}
        matches={matches}
        activeMatchId={matchId}
        onSelectMatch={selectMatch}
      />

      <nav className="mobile-nav" aria-label="Primary mobile navigation">
        <NavLink to="/" end aria-label="Match centre">
          <NavIcon name="match" />
          <span>Match</span>
        </NavLink>
        <NavLink to="/matches" aria-label="Matches">
          <NavIcon name="matches" />
          <span>Matches</span>
        </NavLink>
        <NavLink to="/predictions" aria-label="Predictions">
          <NavIcon name="predict" />
          <span>Predict</span>
        </NavLink>
        <NavLink to="/chat" aria-label="Chat and ask">
          <NavIcon name="chat" />
          <span>Chat</span>
        </NavLink>
        <NavLink to="/account" aria-label="Account">
          <NavIcon name="account" />
          <span>Account</span>
        </NavLink>
      </nav>
    </div>
  );
}
