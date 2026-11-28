import { router } from 'expo-router';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useProfileRepository } from '@/features/profile/data/profileRepository';
import { formatDateTime } from '@/shared/i18n/format';
import { formatDuration, formatWeight } from '@/shared/units';
import { Button } from '@/shared/ui/Button';
import { EmptyView, ErrorView, InlineError, LoadingView } from '@/shared/ui/StateViews';
import { goBackOrHome } from '@/shared/ui/navigation';
import { useTheme } from '@/shared/ui/theme';
import { useLoad } from '@/shared/ui/useLoad';
import { useExerciseRepository } from '../data/exerciseRepository';
import { useWorkoutRepository, type ExerciseGroup } from '../data/workoutRepository';
import type { Exercise } from '../domain/exercise';
import {
  mostRecentSet,
  prefillFor,
  setBars,
  setCountBars,
  setValuesOf,
  summarizeWorkout,
  type SetValues,
} from '../domain/workout';
import { useWorkoutLabels } from './labels';
import { rememberSavedRestLength } from './restLength';
import { RestTimer } from './RestTimer';
import { SetForm } from './SetForm';
import { SetBar, WorkoutOverview } from './WorkoutCharts';

type Props = {
  id: string;
  /** Set by the exercise picker when it returns here. */
  pickedExerciseId?: string;
};

