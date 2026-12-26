import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode
} from "react";
import { api, ApiClientError } from "../lib/api";
import {
  applyBallToMatchDetail,
  buildLeaderboardParams,
  scopePredictionsToMatch,
  scopeSummariesToMatch,
  syncMatchListItemFromDetail
} from "../lib/liveScore";
import type {
  BallEvent,
  ChatMessage,
  ConnectionState,
  InningsSummary,
  LeaderboardResponse,
  LeaderboardScope,
  MatchDetail,
  MatchListItem,
  PredictionsResponse
} from "../lib/types";
import { connectMatchStream } from "../lib/ws";
import { useAuth } from "./AuthContext";

interface MatchContextValue {
  matches: MatchListItem[];
  matchId: string | null;
  selectMatch: (id: string) => void;
  match: MatchDetail | null;
  balls: BallEvent[];
  chatMessages: ChatMessage[];
  predictions: PredictionsResponse | null;
  leaderboard: LeaderboardResponse | null;
  leaderboardScope: LeaderboardScope;
  setLeaderboardScope: (scope: LeaderboardScope) => void;
  leaderboardInnings: 1 | 2;
  setLeaderboardInnings: (innings: 1 | 2) => void;
  summaries: InningsSummary[];
  connection: ConnectionState;
  loading: boolean;
  error: string | null;
  replayedBanner: number | null;
  dismissReplayBanner: () => void;
  refreshAll: () => Promise<void>;
  refreshMatch: () => Promise<void>;
  refreshMatches: () => Promise<void>;
  refreshPredictions: () => Promise<void>;
  refreshLeaderboard: () => Promise<void>;
}

const MatchContext = createContext<MatchContextValue | null>(null);

