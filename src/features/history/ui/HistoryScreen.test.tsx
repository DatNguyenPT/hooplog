import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import type { HistoryRepository } from '@/features/history/data/historyRepository';
import type { HistoryEntry, HistoryPage } from '@/features/history/domain/history';
import '@/shared/i18n';
import { HistoryScreen } from './HistoryScreen';

const mockRepo: jest.Mocked<HistoryRepository> = { listPage: jest.fn() };
const mockPush = jest.fn();

jest.mock('@/features/history/data/historyRepository', () => ({
  useHistoryRepository: () => mockRepo,
}));

/** Bumping this re-runs the focus effects, as coming back to the screen does. */
const mockFocusBumps = new Set<() => void>();
const mockFocus = { refocus: () => mockFocusBumps.forEach((bump) => bump()) };

jest.mock('expo-router', () => {
  const { useEffect, useState } = jest.requireActual('react');
  return {
    router: { push: (...args: unknown[]) => mockPush(...args) },
    useFocusEffect: (effect: () => void) => {
      const [focus, setFocus] = useState(0);
      useEffect(() => {
        const bump = () => setFocus((n: number) => n + 1);
        mockFocusBumps.add(bump);
        return () => {
          mockFocusBumps.delete(bump);
        };
      }, []);
      useEffect(effect, [effect, focus]);
    },
  };
});

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));

/** Local times on 2 May 2025, a year that is never "today" or "yesterday". */
const at = (day: number, hour: number) => new Date(2025, 4, day, hour).toISOString();

const shooting = (id: string, startedAt: string, made = 7, attempts = 10): HistoryEntry => ({
  kind: 'shooting',
  id,
  startedAt,
  endedAt: startedAt,
  made,
  attempts,
});
const workout = (id: string, startedAt: string, exercises = 3, sets = 9): HistoryEntry => ({
  kind: 'workout',
  id,
  startedAt,
  endedAt: startedAt,
  exercises,
  sets,
});
const page = (entries: HistoryEntry[], more = false): HistoryPage => {
  const last = entries[entries.length - 1];
  return {
    entries,
    nextCursor: more && last ? { startedAt: last.startedAt, id: last.id } : null,
  };
};

beforeEach(() => {
  // RNTL waits run outside act(); React logs a harmless notice for our promise-driven state updates.
  const consoleError = console.error;
  jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    if (String(args[0]).includes('not configured to support act')) return;
    consoleError(...args);
  });
  jest.clearAllMocks();
  mockRepo.listPage.mockReset();
});

afterEach(() => jest.restoreAllMocks());

