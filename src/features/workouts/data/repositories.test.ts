import { DatabaseSync } from 'node:sqlite';

import { runMigrations } from '@/shared/db/migrate';
import { migrations } from '@/shared/db/migrations';
import { createExerciseRepository } from './exerciseRepository';
import { createWorkoutRepository } from './workoutRepository';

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
  };
  const migrationDb = {
    getUserVersion: async () =>
      (sqlite.prepare('PRAGMA user_version').get() as { user_version: number }).user_version,
    execAsync: db.execAsync,
  };
  return { sqlite, db, migrationDb };
}

async function setup() {
  const { sqlite, db, migrationDb } = openDb();
  await runMigrations(migrationDb, migrations);
  return {
    sqlite,
    exercises: createExerciseRepository(db as never),
    workouts: createWorkoutRepository(db as never),
  };
}

const reps = (n: number) => ({ reps: n, weightKg: null, durationS: null, distanceM: null });
const lift = (n: number, kg: number) => ({ ...reps(n), weightKg: kg });

describe('exercise repository', () => {
  it('seeds built-in exercises with stable ids and translation keys', async () => {
    const { exercises } = await setup();
    const all = await exercises.list();
    expect(all).toHaveLength(20);
    expect(all.every((e) => e.isBuiltin)).toBe(true);
    expect(await exercises.get('00000000-0000-4000-8000-000000000001')).toEqual({
      id: '00000000-0000-4000-8000-000000000001',
      name: 'squat',
      category: 'strength',
      measurementType: 'reps_weight',
      isBuiltin: true,
    });
    const types = new Set(all.map((e) => e.measurementType));
    expect(types).toEqual(new Set(['reps', 'reps_weight', 'duration', 'distance']));
  });

  it('creates custom exercises, lists them after built-ins, and soft-deletes only custom ones', async () => {
    const { exercises } = await setup();
    const mine = await exercises.createCustom({ name: 'Mikan drill', measurementType: 'reps' });
    expect(mine).toMatchObject({ name: 'Mikan drill', isBuiltin: false, category: 'other' });
    const all = await exercises.list();
    expect(all).toHaveLength(21);
    expect(all[all.length - 1].id).toBe(mine.id);

    await exercises.softDeleteCustom('00000000-0000-4000-8000-000000000001');
    expect(await exercises.get('00000000-0000-4000-8000-000000000001')).not.toBeNull();

    await exercises.softDeleteCustom(mine.id);
    expect(await exercises.get(mine.id)).toBeNull();
    expect(await exercises.list()).toHaveLength(20);
  });
});

