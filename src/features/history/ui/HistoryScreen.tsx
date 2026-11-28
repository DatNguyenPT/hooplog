import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { SafeAreaView } from 'react-native-safe-area-context';

import { fieldGoalPercentage } from '@/features/shooting/domain/stats';
import { formatDateTime, formatDayHeading, formatPercent, formatTime } from '@/shared/i18n/format';
import { Button } from '@/shared/ui/Button';
import { EmptyView, ErrorView, InlineError, LoadingView } from '@/shared/ui/StateViews';
import { useTheme } from '@/shared/ui/theme';
import { useLoad } from '@/shared/ui/useLoad';
import { useHistoryRepository } from '../data/historyRepository';
import {
  HISTORY_FILTERS,
  HISTORY_PAGE_SIZE,
  appendPage,
  groupByDay,
  type HistoryDay,
  type HistoryEntry,
  type HistoryFilter,
  type HistoryPage,
} from '../domain/history';

type Loaded = { filter: HistoryFilter; page: HistoryPage };

/**
 * Every shooting session and workout, newest first and grouped by day, a page at a time.
 * Tapping one opens its summary (or the live screen while it is still open).
 */
export function HistoryScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const repo = useHistoryRepository();
  const [filter, setFilter] = useState<HistoryFilter>('all');

  // How many entries are on screen. Coming back (after opening or deleting a session) loads that
  // many again from the top, so the list keeps its length and the player's place.
  const shownCount = useRef(HISTORY_PAGE_SIZE);
  const load = useCallback(
    async (): Promise<Loaded> => ({
      filter,
      page: await repo.listPage({ filter, limit: shownCount.current }),
    }),
    [repo, filter],
  );
  const { state, reload } = useLoad(load);

  // Pages loaded with Load more; they belong to the load they were added to and drop with it.
  const [more, setMore] = useState<{ base: Loaded; page: HistoryPage } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  // The load whose Load more failed, so the error drops with it (on a refresh or another filter).
  const [moreFailed, setMoreFailed] = useState<Loaded | null>(null);

  const base = state.status === 'ready' && state.data.filter === filter ? state.data : null;
  const shown = base && more?.base === base ? more.page : (base?.page ?? null);
  // Follows what is on screen rather than what a Load more returned: a page that comes back after
  // the filter changed or the list was refreshed is dropped above and must not stretch the reload.
  useEffect(() => {
    if (shown) shownCount.current = Math.max(HISTORY_PAGE_SIZE, shown.entries.length);
  }, [shown]);
  const now = new Date();
  const days = useMemo(
    () => (shown ? groupByDay(shown.entries, now) : []),
    // `now` is only read to name today and yesterday; the list is regrouped when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shown],
  );

  const choose = (next: HistoryFilter) => {
    if (next === filter) return;
    shownCount.current = HISTORY_PAGE_SIZE;
    setFilter(next);
  };

  const loadMore = async () => {
    if (!base || !shown?.nextCursor || loadingMore) return;
    setLoadingMore(true);
    setMoreFailed(null);
    try {
      const page = await repo.listPage({
        filter: base.filter,
        limit: HISTORY_PAGE_SIZE,
        after: shown.nextCursor,
      });
      const entries = appendPage(shown.entries, page.entries);
      setMore({ base, page: { entries, nextCursor: page.nextCursor } });
    } catch {
      setMoreFailed(base);
    } finally {
      setLoadingMore(false);
    }
  };

  let body: ReactNode;
  if (state.status === 'error') body = <ErrorView onRetry={reload} />;
  else if (!shown) body = <LoadingView />;
  else
    body = (
      <SectionList<HistoryEntry, HistoryDay>
        testID="history-list"
        sections={days.map((day) => ({ ...day, data: day.entries }))}
        keyExtractor={(e) => `${e.kind}-${e.id}`}
        contentContainerStyle={styles.list}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <Text accessibilityRole="header" style={[styles.day, { color: theme.textMuted }]}>
            {section.name === 'date'
              ? formatDayHeading(section.date, now)
              : t(`history.${section.name}`)}
          </Text>
        )}
        renderItem={({ item }) => <HistoryRow entry={item} />}
        ListEmptyComponent={
          filter === 'all' ? (
            <EmptyView title={t('history.emptyTitle')} hint={t('history.emptyHint')} />
          ) : (
            <EmptyView
              title={t(filter === 'shooting' ? 'history.emptyShooting' : 'history.emptyWorkout')}
            />
          )
        }
        ListFooterComponent={
          shown.nextCursor ? (
            <View style={styles.footer}>
              {moreFailed !== null && moreFailed === base ? (
                <InlineError message={t('history.loadMoreError')} />
              ) : null}
              <Button
                label={loadingMore ? t('common.loading') : t('history.loadMore')}
                variant="secondary"
                disabled={loadingMore}
                onPress={() => void loadMore()}
              />
            </View>
          ) : undefined
        }
      />
    );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
        {t('history.title')}
      </Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('history.filterLabel')}
        style={styles.filters}
      >
        {HISTORY_FILTERS.map((option) => {
          const selected = option === filter;
          return (
            <Pressable
              key={option}
              accessibilityRole="radio"
              accessibilityLabel={t(`history.filter.${option}`)}
              accessibilityState={{ selected, checked: selected }}
              onPress={() => choose(option)}
              style={[
                styles.filter,
                {
                  backgroundColor: selected ? theme.primary : 'transparent',
                  borderColor: selected ? theme.primary : theme.border,
                },
              ]}
            >
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.3}
                style={[styles.filterText, { color: selected ? theme.onPrimary : theme.text }]}
              >
                {t(`history.filter.${option}`)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {body}
    </SafeAreaView>
  );
}

function HistoryRow({ entry }: { entry: HistoryEntry }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const open = entry.endedAt === null;
  const time = formatTime(entry.startedAt);
  const date = formatDateTime(entry.startedAt);

  let kind: string;
  let summary: string;
  let label: string;
  let side: string | null = null;
  if (entry.kind === 'shooting') {
    const fg = formatPercent(
      fieldGoalPercentage({ made: entry.made, missed: entry.attempts - entry.made }),
    );
    kind = t('history.kindShooting');
    summary = open
      ? t('history.inProgress')
      : t('history.shootingSummary', { made: entry.made, attempts: entry.attempts });
    label = t('history.shootingRowLabel', { date, summary, fg });
    side = fg;
  } else {
    kind = t('history.kindWorkout');
    summary = open
      ? t('history.inProgress')
      : t('history.workoutSummary', {
          exercises: t('history.exercises', { count: entry.exercises }),
          sets: t('history.sets', { count: entry.sets }),
        });
    label = t('history.workoutRowLabel', { date, summary });
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() =>
        router.push(entry.kind === 'shooting' ? `/shooting/${entry.id}` : `/workout/${entry.id}`)
      }
      style={[styles.row, { backgroundColor: theme.surface }]}
    >
      <View style={styles.rowText}>
        <Text style={[styles.kind, { color: theme.textMuted }]}>{kind}</Text>
        <Text style={[styles.rowTitle, { color: theme.text }]}>{time}</Text>
        <Text style={{ color: theme.textMuted }}>{summary}</Text>
      </View>
      {side !== null ? <Text style={[styles.side, { color: theme.text }]}>{side}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 16, gap: 12 },
  title: { fontSize: 28, fontWeight: '800', marginTop: 8 },
  filters: { flexDirection: 'row', gap: 8 },
  filter: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterText: { fontSize: 15, fontWeight: '600' },
  list: { gap: 8, paddingBottom: 24, flexGrow: 1 },
  day: { fontSize: 14, fontWeight: '700', marginTop: 12 },
  row: {
    minHeight: 64,
    borderRadius: 14,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  rowText: { flex: 1, gap: 2 },
  kind: { fontSize: 12, fontWeight: '700' },
  rowTitle: { fontSize: 16, fontWeight: '600' },
  side: { fontSize: 24, fontWeight: '800' },
  footer: { gap: 8, marginTop: 8 },
});
