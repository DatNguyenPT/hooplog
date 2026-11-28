import { AccessibilityInfo, Alert } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import type { ProfileRepository } from '@/features/profile/data/profileRepository';
import type { ExerciseRepository } from '@/features/workouts/data/exerciseRepository';
import type { WorkoutDetail, WorkoutRepository } from '@/features/workouts/data/workoutRepository';
import type { Exercise } from '@/features/workouts/domain/exercise';
import { vibrateBriefly } from '@/shared/device/vibration';
import '@/shared/i18n';
import { resetRestLength, setRestLength } from './restLength';
import { WorkoutSession } from './WorkoutSession';

const mockRepo: jest.Mocked<WorkoutRepository> = {
  getActiveSessionId: jest.fn(),
  startOrResumeSession: jest.fn(),
  getSession: jest.fn(),
  addSet: jest.fn(),
  updateSet: jest.fn(),
  deleteSet: jest.fn(),
  endSession: jest.fn(),
  deleteSession: jest.fn(),
  listSessions: jest.fn(),
  setsBetween: jest.fn(),
  lastSetOf: jest.fn(),
};
const mockProfiles: jest.Mocked<ProfileRepository> = {
  getProfile: jest.fn(),
  saveDisplayName: jest.fn(),
  completeOnboarding: jest.fn(),
  saveRestSeconds: jest.fn(),
};
const mockExercises: jest.Mocked<ExerciseRepository> = {
  list: jest.fn(),
  get: jest.fn(),
  createCustom: jest.fn(),
  softDeleteCustom: jest.fn(),
};
const mockDismissTo = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();
const mockCanGoBack = jest.fn(() => true);

jest.mock('@/features/workouts/data/workoutRepository', () => ({
  useWorkoutRepository: () => mockRepo,
}));
jest.mock('@/features/workouts/data/exerciseRepository', () => ({
  useExerciseRepository: () => mockExercises,
}));
jest.mock('@/features/profile/data/profileRepository', () => ({
  useProfileRepository: () => mockProfiles,
}));

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    router: {
      dismissTo: (...args: unknown[]) => mockDismissTo(...args),
      push: (...args: unknown[]) => mockPush(...args),
      back: () => mockBack(),
      canGoBack: () => mockCanGoBack(),
    },
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});

jest.mock('@/shared/device/vibration', () => ({ vibrateBriefly: jest.fn() }));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));

const squat: Exercise = {
  id: 'ex-squat',
  name: 'squat',
  category: 'strength',
  measurementType: 'reps_weight',
  isBuiltin: true,
};
const plank: Exercise = {
  id: 'ex-plank',
  name: 'plank',
  category: 'core',
  measurementType: 'duration',
  isBuiltin: true,
};
const noSets = (over: Partial<WorkoutDetail> = {}): WorkoutDetail => ({
  id: 'w1',
  startedAt: '2026-05-01T10:00:00.000Z',
  endedAt: null,
  groups: [],
  ...over,
});
const squatSet = (id: string, reps: number, weightKg: number) => ({
  id,
  exerciseId: squat.id,
  loggedAt: '2026-05-01T10:05:00.000Z',
  reps,
  weightKg,
  durationS: null,
  distanceM: null,
});
const withSquats = (over: Partial<WorkoutDetail> = {}) =>
  noSets({
    groups: [{ exercise: squat, sets: [squatSet('s1', 5, 100), squatSet('s2', 5, 100)] }],
    ...over,
  });

beforeEach(() => {
  // RNTL waits run outside act(); React logs a harmless notice for our promise-driven state updates.
  const consoleError = console.error;
  jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    if (String(args[0]).includes('not configured to support act')) return;
    consoleError(...args);
  });
  jest.clearAllMocks();
  mockRepo.addSet.mockResolvedValue('new-set');
  mockRepo.updateSet.mockResolvedValue();
  mockRepo.deleteSet.mockResolvedValue();
  mockRepo.endSession.mockResolvedValue();
  mockRepo.deleteSession.mockResolvedValue();
  mockExercises.get.mockResolvedValue(null);
  mockRepo.lastSetOf.mockResolvedValue(null);
  mockProfiles.getProfile.mockResolvedValue({
    displayName: null,
    onboardedAt: '2026-01-01T08:00:00.000Z',
    restSeconds: null,
  });
  mockProfiles.saveRestSeconds.mockResolvedValue();
  resetRestLength();
  mockCanGoBack.mockReturnValue(true);
});

