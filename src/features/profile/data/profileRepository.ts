import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useMemo } from 'react';

import { newId, nowIso } from '@/shared/db/ids';
import { EMPTY_PROFILE, type Profile } from '../domain/profile';

export interface ProfileRepository {
  /** The player's profile. One that was never saved reads as empty: no name, welcome not done. */
  getProfile(): Promise<Profile>;
  /** Saves the name exactly as given (already validated); null removes it. */
  saveDisplayName(name: string | null): Promise<void>;
  /** Records the welcome step as done, with the name typed there (null for none). The first completion time is kept. */
  completeOnboarding(name: string | null): Promise<void>;
  /** Saves the rest length between sets, whole seconds already within 15 to 600 (`clampRest`). */
  saveRestSeconds(seconds: number): Promise<void>;
}

type ProfileRow = {
  display_name: string | null;
  onboarded_at: string | null;
  rest_seconds: number | null;
};

/**
 * Profile writes on one database, one after another. A write is a transaction (find or create the
 * row, then update it), and two at once would clash: expo-sqlite cannot open a transaction inside
 * another on the same connection, and both could find no row and insert one, which the one-profile
 * index (idx_one_profile) refuses. Rest-length taps (-15 s, -15 s) can arrive this close together.
 * Keyed by database because every screen builds its own repository.
 */
const writeQueues = new WeakMap<SQLiteDatabase, Promise<unknown>>();

function serialized(db: SQLiteDatabase, write: () => Promise<void>): Promise<void> {
  const previous = writeQueues.get(db) ?? Promise.resolve();
  // A failed write must not block the next one.
  const next = previous.catch(() => {}).then(write);
  writeQueues.set(db, next);
  return next;
}

export function createProfileRepository(db: SQLiteDatabase): ProfileRepository {
  /** The profile is a single row, created by the first write so that reading never writes. */
  const ensureRow = async (): Promise<string> => {
    const row = await db.getFirstAsync<{ id: string }>(
      'SELECT id FROM profile WHERE deleted_at IS NULL',
    );
    if (row) return row.id;
    const id = newId();
    const now = nowIso();
    await db.runAsync('INSERT INTO profile (id, created_at, updated_at) VALUES (?, ?, ?)', [
      id,
      now,
      now,
    ]);
    return id;
  };

  return {
    async getProfile() {
      const row = await db.getFirstAsync<ProfileRow>(
        'SELECT display_name, onboarded_at, rest_seconds FROM profile WHERE deleted_at IS NULL',
      );
      return row
        ? {
            displayName: row.display_name,
            onboardedAt: row.onboarded_at,
            restSeconds: row.rest_seconds,
          }
        : EMPTY_PROFILE;
    },

    async saveDisplayName(name) {
      await serialized(db, () =>
        db.withTransactionAsync(async () => {
          const id = await ensureRow();
          await db.runAsync('UPDATE profile SET display_name = ?, updated_at = ? WHERE id = ?', [
            name,
            nowIso(),
            id,
          ]);
        }),
      );
    },

    async completeOnboarding(name) {
      await serialized(db, () =>
        db.withTransactionAsync(async () => {
          const id = await ensureRow();
          const now = nowIso();
          await db.runAsync(
            'UPDATE profile SET display_name = ?, onboarded_at = COALESCE(onboarded_at, ?), updated_at = ? WHERE id = ?',
            [name, now, now, id],
          );
        }),
      );
    },

    async saveRestSeconds(seconds) {
      await serialized(db, () =>
        db.withTransactionAsync(async () => {
          const id = await ensureRow();
          await db.runAsync('UPDATE profile SET rest_seconds = ?, updated_at = ? WHERE id = ?', [
            seconds,
            nowIso(),
            id,
          ]);
        }),
      );
    },
  };
}

export function useProfileRepository(): ProfileRepository {
  const db = useSQLiteContext();
  return useMemo(() => createProfileRepository(db), [db]);
}
