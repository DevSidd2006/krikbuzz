import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ApiClientError } from "../lib/api";
import { useAuth } from "../state/AuthContext";

export type AuthMode = "login" | "signup";

interface AuthFormProps {
  initialMode?: AuthMode;
  onSuccess?: () => void;
}

/**
 * Accessible two-tab Login / Sign up form shared by the entry auth gate
 * and the account page.
 */
export function AuthForm({ initialMode = "login", onSuccess }: AuthFormProps) {
  const { login, signup } = useAuth();

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
    setAuthError(null);
    if (mode === "signup" && !name.trim()) {
      setAuthError("Enter a display name.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "login") {
        await login(email.trim(), password);
      } else {
        await signup(name.trim(), email.trim(), password);
      }
      setPassword("");
      onSuccess?.();
    } catch (err) {
      setAuthError(err instanceof ApiClientError ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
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
            <div className="input-wrap">
              <input
                className="input input-has-toggle"
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                required
                minLength={mode === "signup" ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
              />
              <button
                type="button"
                className="input-toggle"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
            {mode === "signup" && <p className="field-hint">Use at least 8 characters.</p>}
          </div>

          <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
            {busy ? "Please wait..." : mode === "login" ? "Log in to Krikbuzz" : "Create account"}
          </button>
        </form>
      </div>
    </>
  );
}