afterEach(() => jest.restoreAllMocks());

describe('WorkoutSession summary: done and delete', () => {
  const ended = () => withSquats({ endedAt: '2026-05-01T10:45:30.000Z' });

  it('goes back on Done, or home when there is nothing behind', async () => {
    mockRepo.getSession.mockResolvedValue(ended());
    await render(<WorkoutSession id="w1" />);
    await fireEvent.press(await screen.findByLabelText('Done'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    mockCanGoBack.mockReturnValue(false);
    await fireEvent.press(screen.getByLabelText('Done'));
    expect(mockDismissTo).toHaveBeenCalledWith('/');
  });

  it('offers no Delete while the workout is open', async () => {
    mockRepo.getSession.mockResolvedValue(withSquats());
    await render(<WorkoutSession id="w1" />);
    await screen.findByLabelText('End workout');
    expect(screen.queryByLabelText('Delete workout')).toBeNull();
  });

  it('asks before deleting, deletes on confirm and goes back', async () => {
    mockRepo.getSession.mockResolvedValue(ended());
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<WorkoutSession id="w1" />);
    await fireEvent.press(await screen.findByLabelText('Delete workout'));
    expect(mockRepo.deleteSession).not.toHaveBeenCalled();
    expect(alert.mock.calls[0][0]).toBe('Delete this workout?');
    const buttons = alert.mock.calls[0][2] ?? [];
    expect(buttons.map((b) => b.style)).toEqual(['cancel', 'destructive']);
    await act(async () => {
      buttons.find((b) => b.style === 'destructive')?.onPress?.();
    });
    await waitFor(() => expect(mockRepo.deleteSession).toHaveBeenCalledWith('w1'));
    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
  });

  it('stays and shows an error when deleting fails', async () => {
    mockRepo.getSession.mockResolvedValue(ended());
    mockRepo.deleteSession.mockRejectedValue(new Error('disk'));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<WorkoutSession id="w1" />);
    await fireEvent.press(await screen.findByLabelText('Delete workout'));
    const buttons = alert.mock.calls[0][2] ?? [];
    await act(async () => {
      buttons.find((b) => b.style === 'destructive')?.onPress?.();
    });
    expect(await screen.findByText('Could not delete the workout. Please try again.')).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
  });
});