describe('HistoryScreen', () => {
  it('shows a loading indicator, then the sessions grouped by day', async () => {
    let resolve!: (value: HistoryPage) => void;
    mockRepo.listPage.mockReturnValue(new Promise((r) => (resolve = r)));
    await render(<HistoryScreen />);
    expect(screen.getByLabelText('Loading…')).toBeTruthy();

    await act(async () =>
      resolve(page([workout('w1', at(3, 18)), shooting('s1', at(3, 9)), shooting('s0', at(1, 9))])),
    );
    expect(mockRepo.listPage).toHaveBeenCalledWith({ filter: 'all', limit: 30 });
    const headers = screen.getAllByRole('header').map((h) => h.props.children);
    expect(headers).toEqual([
      'History',
      expect.stringMatching(/May 3/),
      expect.stringMatching(/May 1/),
    ]);
    expect(screen.getAllByText('7 / 10 made')).toHaveLength(2);
    expect(screen.getAllByText('70%')).toHaveLength(2);
    expect(screen.getByText('3 exercises, 9 sets')).toBeTruthy();
  });

  it('names one exercise and one set in the singular, and marks an open session', async () => {
    mockRepo.listPage.mockResolvedValue(
      page([
        { ...workout('w1', at(3, 18), 1, 1) },
        { ...shooting('s1', at(3, 9), 0, 0), endedAt: null },
      ]),
    );
    await render(<HistoryScreen />);
    expect(await screen.findByText('1 exercise, 1 set')).toBeTruthy();
    expect(screen.getByText('In progress')).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
  });

  it('labels today and yesterday by name', async () => {
    const now = new Date();
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12);
    mockRepo.listPage.mockResolvedValue(
      page([shooting('a', now.toISOString()), shooting('b', yesterday.toISOString())]),
    );
    await render(<HistoryScreen />);
    expect(await screen.findByText('Today')).toBeTruthy();
    expect(screen.getByText('Yesterday')).toBeTruthy();
  });

  it('opens a session or a workout when its row is tapped', async () => {
    mockRepo.listPage.mockResolvedValue(page([workout('w1', at(3, 18)), shooting('s1', at(3, 9))]));
    await render(<HistoryScreen />);
    await fireEvent.press(await screen.findByLabelText(/^Shooting, .*, 7 \/ 10 made, FG% 70%$/));
    expect(mockPush).toHaveBeenCalledWith('/shooting/s1');
    await fireEvent.press(screen.getByLabelText(/^Workout, .*, 3 exercises, 9 sets$/));
    expect(mockPush).toHaveBeenCalledWith('/workout/w1');
  });

  it('shows the empty state when nothing is logged', async () => {
    mockRepo.listPage.mockResolvedValue(page([]));
    await render(<HistoryScreen />);

    expect(await screen.findByText('Nothing logged yet')).toBeTruthy();
    expect(screen.queryByLabelText('Load more')).toBeNull();
  });

  it('shows the error state and retries', async () => {
    mockRepo.listPage.mockRejectedValueOnce(new Error('boom'));
    mockRepo.listPage.mockResolvedValue(page([shooting('s1', at(3, 9))]));
    await render(<HistoryScreen />);
    expect(await screen.findByText('Something went wrong.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Try again'));
    expect(await screen.findByText('7 / 10 made')).toBeTruthy();
  });

  it('filters to shooting or workouts with radio chips, with an empty state per filter', async () => {
    mockRepo.listPage.mockImplementation(async ({ filter }) =>
      filter === 'workout' ? page([]) : page([shooting('s1', at(3, 9))]),
    );
    await render(<HistoryScreen />);
    expect(await screen.findByText('7 / 10 made')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'All' })).toBeSelected();

    await fireEvent.press(screen.getByRole('radio', { name: 'Workouts' }));
    expect(await screen.findByText('No workouts yet')).toBeTruthy();
    expect(mockRepo.listPage).toHaveBeenLastCalledWith({ filter: 'workout', limit: 30 });
    expect(screen.getByRole('radio', { name: 'Workouts' })).toBeSelected();
    expect(screen.getByRole('radio', { name: 'All' })).not.toBeSelected();

    await fireEvent.press(screen.getByRole('radio', { name: 'Shooting' }));
    expect(await screen.findByText('7 / 10 made')).toBeTruthy();
    expect(mockRepo.listPage).toHaveBeenLastCalledWith({ filter: 'shooting', limit: 30 });
  });

  it('loads the next page after the last row shown, then hides Load more at the end', async () => {
    mockRepo.listPage.mockImplementation(async ({ after }) =>
      after
        ? page([workout('w0', at(1, 8))])
        : page([shooting('s2', at(3, 9)), shooting('s1', at(2, 9))], true),
    );
    await render(<HistoryScreen />);
    await fireEvent.press(await screen.findByLabelText('Load more'));
    expect(await screen.findByText('3 exercises, 9 sets')).toBeTruthy();
    expect(mockRepo.listPage).toHaveBeenLastCalledWith({
      filter: 'all',
      limit: 30,
      after: { startedAt: at(2, 9), id: 's1' },
    });
    expect(screen.getAllByText('7 / 10 made')).toHaveLength(2);
    expect(screen.queryByLabelText('Load more')).toBeNull();
  });

  it('reloads as many rows as were shown when the screen is focused again', async () => {
    const first = Array.from({ length: 30 }, (_, i) => shooting(`s${i}`, at(3, 23 - i / 2)));
    mockRepo.listPage.mockImplementation(async ({ after }) =>
      after ? page([workout('w0', at(1, 8))], true) : page(first, true),
    );
    await render(<HistoryScreen />);
    await fireEvent.press(await screen.findByLabelText('Load more'));
    // The list virtualizes, so the 31st row may not be drawn; wait for the page to have landed.
    await waitFor(() => expect(mockRepo.listPage).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByLabelText('Load more')).toBeEnabled());

    await act(async () => mockFocus.refocus());
    await waitFor(() =>
      expect(mockRepo.listPage).toHaveBeenLastCalledWith({ filter: 'all', limit: 31 }),
    );
  });

  it('drops a Load more page that comes back after the filter changed', async () => {
    let resolveMore: (p: HistoryPage) => void = () => {};
    mockRepo.listPage.mockImplementation(({ filter, after }) => {
      if (after) return new Promise<HistoryPage>((resolve) => (resolveMore = resolve));
      return Promise.resolve(
        filter === 'all'
          ? page([shooting('s2', at(3, 9)), shooting('s1', at(2, 9))], true)
          : page([shooting('only', at(4, 9), 1, 4)]),
      );
    });
    await render(<HistoryScreen />);
    await fireEvent.press(await screen.findByLabelText('Load more'));
    await fireEvent.press(screen.getByRole('radio', { name: 'Shooting' }));
    expect(await screen.findByText('1 / 4 made')).toBeTruthy();

    await act(async () => resolveMore(page([workout('late', at(1, 8))])));
    expect(screen.queryByText('3 exercises, 9 sets')).toBeNull();

    // The stale page must not stretch how many rows the shooting list reloads.
    await act(async () => mockFocus.refocus());
    await waitFor(() =>
      expect(mockRepo.listPage).toHaveBeenLastCalledWith({ filter: 'shooting', limit: 30 }),
    );
  });

  it('keeps the rows and offers Load more again when loading more fails', async () => {
    mockRepo.listPage.mockImplementation(async ({ after }) => {
      if (after) throw new Error('boom');
      return page([shooting('s1', at(3, 9))], true);
    });
    await render(<HistoryScreen />);
    await fireEvent.press(await screen.findByLabelText('Load more'));
    expect(await screen.findByText('Could not load more sessions. Please try again.')).toBeTruthy();
    expect(screen.getByText('7 / 10 made')).toBeTruthy();
    await waitFor(() => expect(screen.getByLabelText('Load more')).toBeEnabled());
  });
});
