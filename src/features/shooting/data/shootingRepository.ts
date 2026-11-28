import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useMemo } from 'react';

import { newId, nowIso } from '@/shared/db/ids';
import type { ShotResult } from '../domain/stats';
import { isShotZone, type ShotZone, type ZonedShot } from '../domain/zones';

export type SessionListItem = {
  id: string;
  startedAt: string;
  endedAt: string | null;
  made: number;
  missed: number;
  /** Resolved attempts: made + missed. */
  attempts: number;
};

export type SessionDetail = {
  id: string;
  startedAt: string;
  endedAt: string | null;
  /** Shots in the order they were taken. */
  results: ShotResult[];
  /** The same shots with the zone each was taken from (null = no zone), in the same order. */
  shots: ZonedShot[];
};

export interface ShootingRepository {
  getActiveSessionId(): Promise<string | null>;
  /** Returns the open session if there is one, otherwise starts a new one. */
  startOrResumeSession(): Promise<string>;
  getSession(id: string): Promise<SessionDetail | null>;
  /** Records a shot; `zone` is where it was taken from, left out (or null) when the player chose none. */
  addShot(sessionId: string, result: ShotResult, zone?: ShotZone | null): Promise<void>;
  /** Removes the most recent shot of the session (soft delete). */
  undoLastShot(sessionId: string): Promise<void>;
  /** Closes the session; a session with no shots is discarded. */
  endSession(sessionId: string): Promise<void>;
  /**
   * Soft-deletes an ended session and its shots in one transaction. An open session is never
   * deleted here (it is ended or discarded through End session) and the call rejects.
   */
  deleteSession(sessionId: string): Promise<void>;
  listSessions(limit: number): Promise<SessionListItem[]>;
  /** Resolved attempts (made or missed) taken in [fromIso, toIso). Used to measure progress against a plan. */
  shotsBetween(fromIso: string, toIso: string): Promise<{ takenAt: string }[]>;
}

export function createShootingRepository(db: SQLiteDatabase): ShootingRepository {
  const getActiveSessionId = async () =>
    (
      await db.getFirstAsync<{ id: string }>(
        'SELECT id FROM shooting_session WHERE deleted_at IS NULL AND ended_at IS NULL ORDER BY started_at DESC, rowid DESC LIMIT 1',
      )
    )?.id ?? null;

  return {
    getActiveSessionId,

    async startOrResumeSession() {
      const existing = await getActiveSessionId();
      if (existing) return existing;
      const id = newId();
      const now = nowIso();
      try {
        await db.runAsync(
          'INSERT INTO shooting_session (id, started_at, created_at, updated_at) VALUES (?, ?, ?, ?)',
          [id, now, now, now],
        );
      } catch (error) {
        // A concurrent call won the race and the unique index (idx_one_open_session) rejected ours: resume theirs.
        const winner = await getActiveSessionId();
        if (winner) return winner;
        throw error;
      }
      return id;
    },

    async getSession(id) {
      const session = await db.getFirstAsync<{
        id: string;
        started_at: string;
        ended_at: string | null;
      }>(
        'SELECT id, started_at, ended_at FROM shooting_session WHERE id = ? AND deleted_at IS NULL',
        [id],
      );
      if (!session) return null;
      const rows = await db.getAllAsync<{ result: ShotResult; zone: string | null }>(
        'SELECT result, zone FROM shot WHERE session_id = ? AND deleted_at IS NULL ORDER BY taken_at, rowid',
        [id],
      );
      // The table's CHECK allows only known zones; anything else is read as no zone.
      const shots = rows.map((s) => ({
        result: s.result,
        zone: isShotZone(s.zone) ? s.zone : null,
      }));
      return {
        id: session.id,
        startedAt: session.started_at,
        endedAt: session.ended_at,
        results: shots.map((s) => s.result),
        shots,
      };
    },

    async addShot(sessionId, result, zone = null) {
      const now = nowIso();
      await db.runAsync(
        'INSERT INTO shot (id, session_id, taken_at, result, zone, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [newId(), sessionId, now, result, zone, now, now],
      );
    },

    async undoLastShot(sessionId) {
      const now = nowIso();
      await db.runAsync(
        `UPDATE shot SET deleted_at = ?, updated_at = ?
         WHERE id = (SELECT id FROM shot WHERE session_id = ? AND deleted_at IS NULL
                     ORDER BY taken_at DESC, rowid DESC LIMIT 1)`,
        [now, now, sessionId],
      );
    },

    async endSession(sessionId) {
      const now = nowIso();
      const row = await db.getFirstAsync<{ n: number }>(
        'SELECT COUNT(*) AS n FROM shot WHERE session_id = ? AND deleted_at IS NULL',
        [sessionId],
      );
      if ((row?.n ?? 0) === 0) {
        await db.runAsync(
          'UPDATE shooting_session SET ended_at = ?, deleted_at = ?, updated_at = ? WHERE id = ?',
          [now, now, now, sessionId],
        );
        return;
      }
      await db.runAsync('UPDATE shooting_session SET ended_at = ?, updated_at = ? WHERE id = ?', [
        now,
        now,
        sessionId,
      ]);
    },

    async deleteSession(sessionId) {
      const now = nowIso();
      await db.withTransactionAsync(async () => {
        const session = await db.getFirstAsync<{ ended_at: string | null }>(
          'SELECT ended_at FROM shooting_session WHERE id = ? AND deleted_at IS NULL',
          [sessionId],
        );
        if (!session) return; // already gone
        if (session.ended_at === null) throw new Error('An open session cannot be deleted');
        await db.runAsync(
          'UPDATE shot SET deleted_at = ?, updated_at = ? WHERE session_id = ? AND deleted_at IS NULL',
          [now, now, sessionId],
        );
        await db.runAsync(
          'UPDATE shooting_session SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
          [now, now, sessionId],
        );
      });
    },

    async shotsBetween(fromIso, toIso) {
      const rows = await db.getAllAsync<{ taken_at: string }>(
        `SELECT taken_at FROM shot
         WHERE deleted_at IS NULL AND result IN ('made', 'missed') AND taken_at >= ? AND taken_at < ?
         ORDER BY taken_at, rowid`,
        [fromIso, toIso],
      );
      return rows.map((r) => ({ takenAt: r.taken_at }));
    },

    async listSessions(limit) {
      const rows = await db.getAllAsync<{
        id: string;
        started_at: string;
        ended_at: string | null;
        made: number;
        missed: number;
      }>(
        `SELECT s.id, s.started_at, s.ended_at,
                COALESCE(SUM(t.result = 'made'), 0) AS made,
                COALESCE(SUM(t.result = 'missed'), 0) AS missed
         FROM shooting_session s
         LEFT JOIN shot t ON t.session_id = s.id AND t.deleted_at IS NULL
         WHERE s.deleted_at IS NULL
         GROUP BY s.id
         ORDER BY s.started_at DESC, s.rowid DESC
         LIMIT ?`,
        [limit],
      );
      return rows.map((r) => ({
        id: r.id,
        startedAt: r.started_at,
        endedAt: r.ended_at,
        made: r.made,
        missed: r.missed,
        attempts: r.made + r.missed,
      }));
    },
  };
}

export function useShootingRepository(): ShootingRepository {
  const db = useSQLiteContext();
  return useMemo(() => createShootingRepository(db), [db]);
}
