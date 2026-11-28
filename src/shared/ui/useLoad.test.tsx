import { AppState, type AppStateStatus } from 'react-native';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useLoad } from './useLoad';

/** Focus is simulated by mounting: a focused screen is a mounted one, blur is unmount. */
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useFocusEffect: (effect: () => void) => useEffect(effect, [effect]) };
});

let listeners: ((state: AppStateStatus) => void)[] = [];
const remove = jest.fn();
let added = 0;

beforeEach(() => {
  listeners = [];
  remove.mockClear();
  added = 0;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    added += 1;
    listeners.push(handler as (state: AppStateStatus) => void);
    return {
      remove: () => {
        remove();
        listeners = listeners.filter((l) => l !== handler);
      },
    };
  });
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
});

afterEach(() => jest.restoreAllMocks());

const appBecomes = async (state: AppStateStatus) => {
  await act(async () => {
    for (const listener of listeners) listener(state);
  });
};

describe('useLoad', () => {
  it('loads once when the screen opens, then shows the data', async () => {
    const load = jest.fn().mockResolvedValue('today');
    const { result } = await renderHook(() => useLoad(load));
    await waitFor(() => expect(result.current.state).toEqual({ status: 'ready', data: 'today' }));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('loads again when the app comes back to the foreground, without a spinner', async () => {
    const load = jest.fn().mockResolvedValueOnce('yesterday').mockResolvedValue('today');
    const { result } = await renderHook(() => useLoad(load));
    await waitFor(() => expect(result.current.state.status).toBe('ready'));

    await appBecomes('background');
    expect(load).toHaveBeenCalledTimes(1);
    await appBecomes('active');
    expect(result.current.state).not.toEqual({ status: 'loading' });
    await waitFor(() => expect(result.current.state).toEqual({ status: 'ready', data: 'today' }));
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('does not reload after a brief inactive spell, nor for a repeated active event', async () => {
    const load = jest.fn().mockResolvedValue('x');
    await renderHook(() => useLoad(load));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    await appBecomes('active');
    await appBecomes('inactive');
    await appBecomes('active');
    await act(async () => {});
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('reloads once for background, inactive, active, and again only after the next background', async () => {
    const load = jest.fn().mockResolvedValue('x');
    await renderHook(() => useLoad(load));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    await appBecomes('background');
    await appBecomes('inactive');
    await appBecomes('active');
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    await appBecomes('inactive');
    await appBecomes('active');
    await act(async () => {});
    expect(load).toHaveBeenCalledTimes(2);
    await appBecomes('background');
    await appBecomes('active');
    await waitFor(() => expect(load).toHaveBeenCalledTimes(3));
  });

  it('stops listening when the screen loses focus', async () => {
    const load = jest.fn().mockResolvedValue('x');
    const { unmount } = await renderHook(() => useLoad(load));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    expect(listeners).toHaveLength(1);
    await act(async () => {
      await unmount();
    });
    expect(remove).toHaveBeenCalledTimes(1);
    expect(listeners).toHaveLength(0);
    await appBecomes('background');
    await appBecomes('active');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps one listener across reloads', async () => {
    const load = jest.fn().mockResolvedValue('x');
    const { result } = await renderHook(() => useLoad(load));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    await act(async () => result.current.reload());
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    expect(listeners).toHaveLength(1);
    expect(added).toBe(1);
  });

  it('shows the error state when a foreground reload fails', async () => {
    const load = jest.fn().mockResolvedValueOnce('x').mockRejectedValue(new Error('boom'));
    const { result } = await renderHook(() => useLoad(load));
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    await appBecomes('background');
    await appBecomes('active');
    await waitFor(() => expect(result.current.state).toEqual({ status: 'error' }));
  });
});
