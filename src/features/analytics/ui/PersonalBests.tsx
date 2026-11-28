import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { formatDate, formatPercent } from '@/shared/i18n/format';
import { useTheme } from '@/shared/ui/theme';
import { formatWeight } from '@/shared/units';
import { MIN_ATTEMPTS_FOR_BEST, type LiftRecord, type ShootingBests } from '../domain/progress';
import type { StreakSummary } from '../domain/streak';
import { StatRow } from './StatRow';

type Props = { shooting: ShootingBests; lifts: readonly LiftRecord[]; streak: StreakSummary };

/**
 * All-time bests: the training streak (current and best, once anything is logged), the shooting
 * session with the best FG%, the longest make streak and each lift's record.
 */
export function PersonalBests({ shooting, lifts, streak }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const best = shooting.bestSession;
  return (
    <View style={[styles.card, { backgroundColor: theme.surface }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.textMuted }]}>
        {t('progress.bestsTitle')}
      </Text>
      {streak.status !== 'none' ? (
        <StatRow
          name={t('progress.trainingStreak')}
          value={t('progress.trainingStreakValue', { count: streak.currentStreak })}
          detail={t('progress.trainingStreakDetail', { count: streak.bestStreak })}
        />
      ) : null}
      <StatRow
        name={t('progress.bestSession')}
        value={best ? formatPercent(best.fgPercentage) : t('progress.noValue')}
        detail={
          best
            ? t('progress.bestSessionDetail', {
                made: best.made,
                attempts: best.attempts,
                date: formatDate(best.startedAt),
              })
            : t('progress.bestSessionNone', { count: MIN_ATTEMPTS_FOR_BEST })
        }
      />
      <StatRow
        name={t('progress.streak')}
        value={
          shooting.longestMakeStreak > 0
            ? String(shooting.longestMakeStreak)
            : t('progress.noValue')
        }
        detail={t('progress.streakDetail')}
      />
      <Text accessibilityRole="header" style={[styles.subtitle, { color: theme.textMuted }]}>
        {t('progress.liftsTitle')}
      </Text>
      {lifts.length === 0 ? (
        <Text style={{ color: theme.textMuted }}>{t('progress.liftsNone')}</Text>
      ) : (
        lifts.map((lift) => (
          <StatRow
            key={lift.exerciseId}
            name={lift.name}
            value={
              lift.kind === 'weight'
                ? formatWeight(lift.weightKg)
                : t('progress.liftReps', { count: lift.reps })
            }
          />
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, padding: 12, gap: 12 },
  title: { fontSize: 14, fontWeight: '600' },
  subtitle: { fontSize: 14, fontWeight: '600', marginTop: 4 },
});
