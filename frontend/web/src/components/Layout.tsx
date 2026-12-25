import { NavLink, Outlet } from "react-router-dom";
import { useMatch } from "../state/MatchContext";
import { useTheme } from "../state/ThemeContext";
import { KrikbuzzLogo } from "./KrikbuzzLogo";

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

function NavIcon({ name }: { name: "match" | "matches" | "predict" | "chat" | "account" }) {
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
      {name === "match" && <path d="M3 12h4l2.5-7 5 14 2.5-7H21" />}
      {name === "matches" && (
        <>
          <rect x="3" y="5" width="18" height="4" rx="1" />
          <rect x="3" y="12" width="18" height="4" rx="1" />
          <path d="M3 19h12" />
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
  const { connection, replayedBanner, dismissReplayBanner } = useMatch();
  const badge = connectionBadge(connection);
  const nextTheme = theme === "dark" ? "light" : "dark";

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>

      <header className="topbar">
        <div className="topbar-inner">
          <NavLink className="brand" to="/" aria-label="Krikbuzz Live home">
            <KrikbuzzLogo className="brand-logo" />
          </NavLink>

          <nav className="nav-links" aria-label="Main navigation">
            <NavLink to="/" end>
              Match centre
            </NavLink>
            <NavLink to="/matches">Matches</NavLink>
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

      <Outlet />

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
    </>
  );
}
