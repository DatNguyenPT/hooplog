import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useMemo } from 'react';

import {
  nextCursorOf,
  type HistoryCursor,
  type HistoryEntry,
  type HistoryFilter,
  type HistoryPage,
} from '../domain/history';

export type HistoryQuery = {
  filter: HistoryFilter;
  limit: number;
  /** Start after this entry; left out for the first page. */
  after?: HistoryCursor | null;
};

/** Read-only: shooting sessions and workouts in one list, newest first, a page at a time. */
export interface HistoryRepository {
  listPage(query: HistoryQuery): Promise<HistoryPage>;
}

type Row = {
  kind: 'shooting' | 'workout';
  id: string;
  started_at: string;
  ended_at: string | null;
  a: number;
  b: number;
};

// Each branch yields the same columns: for shooting, a = made and b = resolved attempts; for a
// workout, a = distinct exercises and b = sets. Only live sessions and live shots or sets count.
const SHOOTING = `
  SELECT 'shooting' AS kind, s.id, s.started_at, s.ended_at,
         (SELECT COUNT(*) FROM shot t
          WHERE t.session_id = s.id AND t.deleted_at IS NULL AND t.result = 'made') AS a,
         (SELECT COUNT(*) FROM shot t
          WHERE t.session_id = s.id AND t.deleted_at IS NULL AND t.result IN ('made', 'missed')) AS b
  FROM shooting_session s WHERE s.deleted_at IS NULL`;
const WORKOUT = `
  SELECT 'workout' AS kind, w.id, w.started_at, w.ended_at,
         (SELECT COUNT(DISTINCT x.exercise_id) FROM workout_set x
          WHERE x.session_id = w.id AND x.deleted_at IS NULL) AS a,
         (SELECT COUNT(*) FROM workout_set x
          WHERE x.session_id = w.id AND x.deleted_at IS NULL) AS b
  FROM workout_session w WHERE w.deleted_at IS NULL`;

const toEntry = (r: Row): HistoryEntry =>
  r.kind === 'shooting'
    ? {
        kind: 'shooting',
        id: r.id,
        startedAt: r.started_at,
        endedAt: r.ended_at,
        made: r.a,
        attempts: r.b,
      }
    : {
        kind: 'workout',
        id: r.id,
        startedAt: r.started_at,
        endedAt: r.ended_at,
        exercises: r.a,
        sets: r.b,
      };

export function createHistoryRepository(db: SQLiteDatabase): HistoryRepository {
  return {
    async listPage({ filter, limit, after }) {
      const branches =
        filter === 'shooting' ? [SHOOTING] : filter === 'workout' ? [WORKOUT] : [SHOOTING, WORKOUT];
      // Timestamps share one fixed ISO shape, so text order is time order. One extra row tells
      // whether another page follows without a separate count.
      const params: (string | number)[] = [];
      let where = '';
      if (after) {
        where = 'WHERE started_at < ? OR (started_at = ? AND id < ?)';
        params.push(after.startedAt, after.startedAt, after.id);
      }
      params.push(limit + 1);
      const rows = await db.getAllAsync<Row>(
        `SELECT * FROM (${branches.join(' UNION ALL ')}) ${where}
         ORDER BY started_at DESC, id DESC LIMIT ?`,
        params,
      );
      const entries = rows.slice(0, limit).map(toEntry);
      return { entries, nextCursor: nextCursorOf(entries, rows.length > limit) };
    },
  };
}

export function useHistoryRepository(): HistoryRepository {
  const db = useSQLiteContext();
  return useMemo(() => createHistoryRepository(db), [db]);
}