export function WorkoutSession({ id, pickedExerciseId }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const labels = useWorkoutLabels();
  const repo = useWorkoutRepository();
  const exerciseRepo = useExerciseRepository();
  const profiles = useProfileRepository();

  const load = useCallback(async () => {
    const [session, picked, earlier, savedRestS] = await Promise.all([
      repo.getSession(id),
      pickedExerciseId ? exerciseRepo.get(pickedExerciseId) : Promise.resolve(null),
      // Conveniences: if either read fails the screen still works, without a prefill or with the
      // rest length read before (60 s if none).
      pickedExerciseId
        ? repo.lastSetOf(pickedExerciseId, id).catch(() => null)
        : Promise.resolve(null),
      profiles
        .getProfile()
        .then((p) => ({ seconds: p.restSeconds }))
        .catch(() => null),
    ]);
    if (savedRestS) rememberSavedRestLength(savedRestS.seconds);
    return { session, picked, earlier };
  }, [repo, exerciseRepo, profiles, id, pickedExerciseId]);
  const { state, reload } = useLoad(load);

  // A tapped exercise only counts for the picker result it was tapped under; a new pick resets it.
  const [tapped, setTapped] = useState<{ forPick: string | undefined; id: string } | null>(null);
  const chosenId = tapped && tapped.forPick === pickedExerciseId ? tapped.id : null;
  // The set being edited follows the same rule: coming back from the picker ends the edit.
  const [editing, setEditing] = useState<{ forPick: string | undefined; setId: string } | null>(
    null,
  );
  const editingSetId = editing && editing.forPick === pickedExerciseId ? editing.setId : null;
  const [actionFailed, setActionFailed] = useState(false);
  // The rest after the last logged set; `run` counts rests so logging again starts a fresh timer.
  const [rest, setRest] = useState<{ run: number; startedAt: number } | null>(null);
  const startRest = () => setRest((prev) => ({ run: (prev?.run ?? 0) + 1, startedAt: Date.now() }));
  // A hurried double tap on Repeat must log one set, not two.
  const repeatBusy = useRef(false);
  const [repeating, setRepeating] = useState(false);

  // Saved in the background: the timer already uses the new length, and a failed save only means
  // the next app run starts from the length saved before.
  const saveRestLength = useCallback(
    (seconds: number) => void profiles.saveRestSeconds(seconds).catch(() => {}),
    [profiles],
  );

  const run = async (action: () => Promise<void>) => {
    setActionFailed(false);
    try {
      await action();
    } catch {
      setActionFailed(true);
    } finally {
      reload();
    }
  };

  // Only an ended workout offers Delete; the repository refuses an open one as well.
  const [deleteFailed, setDeleteFailed] = useState(false);
  // Two quick taps on Delete can stack two dialogs; confirming both must leave the screen once,
  // not go back twice and pop the screen behind it as well.
  const deleting = useRef(false);
  const remove = async (sessionId: string) => {
    if (deleting.current) return;
    deleting.current = true;
    setDeleteFailed(false);
    try {
      await repo.deleteSession(sessionId);
      goBackOrHome();
    } catch {
      deleting.current = false;
      setDeleteFailed(true);
    }
  };
  const confirmDelete = (sessionId: string) =>
    Alert.alert(t('workout.deleteConfirmTitle'), t('workout.deleteConfirmBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('workout.delete'), style: 'destructive', onPress: () => void remove(sessionId) },
    ]);

  const session = state.status === 'ready' ? state.data.session : null;
  const picked = state.status === 'ready' ? state.data.picked : null;
  const earlier = state.status === 'ready' ? state.data.earlier : null;

  const summary = useMemo(
    () =>
      summarizeWorkout(
        (session?.groups ?? []).flatMap((g) => g.sets),
        session?.startedAt ?? '',
        session?.endedAt ?? null,
      ),
    [session],
  );

  if (state.status === 'loading')
    return (
      <Screen>
        <LoadingView />
      </Screen>
    );
  if (state.status === 'error')
    return (
      <Screen>
        <ErrorView onRetry={reload} />
      </Screen>
    );
  if (!session) {
    return (
      <Screen>
        <EmptyView title={t('workout.notFound')} />
        <Button label={t('workout.done')} onPress={() => router.dismissTo('/')} />
      </Screen>
    );
  }

  const active = session.endedAt === null;
  // The exercise being logged: the one tapped, else the one just picked, else the latest one used.
  const candidates: Exercise[] = [
    ...session.groups.map((g) => g.exercise),
    ...(picked ? [picked] : []),
  ];
  const selected =
    candidates.find((e) => e.id === chosenId) ??
    picked ??
    session.groups[session.groups.length - 1]?.exercise ??
    null;
  // Only a set that still exists can be edited (it may have been deleted since).
  const editingActive =
    active && session.groups.some((g) => g.sets.some((s) => s.id === editingSetId));
  const overview = setCountBars(
    session.groups.map((g) => ({
      exerciseId: g.exercise.id,
      name: labels.exerciseName(g.exercise),
      sets: g.sets.length,
    })),
  );

  const sessionSets = session.groups.flatMap((g) => g.sets);
  // Repeat copies this workout's latest set; the form starts from the chosen exercise's last set.
  const lastSet = active ? mostRecentSet(sessionSets) : null;
  const lastExercise = lastSet
    ? (session.groups.find((g) => g.exercise.id === lastSet.exerciseId)?.exercise ?? null)
    : null;
  const repeat =
    lastSet && lastExercise
      ? {
          exercise: labels.exerciseName(lastExercise),
          details: labels.setDetails(lastSet, lastExercise.measurementType),
        }
      : null;
  const prefill = selected ? prefillFor(selected.id, sessionSets, earlier) : null;

  const repeatLast = async () => {
    if (!lastSet || repeatBusy.current) return;
    repeatBusy.current = true;
    setRepeating(true);
    setActionFailed(false);
    try {
      await repo.addSet(session.id, lastSet.exerciseId, setValuesOf(lastSet));
      startRest();
    } catch {
      setActionFailed(true);
    } finally {
      repeatBusy.current = false;
      setRepeating(false);
      reload();
    }
  };

  const startEdit = (exerciseId: string, setId: string) => {
    setTapped({ forPick: pickedExerciseId, id: exerciseId });
    setEditing({ forPick: pickedExerciseId, setId });
  };

  const confirmEnd = () =>
    Alert.alert(t('workout.endConfirmTitle'), t('workout.endConfirmBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('workout.end'),
        style: 'destructive',
        onPress: () =>
          void run(async () => {
            await repo.endSession(session.id);
            router.dismissTo('/');
          }),
      },
    ]);

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
          {active ? t('workout.title') : t('workout.summaryTitle')}
        </Text>
        <Text style={{ color: theme.textMuted }}>{formatDateTime(session.startedAt)}</Text>

        <View style={[styles.hero, { backgroundColor: theme.surface }]}>
          <Stat label={t('workout.statSets')} value={String(summary.sets)} />
          <Stat label={t('workout.statReps')} value={String(summary.totalReps)} />
          <Stat label={t('workout.statVolume')} value={formatWeight(summary.totalVolumeKg)} />
          {summary.durationS !== null ? (
            <Stat label={t('workout.statDuration')} value={formatDuration(summary.durationS)} />
          ) : null}
        </View>

        {overview.length > 0 ? <WorkoutOverview rows={overview} /> : null}

        {session.groups.length === 0 && !selected ? (
          <View style={styles.empty}>
            <EmptyView title={t('workout.emptyTitle')} hint={t('workout.emptyHint')} />
          </View>
        ) : null}

        {session.groups.map((group) => (
          <GroupCard
            key={group.exercise.id}
            group={group}
            active={active}
            selected={active && selected?.id === group.exercise.id}
            editingSetId={editingActive ? editingSetId : null}
            onSelect={() => {
              setTapped({ forPick: pickedExerciseId, id: group.exercise.id });
              setEditing(null);
            }}
            onEditSet={(setId) => startEdit(group.exercise.id, setId)}
            onSaveSet={async (setId, values) => {
              await repo.updateSet(setId, values);
              setEditing(null);
              reload();
            }}
            onCancelEdit={() => setEditing(null)}
            onDeleteSet={(setId) => void run(() => repo.deleteSet(setId))}
          />
        ))}

        {actionFailed ? <InlineError message={t('workout.actionError')} /> : null}

        {active && rest ? (
          <RestTimer
            key={rest.run}
            startedAt={rest.startedAt}
            onDismiss={() => setRest(null)}
            onLengthChange={saveRestLength}
          />
        ) : null}

        {repeat && !editingActive ? (
          <Button
            label={t('workout.repeatSet', { details: repeat.details })}
            accessibilityLabel={t('workout.repeatSetLabel', {
              exercise: repeat.exercise,
              details: repeat.details,
            })}
            variant="secondary"
            onPress={() => void repeatLast()}
            disabled={repeating}
          />
        ) : null}

        {active && selected && !editingActive ? (
          <View style={[styles.logCard, { backgroundColor: theme.surface }]}>
            <Text accessibilityRole="header" style={[styles.logTitle, { color: theme.text }]}>
              {t('workout.logHeading', { exercise: labels.exerciseName(selected) })}
            </Text>
            {prefill ? (
              <Text style={[styles.lastHint, { color: theme.textMuted }]}>
                {t(prefill.inThisSession ? 'workout.lastSetHint' : 'workout.lastTimeHint', {
                  details: labels.setDetails(prefill.values, selected.measurementType),
                })}
              </Text>
            ) : null}
            <SetForm
              key={selected.id}
              exercise={selected}
              prefill={prefill?.values}
              onSubmit={async (values) => {
                await repo.addSet(session.id, selected.id, values);
                startRest();
                reload();
              }}
            />
          </View>
        ) : null}

        {active ? (
          <View style={styles.footer}>
            <Button
              label={t('workout.addExercise')}
              variant="secondary"
              onPress={() => router.push(`/workout/exercises?sessionId=${session.id}`)}
              style={styles.flex}
            />
            <Button
              label={t('workout.end')}
              variant="secondary"
              onPress={confirmEnd}
              style={styles.flex}
            />
          </View>
        ) : (
          <>
            {deleteFailed ? <InlineError message={t('workout.deleteError')} /> : null}
            <View style={styles.footer}>
              <Button
                label={t('workout.delete')}
                variant="secondary"
                onPress={() => confirmDelete(session.id)}
                style={styles.flex}
              />
              <Button label={t('workout.done')} onPress={goBackOrHome} style={styles.flex} />
            </View>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

function GroupCard({
  group,
  active,
  selected,
  editingSetId,
  onSelect,
  onEditSet,
  onSaveSet,
  onCancelEdit,
  onDeleteSet,
}: {
  group: ExerciseGroup;
  active: boolean;
  selected: boolean;
  editingSetId: string | null;
  onSelect: () => void;
  onEditSet: (setId: string) => void;
  /** Rejecting keeps the form open with an inline error. */
  onSaveSet: (setId: string, values: SetValues) => Promise<void>;
  onCancelEdit: () => void;
  onDeleteSet: (setId: string) => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const labels = useWorkoutLabels();
  const name = labels.exerciseName(group.exercise);
  const fractions = new Map(
    setBars(group.exercise.measurementType, group.sets).map((b) => [b.setId, b.fraction]),
  );

  const header = <Text style={[styles.groupTitle, { color: theme.text }]}>{name}</Text>;

  return (
    <View
      style={[
        styles.group,
        { backgroundColor: theme.surface, borderColor: selected ? theme.primary : theme.surface },
      ]}
    >
      {active ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('workout.selectExercise', { exercise: name })}
          accessibilityState={{ selected }}
          onPress={onSelect}
          style={styles.groupHeader}
        >
          {header}
        </Pressable>
      ) : (
        <View style={styles.groupHeader}>{header}</View>
      )}
      {group.sets.map((set, index) => {
        if (set.id === editingSetId) {
          return (
            <View
              key={set.id}
              style={[
                styles.editBlock,
                { backgroundColor: theme.background, borderColor: theme.primary },
              ]}
            >
              <Text accessibilityRole="header" style={[styles.editTitle, { color: theme.text }]}>
                {t('workout.editHeading', { number: index + 1, exercise: name })}
              </Text>
              <SetForm
                exercise={group.exercise}
                initial={set}
                onSubmit={(values) => onSaveSet(set.id, values)}
                onCancel={onCancelEdit}
              />
            </View>
          );
        }
        const details = labels.setDetails(set, group.exercise.measurementType);
        const fraction = fractions.get(set.id);
        const text = (
          <View style={styles.setText}>
            <Text style={[styles.setDetails, { color: theme.text }]}>{details}</Text>
            {fraction !== undefined ? <SetBar fraction={fraction} /> : null}
          </View>
        );
        return (
          <View
            key={set.id}
            style={styles.setRow}
            accessible={!active}
            accessibilityLabel={
              active
                ? undefined
                : t('workout.setLabel', { exercise: name, number: index + 1, details })
            }
          >
            {active ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('workout.editSet', {
                  number: index + 1,
                  exercise: name,
                  details,
                })}
                onPress={() => onEditSet(set.id)}
                style={styles.setMain}
              >
                <Text style={[styles.setNumber, { color: theme.textMuted }]}>
                  {t('workout.setNumber', { number: index + 1 })}
                </Text>
                {text}
                <Text style={[styles.editHint, { color: theme.textMuted }]}>
                  {t('workout.edit')}
                </Text>
              </Pressable>
            ) : (
              <View style={styles.setMain}>
                <Text style={[styles.setNumber, { color: theme.textMuted }]}>
                  {t('workout.setNumber', { number: index + 1 })}
                </Text>
                {text}
              </View>
            )}
            {active ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('workout.deleteSet', { number: index + 1, exercise: name })}
                onPress={() => onDeleteSet(set.id)}
                style={styles.deleteSet}
              >
                <Text style={[styles.deleteGlyph, { color: theme.missed }]}>×</Text>
              </Pressable>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function Screen({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      {children}
    </SafeAreaView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={t('workout.statLabel', { label, value })}
      style={styles.stat}
    >
      <Text style={[styles.statValue, { color: theme.text }]}>{value}</Text>
      <Text style={{ color: theme.textMuted }}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 16 },
  content: { gap: 12, paddingBottom: 24 },
  title: { fontSize: 28, fontWeight: '800', marginTop: 8 },
  hero: {
    borderRadius: 18,
    padding: 16,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-around',
    rowGap: 12,
  },
  stat: { alignItems: 'center', minWidth: 72 },
  statValue: { fontSize: 22, fontWeight: '800' },
  empty: { minHeight: 160 },
  group: { borderRadius: 16, borderWidth: 2, padding: 12, gap: 4 },
  groupHeader: { minHeight: 48, justifyContent: 'center' },
  groupTitle: { fontSize: 18, fontWeight: '700' },
  setRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48 },
  setMain: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 12 },
  setNumber: { minWidth: 56, fontWeight: '600' },
  setText: { flex: 1 },
  setDetails: { fontSize: 16 },
  editHint: { fontSize: 14, fontWeight: '600' },
  editBlock: { borderRadius: 12, borderWidth: 1, padding: 10, gap: 8, marginVertical: 4 },
  editTitle: { fontSize: 16, fontWeight: '700' },
  deleteSet: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  deleteGlyph: { fontSize: 28, fontWeight: '700' },
  logCard: { borderRadius: 16, padding: 12, gap: 8 },
  logTitle: { fontSize: 18, fontWeight: '700' },
  lastHint: { fontSize: 14 },
  footer: { flexDirection: 'row', gap: 12 },
  flex: { flex: 1 },
});
