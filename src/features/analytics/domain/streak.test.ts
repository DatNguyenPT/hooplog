import { dayKey } from '@/features/training-plans/domain/plan';

import { STREAK_LOOKBACK_DAYS, STRIP_DAYS, computeStreaks, streakWindowStart } from './streak';

// Dates are built with local constructors, so every case holds in whatever zone the tests run in.
const at = (year: number, month: number, day: number, hour = 12, minute = 0) =>
  new Date(year, month - 1, day, hour, minute).toISOString();

/** One timestamp per listed day of a month, at noon. */
const days = (year: number, month: number, list: number[]) =>
  list.map((day) => at(year, month, day));

/** Wednesday 7 January 2026, mid-afternoon. */
const NOW = new Date(2026, 0, 7, 15, 0);

describe('computeStreaks', () => {
  it('is empty with nothing logged', () => {
    const summary = computeStreaks([], NOW);
    expect(summary).toMatchObject({
      status: 'none',
      currentStreak: 0,
      bestStreak: 0,
      activeDaysThisWeek: 0,
    });
    expect(summary.lastDays).toHaveLength(STRIP_DAYS);
    expect(summary.lastDays.every((d) => !d.active)).toBe(true);
  });

  it('counts consecutive days ending today', () => {
    const summary = computeStreaks(days(2026, 1, [3, 5, 6, 7]), NOW);
    expect(summary.status).toBe('activeToday');
    expect(summary.currentStreak).toBe(3);
    expect(summary.bestStreak).toBe(3);
  });

  it('keeps the streak alive from yesterday until today ends', () => {
    const summary = computeStreaks(days(2026, 1, [4, 5, 6]), NOW);
    expect(summary.status).toBe('alive');
    expect(summary.currentStreak).toBe(3);
  });

  it('is still alive one minute before midnight', () => {
    const summary = computeStreaks(days(2026, 1, [6]), new Date(2026, 0, 7, 23, 59));
    expect(summary).toMatchObject({ status: 'alive', currentStreak: 1 });
  });

  it('breaks once a whole day passed with nothing logged', () => {
    const summary = computeStreaks(days(2026, 1, [1, 2, 3, 4, 5]), NOW);
    expect(summary.status).toBe('broken');
    expect(summary.currentStreak).toBe(0);
    expect(summary.bestStreak).toBe(5);
  });

  it('counts a day once however much was logged in it', () => {
    const logs = [at(2026, 1, 7, 0, 0), at(2026, 1, 7, 9), at(2026, 1, 7, 23, 59)];
    expect(computeStreaks(logs, NOW)).toMatchObject({ currentStreak: 1, bestStreak: 1 });
  });

  it('uses local midnight, not UTC midnight, to split days', () => {
    // A minute before and a minute after local midnight are two days, whatever the UTC date.
    const logs = [at(2026, 1, 5, 23, 59), at(2026, 1, 6, 0, 1)];
    const summary = computeStreaks(logs, new Date(2026, 0, 6, 8));
    expect(summary).toMatchObject({ currentStreak: 2, bestStreak: 2 });
  });

  it('accepts timestamps in any order and with duplicates', () => {
    const logs = [at(2026, 1, 7), at(2026, 1, 5), at(2026, 1, 6), at(2026, 1, 5), at(2026, 1, 7)];
    expect(computeStreaks(logs, NOW)).toMatchObject({ currentStreak: 3, bestStreak: 3 });
  });

  it('picks the longest run as the best, even when it is not the current one', () => {
    const logs = [...days(2025, 12, [1, 2, 3, 4, 5, 6, 10, 11]), ...days(2026, 1, [6, 7])];
    expect(computeStreaks(logs, NOW)).toMatchObject({ currentStreak: 2, bestStreak: 6 });
  });

  it('ignores days after today, such as from a wrong clock', () => {
    const logs = [...days(2026, 1, [6, 7]), at(2026, 1, 8, 1), at(2026, 1, 9)];
    const summary = computeStreaks(logs, NOW);
    expect(summary).toMatchObject({ currentStreak: 2, bestStreak: 2 });
    expect(computeStreaks([at(2026, 1, 9)], NOW).status).toBe('none');
  });

  it('runs across a month end and a year end', () => {
    const logs = [...days(2025, 12, [30, 31]), ...days(2026, 1, [1, 2])];
    const summary = computeStreaks(logs, new Date(2026, 0, 2, 10));
    expect(summary).toMatchObject({ currentStreak: 4, bestStreak: 4 });

    const february = [...days(2026, 2, [27, 28]), ...days(2026, 3, [1])];
    expect(computeStreaks(february, new Date(2026, 2, 1, 10))).toMatchObject({ currentStreak: 3 });
    const leap = [...days(2028, 2, [28, 29]), ...days(2028, 3, [1])];
    expect(computeStreaks(leap, new Date(2028, 2, 1, 10))).toMatchObject({ currentStreak: 3 });
  });

  it.each([
    // Clocks change on these dates in the US and the EU, which makes that day 23 or 25 hours long.
    ['US spring forward', 2026, 3, 8],
    ['EU spring forward', 2026, 3, 29],
    ['EU fall back', 2026, 10, 25],
    ['US fall back', 2026, 11, 1],
  ])('runs through a daylight-saving change (%s)', (_name, year, month, day) => {
    const change = new Date(year, month - 1, day);
    const before = new Date(year, month - 1, day - 1, 22);
    const after = new Date(year, month - 1, day + 1, 7);
    // Late the evening before, early and late on the day itself, early the morning after.
    const logs = [
      before.toISOString(),
      new Date(year, month - 1, day, 0, 30).toISOString(),
      new Date(year, month - 1, day, 23, 30).toISOString(),
      after.toISOString(),
    ];
    const summary = computeStreaks(logs, new Date(year, month - 1, day + 1, 9));
    expect(summary).toMatchObject({ status: 'activeToday', currentStreak: 3, bestStreak: 3 });
    expect(summary.lastDays.map((d) => dayKey(d.date)).slice(-3)).toEqual([
      dayKey(before),
      dayKey(change),
      dayKey(after),
    ]);
    // Still alive on the day after, from the change day.
    const alive = computeStreaks(logs.slice(0, 3), new Date(year, month - 1, day + 1, 20));
    expect(alive).toMatchObject({ status: 'alive', currentStreak: 2 });
  });

  it('counts the active days of this week from Monday up to today', () => {
    // Monday 5 and Wednesday 7 this week; Sunday 4 belongs to last week.
    const logs = days(2026, 1, [4, 5, 7]);
    expect(computeStreaks(logs, NOW).activeDaysThisWeek).toBe(2);
    // On a Monday only Monday counts.
    expect(computeStreaks(logs, new Date(2026, 0, 5, 20)).activeDaysThisWeek).toBe(1);
    // On Sunday the whole week counts.
    const week = days(2026, 1, [5, 6, 7, 8, 9, 10, 11]);
    expect(computeStreaks(week, new Date(2026, 0, 11, 20)).activeDaysThisWeek).toBe(7);
  });

  it('lays out the last 7 days, oldest first, ending today', () => {
    const summary = computeStreaks(days(2026, 1, [1, 3, 7]), NOW);
    expect(summary.lastDays.map((d) => dayKey(d.date))).toEqual([
      '2026-01-01',
      '2026-01-02',
      '2026-01-03',
      '2026-01-04',
      '2026-01-05',
      '2026-01-06',
      '2026-01-07',
    ]);
    expect(summary.lastDays.map((d) => d.active)).toEqual([
      true,
      false,
      true,
      false,
      false,
      false,
      true,
    ]);
    expect(summary.lastDays.map((d) => d.isToday)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
      true,
    ]);
    expect(summary.lastDays.every((d) => d.date.getHours() === 0)).toBe(true);
  });

  it('counts a streak longer than the strip', () => {
    const logs = [...days(2025, 12, [20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31])];
    logs.push(...days(2026, 1, [1, 2, 3, 4, 5, 6]));
    expect(computeStreaks(logs, NOW)).toMatchObject({
      status: 'alive',
      currentStreak: 18,
      bestStreak: 18,
    });
  });
});

describe('streakWindowStart', () => {
  it(`starts at local midnight ${STREAK_LOOKBACK_DAYS} days before today`, () => {
    const start = streakWindowStart(NOW);
    expect(start.getHours()).toBe(0);
    expect(dayKey(start)).toBe('2024-12-03');
  });
});