describe('WorkoutSession screen', () => {
  it('shows a loading indicator, then the logged sets and totals', async () => {
    let resolve!: (value: WorkoutDetail) => void;
    mockRepo.getSession.mockReturnValue(new Promise((r) => (resolve = r)));
    await render(<WorkoutSession id="w1" />);
    expect(screen.getByLabelText('Loading…')).toBeTruthy();
    await act(async () => resolve(withSquats()));
    expect(await screen.findByText('Squat')).toBeTruthy();
    expect(screen.getAllByText('5 reps at 100 kg')).toHaveLength(2);
    expect(screen.getByLabelText('Volume 1000 kg')).toBeTruthy();
    expect(screen.getByLabelText('Reps 10')).toBeTruthy();
  });

  it('shows the error state and retries', async () => {
    mockRepo.getSession.mockRejectedValueOnce(new Error('boom')).mockResolvedValue(noSets());
    await render(<WorkoutSession id="w1" />);
    expect(await screen.findByText('Something went wrong.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Try again'));
    expect(await screen.findByText('No exercises yet')).toBeTruthy();
  });

  it('shows the empty state for a new workout and opens the exercise picker', async () => {
    mockRepo.getSession.mockResolvedValue(noSets());
    await render(<WorkoutSession id="w1" />);
    expect(await screen.findByText('No exercises yet')).toBeTruthy();
    expect(screen.queryByLabelText('Add set')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Add exercise'));
    expect(mockPush).toHaveBeenCalledWith('/workout/exercises?sessionId=w1');
  });

  it('shows a not-found state for an unknown workout', async () => {
    mockRepo.getSession.mockResolvedValue(null);
    await render(<WorkoutSession id="gone" />);
    expect(await screen.findByText('This workout no longer exists.')).toBeTruthy();
  });

  it('logs a set for the picked exercise with validated, metric values', async () => {
    mockRepo.getSession.mockResolvedValue(noSets());
    mockExercises.get.mockResolvedValue(squat);
    await render(<WorkoutSession id="w1" pickedExerciseId="ex-squat" />);

    expect(await screen.findByText('Log a set: Squat')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Reps'), '8');
    await fireEvent.changeText(screen.getByLabelText('Weight (kg)'), '62,5');
    await fireEvent.press(screen.getByLabelText('Add set'));
    await waitFor(() =>
      expect(mockRepo.addSet).toHaveBeenCalledWith('w1', 'ex-squat', {
        reps: 8,
        weightKg: 62.5,
        durationS: null,
        distanceM: null,
      }),
    );
  });

  it('shows only the fields of the measurement type', async () => {
    mockRepo.getSession.mockResolvedValue(noSets());
    mockExercises.get.mockResolvedValue(plank);
    await render(<WorkoutSession id="w1" pickedExerciseId="ex-plank" />);
    expect(await screen.findByLabelText('Duration (seconds)')).toBeTruthy();
    expect(screen.queryByLabelText('Reps')).toBeNull();
  });

  it('blocks invalid input with inline errors and does not save', async () => {
    mockRepo.getSession.mockResolvedValue(noSets());
    mockExercises.get.mockResolvedValue(squat);
    await render(<WorkoutSession id="w1" pickedExerciseId="ex-squat" />);
    await screen.findByText('Log a set: Squat');
    await fireEvent.changeText(screen.getByLabelText('Reps'), '2.5');
    await fireEvent.press(screen.getByLabelText('Add set'));
    expect(await screen.findByText('Enter a valid number for Reps.')).toBeTruthy();
    expect(screen.getByText('Weight (kg) is required.')).toBeTruthy();
    expect(mockRepo.addSet).not.toHaveBeenCalled();
  });

  it('ignores a second tap while a set is saving', async () => {
    mockRepo.getSession.mockResolvedValue(noSets());
    mockExercises.get.mockResolvedValue(plank);
    let finish!: () => void;
    mockRepo.addSet.mockReturnValue(new Promise((r) => (finish = () => r('x'))));
    await render(<WorkoutSession id="w1" pickedExerciseId="ex-plank" />);
    await fireEvent.changeText(await screen.findByLabelText('Duration (seconds)'), '45');
    // Not awaited: the press resolves only when the save does.
    const firstPress = fireEvent.press(screen.getByLabelText('Add set'));
    await waitFor(() => expect(mockRepo.addSet).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText('Add set')).toBeDisabled();
    finish();
    await firstPress;
    expect(mockRepo.addSet).toHaveBeenCalledTimes(1);
  });

  it('shows an inline error when saving a set fails and keeps the typed values', async () => {
    mockRepo.getSession.mockResolvedValue(noSets());
    mockExercises.get.mockResolvedValue(plank);
    mockRepo.addSet.mockRejectedValue(new Error('disk full'));
    await render(<WorkoutSession id="w1" pickedExerciseId="ex-plank" />);
    await fireEvent.changeText(await screen.findByLabelText('Duration (seconds)'), '45');
    await fireEvent.press(screen.getByLabelText('Add set'));
    expect(await screen.findByText('Could not save that. Please try again.')).toBeTruthy();
    expect(screen.getByLabelText('Duration (seconds)').props.value).toBe('45');
  });

  it('deletes a set', async () => {
    mockRepo.getSession.mockResolvedValue(withSquats());
    await render(<WorkoutSession id="w1" />);
    await fireEvent.press(await screen.findByLabelText('Delete set 2 of Squat'));
    await waitFor(() => expect(mockRepo.deleteSet).toHaveBeenCalledWith('s2'));
  });

  it('edits a set in place, starting from its saved values', async () => {
    mockRepo.getSession.mockResolvedValue(withSquats());
    mockRepo.updateSet.mockResolvedValue();
    await render(<WorkoutSession id="w1" />);
    await fireEvent.press(await screen.findByLabelText('Edit set 2 of Squat, 5 reps at 100 kg'));

    expect(screen.getByText('Edit set 2: Squat')).toBeTruthy();
    expect(screen.queryByText('Log a set: Squat')).toBeNull();
    expect(screen.getByLabelText('Reps').props.value).toBe('5');
    expect(screen.getByLabelText('Weight (kg)').props.value).toBe('100');

    await fireEvent.changeText(screen.getByLabelText('Reps'), '6');
    await fireEvent.changeText(screen.getByLabelText('Weight (kg)'), '102,5');
    await fireEvent.press(screen.getByLabelText('Save changes'));
    await waitFor(() =>
      expect(mockRepo.updateSet).toHaveBeenCalledWith('s2', {
        reps: 6,
        weightKg: 102.5,
        durationS: null,
        distanceM: null,
      }),
    );
    expect(mockRepo.addSet).not.toHaveBeenCalled();
    expect(await screen.findByText('Log a set: Squat')).toBeTruthy();
    expect(screen.queryByText('Edit set 2: Squat')).toBeNull();
  });

  it('cancels an edit without saving', async () => {
    mockRepo.getSession.mockResolvedValue(withSquats());
    await render(<WorkoutSession id="w1" />);
    await fireEvent.press(await screen.findByLabelText('Edit set 1 of Squat, 5 reps at 100 kg'));
    await fireEvent.changeText(screen.getByLabelText('Reps'), '9');
    await fireEvent.press(screen.getByLabelText('Cancel'));
    expect(await screen.findByText('Log a set: Squat')).toBeTruthy();
    expect(mockRepo.updateSet).not.toHaveBeenCalled();
  });

  it('validates an edit and keeps the form open when saving fails', async () => {
    mockRepo.getSession.mockResolvedValue(withSquats());
    mockRepo.updateSet.mockRejectedValue(new Error('disk full'));
    await render(<WorkoutSession id="w1" />);
    await fireEvent.press(await screen.findByLabelText('Edit set 1 of Squat, 5 reps at 100 kg'));

    await fireEvent.changeText(screen.getByLabelText('Reps'), '');
    await fireEvent.press(screen.getByLabelText('Save changes'));
    expect(await screen.findByText('Reps is required.')).toBeTruthy();
    expect(mockRepo.updateSet).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByLabelText('Reps'), '7');
    await fireEvent.press(screen.getByLabelText('Save changes'));
    expect(await screen.findByText('Could not save that. Please try again.')).toBeTruthy();
    expect(screen.getByText('Edit set 1: Squat')).toBeTruthy();
    expect(screen.getByLabelText('Reps').props.value).toBe('7');
  });

  it('keeps the typed edit when another set is deleted meanwhile', async () => {
    mockRepo.getSession.mockResolvedValue(withSquats());
    await render(<WorkoutSession id="w1" />);
    await fireEvent.press(await screen.findByLabelText('Edit set 2 of Squat, 5 reps at 100 kg'));
    await fireEvent.changeText(screen.getByLabelText('Reps'), '9');
    expect(screen.queryByLabelText('Delete set 2 of Squat')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Delete set 1 of Squat'));
    await waitFor(() => expect(mockRepo.deleteSet).toHaveBeenCalledWith('s1'));
    expect(screen.getByLabelText('Reps').props.value).toBe('9');
  });

  it('draws a bar per set and a sets-per-exercise overview', async () => {
    mockRepo.getSession.mockResolvedValue(
      noSets({
        groups: [
          { exercise: squat, sets: [squatSet('s1', 5, 100), squatSet('s2', 5, 60)] },
          {
            exercise: plank,
            sets: [
              {
                id: 'p1',
                exerciseId: plank.id,
                loggedAt: '2026-05-01T10:20:00.000Z',
                reps: null,
                weightKg: null,
                durationS: 45,
                distanceM: null,
              },
            ],
          },
        ],
      }),
    );
    await render(<WorkoutSession id="w1" />);
    expect(await screen.findByText('Sets per exercise')).toBeTruthy();
    expect(screen.getByLabelText('Squat, 2 sets')).toBeTruthy();
    expect(screen.getByLabelText('Plank, 1 set')).toBeTruthy();
    // Only the squat sets have something to compare; a lone set gets no bar.
    expect(screen.getAllByTestId('set-bar', { includeHiddenElements: true })).toHaveLength(2);
  });

  it('skips the overview for a single exercise and bars for a single set', async () => {
    mockRepo.getSession.mockResolvedValue(
      noSets({ groups: [{ exercise: squat, sets: [squatSet('s1', 5, 100)] }] }),
    );
    await render(<WorkoutSession id="w1" />);
    await screen.findByText('Squat');
    expect(screen.queryByText('Sets per exercise')).toBeNull();
    expect(screen.queryAllByTestId('set-bar', { includeHiddenElements: true })).toHaveLength(0);
  });

  it('asks for confirmation before ending, then returns home', async () => {
    mockRepo.getSession.mockResolvedValue(withSquats());
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<WorkoutSession id="w1" />);
    await fireEvent.press(await screen.findByLabelText('End workout'));
    expect(mockRepo.endSession).not.toHaveBeenCalled();
    const buttons = alert.mock.calls[0][2] ?? [];
    buttons.find((b) => b.style === 'destructive')?.onPress?.();
    await waitFor(() => expect(mockRepo.endSession).toHaveBeenCalledWith('w1'));
    await waitFor(() => expect(mockDismissTo).toHaveBeenCalledWith('/'));
  });

  it('shows a read-only summary with duration for an ended workout', async () => {
    mockRepo.getSession.mockResolvedValue(withSquats({ endedAt: '2026-05-01T10:45:30.000Z' }));
    await render(<WorkoutSession id="w1" />);
    expect(await screen.findByText('Workout summary')).toBeTruthy();
    expect(screen.getByLabelText('Duration 45:30')).toBeTruthy();
    expect(screen.queryByLabelText('Add set')).toBeNull();
    expect(screen.queryByLabelText('Delete set 1 of Squat')).toBeNull();
    expect(screen.queryByLabelText(/^Edit set/)).toBeNull();
    expect(screen.getByLabelText('Squat, set 1, 5 reps at 100 kg')).toBeTruthy();
  });
});

describe('WorkoutSession rest timer', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-05-01T10:10:00.000Z') });
    setRestLength(60);
    jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  });
  afterEach(() => jest.useRealTimers());

  const openPlank = async () => {
    mockRepo.getSession.mockResolvedValue(noSets());
    mockExercises.get.mockResolvedValue(plank);
    await render(<WorkoutSession id="w1" pickedExerciseId="ex-plank" />);
    await screen.findByLabelText('Duration (seconds)');
  };
  const logPlank = async (seconds: string) => {
    await fireEvent.changeText(screen.getByLabelText('Duration (seconds)'), seconds);
    await fireEvent.press(screen.getByLabelText('Add set'));
    await waitFor(() => expect(mockRepo.addSet).toHaveBeenCalled());
  };
  const advance = async (ms: number) => {
    await act(async () => {
      jest.advanceTimersByTime(ms);
    });
  };

  it('starts after a set is logged, counts down and buzzes at zero', async () => {
    await openPlank();
    expect(screen.queryByRole('timer')).toBeNull();

    await logPlank('45');
    expect(await screen.findByLabelText('Rest, 60 seconds left')).toBeTruthy();
    await advance(15_000);
    expect(screen.getByRole('timer')).toHaveTextContent('00:45');
    await advance(45_000);
    expect(screen.getByText('Rest done')).toBeTruthy();
    expect(vibrateBriefly).toHaveBeenCalledTimes(1);
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByLabelText('Close'));
    expect(screen.queryByText('Rest done')).toBeNull();
    expect(screen.queryByRole('timer')).toBeNull();
  });

  it('restarts when another set is logged, with the length chosen last', async () => {
    await openPlank();
    await logPlank('45');
    await fireEvent.press(await screen.findByLabelText('Rest for 90 seconds'));
    await advance(40_000);
    expect(screen.getByRole('timer')).toHaveTextContent('00:50');

    mockRepo.addSet.mockClear();
    await logPlank('50');
    await waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('01:30'));
  });

  it('can be skipped', async () => {
    await openPlank();
    await logPlank('45');
    await fireEvent.press(await screen.findByLabelText('Skip rest'));
    expect(screen.queryByRole('timer')).toBeNull();
    await advance(120_000);
    expect(vibrateBriefly).not.toHaveBeenCalled();
  });

  it('does not start when saving the set fails', async () => {
    mockRepo.addSet.mockRejectedValue(new Error('disk full'));
    await openPlank();
    await logPlank('45');
    expect(await screen.findByText('Could not save that. Please try again.')).toBeTruthy();
    expect(screen.queryByRole('timer')).toBeNull();
  });

  it('stops, without buzzing, when the workout is ended during the rest', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await openPlank();
    await logPlank('45');
    expect(await screen.findByRole('timer')).toBeTruthy();

    mockRepo.getSession.mockResolvedValue(withSquats({ endedAt: '2026-05-01T10:10:05.000Z' }));
    await fireEvent.press(screen.getByLabelText('End workout'));
    const buttons = alert.mock.calls[0][2] ?? [];
    await act(async () => {
      buttons.find((b) => b.style === 'destructive')?.onPress?.();
    });
    await waitFor(() => expect(mockRepo.endSession).toHaveBeenCalledWith('w1'));
    await screen.findByText('Workout summary');
    expect(screen.queryByRole('timer')).toBeNull();

    await advance(120_000);
    expect(vibrateBriefly).not.toHaveBeenCalled();
    expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled();
    alert.mockRestore();
  });

  it('is not shown on a finished workout', async () => {
    mockRepo.getSession.mockResolvedValue(withSquats({ endedAt: '2026-05-01T10:45:30.000Z' }));
    await render(<WorkoutSession id="w1" />);
    await screen.findByText('Workout summary');
    expect(screen.queryByRole('timer')).toBeNull();
    expect(screen.queryByLabelText('Skip rest')).toBeNull();
  });

  it('starts from the length saved in the profile', async () => {
    resetRestLength();
    mockProfiles.getProfile.mockResolvedValue({
      displayName: null,
      onboardedAt: '2026-01-01T08:00:00.000Z',
      restSeconds: 90,
    });
    await openPlank();
    await logPlank('45');
    expect(await screen.findByLabelText('Rest, 90 seconds left')).toBeTruthy();
  });

  it('saves each length the player picks to the profile', async () => {
    await openPlank();
    await logPlank('45');
    await fireEvent.press(await screen.findByLabelText('Rest for 120 seconds'));
    await fireEvent.press(screen.getByLabelText('15 seconds less'));
    expect(mockProfiles.saveRestSeconds.mock.calls).toEqual([[120], [105]]);
  });

  it('keeps the picked length when saving it fails', async () => {
    mockProfiles.saveRestSeconds.mockRejectedValue(new Error('disk full'));
    await openPlank();
    await logPlank('45');
    await fireEvent.press(await screen.findByLabelText('Rest for 30 seconds'));
    expect(screen.getByRole('timer')).toHaveTextContent('00:30');
    expect(screen.queryByText('Could not save that. Please try again.')).toBeNull();
  });

  it('keeps the length read before when a later profile read fails', async () => {
    resetRestLength();
    mockProfiles.getProfile.mockResolvedValueOnce({
      displayName: null,
      onboardedAt: '2026-01-01T08:00:00.000Z',
      restSeconds: 90,
    });
    const first = await render(<WorkoutSession id="w1" />);
    await waitFor(() => expect(mockProfiles.getProfile).toHaveBeenCalledTimes(1));
    await first.unmount();
    mockProfiles.getProfile.mockRejectedValue(new Error('boom'));
    await openPlank();
    await logPlank('45');
    expect(await screen.findByLabelText('Rest, 90 seconds left')).toBeTruthy();
  });

  it('uses 60 seconds when the profile cannot be read, and the screen still works', async () => {
    resetRestLength();
    mockProfiles.getProfile.mockRejectedValue(new Error('boom'));
    await openPlank();
    await logPlank('45');
    expect(await screen.findByLabelText('Rest, 60 seconds left')).toBeTruthy();
  });
});

