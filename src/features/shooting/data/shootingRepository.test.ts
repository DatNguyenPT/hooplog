import { DatabaseSync } from 'node:sqlite';

import { runMigrations } from '@/shared/db/migrate';
import { migrations } from '@/shared/db/migrations';
import { SHOT_ZONES } from '../domain/zones';
import { createShootingRepository } from './shootingRepository';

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
  const { db, migrationDb } = openDb();
  await runMigrations(migrationDb, migrations);
  return createShootingRepository(db as never);
}

describe('shooting repository', () => {
  it('resumes the open session instead of starting another', async () => {
    const repo = await setup();
    const a = await repo.startOrResumeSession();
    expect(await repo.startOrResumeSession()).toBe(a);
    expect(await repo.getActiveSessionId()).toBe(a);
  });

  it('yields a single open session when started concurrently', async () => {
    const repo = await setup();
    const ids = await Promise.all([
      repo.startOrResumeSession(),
      repo.startOrResumeSession(),
      repo.startOrResumeSession(),
    ]);
    expect(new Set(ids).size).toBe(1);
    expect(await repo.listSessions(10)).toHaveLength(1);
  });

  it('records shots in order and undoes only the latest', async () => {
    const repo = await setup();
    const id = await repo.startOrResumeSession();
    await repo.addShot(id, 'made');
    await repo.addShot(id, 'missed');
    await repo.addShot(id, 'made');
    expect((await repo.getSession(id))?.results).toEqual(['made', 'missed', 'made']);
    await repo.undoLastShot(id);
    expect((await repo.getSession(id))?.results).toEqual(['made', 'missed']);
    await repo.undoLastShot(id);
    await repo.undoLastShot(id);
    await repo.undoLastShot(id); // undo on an empty session is a no-op
    expect((await repo.getSession(id))?.results).toEqual([]);
  });

  it('discards an empty session when it ends, and keeps one with shots', async () => {
    const repo = await setup();
    const empty = await repo.startOrResumeSession();
    await repo.endSession(empty);
    expect(await repo.getSession(empty)).toBeNull();
    expect(await repo.getActiveSessionId()).toBeNull();

    const kept = await repo.startOrResumeSession();
    await repo.addShot(kept, 'made');
    await repo.endSession(kept);
    expect((await repo.getSession(kept))?.endedAt).not.toBeNull();
    expect(await repo.getActiveSessionId()).toBeNull();
  });

  it('lists sessions newest first with made and missed counts', async () => {
    const repo = await setup();
    const first = await repo.startOrResumeSession();
    await repo.addShot(first, 'made');
    await repo.addShot(first, 'missed');
    await repo.addShot(first, 'missed');
    await repo.undoLastShot(first);
    await repo.endSession(first);
    const second = await repo.startOrResumeSession();
    const list = await repo.listSessions(10);
    expect(list.map((s) => s.id)).toEqual([second, first]);
    expect(list[1]).toMatchObject({ made: 1, missed: 1 });
    expect(list[0]).toMatchObject({ made: 0, missed: 0, endedAt: null });
  });

  it('lists made and missed shots taken within a time window, oldest first', async () => {
    const { sqlite, db, migrationDb } = openDb();
    await runMigrations(migrationDb, migrations);
    const repo = createShootingRepository(db as never);
    const session = await repo.startOrResumeSession();
    const insert = sqlite.prepare(
      'INSERT INTO shot (id, session_id, taken_at, result, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    const at = (hour: number) => `2026-01-05T${String(hour).padStart(2, '0')}:00:00.000Z`;
    insert.run('late', session, at(11), 'missed', at(11), at(11), null);
    insert.run('first', session, at(8), 'made', at(8), at(8), null);
    insert.run('before', session, at(7), 'made', at(7), at(7), null);
    insert.run('uncertain', session, at(9), 'uncertain', at(9), at(9), null);
    insert.run('undone', session, at(10), 'made', at(10), at(10), at(10));
    insert.run('at-end', session, at(12), 'made', at(12), at(12), null);

    // The start of the window is included and the end is not; unresolved and undone shots do not count.
    expect(await repo.shotsBetween(at(8), at(12))).toEqual([
      { takenAt: at(8) },
      { takenAt: at(11) },
    ]);
    expect(await repo.shotsBetween(at(13), at(14))).toEqual([]);

    // Shots recorded through the repository are found by an ISO window around now.
    const before = Date.now();
    await repo.addShot(session, 'made');
    const recent = await repo.shotsBetween(
      new Date(before - 1000).toISOString(),
      new Date(Date.now() + 1000).toISOString(),
    );
    expect(recent).toHaveLength(1);
  });
});

describe('shot zones', () => {
  it('stores an optional zone with each shot and returns it in order', async () => {
    const repo = await setup();
    const id = await repo.startOrResumeSession();
    await repo.addShot(id, 'made', 'paint');
    await repo.addShot(id, 'missed');
    await repo.addShot(id, 'made', null);
    await repo.addShot(id, 'missed', 'corner_three');
    const session = await repo.getSession(id);
    expect(session?.results).toEqual(['made', 'missed', 'made', 'missed']);
    expect(session?.shots).toEqual([
      { result: 'made', zone: 'paint' },
      { result: 'missed', zone: null },
      { result: 'made', zone: null },
      { result: 'missed', zone: 'corner_three' },
    ]);
    await repo.undoLastShot(id);
    expect((await repo.getSession(id))?.shots).toHaveLength(3);
  });

  it('lets the database store every zone the app offers', async () => {
    // Guards the CHECK list in migration 6 against drifting from SHOT_ZONES.
    const repo = await setup();
    const id = await repo.startOrResumeSession();
    for (const zone of SHOT_ZONES) await repo.addShot(id, 'made', zone);
    expect((await repo.getSession(id))?.shots.map((s) => s.zone)).toEqual([...SHOT_ZONES]);
  });

  it('lets the database refuse a zone it does not know', async () => {
    const repo = await setup();
    const id = await repo.startOrResumeSession();
    await expect(repo.addShot(id, 'made', 'baseline' as never)).rejects.toThrow(/CHECK/);
  });
});

describe('migration v5 -> v6', () => {
  it('keeps existing shots, with no zone', async () => {
    const { sqlite, db, migrationDb } = openDb();
    await runMigrations(
      migrationDb,
      migrations.filter((m) => m.version <= 5),
    );
    const repo = createShootingRepository(db as never);
    const id = await repo.startOrResumeSession();
    sqlite
      .prepare(
        'INSERT INTO shot (id, session_id, taken_at, result, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run('old', id, '2026-01-01T10:00:00.000Z', 'made', 'x', 'x');

    await runMigrations(migrationDb, migrations);

    expect((await repo.getSession(id))?.shots).toEqual([{ result: 'made', zone: null }]);
  });
});

describe('migration v1 -> v2', () => {
  it('closes sessions left open by M0 and then allows exactly one open session', async () => {
    const { sqlite, db, migrationDb } = openDb();
    await runMigrations(
      migrationDb,
      migrations.filter((m) => m.version === 1),
    );
    const insert = sqlite.prepare(
      'INSERT INTO shooting_session (id, started_at, created_at, updated_at) VALUES (?, ?, ?, ?)',
    );
    insert.run(
      'old-1',
      '2026-01-01T10:00:00.000Z',
      '2026-01-01T10:00:00.000Z',
      '2026-01-01T10:30:00.000Z',
    );
    insert.run(
      'old-2',
      '2026-01-02T10:00:00.000Z',
      '2026-01-02T10:00:00.000Z',
      '2026-01-02T10:45:00.000Z',
    );

    await runMigrations(migrationDb, migrations);

    const repo = createShootingRepository(db as never);
    expect(await repo.getActiveSessionId()).toBeNull();
    const closed = sqlite
      .prepare('SELECT id, ended_at FROM shooting_session ORDER BY id')
      .all() as { id: string; ended_at: string }[];
    expect(closed).toEqual([
      { id: 'old-1', ended_at: '2026-01-01T10:30:00.000Z' },
      { id: 'old-2', ended_at: '2026-01-02T10:45:00.000Z' },
    ]);

    const fresh = await repo.startOrResumeSession();
    expect(await repo.startOrResumeSession()).toBe(fresh);
  });
});
