import { WsServerMessageSchema, type WsServerMessage } from "./types";

function resolveWsBase(): string {
  const configured = import.meta.env.VITE_WS_BASE as string | undefined;
  if (configured && configured.trim().length > 0) {
    return configured.replace(/\/+$/, "");
  }
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws`;
}

export function buildMatchStreamUrl(baseUrl: string, matchId: string, sinceSeq: number): string {
  const qs = new URLSearchParams({
    matchId,
    since: String(Math.max(0, sinceSeq))
  });
  return `${baseUrl}?${qs.toString()}`;
}

export interface MatchStreamHandlers {
  onMessage: (message: WsServerMessage, meta: { isReconnect: boolean }) => void;
  onStatus: (
    status: "connecting" | "syncing" | "live" | "reconnecting" | "offline",
    attempt: number
  ) => void;
  getSinceSeq: () => number;
}

export function connectMatchStream(matchId: string, handlers: MatchStreamHandlers): () => void {
  let disposed = false;
  let socket: WebSocket | null = null;
  let reconnectTimer: number | null = null;
  let attempt = 0;
  let hasOpenedOnce = false;

  const scheduleReconnect = () => {
    if (disposed) return;
    attempt += 1;
    const delayMs = Math.min(10_000, 600 * Math.pow(1.6, attempt - 1));
    handlers.onStatus("reconnecting", attempt);
    reconnectTimer = window.setTimeout(open, delayMs);
  };

  const open = () => {
    if (disposed) return;
    const since = handlers.getSinceSeq();
    const isReconnect = hasOpenedOnce;
    const url = buildMatchStreamUrl(resolveWsBase(), matchId, since);

    handlers.onStatus(isReconnect ? "reconnecting" : "connecting", attempt);

    try {
      socket = new WebSocket(url);
    } catch {
      scheduleReconnect();
      return;
    }

    socket.onopen = () => {
      if (disposed) {
        socket?.close();
        return;
      }
      hasOpenedOnce = true;
      attempt = 0;
      handlers.onStatus("syncing", 0);
    };

    socket.onmessage = (event) => {
      if (disposed || typeof event.data !== "string") return;
      let raw: unknown;
      try {
        raw = JSON.parse(event.data);
      } catch {
        return;
      }
      const parsed = WsServerMessageSchema.safeParse(raw);
      if (!parsed.success) return;

      if (parsed.data.type === "replay_complete") {
        handlers.onStatus("live", 0);
      }
      handlers.onMessage(parsed.data, { isReconnect });
    };

    socket.onerror = () => {
      if (disposed) return;
      socket?.close();
    };

    socket.onclose = () => {
      if (disposed) return;
      scheduleReconnect();
    };
  };

  open();

  return () => {
    disposed = true;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
    }
    if (socket) {
      socket.onclose = null;
      socket.onerror = null;
      socket.onmessage = null;
      socket.close();
    }
  };
}
