import { router } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { SafeAreaView } from 'react-native-safe-area-context';

import { formatDateTime, formatPercent } from '@/shared/i18n/format';
import { Button } from '@/shared/ui/Button';
import { EmptyView, ErrorView, InlineError, LoadingView } from '@/shared/ui/StateViews';
import { goBackOrHome } from '@/shared/ui/navigation';
import { useTheme } from '@/shared/ui/theme';
import { useLoad } from '@/shared/ui/useLoad';
import { useShootingRepository } from '../data/shootingRepository';
import { summarize, type ShotResult } from '../domain/stats';
import { summarizeByZone, type ShotZone } from '../domain/zones';
import { ZoneBreakdown } from './ZoneBreakdown';
import { ZonePicker } from './ZonePicker';

/**
 * A shooting session: live stats while it is open, a summary once ended. The stats scroll, while
 * the zone chips, Made, Missed, Undo and End (or Done) stay fixed at the bottom, so a small phone
 * or a large font size never pushes the buttons off screen.
 */
export function ShootingSession({ id }: { id: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const repo = useShootingRepository();

  const load = useCallback(() => repo.getSession(id), [repo, id]);
  const { state, reload } = useLoad(load);

  const [actionFailed, setActionFailed] = useState(false);
  // Players shoot in blocks from one spot, so the chosen zone stays for the next shots until changed.
  const [zone, setZone] = useState<ShotZone | null>(null);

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

  const confirmEnd = (sessionId: string) =>
    Alert.alert(t('session.endConfirmTitle'), t('session.endConfirmBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('session.end'),
        style: 'destructive',
        onPress: () =>
          void run(async () => {
            await repo.endSession(sessionId);
            router.dismissTo('/');
          }),
      },
    ]);

  // Only an ended session offers Delete; the repository refuses an open one as well.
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
    Alert.alert(t('session.deleteConfirmTitle'), t('session.deleteConfirmBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('session.delete'), style: 'destructive', onPress: () => void remove(sessionId) },
    ]);

  const session = state.status === 'ready' ? state.data : null;
  const summary = useMemo(() => summarize(session?.results ?? []), [session]);
  const zones = useMemo(() => summarizeByZone(session?.shots ?? []), [session]);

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
        <EmptyView title={t('session.notFound')} />
        <Button label={t('session.done')} onPress={() => router.dismissTo('/')} />
      </Screen>
    );
  }

  const active = session.endedAt === null;
  const recent = session.results.slice(-10).reverse();
  const recentStart = session.results.length - recent.length;
  const word = (r: ShotResult) => t(`session.${r}`);

  return (
    <Screen>
      <ScrollView
        testID="session-stats"
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
      >
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
          {active ? t('session.title') : t('session.summaryTitle')}
        </Text>
        <Text style={{ color: theme.textMuted }}>{formatDateTime(session.startedAt)}</Text>

        <View
          accessible
          accessibilityLabel={t('session.summaryLabel', {
            fg: formatPercent(summary.fgPercentage),
            made: summary.made,
            missed: summary.missed,
          })}
          style={[styles.hero, { backgroundColor: theme.surface }]}
        >
          <Text style={[styles.heroLabel, { color: theme.textMuted }]}>{t('session.fg')}</Text>
          <Text style={[styles.heroValue, { color: theme.text }]}>
            {formatPercent(summary.fgPercentage)}
          </Text>
          <Text style={{ color: theme.textMuted }}>
            {t('home.sessionSummary', { made: summary.made, attempts: summary.attempts })}
          </Text>
        </View>

        <View style={styles.stats}>
          <Stat label={t('session.madeCount')} value={summary.made} />
          <Stat label={t('session.missedCount')} value={summary.missed} />
          <Stat
            label={active ? t('session.streak') : t('session.bestStreak')}
            value={active ? summary.currentMakeStreak : summary.longestMakeStreak}
          />
        </View>

        {recent.length > 0 ? (
          <View
            accessible
            accessibilityLabel={t('session.recentShotsLabel', {
              results: recent.map(word).join(', '),
            })}
            style={styles.dots}
          >
            {/* Key = the shot's position in the session, which is stable while newer shots are added. */}
            {recent.map((r, i) => (
              <Dot key={recentStart + recent.length - 1 - i} result={r} />
            ))}
          </View>
        ) : null}

        <ZoneBreakdown zones={zones} />
      </ScrollView>

      {actionFailed ? <InlineError message={t('session.actionError')} /> : null}

      {active ? (
        <>
          <ZonePicker zone={zone} onChange={setZone} />
          <View style={styles.actions}>
            <Button
              label={t('session.made')}
              variant="made"
              fontSize={28}
              style={styles.big}
              onPress={() => run(() => repo.addShot(session.id, 'made', zone))}
            />
            <Button
              label={t('session.missed')}
              variant="missed"
              fontSize={28}
              style={styles.big}
              onPress={() => run(() => repo.addShot(session.id, 'missed', zone))}
            />
          </View>
          <View style={styles.footer}>
            <Button
              label={t('session.undoShort')}
              accessibilityLabel={t('session.undo')}
              variant="secondary"
              disabled={session.results.length === 0}
              onPress={() => run(() => repo.undoLastShot(session.id))}
              style={styles.flex}
            />
            <Button
              label={t('session.end')}
              variant="secondary"
              onPress={() => confirmEnd(session.id)}
              style={styles.flex}
            />
          </View>
        </>
      ) : (
        <>
          {deleteFailed ? <InlineError message={t('session.deleteError')} /> : null}
          <View style={styles.footer}>
            <Button
              label={t('session.delete')}
              variant="secondary"
              onPress={() => confirmDelete(session.id)}
              style={styles.flex}
            />
            <Button label={t('session.done')} onPress={goBackOrHome} style={styles.flex} />
          </View>
        </>
      )}
    </Screen>
  );
}

function Screen({ children }: { children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      {children}
    </SafeAreaView>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={t('session.statLabel', { label, value })}
      style={styles.stat}
    >
      <Text style={[styles.statValue, { color: theme.text }]}>{value}</Text>
      <Text style={{ color: theme.textMuted }}>{label}</Text>
    </View>
  );
}

function Dot({ result }: { result: ShotResult }) {
  const theme = useTheme();
  const color = result === 'made' ? theme.made : result === 'missed' ? theme.missed : theme.border;
  return <View style={[styles.dot, { backgroundColor: color }]} />;
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 16, gap: 12 },
  // Its natural height while it fits; it shrinks and scrolls once the fixed buttons need the room.
  scroll: { flexGrow: 0, flexShrink: 1 },
  scrollContent: { gap: 12, paddingBottom: 4 },
  title: { fontSize: 28, fontWeight: '800', marginTop: 8 },
  hero: { borderRadius: 18, padding: 16, alignItems: 'center' },
  heroLabel: { fontSize: 14, fontWeight: '700' },
  heroValue: { fontSize: 64, fontWeight: '800' },
  stats: { flexDirection: 'row', justifyContent: 'space-around' },
  stat: { alignItems: 'center', minWidth: 72 },
  statValue: { fontSize: 28, fontWeight: '800' },
  dots: { flexDirection: 'row', gap: 6, justifyContent: 'center', flexWrap: 'wrap' },
  dot: { width: 14, height: 14, borderRadius: 7 },
  actions: { flex: 1, gap: 12, minHeight: 200 },
  big: { flex: 1, borderRadius: 20 },
  footer: { flexDirection: 'row', gap: 12, paddingBottom: 8 },
  flex: { flex: 1 },
});
