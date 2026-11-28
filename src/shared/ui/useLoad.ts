import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';

export type LoadState<T> =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: T };

/**
 * Loads data whenever the screen gains focus, and again when the app comes back from the
 * background while the screen is focused (a phone left on Home overnight shows today, not
 * yesterday). `reload` refreshes after a change without flashing a spinner.
 */
export function useLoad<T>(load: () => Promise<T>): { state: LoadState<T>; reload: () => void } {
  const [state, setState] = useState<LoadState<T>>({ status: 'loading' });
  const [version, setVersion] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      load()
        .then((data) => active && setState({ status: 'ready', data }))
        .catch(() => active && setState({ status: 'error' }));
      return () => {
        active = false;
      };
      // `version` re-runs the load on demand.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load, version]),
  );

  const reload = useCallback(() => setVersion((v) => v + 1), []);

  // Only a return from the background reloads. 'inactive' on its own (iOS: the notification shade,
  // the app switcher, a call banner) is a brief interruption, so inactive -> active does not reload;
  // background -> inactive -> active still does, once. The load above already ran on focus, so the
  // screen is never loaded twice when it opens. The listener goes when focus does.
  useFocusEffect(
    useCallback(() => {
      let wasInBackground = AppState.currentState === 'background';
      const subscription = AppState.addEventListener('change', (next) => {
        if (next === 'background') {
          wasInBackground = true;
        } else if (next === 'active' && wasInBackground) {
          wasInBackground = false;
          reload();
        }
      });
      return () => subscription.remove();
    }, [reload]),
  );

  return { state, reload };
}
