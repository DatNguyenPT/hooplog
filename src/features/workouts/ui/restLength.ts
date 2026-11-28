import { clampRest, DEFAULT_REST_S } from '../domain/restTimer';

/**
 * The rest length to start a timer with, held in memory so a timer can start the moment a set is
 * logged, without waiting for the database. The saved value (`profile.rest_seconds`) fills it when
 * the workout screen loads; a length the player picks in this app run wins over what was read,
 * so a read that raced a save cannot undo the newer choice. Writing it to the profile is the
 * caller's job (`RestTimer`'s `onLengthChange`).
 */
let chosenRestS: number | null = null;
let savedRestS: number | null = null;

export function getRestLength(): number {
  return chosenRestS ?? savedRestS ?? DEFAULT_REST_S;
}

/** The player picked a length (preset or -15 s / +15 s). Returns it clamped, as it should be saved. */
export function setRestLength(seconds: number): number {
  chosenRestS = clampRest(seconds);
  return chosenRestS;
}

/** What the profile holds; null when the player never picked one. */
export function rememberSavedRestLength(seconds: number | null): void {
  savedRestS = seconds === null ? null : clampRest(seconds);
}

/**
 * Back to a fresh app run: nothing picked, nothing read. Called when the player's data is replaced
 * (restore) or deleted, so the next timer starts from the profile as it now is, and by tests.
 */
export function resetRestLength(): void {
  chosenRestS = null;
  savedRestS = null;
}
