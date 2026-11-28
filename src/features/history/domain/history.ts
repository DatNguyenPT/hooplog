import { addDays, dayKey, startOfDay } from '@/features/training-plans/domain/plan';

/** Which sessions the history list shows. */
export const HISTORY_FILTERS = ['all', 'shooting', 'workout'] as const;
export type HistoryFilter = (typeof HISTORY_FILTERS)[number];

/** How many sessions one page of history holds. */
export const HISTORY_PAGE_SIZE = 30;

type EntryBase = {
  id: string;
  /** ISO-8601 UTC. */
  startedAt: string;
  /** Null while the session is still open. */
  endedAt: string | null;
};

/** One session in the history list, shooting or workout, with the figures its row shows. */
export type HistoryEntry =
  | (EntryBase & { kind: 'shooting'; made: number; attempts: number })
  | (EntryBase & { kind: 'workout'; exercises: number; sets: number });

/**
 * Where the next page starts: the last entry shown. Entries are ordered newest first by start
 * time, then by id, so the pair is a stable position even when sessions are added or deleted.
 */
export type HistoryCursor = { startedAt: string; id: string };

export type HistoryPage = { entries: HistoryEntry[]; nextCursor: HistoryCursor | null };

/** The cursor after `entries` when more follow (`hasMore`), else null. */
export function nextCursorOf(
  entries: readonly HistoryEntry[],
  hasMore: boolean,
): HistoryCursor | null {
  const last = entries[entries.length - 1];
  return hasMore && last ? { startedAt: last.startedAt, id: last.id } : null;
}

/** How a day's heading reads: today and yesterday by name, other days by date. */
export type DayName = 'today' | 'yesterday' | 'date';

export type HistoryDay = {
  /** `YYYY-MM-DD` of the local day. */
  key: string;
  /** Local midnight of the day. */
  date: Date;
  name: DayName;
  entries: HistoryEntry[];
};

/**
 * Groups entries (already newest first) by the local calendar day they started on, keeping their
 * order. A session that runs past midnight stays under the day it started.
 */
export function groupByDay(entries: readonly HistoryEntry[], now: Date): HistoryDay[] {
  const todayKey = dayKey(now);
  const yesterdayKey = dayKey(addDays(startOfDay(now), -1));
  const days: HistoryDay[] = [];
  for (const entry of entries) {
    const date = startOfDay(new Date(entry.startedAt));
    const key = dayKey(date);
    const last = days[days.length - 1];
    if (last && last.key === key) {
      last.entries.push(entry);
      continue;
    }
    const name: DayName = key === todayKey ? 'today' : key === yesterdayKey ? 'yesterday' : 'date';
    days.push({ key, date, name, entries: [entry] });
  }
  return days;
}

/** Merges a later page onto what is shown, dropping any entry already there (a page can overlap after a change). */
export function appendPage(
  shown: readonly HistoryEntry[],
  page: readonly HistoryEntry[],
): HistoryEntry[] {
  const seen = new Set(shown.map((e) => `${e.kind}:${e.id}`));
  return [...shown, ...page.filter((e) => !seen.has(`${e.kind}:${e.id}`))];
}
