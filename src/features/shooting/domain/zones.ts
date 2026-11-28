import { fieldGoalPercentage, type ShotResult } from './stats';

/**
 * Where on the court a shot was taken from. Optional: a shot with no zone is stored as null.
 * The order is the order the app lists them in, close to the basket first. The database CHECK
 * (migration 6) and the backup schema repeat this list.
 */
export const SHOT_ZONES = [
  'paint',
  'free_throw',
  'mid_range',
  'corner_three',
  'wing_three',
  'top_three',
] as const;

export type ShotZone = (typeof SHOT_ZONES)[number];

export const isShotZone = (value: unknown): value is ShotZone =>
  typeof value === 'string' && (SHOT_ZONES as readonly string[]).includes(value);

/** A shot as the zone breakdown reads it. */
export type ZonedShot = { result: ShotResult; zone: ShotZone | null };

export type ZoneStats = {
  /** null is the "no zone" bucket. */
  zone: ShotZone | null;
  made: number;
  missed: number;
  /** Resolved attempts: made + missed. */
  attempts: number;
  /** 0-100, never null here because only zones with attempts are listed. */
  fgPercentage: number;
};

/**
 * Made, missed and FG% per zone, in the order of `SHOT_ZONES`. Uncertain shots are left out, as in
 * every other stat, and a zone with no resolved attempt is not listed. Shots without a zone get a
 * last "no zone" entry, but only when at least one zoned shot exists: with no zones at all there
 * is nothing to break down, so the list is empty.
 */
export function summarizeByZone(shots: readonly ZonedShot[]): ZoneStats[] {
  const counts = new Map<ShotZone | null, { made: number; missed: number }>();
  for (const shot of shots) {
    if (shot.result === 'uncertain') continue;
    const entry = counts.get(shot.zone) ?? { made: 0, missed: 0 };
    entry[shot.result] += 1;
    counts.set(shot.zone, entry);
  }
  const zoned = SHOT_ZONES.filter((zone) => counts.has(zone));
  if (zoned.length === 0) return [];
  const order: (ShotZone | null)[] = counts.has(null) ? [...zoned, null] : zoned;
  return order.map((zone) => {
    const { made, missed } = counts.get(zone)!;
    return {
      zone,
      made,
      missed,
      attempts: made + missed,
      fgPercentage: fieldGoalPercentage({ made, missed })!,
    };
  });
}
