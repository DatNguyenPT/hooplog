import { Vibration } from 'react-native';

const BRIEF_MS = 400;

/**
 * One short buzz (Android: 400 ms; iOS uses its fixed length). A seam so tests can mock it and so
 * a haptics library could replace it later without touching screens. Android needs the VIBRATE
 * permission, which Expo's default Android manifest already declares.
 */
export function vibrateBriefly(): void {
  Vibration.vibrate(BRIEF_MS);
}
