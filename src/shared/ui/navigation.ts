import { router } from 'expo-router';

/**
 * Leaves a screen to the one it was opened from (Home or History), or to Home when there is
 * nothing to go back to, for example when the app was opened straight onto it.
 */
export function goBackOrHome(): void {
  if (router.canGoBack()) router.back();
  else router.dismissTo('/');
}
