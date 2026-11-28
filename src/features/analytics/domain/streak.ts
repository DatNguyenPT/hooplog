import { addDays, dayKey, startOfDay } from '@/features/training-plans/domain/plan';

import { periodLayout } from './period';

/**
 * How far back the streak reads the logs. The best streak is therefore "the best within this
 * window", which keeps the query small however long the player has used the app (see ADR 0015).
 */
export const STREAK_LOOKBACK_DAYS = 400;

/** How many days the strip on Home shows, today included. */
export const STRIP_DAYS = 7;

/** One day of the strip: local midnight it starts at, and whether anything was logged that day. */
export type StreakDay = { date: Date; active: boolean; isToday: boolean };

/**
 * - `none`: nothing logged in the window at all.
 * - `activeToday`: something is logged today.
 * - `alive`: nothing today yet, but yesterday was active, so the streak lives until today ends.
 * - `broken`: there is history, but neither today nor yesterday was active.
 */
export type StreakStatus = 'none' | 'activeToday' | 'alive' | 'broken';

export type StreakSummary = {
  status: StreakStatus;
  /** Consecutive active local days ending today, or yesterday when today has nothing yet. */
  currentStreak: number;
  /** The longest run of consecutive active local days in the window. */
  bestStreak: number;
  /** Active days from Monday of this week (as on the Progress screen) up to today. */
  activeDaysThisWeek: number;
  /** The last 7 local days, oldest first, ending today. */
  lastDays: StreakDay[];
};

/** Local midnight `STREAK_LOOKBACK_DAYS` days before today: where the repository starts reading. */
export const streakWindowStart = (now: Date): Date =>
  addDays(startOfDay(now), -STREAK_LOOKBACK_DAYS);

/**
 * Streaks over local calendar days. `timestamps` are ISO-8601 UTC strings of anything that counts as
 * training (a resolved shot, a logged set); each one is placed on the player's local day. Days after
 * today (a wrong clock) are ignored. Days are walked with `addDays`, built from local parts, so a
 * 23- or 25-hour day at a daylight-saving change is still exactly one day.
 */
export function computeStreaks(timestamps: readonly string[], now: Date): StreakSummary {
  const today = startOfDay(now);
  const todayKey = dayKey(today);
  // `YYYY-MM-DD` keys sort as dates, so a string comparison drops future days.
  const active = new Set<string>();
  for (const iso of timestamps) {
    const key = dayKey(new Date(iso));
    if (key <= todayKey) active.add(key);
  }
  const isActive = (date: Date) => active.has(dayKey(date));

  const runEndingAt = (last: Date) => {
    let length = 0;
    for (let day = last; isActive(day); day = addDays(day, -1)) length += 1;
    return length;
  };

  const activeToday = isActive(today);
  const yesterday = addDays(today, -1);
  const currentStreak = activeToday ? runEndingAt(today) : runEndingAt(yesterday);

  let bestStreak = 0;
  for (const key of active) {
    const date = fromKey(key);
    // Only count from the first day of each run, so every run is walked once.
    if (isActive(addDays(date, -1))) continue;
    let length = 0;
    for (let day = date; isActive(day); day = addDays(day, 1)) length += 1;
    bestStreak = Math.max(bestStreak, length);
  }

  // The same Monday-to-Sunday week as the Progress screen, counted up to today.
  const week = periodLayout({ kind: 'week', anchor: now }).starts.filter((d) => d <= today);
  const activeDaysThisWeek = week.filter(isActive).length;

  const lastDays = Array.from({ length: STRIP_DAYS }, (_, i) => {
    const date = addDays(today, i - (STRIP_DAYS - 1));
    return { date, active: isActive(date), isToday: i === STRIP_DAYS - 1 };
  });

  const status: StreakStatus =
    active.size === 0
      ? 'none'
      : activeToday
        ? 'activeToday'
        : currentStreak > 0
          ? 'alive'
          : 'broken';

  return { status, currentStreak, bestStreak, activeDaysThisWeek, lastDays };
}

/** Local midnight of a `YYYY-MM-DD` key. */
function fromKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}
