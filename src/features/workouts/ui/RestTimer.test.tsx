import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { vibrateBriefly } from '@/shared/device/vibration';
import '@/shared/i18n';
import {
  getRestLength,
  rememberSavedRestLength,
  resetRestLength,
  setRestLength,
} from './restLength';
import { RestTimer } from './RestTimer';

jest.mock('@/shared/device/vibration', () => ({ vibrateBriefly: jest.fn() }));

const T0 = new Date('2026-11-28T10:00:00.000Z');
const onDismiss = jest.fn();

const advance = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};
const clock = () => screen.getByRole('timer');

beforeEach(() => {
  jest.useFakeTimers({ now: T0 });
  jest.clearAllMocks();
  resetRestLength();
  setRestLength(60);
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const onLengthChange = jest.fn();
const start = () =>
  render(
    <RestTimer startedAt={Date.now()} onDismiss={onDismiss} onLengthChange={onLengthChange} />,
  );

describe('RestTimer', () => {
  it('starts at the chosen length with a readable label, then counts down', async () => {
    await start();
    expect(clock()).toHaveTextContent('01:00');
    expect(screen.getByLabelText('Rest, 60 seconds left')).toBeTruthy();
    expect(screen.getByText('Rest length 01:00')).toBeTruthy();
    expect(screen.getByLabelText('Rest for 60 seconds')).toBeSelected();

    await advance(1000);
    expect(clock()).toHaveTextContent('00:59');
    await advance(58_000);
    expect(screen.getByLabelText('Rest, 1 second left')).toBeTruthy();
    expect(vibrateBriefly).not.toHaveBeenCalled();
    expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled();
  });

  it('vibrates once, announces once and shows the done state at zero', async () => {
    await start();
    await advance(60_000);
    expect(screen.getByText('Rest done')).toBeTruthy();
    expect(screen.queryByRole('timer')).toBeNull();
    expect(vibrateBriefly).toHaveBeenCalledTimes(1);
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledTimes(1);
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(
      'Rest done. Time for your next set.',
    );
    // The timer stops: nothing else happens later.
    await advance(10_000);
    expect(vibrateBriefly).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByLabelText('Close'));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('follows the wall clock, not the number of ticks (app in the background)', async () => {
    await start();
    // The JS timers were paused while the clock moved on 45 s.
    await act(async () => {
      jest.setSystemTime(T0.getTime() + 45_000);
    });
    await advance(250);
    expect(clock()).toHaveTextContent('00:15');
    await act(async () => {
      jest.setSystemTime(T0.getTime() + 5 * 60_000);
    });
    await advance(250);
    expect(screen.getByText('Rest done')).toBeTruthy();
    expect(vibrateBriefly).toHaveBeenCalledTimes(1);
  });

  it('restarts from a tapped preset and remembers it', async () => {
    await start();
    await advance(10_000);
    await fireEvent.press(screen.getByLabelText('Rest for 90 seconds'));
    expect(clock()).toHaveTextContent('01:30');
    expect(screen.getByLabelText('Rest for 90 seconds')).toBeSelected();
    expect(screen.getByLabelText('Rest for 60 seconds')).not.toBeSelected();
    expect(getRestLength()).toBe(90);
    await advance(30_000);
    expect(clock()).toHaveTextContent('01:00');
  });

  it('adds and removes 15 seconds from the running rest and the remembered length', async () => {
    await start();
    await advance(10_000);
    await fireEvent.press(screen.getByLabelText('15 seconds more'));
    expect(clock()).toHaveTextContent('01:05');
    expect(screen.getByText('Rest length 01:15')).toBeTruthy();
    expect(getRestLength()).toBe(75);

    await fireEvent.press(screen.getByLabelText('15 seconds less'));
    await fireEvent.press(screen.getByLabelText('15 seconds less'));
    expect(clock()).toHaveTextContent('00:35');
    expect(getRestLength()).toBe(45);
  });

  it('keeps the length between 15 seconds and 10 minutes', async () => {
    setRestLength(15);
    await start();
    await fireEvent.press(screen.getByLabelText('15 seconds less'));
    expect(screen.getByText('Rest length 00:15')).toBeTruthy();
    expect(getRestLength()).toBe(15);
  });

  it('never goes above 10 minutes', async () => {
    setRestLength(600);
    await start();
    expect(clock()).toHaveTextContent('10:00');
    await fireEvent.press(screen.getByLabelText('15 seconds more'));
    expect(clock()).toHaveTextContent('10:00');
    expect(screen.getByText('Rest length 10:00')).toBeTruthy();
    expect(getRestLength()).toBe(600);
  });

  it('hands every picked length over to be saved, clamped', async () => {
    await start();
    expect(onLengthChange).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Rest for 120 seconds'));
    await fireEvent.press(screen.getByLabelText('15 seconds more'));
    expect(onLengthChange.mock.calls).toEqual([[120], [135]]);
  });

  it('starts from the saved length when nothing was picked in this app run', async () => {
    resetRestLength();
    rememberSavedRestLength(90);
    await start();
    expect(clock()).toHaveTextContent('01:30');
    expect(screen.getByLabelText('Rest for 90 seconds')).toBeSelected();
  });

  it('starts from 60 seconds when nothing was ever saved or picked', async () => {
    resetRestLength();
    rememberSavedRestLength(null);
    await start();
    expect(clock()).toHaveTextContent('01:00');
  });

  it('keeps a length picked in this app run over an older saved one read later', async () => {
    setRestLength(45);
    rememberSavedRestLength(120);
    expect(getRestLength()).toBe(45);
  });

  it('ends the rest when more is removed than is left', async () => {
    await start();
    await advance(50_000);
    await fireEvent.press(screen.getByLabelText('15 seconds less'));
    await advance(250);
    expect(screen.getByText('Rest done')).toBeTruthy();
    expect(vibrateBriefly).toHaveBeenCalledTimes(1);
  });

  it('skips the rest without vibrating', async () => {
    await start();
    await fireEvent.press(screen.getByLabelText('Skip rest'));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(vibrateBriefly).not.toHaveBeenCalled();
  });

  it('does not buzz again when mounted again after the rest ran out', async () => {
    const startedAt = Date.now();
    const { unmount } = await render(<RestTimer startedAt={startedAt} onDismiss={onDismiss} />);
    await advance(60_000);
    expect(vibrateBriefly).toHaveBeenCalledTimes(1);
    await act(async () => {
      await unmount();
    });
    // The screen reloads (for example after an error) and mounts the same rest again.
    await render(<RestTimer startedAt={startedAt} onDismiss={onDismiss} />);
    expect(screen.getByText('Rest done')).toBeTruthy();
    await advance(1000);
    expect(vibrateBriefly).toHaveBeenCalledTimes(1);
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledTimes(1);
  });

  it('stops ticking when it is unmounted', async () => {
    const { unmount } = await start();
    await act(async () => {
      await unmount();
    });
    // A tick left running would still reach zero and buzz.
    await advance(120_000);
    expect(vibrateBriefly).not.toHaveBeenCalled();
  });
});
