import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { MatchListItem } from "../lib/types";

interface QuickJumpModalProps {
  open: boolean;
  onClose: () => void;
  matches: MatchListItem[];
  activeMatchId: string | null;
  onSelectMatch: (id: string) => void;
}

interface JumpOption {
  id: string;
  kind: "match" | "page";
  label: string;
  meta: string;
  badge?: string;
  onSelect: () => void;
}

const PAGES = [
  { id: "page-home", label: "Match centre", meta: "Live scoreboard, commentary, and AI highlights", path: "/" },
  { id: "page-matches", label: "Matches", meta: "All demo fixtures, pinned list, and format filters", path: "/matches" },
  { id: "page-real", label: "Real match", meta: "SportScore international and league fixtures", path: "/real-matches" },
  { id: "page-predictions", label: "Predictions", meta: "Call the next over and check leaderboard", path: "/predictions" },
  { id: "page-chat", label: "Chat & ask", meta: "Live fan room and grounded match Q&A", path: "/chat" },
  { id: "page-account", label: "Account", meta: "Profile, sign in, and match controls", path: "/account" }
] as const;

export function QuickJumpModal({
  open,
  onClose,
  matches,
  activeMatchId,
  onSelectMatch
}: QuickJumpModalProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    setQuery("");
    setActiveIndex(0);
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      } else if (event.key === "Tab") {
        const controls = dialogRef.current?.querySelectorAll<HTMLElement>(
          'input:not([disabled]), button:not([disabled])'
        );
        if (!controls?.length) return;
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown, true);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [open]);

  const options = useMemo<JumpOption[]>(() => {
    const q = query.trim().toLowerCase();
    const matchOptions: JumpOption[] = matches
      .filter((m) => {
        if (!q) return true;
        return (
          m.title.toLowerCase().includes(q) ||
          m.format.toLowerCase().includes(q) ||
          m.battingTeam.name.toLowerCase().includes(q) ||
          m.battingTeam.code.toLowerCase().includes(q) ||
          m.bowlingTeam.name.toLowerCase().includes(q) ||
          m.bowlingTeam.code.toLowerCase().includes(q)
        );
      })
      .map((m) => ({
        id: `match-${m.id}`,
        kind: "match",
        label: `${m.battingTeam.code} vs ${m.bowlingTeam.code} · ${m.title}`,
        meta:
          m.status === "live"
            ? `${m.battingTeam.runs}/${m.battingTeam.wickets} (${m.battingTeam.overs} ov) · ${m.format}`
            : `${m.status === "completed" ? "Final" : "Upcoming"} · ${m.format}`,
        badge: m.id === activeMatchId ? "Active" : m.status === "live" ? "Live" : undefined,
        onSelect: () => {
          onSelectMatch(m.id);
          navigate("/");
          onClose();
        }
      }));

    const pageOptions: JumpOption[] = PAGES.filter((p) => {
      if (!q) return true;
      return p.label.toLowerCase().includes(q) || p.meta.toLowerCase().includes(q);
    }).map((p) => ({
      id: p.id,
      kind: "page",
      label: p.label,
      meta: p.meta,
      onSelect: () => {
        navigate(p.path);
        onClose();
      }
    }));

    return [...matchOptions, ...pageOptions];
  }, [activeMatchId, matches, navigate, onClose, onSelectMatch, query]);

  useEffect(() => {
    if (activeIndex >= options.length) {
      setActiveIndex(0);
    }
  }, [activeIndex, options.length]);

  if (!open) return null;

  return (
    <div
      className="quick-jump-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="quick-jump-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Quick jump to match or page"
      >
        <div className="quick-jump-head">
          <input
            ref={inputRef}
            type="search"
            className="input quick-jump-input"
            placeholder="Jump to match, team, or page..."
            aria-label="Search matches and pages"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIndex((i) => (options.length === 0 ? 0 : (i + 1) % options.length));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIndex((i) =>
                  options.length === 0 ? 0 : (i - 1 + options.length) % options.length
                );
              } else if (e.key === "Enter" && options[activeIndex]) {
                e.preventDefault();
                options[activeIndex].onSelect();
              }
            }}
          />
          <button
            type="button"
            className="btn btn-sm"
            onClick={onClose}
            aria-label="Close quick jump"
          >
            Esc
          </button>
        </div>

        <div className="quick-jump-list" role="listbox" aria-label="Results">
          {options.length === 0 ? (
            <div className="quick-jump-empty">No matches or pages match "{query}".</div>
          ) : (
            options.map((opt, idx) => (
              <button
                key={opt.id}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                className={`quick-jump-item${idx === activeIndex ? " is-active" : ""}`}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={opt.onSelect}
              >
                <span className="quick-jump-item-main">
                  <span className="quick-jump-item-title">{opt.label}</span>
                  <span className="quick-jump-item-meta">{opt.meta}</span>
                </span>
                {opt.badge && (
                  <span className={`chip ${opt.badge === "Live" ? "chip-red" : "chip-blue"}`}>
                    {opt.badge}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
