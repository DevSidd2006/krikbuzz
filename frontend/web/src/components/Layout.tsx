import { NavLink, Outlet } from "react-router-dom";
import { useMatch } from "../state/MatchContext";
import { useTheme } from "../state/ThemeContext";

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

export function Layout() {
  const { theme, toggleTheme } = useTheme();
  const { connection, replayedBanner, dismissReplayBanner } = useMatch();
  const badge = connectionBadge(connection);

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>

      <header className="topbar">
        <div className="topbar-inner">
          <NavLink className="brand" to="/">
            Krikbuzz Live
          </NavLink>

          <nav className="nav-links" aria-label="Main navigation">
            <NavLink to="/" end>
              Match centre
            </NavLink>
            <NavLink to="/predictions">Predictions</NavLink>
            <NavLink to="/chat">Chat &amp; ask</NavLink>
            <NavLink to="/account">Account</NavLink>
          </nav>

          <div className="topbar-actions">
            <span className={badge.className} aria-live="polite">
              {badge.label}
            </span>
            <button
              className="theme-btn"
              type="button"
              onClick={toggleTheme}
              aria-pressed={theme === "dark"}
            >
              {theme === "dark" ? "Light" : "Dark"}
            </button>
          </div>
        </div>
      </header>

      {connection.kind === "reconnecting" && (
        <div className="page" style={{ paddingBottom: 0 }}>
          <div className="notice notice-amber" role="status">
            <strong>Reconnecting (attempt {connection.attempt}).</strong> Catching up from seq{" "}
            {connection.lastSeq} in order before live updates resume.
          </div>
        </div>
      )}

      {replayedBanner !== null && connection.kind === "live" && (
        <div className="page" style={{ paddingBottom: 0 }}>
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

      <Outlet />

      <nav className="mobile-nav" aria-label="Primary mobile navigation">
        <NavLink to="/" end>
          Match
        </NavLink>
        <NavLink to="/predictions">Predict</NavLink>
        <NavLink to="/chat">Chat</NavLink>
        <NavLink to="/account">Account</NavLink>
      </nav>
    </>
  );
}
