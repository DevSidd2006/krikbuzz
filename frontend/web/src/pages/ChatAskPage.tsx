import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiClientError } from "../lib/api";
import { formatTime } from "../lib/cricket";
import { useAuth } from "../state/AuthContext";
import { useMatch } from "../state/MatchContext";

interface AskExchange {
  id: number;
  question: string;
  answer: string;
  grounded: boolean;
  asOfSeq: number;
}

const SUGGESTIONS = ["Top scorer?", "Last wicket?", "Extras this innings?"];

export function ChatAskPage() {
  const { user, token } = useAuth();
  const { match, chatMessages } = useMatch();
  const [searchParams] = useSearchParams();

  const [chatText, setChatText] = useState("");
  const [chatError, setChatError] = useState<string | null>(null);
  const [sendingChat, setSendingChat] = useState(false);

  const [question, setQuestion] = useState(() => searchParams.get("q") ?? "");
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [exchanges, setExchanges] = useState<AskExchange[]>([]);
  const nextExchangeId = useRef(1);
  const askInputRef = useRef<HTMLInputElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages.length]);

  useEffect(() => {
    const q = searchParams.get("q");
    if (q) {
      setQuestion(q);
      askInputRef.current?.focus();
    }
  }, [searchParams]);

  const handleChatSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!match || !token || !chatText.trim()) return;
    setSendingChat(true);
    setChatError(null);
    try {
      await api.postChat(match.id, chatText.trim(), token);
      setChatText("");
    } catch (err) {
      setChatError(err instanceof ApiClientError ? err.message : "Could not send message.");
    } finally {
      setSendingChat(false);
    }
  };

  const handleAskSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!match || !question.trim()) return;
    const prompt = question.trim();
    setAsking(true);
    setAskError(null);
    try {
      const res = await api.askMatch(match.id, prompt, token);
      setExchanges((prev) => [
        ...prev,
        {
          id: nextExchangeId.current++,
          question: prompt,
          answer: res.answer,
          grounded: res.grounded,
          asOfSeq: res.asOfSeq
        }
      ]);
      setQuestion("");
    } catch (err) {
      setAskError(err instanceof ApiClientError ? err.message : "Could not answer question.");
    } finally {
      setAsking(false);
    }
  };

  return (
    <main id="main" className="page">
      <div className="split-even">
        <section className="sheet" aria-labelledby="chat-title">
          <div className="sheet-head">
            <h1 className="sheet-title" id="chat-title">
              Fan chat
            </h1>
            <span className="sheet-meta">Moderated · 5 msgs / 10s</span>
          </div>

          <div className="chat-feed" aria-live="polite">
            {chatMessages.length === 0 ? (
              <div className="sheet-body">
                <p className="sheet-meta">No messages yet. Say hello to the room.</p>
              </div>
            ) : (
              chatMessages.map((msg) => {
                const isSelf = Boolean(user && msg.userId === user.id);
                return (
                  <div key={msg.id} className={`chat-line${isSelf ? " is-self" : ""}`}>
                    <div className="between">
                      <span className="chat-who">{isSelf ? "You" : msg.userName}</span>
                      <span className="chat-when">
                        {msg.overDisplay ? `${msg.overDisplay} · ` : ""}
                        {formatTime(msg.createdAt)}
                      </span>
                    </div>
                    <p className="chat-text">{msg.text}</p>
                  </div>
                );
              })
            )}
            <div ref={chatEndRef} />
          </div>

          <div className="sheet-body stack" style={{ borderTop: "1px solid var(--line)" }}>
            {chatError && (
              <div className="notice notice-red" role="alert">
                <strong>Message not sent.</strong> {chatError}
              </div>
            )}

            {user ? (
              <form className="row" onSubmit={(e) => void handleChatSubmit(e)}>
                <label className="sr-only" htmlFor="chatInput">
                  Write a message
                </label>
                <input
                  className="input"
                  id="chatInput"
                  type="text"
                  maxLength={500}
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder="Message match room..."
                  style={{ flex: 1, minWidth: 160 }}
                  disabled={sendingChat || !match}
                />
                <button
                  className="btn btn-primary btn-sm"
                  type="submit"
                  disabled={sendingChat || !match || !chatText.trim()}
                >
                  {sendingChat ? "Sending..." : "Send"}
                </button>
              </form>
            ) : (
              <div className="between">
                <span className="sheet-meta">Log in to join the chat.</span>
                <Link className="btn btn-primary btn-sm" to="/account">
                  Log in
                </Link>
              </div>
            )}
          </div>
        </section>

        <section className="sheet" aria-labelledby="ask-title">
          <div className="sheet-head">
            <h2 className="sheet-title" id="ask-title">
              Ask the match
            </h2>
            <span className="sheet-meta">Grounded in match data</span>
          </div>

          <div className="sheet-body stack">
            <div className="row" aria-label="Suggested questions">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  className="btn btn-sm"
                  type="button"
                  onClick={() => {
                    setQuestion(s);
                    askInputRef.current?.focus();
                  }}
                >
                  {s}
                </button>
              ))}
            </div>

            {exchanges.length > 0 && (
              <div className="stack" style={{ gap: 10, paddingTop: 8, borderTop: "1px solid var(--line)" }}>
                {exchanges.map((ex) => (
                  <div key={ex.id} className="stack" style={{ gap: 4 }}>
                    <div>
                      <div style={{ fontSize: 11.5, color: "var(--text-3)" }}>Question</div>
                      <div style={{ fontWeight: 600 }}>{ex.question}</div>
                    </div>
                    <div className={`notice ${ex.grounded ? "notice-green" : "notice-amber"}`}>
                      <div>{ex.answer}</div>
                      <div style={{ fontSize: 11.5, color: "var(--text-3)", marginTop: 4 }}>
                        {ex.grounded ? `As of delivery seq ${ex.asOfSeq}` : "Not available in match data"}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {askError && (
              <div className="notice notice-red" role="alert">
                {askError}
              </div>
            )}

            <form className="row" onSubmit={(e) => void handleAskSubmit(e)}>
              <label className="sr-only" htmlFor="askInput">
                Ask a question
              </label>
              <input
                ref={askInputRef}
                className="input"
                id="askInput"
                type="text"
                maxLength={400}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask about scores, batters, or wickets..."
                style={{ flex: 1, minWidth: 160 }}
                disabled={asking || !match}
              />
              <button
                className="btn btn-primary btn-sm"
                type="submit"
                disabled={asking || !match || !question.trim()}
              >
                {asking ? "Asking..." : "Ask"}
              </button>
            </form>
          </div>
        </section>
      </div>

      <footer className="footnote">
        <span>Moderation enforced on server</span>
        <span className="mono">
          {match ? `POST /api/matches/${match.id}/chat · /ask` : "No active match"}
        </span>
      </footer>
    </main>
  );
}