describe('WorkoutSession faster logging', () => {
  const squatEarlier = {
    ...squatSet('old', 10, 40),
    loggedAt: '2026-04-28T10:00:00.000Z',
    sessionId: 'w0',
    inThisSession: false,
  };

  it('prefills a newly picked exercise from the last workout that had it', async () => {
    mockRepo.getSession.mockResolvedValue(noSets());
    mockExercises.get.mockResolvedValue(squat);
    mockRepo.lastSetOf.mockResolvedValue(squatEarlier);
    await render(<WorkoutSession id="w1" pickedExerciseId="ex-squat" />);

    expect(await screen.findByText('Last time: 10 reps at 40 kg')).toBeTruthy();
    expect(mockRepo.lastSetOf).toHaveBeenCalledWith('ex-squat', 'w1');
    expect(screen.getByLabelText('Reps').props.value).toBe('10');
    expect(screen.getByLabelText('Weight (kg)').props.value).toBe('40');
    // One tap logs it as it was.
    await fireEvent.press(screen.getByLabelText('Add set'));
    await waitFor(() =>
      expect(mockRepo.addSet).toHaveBeenCalledWith('w1', 'ex-squat', {
        reps: 10,
        weightKg: 40,
        durationS: null,
        distanceM: null,
      }),
    );
  });

  it('prefills from this workout’s latest set of the exercise first', async () => {
    mockRepo.getSession.mockResolvedValue(
      noSets({
        groups: [{ exercise: squat, sets: [squatSet('s1', 5, 100), squatSet('s2', 6, 102.5)] }],
      }),
    );
    await render(<WorkoutSession id="w1" />);
    expect(await screen.findByText('Last set: 6 reps at 102.5 kg')).toBeTruthy();
    expect(screen.getByLabelText('Reps').props.value).toBe('6');
    expect(screen.getByLabelText('Weight (kg)').props.value).toBe('102.5');
  });

  it('starts empty, with no hint, for an exercise never done', async () => {
    mockRepo.getSession.mockResolvedValue(noSets());
    mockExercises.get.mockResolvedValue(plank);
    await render(<WorkoutSession id="w1" pickedExerciseId="ex-plank" />);
    expect(await screen.findByLabelText('Duration (seconds)')).toBeTruthy();
    expect(screen.getByLabelText('Duration (seconds)').props.value).toBe('');
    expect(screen.queryByText(/^Last (time|set):/)).toBeNull();
  });

  it('still opens the form when the history lookup fails', async () => {
    mockRepo.getSession.mockResolvedValue(noSets());
    mockExercises.get.mockResolvedValue(squat);
    mockRepo.lastSetOf.mockRejectedValue(new Error('boom'));
    await render(<WorkoutSession id="w1" pickedExerciseId="ex-squat" />);
    expect(await screen.findByText('Log a set: Squat')).toBeTruthy();
    expect(screen.getByLabelText('Reps').props.value).toBe('');
  });

  it('has no repeat button before the first set, nor on a finished workout', async () => {
    mockRepo.getSession.mockResolvedValue(noSets());
    mockExercises.get.mockResolvedValue(squat);
    mockRepo.lastSetOf.mockResolvedValue(squatEarlier);
    await render(<WorkoutSession id="w1" pickedExerciseId="ex-squat" />);
    await screen.findByText('Log a set: Squat');
    // A set from an earlier workout prefills the form but is not repeated with one tap.
    expect(screen.queryByLabelText(/^Repeat last set/)).toBeNull();

    mockRepo.getSession.mockResolvedValue(withSquats({ endedAt: '2026-05-01T10:45:30.000Z' }));
    await render(<WorkoutSession id="w1" />);
    await screen.findByText('Workout summary');
    expect(screen.queryByLabelText(/^Repeat last set/)).toBeNull();
  });

  it('repeats the latest set of the workout with one tap and starts the rest', async () => {
    const plankSet = {
      id: 'p1',
      exerciseId: plank.id,
      loggedAt: '2026-05-01T10:20:00.000Z',
      reps: null,
      weightKg: null,
      durationS: 45,
      distanceM: null,
    };
    mockRepo.getSession.mockResolvedValue(
      noSets({
        groups: [
          { exercise: plank, sets: [plankSet] },
          { exercise: squat, sets: [squatSet('s1', 5, 100)] },
        ],
      }),
    );
    await render(<WorkoutSession id="w1" />);
    // The plank set is the latest, though the squat group is listed last.
    const repeat = await screen.findByLabelText('Repeat last set: Plank, Time 0:45');
    expect(screen.getByText('Repeat Time 0:45')).toBeTruthy();
    expect(screen.queryByRole('timer')).toBeNull();

    await fireEvent.press(repeat);
    await waitFor(() =>
      expect(mockRepo.addSet).toHaveBeenCalledWith('w1', 'ex-plank', {
        reps: null,
        weightKg: null,
        durationS: 45,
        distanceM: null,
      }),
    );
    expect(await screen.findByRole('timer')).toBeTruthy();
    expect(mockRepo.getSession).toHaveBeenCalledTimes(2);
  });

  it('is a secondary button, so the log button stays the one primary action', async () => {
    mockRepo.getSession.mockResolvedValue(withSquats());
    await render(<WorkoutSession id="w1" />);
    const repeat = await screen.findByLabelText('Repeat last set: Squat, 5 reps at 100 kg');
    expect(repeat).toHaveStyle({ backgroundColor: 'transparent' });
    expect(screen.getByLabelText('Add set')).not.toHaveStyle({ backgroundColor: 'transparent' });
  });

  it('never overwrites what the player typed when a reload brings a newer last set', async () => {
    mockRepo.getSession.mockResolvedValueOnce(withSquats());
    await render(<WorkoutSession id="w1" />);
    expect(await screen.findByText('Last set: 5 reps at 100 kg')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Reps'), '8');

    // Repeat logs another set and reloads; the newest set is now 7 reps (logged elsewhere meanwhile).
    mockRepo.getSession.mockResolvedValue(
      noSets({
        groups: [
          {
            exercise: squat,
            sets: [
              squatSet('s1', 5, 100),
              squatSet('s2', 5, 100),
              { ...squatSet('s3', 7, 100), loggedAt: '2026-05-01T10:09:00.000Z' },
            ],
          },
        ],
      }),
    );
    await fireEvent.press(screen.getByLabelText('Repeat last set: Squat, 5 reps at 100 kg'));
    expect(await screen.findByText('Last set: 7 reps at 100 kg')).toBeTruthy();
    expect(screen.getByLabelText('Reps').props.value).toBe('8');
    expect(screen.getByLabelText('Weight (kg)').props.value).toBe('100');
  });

  it('logs one set for a hurried double tap', async () => {
    mockRepo.getSession.mockResolvedValue(withSquats());
    let finish!: () => void;
    mockRepo.addSet.mockReturnValue(new Promise((r) => (finish = () => r('x'))));
    await render(<WorkoutSession id="w1" />);
    const label = 'Repeat last set: Squat, 5 reps at 100 kg';
    const first = fireEvent.press(await screen.findByLabelText(label));
    await waitFor(() => expect(mockRepo.addSet).toHaveBeenCalledTimes(1));
    await fireEvent.press(screen.getByLabelText(label));
    expect(screen.getByLabelText(label)).toBeDisabled();
    finish();
    await first;
    expect(mockRepo.addSet).toHaveBeenCalledTimes(1);
  });

  it('shows an inline error and no rest when repeating fails', async () => {
    mockRepo.getSession.mockResolvedValue(withSquats());
    mockRepo.addSet.mockRejectedValue(new Error('disk full'));
    await render(<WorkoutSession id="w1" />);
    await fireEvent.press(await screen.findByLabelText('Repeat last set: Squat, 5 reps at 100 kg'));
    expect(await screen.findByText('Could not save that. Please try again.')).toBeTruthy();
    expect(screen.queryByRole('timer')).toBeNull();
  });
});
