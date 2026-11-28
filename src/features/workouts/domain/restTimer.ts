/**
 * Rest between sets. The timer runs on a wall-clock end time (`endsAt`, epoch milliseconds), not on
 * counted ticks, so it stays right after the app was in the background or re-rendered late.
 */

export const REST_PRESETS_S = [30, 60, 90, 120] as const;
export const DEFAULT_REST_S = 60;
export const MIN_REST_S = 15;
export const MAX_REST_S = 600;
export const REST_STEP_S = 15;

/** A rest length in whole seconds within 15 s to 10 min. */
export function clampRest(seconds: number): number {
  if (!Number.isFinite(seconds)) return DEFAULT_REST_S;
  return Math.min(MAX_REST_S, Math.max(MIN_REST_S, Math.round(seconds)));
}

/** The rest length after a -15 s / +15 s tap, kept within the limits. */
export function adjustRest(seconds: number, deltaS: number): number {
  return clampRest(seconds + deltaS);
}

/** When a rest of `lengthS` started at `startMs` ends. */
export function restEndsAt(startMs: number, lengthS: number): number {
  return startMs + clampRest(lengthS) * 1000;
}

/** Whole seconds left, rounded up so "0:01" shows until the very end; never below 0. */
export function remainingSeconds(endsAt: number, now: number): number {
  return Math.max(0, Math.ceil((endsAt - now) / 1000));
}

/**
 * Moves a running rest's end by `deltaS`: what is left grows or shrinks by that much, never below
 * nothing (the rest is then over) and never above the longest rest.
 */
export function shiftEndsAt(endsAt: number, now: number, deltaS: number): number {
  const leftMs = Math.max(0, endsAt - now) + deltaS * 1000;
  return now + Math.min(MAX_REST_S * 1000, Math.max(0, leftMs));
}

/** `mm:ss`, for example `01:30`; `10:00` at most for a rest. */
export function formatRestClock(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const minutes = String(Math.floor(s / 60)).padStart(2, '0');
  const seconds = String(s % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}
