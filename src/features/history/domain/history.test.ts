import { appendPage, groupByDay, nextCursorOf, type HistoryEntry } from './history';

/** A local time, so the tests hold in any time zone. */
const at = (month: number, day: number, hour = 12, minute = 0) =>
  new Date(2026, month - 1, day, hour, minute).toISOString();

const shooting = (id: string, startedAt: string): HistoryEntry => ({
  kind: 'shooting',
  id,
  startedAt,
  endedAt: startedAt,
  made: 5,
  attempts: 10,
});
const workout = (id: string, startedAt: string): HistoryEntry => ({
  kind: 'workout',
  id,
  startedAt,
  endedAt: startedAt,
  exercises: 2,
  sets: 6,
});

const NOW = new Date(2026, 10, 28, 9, 0); // Saturday 28 November 2026, 09:00 local

describe('groupByDay', () => {
  it('returns no days for no entries', () => {
    expect(groupByDay([], NOW)).toEqual([]);
  });

  it('groups by local day, keeping the newest-first order, and names today and yesterday', () => {
    const entries = [
      workout('w2', at(11, 28, 8)),
      shooting('s3', at(11, 28, 7)),
      shooting('s2', at(11, 27, 23, 59)),
      workout('w1', at(11, 27, 0, 0)),
      shooting('s1', at(11, 20, 18)),
    ];
    const days = groupByDay(entries, NOW);
    expect(days.map((d) => [d.key, d.name, d.entries.map((e) => e.id)])).toEqual([
      ['2026-11-28', 'today', ['w2', 's3']],
      ['2026-11-27', 'yesterday', ['s2', 'w1']],
      ['2026-11-20', 'date', ['s1']],
    ]);
    expect(days[2].date).toEqual(new Date(2026, 10, 20));
  });

  it('names yesterday across a month and a year boundary', () => {
    const days = groupByDay([shooting('a', at(12, 31, 22))], new Date(2027, 0, 1, 6));
    expect(days[0]).toMatchObject({ key: '2026-12-31', name: 'yesterday' });
  });

  it('keeps a session that runs past midnight on the day it started', () => {
    const late = { ...shooting('late', at(11, 26, 23, 50)), endedAt: at(11, 27, 0, 30) };
    expect(groupByDay([late], NOW)[0].key).toBe('2026-11-26');
  });
});

describe('nextCursorOf', () => {
  it('points at the last entry only when more follow', () => {
    const entries = [shooting('a', at(11, 2)), workout('b', at(11, 1))];
    expect(nextCursorOf(entries, true)).toEqual({ startedAt: at(11, 1), id: 'b' });
    expect(nextCursorOf(entries, false)).toBeNull();
    expect(nextCursorOf([], true)).toBeNull();
  });
});

describe('appendPage', () => {
  it('adds the new entries after the shown ones and skips any already shown', () => {
    const shown = [shooting('a', at(11, 3)), workout('b', at(11, 2))];
    const page = [workout('b', at(11, 2)), shooting('c', at(11, 1))];
    expect(appendPage(shown, page).map((e) => e.id)).toEqual(['a', 'b', 'c']);
  });

  it('tells a shooting session and a workout with the same id apart', () => {
    const merged = appendPage([shooting('x', at(11, 2))], [workout('x', at(11, 2))]);
    expect(merged.map((e) => e.kind)).toEqual(['shooting', 'workout']);
  });
});
