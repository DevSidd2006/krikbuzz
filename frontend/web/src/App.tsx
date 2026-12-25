import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { AccountPage } from "./pages/AccountPage";
import { ChatAskPage } from "./pages/ChatAskPage";
import { MatchCentrePage } from "./pages/MatchCentrePage";
import { MatchesPage } from "./pages/MatchesPage";
import { PredictionsPage } from "./pages/PredictionsPage";
import { AuthProvider } from "./state/AuthContext";
import { MatchProvider } from "./state/MatchContext";
import { ThemeProvider } from "./state/ThemeContext";

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <MatchProvider>
          <BrowserRouter>
            <Routes>
              <Route element={<Layout />}>
                <Route path="/" element={<MatchCentrePage />} />
                <Route path="/matches" element={<MatchesPage />} />
                <Route path="/predictions" element={<PredictionsPage />} />
                <Route path="/chat" element={<ChatAskPage />} />
                <Route path="/account" element={<AccountPage />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </MatchProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
