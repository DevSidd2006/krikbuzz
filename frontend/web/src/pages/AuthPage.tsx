import { useLocation } from "react-router-dom";
import { AuthForm, type AuthMode } from "../components/AuthForm";
import { KrikbuzzLogo } from "../components/KrikbuzzLogo";
import { useTheme } from "../state/ThemeContext";

/**
 * Entry authentication gate rendered before entering the main Krikbuzz workspace.
 */
export function AuthPage() {
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const initialMode: AuthMode = location.pathname === "/signup" ? "signup" : "login";
  const nextTheme = theme === "dark" ? "light" : "dark";

  return (
    <div className="auth-gate">
      <a className="skip-link" href="#main">
        Skip to sign in
      </a>

      <header className="auth-gate-topbar">
        <div className="auth-gate-topbar-inner">
          <KrikbuzzLogo className="brand-logo" />
          <button
            className="theme-btn"
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${nextTheme} theme`}
            title={`Switch to ${nextTheme} theme`}
          >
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
              {theme === "dark" ? (
                <>
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                </>
              ) : (
                <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />
              )}
            </svg>
            <span aria-hidden="true">{theme === "dark" ? "Light" : "Dark"}</span>
          </button>
        </div>
      </header>

      <main id="main" className="auth-gate-main">
        <section className="auth-gate-shell" aria-labelledby="auth-gate-title">
          <div className="auth-gate-aside">
            <span className="live-tag">
              <span className="live-pulse" aria-hidden="true" />
              Live matchday
            </span>
            <h1 id="auth-gate-title" className="auth-gate-heading">
              Follow every ball, predict every over.
            </h1>
            <p className="auth-gate-copy">
              Sign in or create a free fan account to enter the Krikbuzz live match centre, lock
              over predictions, and join matchday chat.
            </p>
            <ul className="auth-gate-points">
              <li>
                <strong>Live &amp; real scores</strong>
                <span>Ball-by-ball demo centre plus read-only SportScore fixtures.</span>
              </li>
              <li>
                <strong>Over-by-over picks</strong>
                <span>Lock your run bucket before each over begins and climb the board.</span>
              </li>
              <li>
                <strong>Grounded match Q&amp;A</strong>
                <span>Ask questions backed directly by live match commentary.</span>
              </li>
            </ul>
          </div>

          <div className="sheet auth-gate-card">
            <div className="sheet-head">
              <div>
                <h2 className="sheet-title">Welcome to Krikbuzz</h2>
                <p className="sheet-meta">Sign in or create an account to continue</p>
              </div>
            </div>
            <div className="sheet-body stack">
              <AuthForm key={initialMode} initialMode={initialMode} />
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
