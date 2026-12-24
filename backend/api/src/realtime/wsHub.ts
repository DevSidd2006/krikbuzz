import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import proxyaddr from "proxy-addr";
import { WebSocket, WebSocketServer } from "ws";
import type { MatchRecord, WsServerMessage } from "../domain/types.js";
import { normalizeClientIp } from "../routes/auth.js";
import type { ApiStore, RealtimeBus } from "../store/types.js";

const MAX_BUFFERED_BYTES = 1_048_576;
const HEARTBEAT_MS = 30_000;
const DEFAULT_MAX_PAYLOAD_BYTES = 4_096;
const DEFAULT_MAX_CONNECTIONS = 1_000;
const DEFAULT_MAX_CONNECTIONS_PER_IP = 100;
const DEFAULT_MAX_MATCH_ID_LENGTH = 64;
const DEFAULT_MAX_CLIENT_MESSAGES = 10;

interface TrackedSocket extends WebSocket {
  isAlive?: boolean;
}

export interface WsHubLimits {
  maxPayloadBytes?: number;
  maxConnections?: number;
  maxConnectionsPerIp?: number;
  maxMatchIdLength?: number;
  maxClientMessages?: number;
}

export interface WsHub {
  getClientCount(): number;
  close(): Promise<void>;
}

type SubscribableBus = RealtimeBus & {
  isSubscribed?: () => boolean;
  waitUntilSubscribed?: (matchId?: string, timeoutMs?: number) => Promise<void>;
};

interface PreUpgradeState {
  preMatch: MatchRecord | null;
  preBuffer: WsServerMessage[];
  preUnsubscribe: () => void;
  setHandler: (handler: (event: WsServerMessage) => void) => void;
  preError: unknown;
  detachPreListeners: () => void;
}

function sendFrame(ws: WebSocket, payload: WsServerMessage): void {
  if (ws.readyState !== WebSocket.OPEN) {
    return;
  }
  if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
    ws.terminate();
    return;
  }
  ws.send(JSON.stringify(payload));
}

function rejectUpgrade(socket: Duplex, statusCode: 429 | 503, message: string): void {
  const statusText = statusCode === 429 ? "Too Many Requests" : "Service Unavailable";
  const code = statusCode === 429 ? "RATE_LIMITED" : "SERVICE_UNAVAILABLE";
  const body = JSON.stringify({ error: { code, message } });
  try {
    if (!socket.destroyed && socket.writable) {
      socket.write(
        `HTTP/1.1 ${statusCode} ${statusText}\r\n` +
          `Connection: close\r\n` +
          `Content-Type: application/json\r\n` +
          `Content-Length: ${Buffer.byteLength(body)}\r\n` +
          `\r\n${body}`
      );
    }
  } finally {
    socket.destroy();
  }
}

