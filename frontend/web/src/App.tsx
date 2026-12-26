import { Analytics } from "@vercel/analytics/react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { AccountPage } from "./pages/AccountPage";
import { AuthPage } from "./pages/AuthPage";
import { ChatAskPage } from "./pages/ChatAskPage";
import { MatchCentrePage } from "./pages/MatchCentrePage";
import { MatchesPage } from "./pages/MatchesPage";
import { PredictionsPage } from "./pages/PredictionsPage";
import { RealMatchesPage } from "./pages/RealMatchesPage";
import { AuthProvider, useAuth } from "./state/AuthContext";
import { MatchProvider } from "./state/MatchContext";
import { ThemeProvider } from "./state/ThemeContext";

function AppRoutes() {
  const { user, checking } = useAuth();

  if (checking) {
    return (
      <div className="auth-gate" aria-busy="true">
        <main className="auth-gate-main">
          <section className="sheet auth-gate-loading" aria-label="Checking session">
            <span className="sr-only" role="status">
              Checking session…
            </span>
            <div className="sheet-body stack" aria-hidden="true">
              <div className="skel skel-lg" style={{ width: "48%" }} />
              <div className="skel" style={{ width: "78%" }} />
              <div className="skel" style={{ width: "100%", height: 38 }} />
            </div>
          </section>
        </main>
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  return (
    <MatchProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<MatchCentrePage />} />
          <Route path="/matches" element={<MatchesPage />} />
          <Route path="/real-matches" element={<RealMatchesPage />} />
          <Route path="/predictions" element={<PredictionsPage />} />
          <Route path="/chat" element={<ChatAskPage />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/login" element={<Navigate to="/" replace />} />
          <Route path="/signup" element={<Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </MatchProvider>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
          <Analytics />
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