describe('workout repository', () => {
  const SQUAT = '00000000-0000-4000-8000-000000000001';
  const PUSH_UP = '00000000-0000-4000-8000-000000000009';

  it('resumes the open workout instead of starting another', async () => {
    const { workouts } = await setup();
    const a = await workouts.startOrResumeSession();
    expect(await workouts.startOrResumeSession()).toBe(a);
    expect(await workouts.getActiveSessionId()).toBe(a);
  });

  it('yields a single open workout when started concurrently', async () => {
    const { workouts } = await setup();
    const ids = await Promise.all([
      workouts.startOrResumeSession(),
      workouts.startOrResumeSession(),
      workouts.startOrResumeSession(),
    ]);
    expect(new Set(ids).size).toBe(1);
    expect(await workouts.listSessions(10)).toHaveLength(1);
  });

  it('groups sets by exercise in the order first logged', async () => {
    const { workouts } = await setup();
    const id = await workouts.startOrResumeSession();
    await workouts.addSet(id, PUSH_UP, reps(15));
    await workouts.addSet(id, SQUAT, lift(5, 100));
    await workouts.addSet(id, PUSH_UP, reps(12));
    await workouts.addSet(id, SQUAT, lift(5, 105));

    const detail = await workouts.getSession(id);
    expect(detail?.groups.map((g) => g.exercise.name)).toEqual(['push_up', 'squat']);
    expect(detail?.groups[0].sets.map((s) => s.reps)).toEqual([15, 12]);
    expect(detail?.groups[1].sets.map((s) => [s.reps, s.weightKg])).toEqual([
      [5, 100],
      [5, 105],
    ]);
  });

  it('updates and soft-deletes sets', async () => {
    const { workouts, sqlite } = await setup();
    const id = await workouts.startOrResumeSession();
    const a = await workouts.addSet(id, SQUAT, lift(5, 100));
    const b = await workouts.addSet(id, SQUAT, lift(5, 100));
    await workouts.updateSet(a, lift(8, 90));
    await workouts.deleteSet(b);
    await workouts.deleteSet(b); // idempotent
    await workouts.updateSet(b, lift(1, 1)); // no effect on a deleted set

    const sets = (await workouts.getSession(id))?.groups[0].sets;
    expect(sets).toHaveLength(1);
    expect(sets?.[0]).toMatchObject({ id: a, reps: 8, weightKg: 90 });
    const row = sqlite.prepare('SELECT reps, deleted_at FROM workout_set WHERE id = ?').get(b) as {
      reps: number;
      deleted_at: string | null;
    };
    expect(row.reps).toBe(5);
    expect(row.deleted_at).not.toBeNull();
  });

  it('rejects sets for unknown exercises and out-of-range values at the database', async () => {
    const { workouts } = await setup();
    const id = await workouts.startOrResumeSession();
    await expect(workouts.addSet(id, 'missing', reps(5))).rejects.toThrow();
    await expect(workouts.addSet(id, SQUAT, reps(0))).rejects.toThrow();
  });

  it('keeps names in history after a custom exercise is deleted', async () => {
    const { workouts, exercises } = await setup();
    const mine = await exercises.createCustom({ name: 'Wall sit', measurementType: 'duration' });
    const id = await workouts.startOrResumeSession();
    await workouts.addSet(id, mine.id, { ...reps(1), reps: null, durationS: 60 });
    await exercises.softDeleteCustom(mine.id);
    const detail = await workouts.getSession(id);
    expect(detail?.groups[0].exercise.name).toBe('Wall sit');
    expect(detail?.groups[0].sets[0].durationS).toBe(60);
  });

  it('discards an empty workout when it ends, and keeps one with sets', async () => {
    const { workouts } = await setup();
    const empty = await workouts.startOrResumeSession();
    await workouts.endSession(empty);
    expect(await workouts.getSession(empty)).toBeNull();
    expect(await workouts.getActiveSessionId()).toBeNull();

    const kept = await workouts.startOrResumeSession();
    const set = await workouts.addSet(kept, SQUAT, lift(5, 100));
    await workouts.deleteSet(set); // a workout whose only set was deleted counts as empty
    await workouts.endSession(kept);
    expect(await workouts.getSession(kept)).toBeNull();

    const real = await workouts.startOrResumeSession();
    await workouts.addSet(real, SQUAT, lift(5, 100));
    await workouts.endSession(real);
    expect((await workouts.getSession(real))?.endedAt).not.toBeNull();
    expect(await workouts.getActiveSessionId()).toBeNull();
  });

  it('lists workouts newest first with summaries', async () => {
    const { workouts } = await setup();
    const first = await workouts.startOrResumeSession();
    await workouts.addSet(first, SQUAT, lift(5, 100));
    await workouts.addSet(first, SQUAT, lift(3, 110));
    await workouts.addSet(first, PUSH_UP, reps(20));
    const dropped = await workouts.addSet(first, PUSH_UP, reps(99));
    await workouts.deleteSet(dropped);
    await workouts.endSession(first);
    const second = await workouts.startOrResumeSession();

    const list = await workouts.listSessions(10);
    expect(list.map((w) => w.id)).toEqual([second, first]);
    expect(list[1].summary).toMatchObject({ sets: 3, totalReps: 28, totalVolumeKg: 830 });
    expect(list[1].summary.durationS).not.toBeNull();
    expect(list[0].summary).toMatchObject({ sets: 0, durationS: null });
    expect(await workouts.listSessions(1)).toHaveLength(1);
  });

  it('lists live sets logged within a time window, oldest first', async () => {
    const { workouts, sqlite } = await setup();
    const id = await workouts.startOrResumeSession();
    const insert = sqlite.prepare(
      'INSERT INTO workout_set (id, session_id, exercise_id, logged_at, reps, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    const at = (hour: number) => `2026-01-05T${String(hour).padStart(2, '0')}:00:00.000Z`;
    insert.run('late', id, PUSH_UP, at(11), 5, at(11), at(11), null);
    insert.run('first', id, SQUAT, at(8), 5, at(8), at(8), null);
    insert.run('before', id, SQUAT, at(7), 5, at(7), at(7), null);
    insert.run('deleted', id, SQUAT, at(9), 5, at(9), at(9), at(10));
    insert.run('at-end', id, SQUAT, at(12), 5, at(12), at(12), null);

    // The start of the window is included and the end is not.
    expect(await workouts.setsBetween(at(8), at(12))).toEqual([
      { exerciseId: SQUAT, loggedAt: at(8) },
      { exerciseId: PUSH_UP, loggedAt: at(11) },
    ]);
    expect(await workouts.setsBetween(at(13), at(14))).toEqual([]);

    // Sets logged through the repository are found by an ISO window around now.
    const before = Date.now();
    await workouts.addSet(id, PUSH_UP, reps(10));
    const recent = await workouts.setsBetween(
      new Date(before - 1000).toISOString(),
      new Date(Date.now() + 1000).toISOString(),
    );
    expect(recent.map((s) => s.exerciseId)).toEqual([PUSH_UP]);
  });

  describe('lastSetOf', () => {
    const at = (day: number, hour: number) =>
      `2026-01-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`;

    /** Two ended workouts and an open one, with sets at fixed times. */
    async function history() {
      const { workouts, sqlite } = await setup();
      const session = sqlite.prepare(
        'INSERT INTO workout_session (id, started_at, ended_at, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?)',
      );
      const set = sqlite.prepare(
        'INSERT INTO workout_set (id, session_id, exercise_id, logged_at, reps, weight_kg, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      );
      session.run('old', at(1, 8), at(1, 9), at(1, 8), at(1, 9), null);
      session.run('last', at(3, 8), at(3, 9), at(3, 8), at(3, 9), null);
      session.run('now', at(5, 8), null, at(5, 8), at(5, 8), null);
      set.run('old-1', 'old', SQUAT, at(1, 8), 5, 80, at(1, 8), at(1, 8), null);
      set.run('last-1', 'last', SQUAT, at(3, 8), 8, 90, at(3, 8), at(3, 8), null);
      set.run('last-2', 'last', SQUAT, at(3, 9), 10, 95, at(3, 9), at(3, 9), null);
      set.run('last-x', 'last', SQUAT, at(3, 10), 1, 200, at(3, 10), at(3, 10), at(3, 11));
      return { workouts, sqlite, session, set };
    }

    it('starts from the latest set of the last workout that had the exercise', async () => {
      const { workouts } = await history();
      expect(await workouts.lastSetOf(SQUAT, 'now')).toEqual({
        id: 'last-2',
        sessionId: 'last',
        inThisSession: false,
        exerciseId: SQUAT,
        loggedAt: at(3, 9),
        reps: 10,
        weightKg: 95,
        durationS: null,
        distanceM: null,
      });
    });

    it('prefers this workout’s own latest set, even one logged at an earlier clock time', async () => {
      const { workouts, set } = await history();
      // A phone clock set back must not make an older workout win over this one.
      set.run('now-1', 'now', SQUAT, at(2, 8), 6, 100, at(5, 8), at(5, 8), null);
      expect(await workouts.lastSetOf(SQUAT, 'now')).toMatchObject({
        id: 'now-1',
        inThisSession: true,
        reps: 6,
        weightKg: 100,
      });
      set.run('now-2', 'now', SQUAT, at(2, 8), 7, 100, at(5, 9), at(5, 9), null);
      // Same time: the one logged later wins.
      expect((await workouts.lastSetOf(SQUAT, 'now'))?.id).toBe('now-2');
    });

    it('skips deleted sets and sets of deleted workouts', async () => {
      const { workouts, sqlite } = await history();
      sqlite.exec(`UPDATE workout_session SET deleted_at = '${at(4, 0)}' WHERE id = 'last'`);
      expect((await workouts.lastSetOf(SQUAT, 'now'))?.id).toBe('old-1');
    });

    it('is null for an exercise never done', async () => {
      const { workouts } = await history();
      expect(await workouts.lastSetOf(PUSH_UP, 'now')).toBeNull();
    });

    it('finds a set just logged through the repository', async () => {
      const { workouts } = await setup();
      const id = await workouts.startOrResumeSession();
      await workouts.addSet(id, PUSH_UP, reps(12));
      expect(await workouts.lastSetOf(PUSH_UP, id)).toMatchObject({
        reps: 12,
        inThisSession: true,
      });
    });
  });
});

describe('migration v2 -> v3', () => {
  it('keeps shooting data and adds the workout tables with seeded exercises', async () => {
    const { sqlite, db, migrationDb } = openDb();
    await runMigrations(
      migrationDb,
      migrations.filter((m) => m.version <= 2),
    );
    sqlite
      .prepare(
        'INSERT INTO shooting_session (id, started_at, created_at, updated_at, ended_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(
        's1',
        '2026-01-01T10:00:00.000Z',
        '2026-01-01T10:00:00.000Z',
        '2026-01-01T10:00:00.000Z',
        null,
      );

    await runMigrations(migrationDb, migrations);

    expect(
      (sqlite.prepare('SELECT id FROM shooting_session').all() as { id: string }[]).map(
        (r) => r.id,
      ),
    ).toEqual(['s1']);
    await expect(createExerciseRepository(db as never).list()).resolves.toHaveLength(20);
    const workouts = createWorkoutRepository(db as never);
    const open = await workouts.startOrResumeSession();
    expect(await workouts.startOrResumeSession()).toBe(open);
    // The v2 open-shooting-session index still applies to the pre-existing open session.
    expect(() =>
      sqlite
        .prepare(
          'INSERT INTO shooting_session (id, started_at, created_at, updated_at) VALUES (?, ?, ?, ?)',
        )
        .run(
          's2',
          '2026-01-02T10:00:00.000Z',
          '2026-01-02T10:00:00.000Z',
          '2026-01-02T10:00:00.000Z',
        ),
    ).toThrow();
  });
});
