import { Alert } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import type { ShootingRepository } from '@/features/shooting/data/shootingRepository';
import type { ShotZone } from '@/features/shooting/domain/zones';
import '@/shared/i18n';
import { ShootingSession } from './ShootingSession';

const mockRepo: jest.Mocked<ShootingRepository> = {
  getActiveSessionId: jest.fn(),
  startOrResumeSession: jest.fn(),
  getSession: jest.fn(),
  addShot: jest.fn(),
  undoLastShot: jest.fn(),
  endSession: jest.fn(),
  deleteSession: jest.fn(),
  listSessions: jest.fn(),
  shotsBetween: jest.fn(),
};
const mockDismissTo = jest.fn();
const mockBack = jest.fn();
const mockCanGoBack = jest.fn(() => true);

jest.mock('@/features/shooting/data/shootingRepository', () => ({
  useShootingRepository: () => mockRepo,
}));

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    router: {
      dismissTo: (...args: unknown[]) => mockDismissTo(...args),
      back: () => mockBack(),
      canGoBack: () => mockCanGoBack(),
    },
    useLocalSearchParams: () => ({ id: 's1' }),
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));

const session = (
  results: ('made' | 'missed')[],
  zones: (ShotZone | null)[] = [],
  endedAt: string | null = null,
) => ({
  id: 's1',
  startedAt: '2026-05-01T10:00:00.000Z',
  endedAt,
  results,
  shots: results.map((result, i) => ({ result, zone: zones[i] ?? null })),
});

beforeEach(() => {
  // RNTL waits run outside act(); React logs a harmless notice for our promise-driven state updates.
  const consoleError = console.error;
  jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    if (String(args[0]).includes('not configured to support act')) return;
    consoleError(...args);
  });
  jest.clearAllMocks();
  mockRepo.addShot.mockResolvedValue();
  mockRepo.undoLastShot.mockResolvedValue();
  mockRepo.endSession.mockResolvedValue();
  mockRepo.deleteSession.mockResolvedValue();
  mockCanGoBack.mockReturnValue(true);
});

afterEach(() => jest.restoreAllMocks());

describe('ShootingSession screen', () => {
  it('shows a loading indicator, then the session stats', async () => {
    let resolve!: (value: ReturnType<typeof session>) => void;
    mockRepo.getSession.mockReturnValue(new Promise((r) => (resolve = r)));
    await render(<ShootingSession id="s1" />);
    expect(screen.getByLabelText('Loading…')).toBeTruthy();
    await act(async () => resolve(session(['made', 'missed', 'made'])));
    expect(await screen.findByText('67%')).toBeTruthy();
    expect(screen.getByText('2 / 3 made')).toBeTruthy();
    expect(screen.getByLabelText('Last shots, newest first: Made, Missed, Made')).toBeTruthy();
  });

  it('shows the error state when loading fails', async () => {
    mockRepo.getSession.mockRejectedValue(new Error('boom'));
    await render(<ShootingSession id="s1" />);
    expect(await screen.findByText('Something went wrong.')).toBeTruthy();
  });

  it('records Made and Undo through the repository', async () => {
    mockRepo.getSession.mockResolvedValue(session(['missed']));
    await render(<ShootingSession id="s1" />);
    fireEvent.press(await screen.findByLabelText('Made'));
    await waitFor(() => expect(mockRepo.addShot).toHaveBeenCalledWith('s1', 'made', null));
    fireEvent.press(screen.getByLabelText('Undo last shot'));
    await waitFor(() => expect(mockRepo.undoLastShot).toHaveBeenCalledWith('s1'));
  });

  it('shows an inline error when saving a shot fails', async () => {
    mockRepo.getSession.mockResolvedValue(session([]));
    mockRepo.addShot.mockRejectedValue(new Error('disk full'));
    await render(<ShootingSession id="s1" />);
    fireEvent.press(await screen.findByLabelText('Made'));
    expect(await screen.findByText('Could not save that. Please try again.')).toBeTruthy();
  });

  it('asks for confirmation before ending, then returns home', async () => {
    mockRepo.getSession.mockResolvedValue(session(['made']));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<ShootingSession id="s1" />);
    fireEvent.press(await screen.findByLabelText('End session'));
    expect(mockRepo.endSession).not.toHaveBeenCalled();
    const buttons = alert.mock.calls[0][2] ?? [];
    buttons.find((b) => b.style === 'destructive')?.onPress?.();
    await waitFor(() => expect(mockRepo.endSession).toHaveBeenCalledWith('s1'));
    await waitFor(() => expect(mockDismissTo).toHaveBeenCalledWith('/'));
  });
});

