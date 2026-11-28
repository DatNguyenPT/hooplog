import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import type { ZoneStats } from '@/features/shooting/domain/zones';
import { useZoneLabel } from '@/features/shooting/ui/zoneLabels';
import { formatPercent } from '@/shared/i18n/format';
import { useTheme } from '@/shared/ui/theme';
import { StatRow } from './StatRow';

/** FG% and makes per shot zone for the period on screen. Hidden when no shot in the period has a zone. */
export function ZoneSummary({ zones }: { zones: readonly ZoneStats[] }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const label = useZoneLabel();
  if (zones.length === 0) return null;
  return (
    <View style={[styles.card, { backgroundColor: theme.surface }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.textMuted }]}>
        {t('progress.zonesTitle')}
      </Text>
      {zones.map((z) => (
        <StatRow
          key={z.zone ?? 'none'}
          name={label(z.zone)}
          value={formatPercent(z.fgPercentage)}
          detail={t('progress.fgSummary', { count: z.attempts, made: z.made })}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, padding: 12, gap: 12 },
  title: { fontSize: 14, fontWeight: '600' },
});