export function MatchProvider({ children }: { children: ReactNode }) {
  const { token } = useAuth();
  const [matches, setMatches] = useState<MatchListItem[]>([]);
  const [matchId, setMatchId] = useState<string | null>(null);
  const [readyMatchId, setReadyMatchId] = useState<string | null>(null);
  const [match, setMatch] = useState<MatchDetail | null>(null);
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [predictions, setPredictions] = useState<PredictionsResponse | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardResponse | null>(null);
  const [leaderboardScope, setLeaderboardScope] = useState<LeaderboardScope>("match");
  const [leaderboardInnings, setLeaderboardInnings] = useState<1 | 2>(1);
  const [summaries, setSummaries] = useState<InningsSummary[]>([]);
  const [connection, setConnection] = useState<ConnectionState>({ kind: "connecting" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [replayedBanner, setReplayedBanner] = useState<number | null>(null);

  const lastSeqRef = useRef(0);
  const activeCycleRef = useRef<number | null>(null);
  const summariesMatchIdRef = useRef<string | null>(null);
  const refreshInFlightRef = useRef(false);
  const bannerTimerRef = useRef<number | null>(null);

  const tokenRef = useRef(token);
  const scopeRef = useRef(leaderboardScope);
  const inningsRef = useRef<1 | 2>(leaderboardInnings);
  const matchRef = useRef<MatchDetail | null>(null);
  tokenRef.current = token;
  scopeRef.current = leaderboardScope;
  inningsRef.current = leaderboardInnings;
  matchRef.current = match;

  const scheduleReplayBanner = useCallback((count: number) => {
    if (bannerTimerRef.current !== null) {
      window.clearTimeout(bannerTimerRef.current);
    }
    setReplayedBanner(count);
    bannerTimerRef.current = window.setTimeout(() => {
      setReplayedBanner(null);
      bannerTimerRef.current = null;
    }, 6000);
  }, []);

  const refreshMatchDetail = useCallback(async (targetId: string) => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    try {
      const res = await api.getMatch(targetId);
      const prevCycle = activeCycleRef.current;
      const cycleChanged = prevCycle !== null && res.match.cycle !== prevCycle;
      activeCycleRef.current = res.match.cycle;
      lastSeqRef.current = Math.max(lastSeqRef.current, res.match.lastSeq);
      if (cycleChanged) {
        setSummaries([]);
        setPredictions(null);
        setMatch(res.match);
        setMatches((prev) =>
          prev.map((item) => (item.id === res.match.id ? syncMatchListItemFromDetail(item, res.match) : item))
        );
        void loadSnapshotRef.current(targetId, scopeRef.current, res.match.currentInnings);
        return;
      }
      const inningsChanged =
        matchRef.current !== null && matchRef.current.currentInnings !== res.match.currentInnings;
      setMatch(res.match);
      setMatches((prev) =>
        prev.map((item) => (item.id === res.match.id ? syncMatchListItemFromDetail(item, res.match) : item))
      );
      setPredictions((prev) => scopePredictionsToMatch(prev, res.match));
      setSummaries((prev) => scopeSummariesToMatch(prev, res.match));
      if (inningsChanged) {
        setLeaderboardInnings(res.match.currentInnings);
        inningsRef.current = res.match.currentInnings;
        void refreshPredictionsRef.current();
      }
    } catch {
      // Keep last authoritative live state on transient refresh error
    } finally {
      refreshInFlightRef.current = false;
    }
  }, []);

  const loadSnapshot = useCallback(
    async (targetId: string, scope: LeaderboardScope, innings: 1 | 2) => {
      try {
        const [detailRes, chatRes, predRes, lbRes, sumRes] = await Promise.all([
          api.getMatch(targetId),
          api.listChat(targetId, 50),
          api.getPredictions(targetId, tokenRef.current),
          api.getLeaderboard(targetId, buildLeaderboardParams(scope, innings), tokenRef.current),
          api.getSummaries(targetId)
        ]);
        const activeInnings = detailRes.match.currentInnings;

        summariesMatchIdRef.current = targetId;
        setSummaries(scopeSummariesToMatch(sumRes.summaries, detailRes.match, sumRes));

        setMatch(detailRes.match);
        setMatches((prev) =>
          prev.map((item) =>
            item.id === detailRes.match.id ? syncMatchListItemFromDetail(item, detailRes.match) : item
          )
        );
        setBalls(detailRes.match.recentBalls);
        activeCycleRef.current = detailRes.match.cycle;
        lastSeqRef.current = detailRes.match.lastSeq;
        setLeaderboardInnings(activeInnings);
        inningsRef.current = activeInnings;
        setChatMessages(chatRes.messages);
        setPredictions(scopePredictionsToMatch(predRes, detailRes.match));
        setLeaderboard(lbRes);
        setError(null);
        // Gate WebSocket connect until initial lastSeq is loaded (prevents since=0 replay storm)
        setReadyMatchId(targetId);
      } catch (err) {
        if (err instanceof ApiClientError) {
          setError(err.message);
        } else {
          setError("Could not load match data.");
        }
      }
    },
    []
  );

  const refreshMatches = useCallback(async () => {
    try {
      const listRes = await api.listMatches();
      setMatches(listRes.matches);
    } catch {
      // Keep last known matches list on transient refresh error
    }
  }, []);

  const refreshMatch = useCallback(async () => {
    if (!matchId) return;
    await refreshMatchDetail(matchId);
  }, [matchId, refreshMatchDetail]);

  const refreshPredictions = useCallback(async () => {
    if (!matchId) return;
    try {
      const res = await api.getPredictions(matchId, tokenRef.current);
      setPredictions((prev) =>
        matchRef.current && res.matchId !== matchRef.current.id ? prev : res
      );
    } catch {
      // Keep last known prediction state on transient refresh error
    }
  }, [matchId]);

  const refreshLeaderboard = useCallback(async () => {
    if (!matchId) return;
    try {
      const res = await api.getLeaderboard(
        matchId,
        buildLeaderboardParams(scopeRef.current, inningsRef.current),
        tokenRef.current
      );
      setLeaderboard(res);
    } catch {
      // Keep last known leaderboard state
    }
  }, [matchId]);

  const loadSnapshotRef = useRef(loadSnapshot);
  const refreshMatchDetailRef = useRef(refreshMatchDetail);
  const refreshPredictionsRef = useRef(refreshPredictions);
  const refreshLeaderboardRef = useRef(refreshLeaderboard);
  loadSnapshotRef.current = loadSnapshot;
  refreshMatchDetailRef.current = refreshMatchDetail;
  refreshPredictionsRef.current = refreshPredictions;
  refreshLeaderboardRef.current = refreshLeaderboard;

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const listRes = await api.listMatches();
      setMatches(listRes.matches);
      const nextId =
        matchId && listRes.matches.some((m) => m.id === matchId)
          ? matchId
          : listRes.matches[0]?.id ?? null;
      if (nextId !== matchId) {
        setMatchId(nextId);
        setReadyMatchId(null);
      }
      if (nextId) {
        await loadSnapshotRef.current(nextId, scopeRef.current, inningsRef.current);
      } else {
        setMatch(null);
        setBalls([]);
        setReadyMatchId(null);
        setError(null);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Cannot reach the match server.");
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  // Initial load of matches
  useEffect(() => {
    void refreshAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reload predictions & leaderboard when auth, scope, or innings filter changes (without reopening WS)
  useEffect(() => {
    if (!readyMatchId) return;
    void refreshPredictionsRef.current();
    void refreshLeaderboardRef.current();
  }, [readyMatchId, token, leaderboardScope, leaderboardInnings]);

  // Clean up replay banner timer on unmount
  useEffect(() => {
    return () => {
      if (bannerTimerRef.current !== null) {
        window.clearTimeout(bannerTimerRef.current);
      }
    };
  }, []);

  // Open WebSocket ONLY after initial snapshot populated lastSeqRef.current
  useEffect(() => {
    if (!readyMatchId) return;
    const activeMatchId = readyMatchId;

    const disconnect = connectMatchStream(activeMatchId, {
      getSinceSeq: () => lastSeqRef.current,
      onStatus: (status, attempt) => {
        if (status === "connecting") {
          setConnection({ kind: "connecting" });
        } else if (status === "syncing") {
          setConnection({ kind: "syncing", lastSeq: lastSeqRef.current });
        } else if (status === "live") {
          setConnection({ kind: "live", lastSeq: lastSeqRef.current });
        } else if (status === "reconnecting") {
          setConnection({ kind: "reconnecting", attempt, lastSeq: lastSeqRef.current });
        } else {
          setConnection({ kind: "offline", reason: "Disconnected" });
        }
      },
      onMessage: (msg, { isReconnect }) => {
        switch (msg.type) {
          case "ball": {
            const { type: _t, ...ball } = msg;
            if (ball.seq > lastSeqRef.current) {
              lastSeqRef.current = ball.seq;
            }
            if (activeCycleRef.current !== null && ball.cycle !== activeCycleRef.current) {
              activeCycleRef.current = ball.cycle;
              setSummaries([]);
              setPredictions(null);
              setBalls([]);
              void loadSnapshotRef.current(activeMatchId, scopeRef.current, 1);
              return;
            }
            setPredictions((prev) =>
              prev?.openOver &&
              (prev.openOver.innings !== ball.innings || ball.over >= prev.openOver.over)
                ? { ...prev, openOver: null }
                : prev
            );
            if (ball.deliveryIndex === 1 ||
                (matchRef.current !== null && ball.innings !== matchRef.current.currentInnings)) {
              void refreshPredictionsRef.current();
            }
            setBalls((prev) => {
              if (prev.some((b) => b.seq === ball.seq)) return prev;
              return [ball, ...prev].sort((a, b) => b.seq - a.seq).slice(0, 60);
            });
            setMatch((prev) => {
              if (!prev) return prev;
              const applied = applyBallToMatchDetail(prev, ball);
              if (applied.needsFullRefresh) {
                void refreshMatchDetailRef.current(activeMatchId);
              }
              setMatches((list) =>
                list.map((item) =>
                  item.id === applied.next.id ? syncMatchListItemFromDetail(item, applied.next) : item
                )
              );
              return applied.next;
            });
            setConnection({ kind: "live", lastSeq: lastSeqRef.current });
            break;
          }
          case "replay_complete": {
            lastSeqRef.current = Math.max(lastSeqRef.current, msg.lastSeq);
            if (isReconnect && msg.replayedCount > 0) {
              scheduleReplayBanner(msg.replayedCount);
              void refreshMatchDetailRef.current(activeMatchId);
            }
            setConnection({ kind: "live", lastSeq: lastSeqRef.current });
            break;
          }
          case "commentary": {
            setBalls((prev) =>
              prev.map((b) => (b.seq === msg.seq ? { ...b, commentary: msg.commentary } : b))
            );
            break;
          }
          case "chat": {
            setChatMessages((prev) => {
              if (prev.some((m) => m.id === msg.message.id)) return prev;
              return [...prev, msg.message].slice(-100);
            });
            break;
          }
          case "prediction_update": {
            void refreshPredictionsRef.current();
            void refreshLeaderboardRef.current();
            break;
          }
          case "innings_summary": {
            const eventCycle = msg.cycle ?? activeCycleRef.current ?? matchRef.current?.cycle;
            if (
              msg.cycle !== undefined &&
              activeCycleRef.current !== null &&
              msg.cycle !== activeCycleRef.current
            ) {
              break;
            }
            setSummaries((prev) => {
              const filtered = prev.filter((s) => s.innings !== msg.innings);
              return [
                ...filtered,
                {
                  ...(eventCycle !== undefined ? { cycle: eventCycle } : {}),
                  innings: msg.innings,
                  highlights: msg.highlights,
                  asOfSeq: msg.asOfSeq,
                  generatedAt: new Date().toISOString(),
                  source: msg.source
                }
              ].sort((a, b) => a.innings - b.innings);
            });
            break;
          }
          case "error": {
            setError(msg.message);
            break;
          }
          default: {
            const _exhaustive: never = msg;
            return _exhaustive;
          }
        }
      }
    });

    return disconnect;
  }, [readyMatchId, scheduleReplayBanner]);

  const selectMatch = useCallback(
    (id: string) => {
      if (id === matchId) return;
      lastSeqRef.current = 0;
      activeCycleRef.current = null;
      setReadyMatchId(null);
      setReplayedBanner(null);
      setMatchId(id);
      setLoading(true);
      void loadSnapshotRef
        .current(id, scopeRef.current, inningsRef.current)
        .finally(() => setLoading(false));
    },
    [matchId]
  );

  return (
    <MatchContext.Provider
      value={{
        matches,
        matchId,
        selectMatch,
        match,
        balls,
        chatMessages,
        predictions: scopePredictionsToMatch(predictions, match),
        leaderboard,
        leaderboardScope,
        setLeaderboardScope,
        leaderboardInnings,
        setLeaderboardInnings,
        summaries: scopeSummariesToMatch(summaries, match),
        connection,
        loading,
        error,
        replayedBanner,
        dismissReplayBanner: () => setReplayedBanner(null),
        refreshAll,
        refreshMatch,
        refreshMatches,
        refreshPredictions,
        refreshLeaderboard
      }}
    >
      {children}
    </MatchContext.Provider>
  );
}

export function useMatch(): MatchContextValue {
  const ctx = useContext(MatchContext);
  if (!ctx) throw new Error("useMatch must be used inside MatchProvider");
  return ctx;
}
