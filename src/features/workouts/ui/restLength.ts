import { clampRest, DEFAULT_REST_S } from '../domain/restTimer';

/**
 * The rest length the player chose last, kept for the rest of this app run only (memory, not
 * the database). Saving it across launches is a follow-up.
 */
let chosenRestS = DEFAULT_REST_S;

export function getRestLength(): number {
  return chosenRestS;
}

export function setRestLength(seconds: number): void {
  chosenRestS = clampRest(seconds);
}