export function attachWsHub(params: {
  server: HttpServer;
  store: ApiStore;
  bus: RealtimeBus;
  limits?: WsHubLimits;
  trustedProxyHops?: number;
}): WsHub {
  const { server, store, bus, limits } = params;
  const trustedProxyHops = params.trustedProxyHops ?? 0;
  const maxPayloadBytes = limits?.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
  const maxConnections = limits?.maxConnections ?? DEFAULT_MAX_CONNECTIONS;
  const maxConnectionsPerIp = limits?.maxConnectionsPerIp ?? DEFAULT_MAX_CONNECTIONS_PER_IP;
  const maxMatchIdLength = limits?.maxMatchIdLength ?? DEFAULT_MAX_MATCH_ID_LENGTH;
  const maxClientMessages = limits?.maxClientMessages ?? DEFAULT_MAX_CLIENT_MESSAGES;

  const wss = new WebSocketServer({ noServer: true, maxPayload: maxPayloadBytes });
  const cleanups = new Set<() => void>();
  const preCleanups = new Set<() => void>();
  const ipConnections = new Map<string, number>();
  const slotReleases = new WeakMap<IncomingMessage, () => void>();
  const preUpgrades = new WeakMap<IncomingMessage, PreUpgradeState>();
  const subscribableBus = bus as SubscribableBus;
  let activeConnections = 0;
  let hubClosing = false;

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      const sock = client as TrackedSocket;
      if (sock.isAlive === false) {
        sock.terminate();
        continue;
      }
      sock.isAlive = false;
      sock.ping();
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();

  const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer): void => {
    let url: URL;
    try {
      url = new URL(req.url ?? "/", "http://localhost");
    } catch {
      socket.destroy();
      return;
    }

    if (url.pathname !== "/ws") {
      socket.destroy();
      return;
    }

    if (activeConnections >= maxConnections) {
      rejectUpgrade(socket, 503, "WebSocket server connection limit reached.");
      return;
    }

    const ip = normalizeClientIp(
      trustedProxyHops > 0
        ? proxyaddr(req, (_addr, index) => index < trustedProxyHops)
        : req.socket?.remoteAddress
    );
    const currentIpCount = ipConnections.get(ip) ?? 0;
    if (currentIpCount >= maxConnectionsPerIp) {
      rejectUpgrade(socket, 429, "Too many WebSocket connections from this IP.");
      return;
    }

    activeConnections += 1;
    ipConnections.set(ip, currentIpCount + 1);

    let slotReleased = false;
    const releaseSlot = (): void => {
      if (slotReleased) return;
      slotReleased = true;
      activeConnections = Math.max(0, activeConnections - 1);
      const count = ipConnections.get(ip) ?? 0;
      if (count <= 1) {
        ipConnections.delete(ip);
      } else {
        ipConnections.set(ip, count - 1);
      }
    };

    slotReleases.set(req, releaseSlot);
    socket.once("close", releaseSlot);
    const onPreUpgradeError = (): void => {
      releaseSlot();
      socket.destroy();
    };
    socket.once("error", onPreUpgradeError);

    const matchId = url.searchParams.get("matchId")?.trim() ?? "";
    const sinceParam = url.searchParams.get("since");
    const isLiveOnly =
      matchId.length > 0 &&
      matchId.length <= maxMatchIdLength &&
      (sinceParam === null || sinceParam === "");

    const needsReadinessWait =
      typeof subscribableBus.waitUntilSubscribed === "function" &&
      subscribableBus.isSubscribed?.() !== true;

    const completeUpgrade = (upgradeHead: Buffer = head): void => {
      if (hubClosing || socket.destroyed || !socket.readable || !socket.writable) {
        socket.off("error", onPreUpgradeError);
        releaseSlot();
        if (!socket.destroyed) {
          socket.destroy();
        }
        return;
      }
      wss.handleUpgrade(req, socket, upgradeHead, (ws) => {
        socket.off("error", onPreUpgradeError);
        wss.emit("connection", ws, req);
      });
    };

    const monitorPreUpgradeDisconnect = (onAbort: () => void): (() => Buffer) => {
      const extraChunks: Buffer[] = [];
      let extraBytes = 0;

      const onPreData = (chunk: Buffer): void => {
        extraBytes += chunk.length;
        if (extraBytes > maxPayloadBytes) {
          onAbort();
          if (!socket.destroyed) {
            socket.destroy();
          }
          return;
        }
        extraChunks.push(chunk);
      };

      const onPreEnd = (): void => {
        onAbort();
        if (!socket.destroyed) {
          socket.destroy();
        }
      };

      socket.on("data", onPreData);
      socket.once("end", onPreEnd);
      // Put socket in flowing mode so client FIN/EOF during async pre-upgrade work is observed immediately
      socket.resume();

      return () => {
        socket.off("data", onPreData);
        socket.off("end", onPreEnd);
        return extraChunks.length === 0 ? head : Buffer.concat([head, ...extraChunks]);
      };
    };

    if (!isLiveOnly) {
      if (!needsReadinessWait) {
        completeUpgrade();
        return;
      }

      let aborted = false;
      const onCloseDuringWait = (): void => {
        aborted = true;
      };
      const abortOnHubClose = (): void => {
        aborted = true;
        if (!socket.destroyed) socket.destroy();
      };
      preCleanups.add(abortOnHubClose);
      socket.once("close", onCloseDuringWait);
      const stopMonitoring = monitorPreUpgradeDisconnect(() => {
        aborted = true;
        releaseSlot();
      });

      void subscribableBus
        .waitUntilSubscribed!(matchId)
        .then(() => {
          preCleanups.delete(abortOnHubClose);
          const upgradeHead = stopMonitoring();
          socket.off("close", onCloseDuringWait);
          if (aborted) {
            releaseSlot();
            if (!socket.destroyed) socket.destroy();
            return;
          }
          completeUpgrade(upgradeHead);
        })
        .catch(() => {
          preCleanups.delete(abortOnHubClose);
          stopMonitoring();
          socket.off("close", onCloseDuringWait);
          socket.off("error", onPreUpgradeError);
          releaseSlot();
          rejectUpgrade(socket, 503, "Realtime pub/sub subscription is unavailable.");
        });
      return;
    }

    // For live-only (no ?since) connections, capture subscription + match.lastSeq BEFORE sending 101
    void (async () => {
      let preClosed = false;
      let preUnsubscribe: (() => void) | null = null;

      const abortPendingUpgrade = (): void => {
        cleanupPreSub();
        releaseSlot();
        if (!socket.destroyed) {
          socket.destroy();
        }
      };

      const cleanupPreSub = (): void => {
        if (preClosed) return;
        preClosed = true;
        preUnsubscribe?.();
        preCleanups.delete(abortPendingUpgrade);
      };

      preCleanups.add(abortPendingUpgrade);
      socket.once("close", cleanupPreSub);
      socket.once("error", cleanupPreSub);
      const stopMonitoring = monitorPreUpgradeDisconnect(abortPendingUpgrade);

      const detachPreListeners = (): void => {
        socket.off("close", cleanupPreSub);
        socket.off("error", cleanupPreSub);
        preCleanups.delete(abortPendingUpgrade);
      };

      if (needsReadinessWait) {
        try {
          await subscribableBus.waitUntilSubscribed!(matchId);
        } catch {
          stopMonitoring();
          detachPreListeners();
          cleanupPreSub();
          socket.off("error", onPreUpgradeError);
          releaseSlot();
          rejectUpgrade(socket, 503, "Realtime pub/sub subscription is unavailable.");
          return;
        }
      }

      if (preClosed || hubClosing || socket.destroyed || !socket.readable || !socket.writable) {
        stopMonitoring();
        detachPreListeners();
        cleanupPreSub();
        socket.off("error", onPreUpgradeError);
        releaseSlot();
        if (!socket.destroyed) {
          socket.destroy();
        }
        return;
      }

      const preBuffer: WsServerMessage[] = [];
      let onBusEvent: (event: WsServerMessage) => void = (event) => {
        if (!preClosed) {
          preBuffer.push(event);
        }
      };
      preUnsubscribe = bus.subscribe(matchId, (event) => {
        onBusEvent(event);
      });

      let preMatch: MatchRecord | null = null;
      let preError: unknown = null;
      try {
        preMatch = await store.getMatch(matchId);
      } catch (err) {
        preError = err;
      }

      const upgradeHead = stopMonitoring();
      if (preClosed || hubClosing || socket.destroyed || !socket.readable || !socket.writable) {
        detachPreListeners();
        cleanupPreSub();
        socket.off("error", onPreUpgradeError);
        releaseSlot();
        if (!socket.destroyed) {
          socket.destroy();
        }
        return;
      }

      preUpgrades.set(req, {
        preMatch,
        preBuffer,
        preUnsubscribe,
        setHandler: (handler) => {
          onBusEvent = handler;
        },
        preError,
        detachPreListeners
      });

      completeUpgrade(upgradeHead);
    })();
  };

  server.on("upgrade", onUpgrade);

  wss.on("connection", (rawWs: WebSocket, req: IncomingMessage) => {
    const ws = rawWs as TrackedSocket;
    const releaseSlot = slotReleases.get(req) ?? (() => {});
    slotReleases.delete(req);
    const preUpgrade = preUpgrades.get(req);
    preUpgrades.delete(req);
    preUpgrade?.detachPreListeners();

    const onEarlyError = (): void => {
      preUpgrade?.preUnsubscribe();
      releaseSlot();
    };
    ws.on("error", onEarlyError);

    ws.isAlive = true;
    ws.on("pong", () => {
      ws.isAlive = true;
    });

    let clientMessageCount = 0;
    ws.on("message", () => {
      clientMessageCount += 1;
      if (clientMessageCount > maxClientMessages) {
        sendFrame(ws, {
          type: "error",
          code: "RATE_LIMITED",
          message: "Client WebSocket messages are not accepted on this stream."
        });
        ws.close(1008, "unexpected client messages");
      }
    });

    let url: URL;
    try {
      url = new URL(req.url ?? "/", "http://localhost");
    } catch {
      preUpgrade?.preUnsubscribe();
      ws.close(1008, "invalid url");
      releaseSlot();
      return;
    }

    const matchId = url.searchParams.get("matchId")?.trim() ?? "";
    const sinceParam = url.searchParams.get("since");

    if (!matchId || matchId.length > maxMatchIdLength) {
      preUpgrade?.preUnsubscribe();
      sendFrame(ws, {
        type: "error",
        code: "INVALID_QUERY",
        message: !matchId
          ? "Query parameter matchId is required."
          : `Query parameter matchId must be at most ${maxMatchIdLength} characters.`
      });
      ws.close(1008, !matchId ? "matchId required" : "invalid matchId");
      releaseSlot();
      return;
    }

    let sinceSeq: number | null = null;
    if (sinceParam !== null && sinceParam !== "") {
      const parsedSince = Number(sinceParam);
      if (!Number.isInteger(parsedSince) || parsedSince < 0) {
        preUpgrade?.preUnsubscribe();
        sendFrame(ws, {
          type: "error",
          code: "INVALID_QUERY",
          message: "Query parameter since must be a non-negative integer."
        });
        ws.close(1008, "invalid since");
        releaseSlot();
        return;
      }
      sinceSeq = parsedSince;
    }

    if (preUpgrade) {
      if (preUpgrade.preError) {
        preUpgrade.preUnsubscribe();
        sendFrame(ws, {
          type: "error",
          code: "INTERNAL_ERROR",
          message: "Failed to initialize live match stream."
        });
        ws.close(1011, "replay error");
        releaseSlot();
        return;
      }
      if (!preUpgrade.preMatch) {
        preUpgrade.preUnsubscribe();
        sendFrame(ws, {
          type: "error",
          code: "NOT_FOUND",
          message: "Match not found."
        });
        ws.close(1008, "match not found");
        releaseSlot();
        return;
      }

      let closed = false;
      let maxSentSeq = preUpgrade.preMatch.lastSeq;

      const cleanup = (): void => {
        if (closed) return;
        closed = true;
        preUpgrade.preUnsubscribe();
        cleanups.delete(cleanup);
        releaseSlot();
      };
      cleanups.add(cleanup);

      ws.off("error", onEarlyError);
      ws.on("close", cleanup);
      ws.on("error", cleanup);

      preUpgrade.setHandler((event) => {
        if (closed || ws.readyState !== WebSocket.OPEN) {
          return;
        }
        if (event.type === "ball") {
          if (event.seq <= maxSentSeq) {
            return;
          }
          maxSentSeq = event.seq;
        }
        sendFrame(ws, event);
      });

      for (const event of preUpgrade.preBuffer) {
        if (closed || ws.readyState !== WebSocket.OPEN) {
          return;
        }
        if (event.type === "ball") {
          if (event.seq <= maxSentSeq) {
            continue;
          }
          maxSentSeq = event.seq;
        }
        sendFrame(ws, event);
      }
      preUpgrade.preBuffer.length = 0;
      return;
    }

    let closed = false;
    let replaying = true;
    let maxSentSeq = sinceSeq ?? 0;
    const buffer: WsServerMessage[] = [];

    // Subscribe BEFORE reading PostgreSQL so no committed event slips past the boundary
    const unsubscribe = bus.subscribe(matchId, (event) => {
      if (closed || ws.readyState !== WebSocket.OPEN) {
        return;
      }
      if (replaying) {
        buffer.push(event);
        return;
      }
      if (event.type === "ball") {
        if (event.seq <= maxSentSeq) {
          return;
        }
        maxSentSeq = event.seq;
      }
      sendFrame(ws, event);
    });

    const cleanup = (): void => {
      if (closed) return;
      closed = true;
      unsubscribe();
      cleanups.delete(cleanup);
      releaseSlot();
    };
    cleanups.add(cleanup);

    ws.off("error", onEarlyError);
    ws.on("close", cleanup);
    ws.on("error", cleanup);

    void (async () => {
      try {
        if (
          typeof subscribableBus.waitUntilSubscribed === "function" &&
          subscribableBus.isSubscribed?.() !== true
        ) {
          await subscribableBus.waitUntilSubscribed(matchId);
          if (closed || ws.readyState !== WebSocket.OPEN) {
            cleanup();
            return;
          }
        }

        const match = await store.getMatch(matchId);
        if (!match) {
          if (!closed && ws.readyState === WebSocket.OPEN) {
            sendFrame(ws, {
              type: "error",
              code: "NOT_FOUND",
              message: "Match not found."
            });
            ws.close(1008, "match not found");
          }
          cleanup();
          return;
        }

        if (sinceSeq !== null) {
          let cursor = sinceSeq;
          let replayedCount = 0;
          const batchSize = 500;
          while (!closed && ws.readyState === WebSocket.OPEN) {
            const batch = await store.getBallsSince(matchId, cursor, batchSize);
            if (batch.length === 0) {
              break;
            }
            for (const ball of batch) {
              if (closed || ws.readyState !== WebSocket.OPEN) {
                return;
              }
              sendFrame(ws, { type: "ball", ...ball });
              maxSentSeq = Math.max(maxSentSeq, ball.seq);
              cursor = ball.seq;
              replayedCount += 1;
            }
            if (batch.length < batchSize) {
              break;
            }
          }

          if (!closed && ws.readyState === WebSocket.OPEN) {
            sendFrame(ws, {
              type: "replay_complete",
              matchId,
              replayedCount,
              lastSeq: maxSentSeq
            });
          }
        } else {
          maxSentSeq = match.lastSeq;
        }

        // Flush buffered live events strictly newer than replayed deliveries
        for (const event of buffer) {
          if (closed || ws.readyState !== WebSocket.OPEN) {
            return;
          }
          if (event.type === "ball") {
            if (event.seq <= maxSentSeq) {
              continue;
            }
            maxSentSeq = event.seq;
          }
          sendFrame(ws, event);
        }
        buffer.length = 0;
        replaying = false;
      } catch {
        if (!closed && ws.readyState === WebSocket.OPEN) {
          sendFrame(ws, {
            type: "error",
            code: "INTERNAL_ERROR",
            message: "Failed to initialize live match stream."
          });
          ws.close(1011, "replay error");
        }
        cleanup();
      }
    })();
  });

  return {
    getClientCount(): number {
      return wss.clients.size;
    },
    async close(): Promise<void> {
      hubClosing = true;
      clearInterval(heartbeat);
      server.off("upgrade", onUpgrade);
      for (const cleanupPre of [...preCleanups]) {
        cleanupPre();
      }
      for (const cleanup of [...cleanups]) {
        cleanup();
      }
      for (const client of wss.clients) {
        client.terminate();
      }
      await new Promise<void>((resolve) => {
        wss.close(() => resolve());
      });
    }
  };
}
