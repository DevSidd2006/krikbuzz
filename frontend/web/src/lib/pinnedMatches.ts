import type { MatchListItem } from "./types";

const STORAGE_KEY = "krikbuzz:pinned-matches";

export function loadPinnedMatchIds(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === "string");
  } catch {
    return [];
  }
}

export function savePinnedMatchIds(ids: string[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function togglePinnedMatchId(current: string[], id: string): string[] {
  return current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
}

export interface MatchGroup {
  id: string;
  label: string;
  items: MatchListItem[];
}

export function groupMatchesByFormat(
  matches: MatchListItem[],
  pinnedIds: ReadonlySet<string>
): MatchGroup[] {
  const groups: MatchGroup[] = [];
  const pinned = matches.filter((m) => pinnedIds.has(m.id));
  if (pinned.length > 0) {
    groups.push({ id: "pinned", label: "Pinned", items: pinned });
  }

  const byFormat = new Map<string, MatchListItem[]>();
  for (const m of matches) {
    if (pinnedIds.has(m.id)) continue;
    const key = m.format || "Other";
    const list = byFormat.get(key);
    if (list) {
      list.push(m);
    } else {
      byFormat.set(key, [m]);
    }
  }

  for (const [format, items] of byFormat.entries()) {
    groups.push({ id: `format-${format}`, label: format, items });
  }

  return groups;
}
