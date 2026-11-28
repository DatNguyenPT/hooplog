import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { formatPercent } from '@/shared/i18n/format';
import { useTheme } from '@/shared/ui/theme';
import type { ZoneStats } from '../domain/zones';
import { useZoneLabel } from './zoneLabels';

/**
 * FG% and makes per zone in the session, as one sideways-scrolling row of small cards so it takes
 * one line however many zones were used. Renders nothing when no shot has a zone.
 */
export function ZoneBreakdown({ zones }: { zones: readonly ZoneStats[] }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const label = useZoneLabel();
  if (zones.length === 0) return null;
  return (
    <View style={styles.container}>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.textMuted }]}>
        {t('session.zoneBreakdownTitle')}
      </Text>
      <ScrollView horizontal contentContainerStyle={styles.row} style={styles.scroll}>
        {zones.map((z) => (
          <View
            key={z.zone ?? 'none'}
            accessible
            accessibilityLabel={t('session.zoneRowLabel', {
              zone: label(z.zone),
              fg: formatPercent(z.fgPercentage),
              made: z.made,
              attempts: z.attempts,
            })}
            style={[styles.card, { backgroundColor: theme.surface }]}
          >
            <Text numberOfLines={1} style={[styles.zone, { color: theme.textMuted }]}>
              {label(z.zone)}
            </Text>
            <Text style={[styles.fg, { color: theme.text }]}>{formatPercent(z.fgPercentage)}</Text>
            <Text style={{ color: theme.textMuted }}>
              {t('session.zoneMade', { made: z.made, attempts: z.attempts })}
            </Text>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 4 },
  title: { fontSize: 14, fontWeight: '700' },
  scroll: { flexGrow: 0 },
  row: { gap: 8 },
  card: { borderRadius: 12, paddingVertical: 6, paddingHorizontal: 10, alignItems: 'center' },
  zone: { fontSize: 13, fontWeight: '600' },
  fg: { fontSize: 18, fontWeight: '800' },
});