describe('ShootingSession shot zones', () => {
  const zone = (name: string) => screen.getByRole('radio', { name });

  it('starts on No zone, with only that chip selected', async () => {
    mockRepo.getSession.mockResolvedValue(session([]));
    await render(<ShootingSession id="s1" />);
    expect(await screen.findByLabelText('Shot zone for the next shots')).toBeTruthy();
    expect(zone('No zone')).toBeSelected();
    expect(zone('No zone')).toBeChecked();
    for (const name of ['Paint', 'Free throw', 'Mid-range', 'Corner 3', 'Wing 3', 'Top 3'])
      expect(zone(name)).not.toBeSelected();
  });

  it('keeps the chosen zone for the next shots until it is changed', async () => {
    mockRepo.getSession.mockResolvedValue(session(['missed']));
    await render(<ShootingSession id="s1" />);
    await screen.findByLabelText('Made');
    await fireEvent.press(zone('Corner 3'));
    expect(zone('Corner 3')).toBeSelected();
    expect(zone('No zone')).not.toBeSelected();

    await fireEvent.press(screen.getByLabelText('Made'));
    await waitFor(() =>
      expect(mockRepo.addShot).toHaveBeenLastCalledWith('s1', 'made', 'corner_three'),
    );
    await fireEvent.press(screen.getByLabelText('Missed'));
    await waitFor(() =>
      expect(mockRepo.addShot).toHaveBeenLastCalledWith('s1', 'missed', 'corner_three'),
    );
    // Undo removes the last shot and leaves the zone as chosen.
    await fireEvent.press(screen.getByLabelText('Undo last shot'));
    await waitFor(() => expect(mockRepo.undoLastShot).toHaveBeenCalledWith('s1'));
    expect(zone('Corner 3')).toBeSelected();

    await fireEvent.press(zone('No zone'));
    await fireEvent.press(screen.getByLabelText('Made'));
    await waitFor(() => expect(mockRepo.addShot).toHaveBeenLastCalledWith('s1', 'made', null));
    expect(mockRepo.addShot).toHaveBeenCalledTimes(3);
  });

  it('shows no zone breakdown while no shot has a zone', async () => {
    mockRepo.getSession.mockResolvedValue(session(['made', 'missed']));
    await render(<ShootingSession id="s1" />);
    await screen.findByLabelText('Made');
    expect(screen.queryByText('By zone')).toBeNull();
  });

  it('breaks the session down by zone once a shot has one', async () => {
    mockRepo.getSession.mockResolvedValue(
      session(['made', 'missed', 'made', 'missed'], ['paint', 'paint', 'top_three', null]),
    );
    await render(<ShootingSession id="s1" />);
    expect(await screen.findByText('By zone')).toBeTruthy();
    expect(screen.getByLabelText('Paint: 50%, 1 of 2 made')).toBeTruthy();
    expect(screen.getByLabelText('Top 3: 100%, 1 of 1 made')).toBeTruthy();
    expect(screen.getByLabelText('No zone: 0%, 0 of 1 made')).toBeTruthy();
  });

  it('shows the breakdown in the summary of an ended session, without the zone chips', async () => {
    mockRepo.getSession.mockResolvedValue(
      session(['made'], ['wing_three'], '2026-05-01T10:30:00.000Z'),
    );
    await render(<ShootingSession id="s1" />);
    expect(await screen.findByText('Session summary')).toBeTruthy();
    expect(screen.getByLabelText('Wing 3: 100%, 1 of 1 made')).toBeTruthy();
    expect(screen.queryByLabelText('Shot zone for the next shots')).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
  });
});

