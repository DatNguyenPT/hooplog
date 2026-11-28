import { DatabaseSync } from 'node:sqlite';

import { createAnalyticsRepository } from '@/features/analytics/data/analyticsRepository';
import { createBackupRepository } from '@/features/my-data/data/backupRepository';
import { createShootingRepository } from '@/features/shooting/data/shootingRepository';
import { createWorkoutRepository } from '@/features/workouts/data/workoutRepository';
import { runMigrations } from '@/shared/db/migrate';
import { migrations } from '@/shared/db/migrations';
import type { HistoryCursor, HistoryEntry } from '../domain/history';
import { createHistoryRepository } from './historyRepository';

// Hoisted above the imports by babel-jest.
jest.mock('expo-crypto', () => ({
  randomUUID: () => jest.requireActual('node:crypto').randomUUID(),
}));

/** Real SQL on an in-memory node:sqlite database, wrapped to look like expo-sqlite's async API. */
function openDb() {
  const sqlite = new DatabaseSync(':memory:');
  const db = {
    execAsync: async (sql: string) => void sqlite.exec(sql),
    runAsync: async (sql: string, params: unknown[] = []) =>
      void sqlite.prepare(sql).run(...(params as never[])),
    getFirstAsync: async (sql: string, params: unknown[] = []) =>
      (sqlite.prepare(sql).get(...(params as never[])) as unknown) ?? null,
    getAllAsync: async (sql: string, params: unknown[] = []) =>
      sqlite.prepare(sql).all(...(params as never[])) as unknown[],
    withTransactionAsync: async (task: () => Promise<void>) => {
      sqlite.exec('BEGIN');
      try {
        await task();
        sqlite.exec('COMMIT');
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const migrationDb = {
    getUserVersion: async () =>
      (sqlite.prepare('PRAGMA user_version').get() as { user_version: number }).user_version,
    execAsync: db.execAsync,
  };
  return { sqlite, db, migrationDb };
}

const SQUAT = '00000000-0000-4000-8000-000000000001';
const PUSH_UP = '00000000-0000-4000-8000-000000000009';
const lift = (reps: number, weightKg: number | null = null) => ({
  reps,
  weightKg,
  durationS: null,
  distanceM: null,
});

async function setup() {
  const { sqlite, db, migrationDb } = openDb();
  await runMigrations(migrationDb, migrations);
  const sql = db as never;
  const run = (text: string, ...params: (string | number | null)[]) =>
    void sqlite.prepare(text).run(...(params as never[]));
  return {
    sqlite,
    history: createHistoryRepository(sql),
    shooting: createShootingRepository(sql),
    workouts: createWorkoutRepository(sql),
    analytics: createAnalyticsRepository(sql),
    backup: createBackupRepository(sql),
    /** An ended shooting session with the given shots, inserted directly so its start time is fixed. */
    seedShooting(id: string, startedAt: string, results: string[] = [], deleted = false) {
      run(
        `INSERT INTO shooting_session (id, started_at, ended_at, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        id,
        startedAt,
        startedAt,
        startedAt,
        startedAt,
        deleted ? startedAt : null,
      );
      results.forEach((result, i) =>
        run(
          `INSERT INTO shot (id, session_id, taken_at, result, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          `${id}-shot-${i}`,
          id,
          startedAt,
          result,
          startedAt,
          startedAt,
        ),
      );
    },
    /** An ended workout; each entry is one set of that exercise. */
    seedWorkout(id: string, startedAt: string, exerciseIds: string[] = []) {
      run(
        `INSERT INTO workout_session (id, started_at, ended_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
        id,
        startedAt,
        startedAt,
        startedAt,
        startedAt,
      );
      exerciseIds.forEach((exerciseId, i) =>
        run(
          `INSERT INTO workout_set (id, session_id, exercise_id, logged_at, reps, created_at, updated_at)
           VALUES (?, ?, ?, ?, 5, ?, ?)`,
          `${id}-set-${i}`,
          id,
          exerciseId,
          startedAt,
          startedAt,
          startedAt,
        ),
      );
    },
  };
}

/** Day `n` of January 2026 at noon UTC. */
const day = (n: number) => new Date(Date.UTC(2026, 0, n, 12)).toISOString();
const ids = (entries: HistoryEntry[]) => entries.map((e) => e.id);

describe('history repository', () => {
  it('is empty when nothing is logged', async () => {
    const { history } = await setup();
    expect(await history.listPage({ filter: 'all', limit: 30 })).toEqual({
      entries: [],
      nextCursor: null,
    });
  });

  it('mixes shooting sessions and workouts newest first, with their figures', async () => {
    const phone = await setup();
    phone.seedShooting('s1', day(1), ['made', 'missed', 'uncertain', 'made']);
    phone.seedWorkout('w1', day(2), [SQUAT, SQUAT, PUSH_UP]);
    phone.seedShooting('s2', day(3));
    const page = await phone.history.listPage({ filter: 'all', limit: 30 });
    expect(page.nextCursor).toBeNull();
    expect(page.entries).toEqual([
      { kind: 'shooting', id: 's2', startedAt: day(3), endedAt: day(3), made: 0, attempts: 0 },
      { kind: 'workout', id: 'w1', startedAt: day(2), endedAt: day(2), exercises: 2, sets: 3 },
      // Uncertain shots are not attempts.
      { kind: 'shooting', id: 's1', startedAt: day(1), endedAt: day(1), made: 2, attempts: 3 },
    ]);
  });

  it('filters to one kind', async () => {
    const phone = await setup();
    phone.seedShooting('s1', day(1));
    phone.seedWorkout('w1', day(2));
    phone.seedShooting('s2', day(3));
    expect(ids((await phone.history.listPage({ filter: 'shooting', limit: 30 })).entries)).toEqual([
      's2',
      's1',
    ]);
    expect(ids((await phone.history.listPage({ filter: 'workout', limit: 30 })).entries)).toEqual([
      'w1',
    ]);
  });

  it('pages through everything without gaps or repeats, ties broken by id', async () => {
    const phone = await setup();
    for (let n = 1; n <= 7; n += 1) phone.seedShooting(`s${n}`, day(n));
    phone.seedWorkout('w-a', day(4)); // same start as s4: the higher id comes first
    phone.seedWorkout('w-b', day(8));

    const seen: string[] = [];
    let after: HistoryCursor | null = null;
    let pages = 0;
    do {
      const page = await phone.history.listPage({ filter: 'all', limit: 3, after });
      expect(page.entries.length).toBeLessThanOrEqual(3);
      seen.push(...ids(page.entries));
      after = page.nextCursor;
      pages += 1;
    } while (after && pages < 10);

    expect(pages).toBe(3);
    expect(seen).toEqual(['w-b', 's7', 's6', 's5', 'w-a', 's4', 's3', 's2', 's1']);
  });

  it('reports no next page when the last page is exactly full', async () => {
    const phone = await setup();
    phone.seedShooting('s1', day(1));
    phone.seedShooting('s2', day(2));
    const first = await phone.history.listPage({ filter: 'all', limit: 2 });
    expect(first.nextCursor).toBeNull();
    const short = await phone.history.listPage({ filter: 'all', limit: 1 });
    expect(short.nextCursor).toEqual({ startedAt: day(2), id: 's2' });
  });

  it('leaves out deleted sessions and deleted shots or sets', async () => {
    const phone = await setup();
    phone.seedShooting('gone', day(1), ['made'], true);
    phone.seedShooting('s1', day(2), ['made', 'missed']);
    phone.sqlite.prepare("UPDATE shot SET deleted_at = updated_at WHERE id = 's1-shot-1'").run();
    const page = await phone.history.listPage({ filter: 'all', limit: 30 });
    expect(page.entries).toEqual([
      { kind: 'shooting', id: 's1', startedAt: day(2), endedAt: day(2), made: 1, attempts: 1 },
    ]);
  });

  it('shows the open session as in progress (no end time)', async () => {
    const phone = await setup();
    const id = await phone.shooting.startOrResumeSession();
    const [entry] = (await phone.history.listPage({ filter: 'all', limit: 30 })).entries;
    expect(entry).toMatchObject({ kind: 'shooting', id, endedAt: null });
  });
});

describe('deleting a finished session', () => {
  it('soft-deletes a shooting session and all its shots, stamping updated_at', async () => {
    const phone = await setup();
    const id = await phone.shooting.startOrResumeSession();
    await phone.shooting.addShot(id, 'made');
    await phone.shooting.addShot(id, 'missed');
    await phone.shooting.endSession(id);
    const other = await phone.shooting.startOrResumeSession();
    await phone.shooting.addShot(other, 'made');

    await phone.shooting.deleteSession(id);

    const session = phone.sqlite
      .prepare('SELECT deleted_at, updated_at FROM shooting_session WHERE id = ?')
      .get(id) as { deleted_at: string | null; updated_at: string };
    expect(session.deleted_at).not.toBeNull();
    expect(session.updated_at).toBe(session.deleted_at);
    const shots = phone.sqlite
      .prepare('SELECT session_id, deleted_at, updated_at FROM shot ORDER BY rowid')
      .all() as { session_id: string; deleted_at: string | null; updated_at: string }[];
    expect(shots.filter((s) => s.session_id === id).every((s) => s.deleted_at !== null)).toBe(true);
    expect(
      shots.filter((s) => s.session_id === id).every((s) => s.updated_at === s.deleted_at),
    ).toBe(true);
    // Another session's shots are untouched.
    expect(shots.filter((s) => s.session_id === other).map((s) => s.deleted_at)).toEqual([null]);
    expect(await phone.shooting.getSession(id)).toBeNull();
    expect(ids((await phone.history.listPage({ filter: 'all', limit: 30 })).entries)).toEqual([
      other,
    ]);
    expect((await phone.shooting.listSessions(50)).map((s) => s.id)).toEqual([other]);
  });

  it('soft-deletes a workout and all its sets', async () => {
    const phone = await setup();
    const id = await phone.workouts.startOrResumeSession();
    await phone.workouts.addSet(id, SQUAT, lift(5, 100));
    await phone.workouts.addSet(id, PUSH_UP, lift(20));
    await phone.workouts.endSession(id);

    await phone.workouts.deleteSession(id);

    const live = phone.sqlite
      .prepare(
        `SELECT (SELECT COUNT(*) FROM workout_session WHERE deleted_at IS NULL) AS sessions,
                (SELECT COUNT(*) FROM workout_set WHERE deleted_at IS NULL) AS sets,
                (SELECT COUNT(*) FROM workout_set WHERE updated_at = deleted_at) AS stamped`,
      )
      .get();
    expect(live).toEqual({ sessions: 0, sets: 0, stamped: 2 });
    expect(await phone.workouts.getSession(id)).toBeNull();
    expect(await phone.workouts.listSessions(50)).toEqual([]);
  });

  it('refuses to delete the open session and changes nothing', async () => {
    const phone = await setup();
    const shootingId = await phone.shooting.startOrResumeSession();
    await phone.shooting.addShot(shootingId, 'made');
    const workoutId = await phone.workouts.startOrResumeSession();
    await phone.workouts.addSet(workoutId, PUSH_UP, lift(10));

    await expect(phone.shooting.deleteSession(shootingId)).rejects.toThrow();
    await expect(phone.workouts.deleteSession(workoutId)).rejects.toThrow();

    expect((await phone.shooting.getSession(shootingId))?.results).toEqual(['made']);
    expect((await phone.workouts.getSession(workoutId))?.groups).toHaveLength(1);
  });

  it('does nothing for a session that is already gone', async () => {
    const phone = await setup();
    await expect(phone.shooting.deleteSession('missing')).resolves.toBeUndefined();
    await expect(phone.workouts.deleteSession('missing')).resolves.toBeUndefined();
  });

  it('leaves progress, streaks, personal bests and backups', async () => {
    const phone = await setup();
    const keep = await phone.shooting.startOrResumeSession();
    await phone.shooting.addShot(keep, 'missed');
    await phone.shooting.endSession(keep);
    const shot = await phone.shooting.startOrResumeSession();
    for (let i = 0; i < 3; i += 1) await phone.shooting.addShot(shot, 'made');
    await phone.shooting.endSession(shot);
    const lifted = await phone.workouts.startOrResumeSession();
    await phone.workouts.addSet(lifted, SQUAT, lift(5, 140));
    await phone.workouts.endSession(lifted);

    await phone.shooting.deleteSession(shot);
    await phone.workouts.deleteSession(lifted);

    const from = new Date(Date.now() - 86_400_000).toISOString();
    const to = new Date(Date.now() + 86_400_000).toISOString();
    const inputs = await phone.analytics.inputsBetween(from, to);
    expect(inputs.shots.map((s) => s.result)).toEqual(['missed']);
    expect(inputs.sessionStarts).toHaveLength(1);
    expect(inputs.sets).toEqual([]);
    expect((await phone.analytics.zonedShotsBetween(from, to)).map((s) => s.result)).toEqual([
      'missed',
    ]);
    expect((await phone.analytics.sessionResults()).map((s) => s.sessionId)).toEqual([keep]);
    expect(await phone.analytics.liftBests()).toEqual([]);
    expect(await phone.analytics.activityTimesSince(from)).toHaveLength(1); // the kept miss only
    expect(await phone.shooting.shotsBetween(from, to)).toHaveLength(1);
    expect(await phone.workouts.setsBetween(from, to)).toEqual([]);

    const { text } = await phone.backup.exportBackup();
    const file = JSON.parse(text) as {
      data: Record<string, { id: string; session_id?: string }[]>;
    };
    expect(file.data.shooting_session.map((s) => s.id)).toEqual([keep]);
    expect(file.data.shot.every((s) => s.session_id === keep)).toBe(true);
    expect(file.data.workout_session).toEqual([]);
    expect(file.data.workout_set).toEqual([]);
  });
});
