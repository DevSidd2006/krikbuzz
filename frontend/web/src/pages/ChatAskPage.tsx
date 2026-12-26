import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { PageIntro } from "../components/PageIntro";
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
const VOICE_INPUT_ENABLED = false;

interface VoiceResultEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface VoiceErrorEvent {
  error: string;
}

interface VoiceRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: VoiceResultEvent) => void) | null;
  onerror: ((event: VoiceErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => VoiceRecognition;
    webkitSpeechRecognition?: new () => VoiceRecognition;
  }
}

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
  const [listening, setListening] = useState(false);
  const [voiceAvailable] = useState(() =>
    VOICE_INPUT_ENABLED &&
    typeof window !== "undefined" &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition)
  );
  const [exchanges, setExchanges] = useState<AskExchange[]>([]);
  const recognitionRef = useRef<VoiceRecognition | null>(null);
  const nextExchangeId = useRef(1);
  const autoAsked = useRef(false);
  const askInputRef = useRef<HTMLInputElement | null>(null);
  const chatFeedRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => () => {
    if (recognitionRef.current) {
      recognitionRef.current.onend = null;
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
  }, []);

  const toggleVoice = () => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      return;
    }
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) return;
    const recognition = new Recognition();
    recognition.lang = navigator.language || "en-US";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript.trim();
      if (transcript) {
        setQuestion(transcript.slice(0, 400));
        askInputRef.current?.focus();
      }
    };
    recognition.onerror = (event) => {
      setAskError(event.error === "not-allowed"
        ? "Microphone access was denied. You can type your question instead."
        : "Voice input could not capture your question. Please try again or type it.");
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      setListening(false);
    };
    recognitionRef.current = recognition;
    setAskError(null);
    try {
      recognition.start();
      setListening(true);
    } catch {
      recognitionRef.current = null;
      setAskError("Voice input could not start. Please type your question.");
    }
  };

  useEffect(() => {
    const feed = chatFeedRef.current;
    if (!feed) return;
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    feed.scrollTo({ top: feed.scrollHeight, behavior: reduceMotion ? "auto" : "smooth" });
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

  const askQuestion = async (prompt: string) => {
    if (!match || !prompt.trim()) return;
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

  useEffect(() => {
    const prompt = searchParams.get("q");
    if (!match || !prompt || searchParams.get("auto") !== "1" || autoAsked.current) return;
    autoAsked.current = true;
    const url = new URL(window.location.href);
    url.searchParams.delete("auto");
    window.history.replaceState(window.history.state, "", url);
    void askQuestion(prompt);
  }, [match, searchParams]);

  const handleAskSubmit = (e: FormEvent) => {
    e.preventDefault();
    void askQuestion(question.trim());
  };

  return (
    <main id="main" className="page">
      <PageIntro
        eyebrow="Chat &amp; ask"
        title="Talk cricket with the room"
        lede="A moderated fan room with live ball updates, plus quick Q&A answered only from this match's recorded deliveries."
      >
        <div className="context-card">
          <span className="context-label">{match ? "In the room" : "No live match"}</span>
          {match ? (
            <>
              <span className="context-value">
                {match.score.runs}/{match.score.wickets}
                <span className="context-sub"> · {match.score.overs} ov</span>
              </span>
              <span className="context-sub">{match.title}</span>
            </>
          ) : (
            <span className="context-sub">Chat and Ask open once a match is live.</span>
          )}
        </div>
      </PageIntro>

      <div className="split-even">
        <section className="sheet" aria-labelledby="chat-title">
          <div className="sheet-head">
            <h2 className="sheet-title" id="chat-title">
              Fan chat
            </h2>
            <span className="sheet-meta">Moderated · 5 msgs / 10s</span>
          </div>

          <div className="chat-feed" ref={chatFeedRef} aria-live="polite" aria-label="Fan chat messages">
            {chatMessages.length === 0 ? (
              <div className="sheet-body">
                <div className="empty-state compact">
                  <p className="empty-title">No messages yet</p>
                  <p className="sheet-meta">Say hello to the room and talk through the match.</p>
                </div>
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
          </div>

          <div className="sheet-body composer-panel">
            {chatError && (
              <div className="notice notice-red" role="alert">
                <strong>Message not sent.</strong> {chatError}
              </div>
            )}

            {user ? (
              <form className="composer" onSubmit={(e) => void handleChatSubmit(e)}>
                <label className="sr-only" htmlFor="chatInput">
                  Write a message
                </label>
                <input
                  className="input composer-input"
                  id="chatInput"
                  type="text"
                  maxLength={500}
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder="Message match room..."
                  autoComplete="off"
                  enterKeyHint="send"
                  aria-describedby="chatHint"
                  disabled={sendingChat || !match}
                />
                <button
                  className="btn btn-primary"
                  type="submit"
                  disabled={sendingChat || !match || !chatText.trim()}
                >
                  {sendingChat ? "Sending..." : "Send"}
                </button>
                <p className="field-hint composer-hint" id="chatHint">
                  {match
                    ? `${chatText.length}/500 characters · Rate limited to 5 messages every 10 seconds`
                    : "No live match — chat opens when a match starts."}
                </p>
              </form>
            ) : (
              <div className="between signin-prompt">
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
            <div className="row" role="group" aria-label="Suggested questions">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  className="btn btn-sm suggestion-btn"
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

            {exchanges.length > 0 ? (
              <div className="qa-list" aria-live="polite">
                {exchanges.map((ex) => (
                  <div key={ex.id} className="qa-item">
                    <div className="qa-question">
                      <span className="qa-label">You asked</span>
                      <span className="qa-ask">{ex.question}</span>
                    </div>
                    <div className={`notice ${ex.grounded ? "notice-green" : "notice-amber"}`}>
                      <div>{ex.answer}</div>
                      <div className="qa-meta">
                        {ex.grounded ? "Grounded in match data" : "Not available in match data"}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-state compact">
                <p className="empty-title">No questions yet</p>
                <p className="sheet-meta">
                  Try a suggestion or ask about scores, batters, or wickets. Answers use only recorded match data.
                </p>
              </div>
            )}

            {asking && (
              <div className="notice notice-blue" role="status">
                Checking match data...
              </div>
            )}

            {askError && (
              <div className="notice notice-red" role="alert">
                <strong>Question not answered.</strong> {askError}
              </div>
            )}

            <form className="composer" onSubmit={(e) => void handleAskSubmit(e)}>
              <label className="sr-only" htmlFor="askInput">
                Ask a question
              </label>
              <input
                ref={askInputRef}
                className="input composer-input"
                id="askInput"
                type="text"
                maxLength={400}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask about scores, batters, or wickets..."
                autoComplete="off"
                enterKeyHint="send"
                aria-describedby="askHint"
                disabled={asking || !match}
              />
              {VOICE_INPUT_ENABLED && voiceAvailable && (
                <button
                  className="btn btn-secondary"
                  type="button"
                  onClick={toggleVoice}
                  disabled={asking || !match}
                  aria-label={listening ? "Stop listening" : "Ask with your voice"}
                  aria-pressed={listening}
                >
                  {listening ? "Stop listening" : "🎙 Voice"}
                </button>
              )}
              <button
                className="btn btn-primary"
                type="submit"
                disabled={asking || !match || !question.trim()}
              >
                {asking ? "Asking..." : "Ask"}
              </button>
              <p className="field-hint composer-hint" id="askHint">
                {match
                  ? "Answers come from recorded deliveries only, never outside predictions."
                  : "No live match — Ask opens when a match starts."}
              </p>
            </form>
          </div>
        </section>
      </div>

      <footer className="footnote">
        <span>Community guidelines enforced</span>
        <span>{match ? match.title : "No active match"}</span>
      </footer>
    </main>
  );
}
