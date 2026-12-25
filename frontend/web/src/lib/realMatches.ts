import type { RealMatchDetail, RealMatchStatus, RealMatchSummary } from "./types";

export type RealStatusFilter = "all" | RealMatchStatus;

export interface RealFilterOption {
  id: RealStatusFilter;
  label: string;
}

const PRIMARY_FILTERS: ReadonlyArray<RealFilterOption> = [
  { id: "all", label: "All" },
  { id: "live", label: "Live" },
  { id: "upcoming", label: "Upcoming" },
  { id: "completed", label: "Completed" },
  { id: "postponed", label: "Postponed" }
];

const EXTRA_FILTERS: ReadonlyArray<{ id: RealMatchStatus; label: string }> = [
  { id: "cancelled", label: "Cancelled" },
  { id: "unknown", label: "Other" }
];

export function buildRealMatchDetailPath(id: string, startTime: string | null): string {
  const base = `/real-matches/${encodeURIComponent(id)}`;
  if (!startTime || startTime.trim().length === 0) {
    return base;
  }
  return `${base}?startTime=${encodeURIComponent(startTime)}`;
}

export function countRealMatchesByStatus(
  matches: ReadonlyArray<RealMatchSummary>
): Record<RealStatusFilter, number> {
  const counts: Record<RealStatusFilter, number> = {
    all: matches.length,
    live: 0,
    upcoming: 0,
    completed: 0,
    postponed: 0,
    cancelled: 0,
    unknown: 0
  };
  for (const m of matches) {
    counts[m.status] += 1;
  }
  return counts;
}

export function getVisibleRealFilters(
  counts: Record<RealStatusFilter, number>
): ReadonlyArray<RealFilterOption> {
  const out: RealFilterOption[] = [...PRIMARY_FILTERS];
  for (const extra of EXTRA_FILTERS) {
    if (counts[extra.id] > 0) {
      out.push(extra);
    }
  }
  return out;
}

export function filterRealMatches(
  matches: ReadonlyArray<RealMatchSummary>,
  filter: RealStatusFilter
): ReadonlyArray<RealMatchSummary> {
  if (filter === "all") return matches;
  return matches.filter((m) => m.status === filter);
}

function isZeroScore(score: string | null): boolean {
  if (!score) return true;
  const trimmed = score.trim();
  if (trimmed.length === 0) return true;
  return /^0+\s*\/\s*0+(?:\s*\(\s*0+(?:\.0+)?\s*ov\s*\))?$/i.test(trimmed);
}

export function getSafeRealStatusText(
  match: Pick<RealMatchSummary, "status" | "statusText" | "statusTextSuppressed" | "home" | "away">
): string | null {
  if (match.statusTextSuppressed) {
    return null;
  }
  const text = match.statusText?.trim() ?? null;
  if (!text) return null;

  const sideMatch = /\binnings\s*\((home|away)\)/i.exec(text);
  if (sideMatch) {
    const claimedSide = sideMatch[1]?.toLowerCase();
    const homeZero = isZeroScore(match.home.score);
    const awayZero = isZeroScore(match.away.score);
    if (claimedSide === "home" && homeZero && !awayZero) {
      return null;
    }
    if (claimedSide === "away" && awayZero && !homeZero) {
      return null;
    }
  }

  return text;
}

export function isRealDetailIdentityMatch(
  selected: Pick<RealMatchSummary, "slug" | "startTime">,
  detail: Pick<RealMatchDetail, "slug" | "startTime">
): boolean {
  if (selected.slug !== detail.slug) {
    return false;
  }
  if (!selected.startTime || !detail.startTime) {
    return false;
  }
  const selectedMs = Date.parse(selected.startTime);
  const detailMs = Date.parse(detail.startTime);
  return (
    Number.isFinite(selectedMs) &&
    Number.isFinite(detailMs) &&
    Math.abs(selectedMs - detailMs) <= 60_000
  );
}

export function getAutoRefreshIntervalMs(
  hasLiveMatches: boolean,
  ttlSeconds?: number | null
): number {
  const baseMs = Math.max(60_000, (ttlSeconds ?? 60) * 1000);
  return hasLiveMatches ? baseMs : Math.max(baseMs, 120_000);
}

export function shouldRefreshOnVisibilityReturn(
  fetchedAtIso: string | null | undefined,
  nowMs: number,
  minAgeMs = 60_000
): boolean {
  if (!fetchedAtIso) return true;
  const fetchedMs = Date.parse(fetchedAtIso);
  if (!Number.isFinite(fetchedMs)) return true;
  return nowMs - fetchedMs >= minAgeMs;
}

export function formatCacheSummary(cache: {
  status: "miss" | "hit" | "stale";
  ageSeconds: number;
}): string {
  const age = Math.max(0, Math.round(cache.ageSeconds));
  switch (cache.status) {
    case "miss":
      return `Fresh (${age}s ago)`;
    case "hit":
      return `Cached (${age}s ago)`;
    case "stale":
      return `Stale cache (${age}s ago)`;
  }
}
