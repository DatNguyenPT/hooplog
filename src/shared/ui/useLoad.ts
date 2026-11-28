import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';

export type LoadState<T> =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: T };

/**
 * Loads data whenever the screen gains focus, and again when the app comes back to the
 * foreground while the screen is focused (a phone left on Home overnight shows today, not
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

  // Only a return from the background or inactive state reloads: the load above already ran on
  // focus, so the screen is never loaded twice when it opens. The listener goes when focus does.
  useFocusEffect(
    useCallback(() => {
      let last: string | null | undefined = AppState.currentState;
      const subscription = AppState.addEventListener('change', (next) => {
        if (next === 'active' && last !== 'active') reload();
        last = next;
      });
      return () => subscription.remove();
    }, [reload]),
  );

  return { state, reload };
}
