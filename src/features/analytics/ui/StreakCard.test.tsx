import { act, fireEvent, render, screen } from '@testing-library/react-native';

import '@/shared/i18n';
import type { AnalyticsRepository } from '../data/analyticsRepository';
import { streakWindowStart } from '../domain/streak';
import { StreakCard } from './StreakCard';

const mockRepo: jest.Mocked<AnalyticsRepository> = {
  inputsBetween: jest.fn(),
  zonedShotsBetween: jest.fn(),
  sessionResults: jest.fn(),
  liftBests: jest.fn(),
  activityTimesSince: jest.fn(),
};

jest.mock('../data/analyticsRepository', () => ({
  useAnalyticsRepository: () => mockRepo,
}));

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useFocusEffect: (effect: () => void) => useEffect(effect, [effect]) };
});

/** Local time, like the player's clock. */
const at = (year: number, month: number, day: number, hour = 18) =>
  new Date(year, month - 1, day, hour).toISOString();
/** "Now" is Wednesday 7 January 2026 at noon; the week began on Monday 5 January. */
const NOW = new Date(2026, 0, 7, 12, 0);

const activeDots = () =>
  screen.queryAllByTestId('streak-dot-active', { includeHiddenElements: true });

beforeEach(() => {
  // Only Date is faked, so the timers React Native Testing Library waits on keep working.
  jest.useFakeTimers({
    now: NOW,
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });
  // RNTL waits run outside act(); React logs a harmless notice for our promise-driven state updates.
  const consoleError = console.error;
  jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    if (String(args[0]).includes('not configured to support act')) return;
    consoleError(...args);
  });
  jest.clearAllMocks();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('StreakCard', () => {
  it('shows nothing while loading, then reads the logs of the streak window', async () => {
    let resolve!: (value: string[]) => void;
    mockRepo.activityTimesSince.mockReturnValue(new Promise<string[]>((r) => (resolve = r)));
    await render(<StreakCard />);
    expect(screen.toJSON()).toBeNull();
    expect(mockRepo.activityTimesSince).toHaveBeenCalledWith(streakWindowStart(NOW).toISOString());
    await act(async () => resolve([at(2026, 1, 7)]));
    expect(await screen.findByText('1-day streak')).toBeTruthy();
  });

  it('encourages a first session when nothing was ever logged, without a wall of zeros', async () => {
    mockRepo.activityTimesSince.mockResolvedValue([]);
    await render(<StreakCard />);
    expect(
      await screen.findByText('Log a shot or a set today to start your first streak.'),
    ).toBeTruthy();
    expect(screen.getByText('Training streak')).toBeTruthy();
    expect(screen.queryByText(/streak right now|Best:|this week/)).toBeNull();
    expect(screen.queryByLabelText(/^Last 7 days/)).toBeNull();
  });

  it('shows a streak that includes today', async () => {
    mockRepo.activityTimesSince.mockResolvedValue([
      at(2026, 1, 5),
      at(2026, 1, 6),
      at(2026, 1, 7, 9),
      at(2026, 1, 7, 10),
    ]);
    await render(<StreakCard />);
    expect(await screen.findByText('3-day streak')).toBeTruthy();
    expect(screen.getByText('You trained today. Nice work!')).toBeTruthy();
    expect(screen.getByText('Best: 3 days')).toBeTruthy();
    expect(screen.getByText('3 of 7 days this week')).toBeTruthy();
    expect(screen.getByLabelText('Last 7 days: trained on 3 days, Mon, Tue, Today')).toBeTruthy();
    expect(activeDots()).toHaveLength(3);
  });

  it('keeps a streak from yesterday alive until today ends', async () => {
    mockRepo.activityTimesSince.mockResolvedValue([
      at(2025, 12, 31),
      at(2026, 1, 5),
      at(2026, 1, 6),
    ]);
    await render(<StreakCard />);
    expect(await screen.findByText('2-day streak')).toBeTruthy();
    expect(screen.getByText('Train today to keep it going.')).toBeTruthy();
    expect(screen.getByText('Best: 2 days')).toBeTruthy();
    expect(screen.getByText('2 of 7 days this week')).toBeTruthy();
    // 31 December is more than 7 days ago, so it is not on the strip.
    expect(screen.getByLabelText('Last 7 days: trained on 2 days, Mon, Tue')).toBeTruthy();
    expect(activeDots()).toHaveLength(2);
  });

  it('shows a broken streak with the best one kept', async () => {
    mockRepo.activityTimesSince.mockResolvedValue([
      at(2025, 12, 29),
      at(2025, 12, 30),
      at(2025, 12, 31),
      at(2026, 1, 1),
      at(2026, 1, 2),
    ]);
    await render(<StreakCard />);
    expect(await screen.findByText('No streak right now')).toBeTruthy();
    expect(screen.getByText('Train today to start a new one.')).toBeTruthy();
    expect(screen.getByText('Best: 5 days')).toBeTruthy();
    expect(screen.getByText('0 of 7 days this week')).toBeTruthy();
    expect(screen.getByLabelText('Last 7 days: trained on 2 days, Thu, Fri')).toBeTruthy();
    expect(screen.queryByText(/-day streak/)).toBeNull();
  });

  it('says so when the last 7 days had no training at all', async () => {
    mockRepo.activityTimesSince.mockResolvedValue([at(2025, 12, 1)]);
    await render(<StreakCard />);
    expect(await screen.findByText('No streak right now')).toBeTruthy();
    expect(screen.getByText('Best: 1 day')).toBeTruthy();
    expect(screen.getByLabelText('Last 7 days: no training')).toBeTruthy();
    expect(activeDots()).toHaveLength(0);
  });

  it('shows an inline error that can be retried', async () => {
    mockRepo.activityTimesSince.mockRejectedValueOnce(new Error('locked'));
    mockRepo.activityTimesSince.mockResolvedValue([at(2026, 1, 7)]);
    await render(<StreakCard />);
    expect(await screen.findByText('Could not load your streak.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Try again'));
    expect(await screen.findByText('1-day streak')).toBeTruthy();
    expect(screen.queryByText('Could not load your streak.')).toBeNull();
  });
});