describe('ShootingSession layout', () => {
  it('scrolls the stats and keeps the shot buttons fixed below them', async () => {
    mockRepo.getSession.mockResolvedValue(session(['made', 'missed'], ['paint', 'paint']));
    await render(<ShootingSession id="s1" />);
    await screen.findByLabelText('Made');
    const stats = screen.getByTestId('session-stats');
    expect(within(stats).getByText('Shooting session')).toBeTruthy();
    expect(within(stats).getByText('By zone')).toBeTruthy();
    for (const label of [
      'Shot zone for the next shots',
      'Made',
      'Missed',
      'Undo last shot',
      'End session',
    ])
      expect(within(stats).queryByLabelText(label)).toBeNull();
    expect(screen.getByLabelText('Missed')).toBeTruthy();
  });

  it('keeps Done fixed below the scrolling summary of an ended session', async () => {
    mockRepo.getSession.mockResolvedValue(session(['made'], [], '2026-05-01T10:30:00.000Z'));
    await render(<ShootingSession id="s1" />);
    const stats = await screen.findByTestId('session-stats');
    expect(within(stats).getByText('Session summary')).toBeTruthy();
    expect(within(stats).queryByLabelText('Done')).toBeNull();
    expect(screen.getByLabelText('Done')).toBeTruthy();
  });
});

describe('ShootingSession summary: done and delete', () => {
  const ended = () => session(['made', 'missed'], [], '2026-05-01T10:30:00.000Z');

  it('goes back to where it was opened from on Done, or home when there is nothing behind', async () => {
    mockRepo.getSession.mockResolvedValue(ended());
    await render(<ShootingSession id="s1" />);
    await fireEvent.press(await screen.findByLabelText('Done'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    mockCanGoBack.mockReturnValue(false);
    await fireEvent.press(screen.getByLabelText('Done'));
    expect(mockDismissTo).toHaveBeenCalledWith('/');
  });

  it('offers no Delete while the session is open', async () => {
    mockRepo.getSession.mockResolvedValue(session(['made']));
    await render(<ShootingSession id="s1" />);
    await screen.findByLabelText('End session');
    expect(screen.queryByLabelText('Delete session')).toBeNull();
  });

  it('asks before deleting, and keeps the session on Cancel', async () => {
    mockRepo.getSession.mockResolvedValue(ended());
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<ShootingSession id="s1" />);
    await fireEvent.press(await screen.findByLabelText('Delete session'));
    expect(alert).toHaveBeenCalledWith(
      'Delete this session?',
      'Its shots leave your history, progress and streaks. This cannot be undone.',
      expect.any(Array),
    );
    const buttons = alert.mock.calls[0][2] ?? [];
    expect(buttons.map((b) => [b.text, b.style])).toEqual([
      ['Cancel', 'cancel'],
      ['Delete session', 'destructive'],
    ]);
    buttons.find((b) => b.style === 'cancel')?.onPress?.();
    expect(mockRepo.deleteSession).not.toHaveBeenCalled();
  });

  it('deletes on confirm, then goes back', async () => {
    mockRepo.getSession.mockResolvedValue(ended());
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<ShootingSession id="s1" />);
    await fireEvent.press(await screen.findByLabelText('Delete session'));
    const buttons = alert.mock.calls[0][2] ?? [];
    await act(async () => {
      buttons.find((b) => b.style === 'destructive')?.onPress?.();
    });
    await waitFor(() => expect(mockRepo.deleteSession).toHaveBeenCalledWith('s1'));
    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
  });

  it('goes back only once when two stacked dialogs are both confirmed', async () => {
    mockRepo.getSession.mockResolvedValue(ended());
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<ShootingSession id="s1" />);
    await fireEvent.press(await screen.findByLabelText('Delete session'));
    await fireEvent.press(screen.getByLabelText('Delete session'));
    expect(alert).toHaveBeenCalledTimes(2);
    await act(async () => {
      for (const call of alert.mock.calls) {
        (call[2] ?? []).find((b) => b.style === 'destructive')?.onPress?.();
      }
    });
    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
    expect(mockRepo.deleteSession).toHaveBeenCalledTimes(1);
    expect(mockDismissTo).not.toHaveBeenCalled();
  });

  it('stays and shows an error when deleting fails', async () => {
    mockRepo.getSession.mockResolvedValue(ended());
    mockRepo.deleteSession.mockRejectedValue(new Error('disk'));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<ShootingSession id="s1" />);
    await fireEvent.press(await screen.findByLabelText('Delete session'));
    const buttons = alert.mock.calls[0][2] ?? [];
    await act(async () => {
      buttons.find((b) => b.style === 'destructive')?.onPress?.();
    });
    expect(await screen.findByText('Could not delete the session. Please try again.')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockDismissTo).not.toHaveBeenCalled();

    // A failed attempt does not lock Delete: trying again works.
    mockRepo.deleteSession.mockResolvedValue();
    await act(async () => {
      buttons.find((b) => b.style === 'destructive')?.onPress?.();
    });
    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
  });
});
