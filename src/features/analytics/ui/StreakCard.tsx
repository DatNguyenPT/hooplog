import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { formatWeekday } from '@/shared/i18n/format';
import { Button } from '@/shared/ui/Button';
import { InlineError } from '@/shared/ui/StateViews';
import { useTheme } from '@/shared/ui/theme';
import { useLoad } from '@/shared/ui/useLoad';
import { useAnalyticsRepository } from '../data/analyticsRepository';
import {
  computeStreaks,
  streakWindowStart,
  type StreakDay,
  type StreakSummary,
} from '../domain/streak';

/** Days in a week, for "N of 7 days this week". */
const WEEK_DAYS = 7;

/**
 * Home card: the current and best training streak, the active days of this week and a strip of the
 * last 7 days. Refreshes whenever Home gains focus. Shows nothing while loading, like the plan card.
 */
export function StreakCard() {
  const { t } = useTranslation();
  const theme = useTheme();
  const analytics = useAnalyticsRepository();

  const load = useCallback(async () => {
    const now = new Date();
    const times = await analytics.activityTimesSince(streakWindowStart(now).toISOString());
    return computeStreaks(times, now);
  }, [analytics]);
  const { state, reload } = useLoad(load);

  if (state.status === 'loading') return null;

  const card = [styles.card, { backgroundColor: theme.surface }];
  const heading = (
    <Text accessibilityRole="header" style={[styles.heading, { color: theme.textMuted }]}>
      {t('streak.title')}
    </Text>
  );

  if (state.status === 'error')
    return (
      <View style={card}>
        {heading}
        <InlineError message={t('streak.loadError')} />
        <Button label={t('common.retry')} variant="secondary" onPress={reload} />
      </View>
    );

  const summary = state.data;
  if (summary.status === 'none')
    return (
      <View style={card}>
        {heading}
        <Text style={[styles.status, { color: theme.text }]}>{t('streak.empty')}</Text>
      </View>
    );

  return (
    <View style={card}>
      {heading}
      <Text style={[styles.current, { color: theme.text }]}>
        {summary.currentStreak > 0
          ? t('streak.current', { count: summary.currentStreak })
          : t('streak.currentNone')}
      </Text>
      <Text style={[styles.status, { color: theme.text }]}>{t(`streak.${summary.status}`)}</Text>
      <View style={styles.facts}>
        <Text style={[styles.fact, { color: theme.textMuted }]}>
          {t('streak.best', { count: summary.bestStreak })}
        </Text>
        <Text style={[styles.fact, { color: theme.textMuted }]}>
          {t('streak.week', { count: summary.activeDaysThisWeek, total: WEEK_DAYS })}
        </Text>
      </View>
      <DayStrip days={summary.lastDays} />
    </View>
  );
}

/** Seven dots, oldest first. Read out as one sentence; a filled dot also carries a tick, not only colour. */
function DayStrip({ days }: { days: StreakSummary['lastDays'] }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const name = (day: StreakDay) => (day.isToday ? t('streak.today') : formatWeekday(day.date));
  const active = days.filter((d) => d.active);
  const label =
    active.length === 0
      ? t('streak.stripLabelNone')
      : t('streak.stripLabel', {
          count: active.length,
          days: active.map(name).join(t('streak.listSeparator')),
        });

  return (
    <View accessible accessibilityLabel={label} style={styles.strip}>
      {days.map((day) => (
        <View key={day.date.getTime()} style={styles.cell}>
          <View
            testID={day.active ? 'streak-dot-active' : 'streak-dot-inactive'}
            style={[
              styles.dot,
              day.active
                ? { backgroundColor: theme.primary, borderColor: theme.primary }
                : { borderColor: theme.fieldBorder },
            ]}
          >
            {day.active ? (
              <Text maxFontSizeMultiplier={1.3} style={[styles.tick, { color: theme.onPrimary }]}>
                ✓
              </Text>
            ) : null}
          </View>
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.5}
            style={[
              styles.dayLabel,
              day.isToday ? { color: theme.text, fontWeight: '800' } : { color: theme.textMuted },
            ]}
          >
            {formatWeekday(day.date)}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, padding: 12, gap: 6, marginTop: 16 },
  heading: { fontSize: 14, fontWeight: '700' },
  current: { fontSize: 24, fontWeight: '800' },
  status: { fontSize: 16 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 2 },
  fact: { fontSize: 14, fontWeight: '600' },
  strip: { flexDirection: 'row', marginTop: 6 },
  // Equal shares of the width, so seven days fit on a 320 dp screen at any font size.
  cell: { flex: 1, alignItems: 'center', gap: 4 },
  dot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tick: { fontSize: 14, fontWeight: '800' },
  dayLabel: { fontSize: 12 },
});
