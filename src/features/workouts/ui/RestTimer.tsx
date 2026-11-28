import { useEffect, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { vibrateBriefly } from '@/shared/device/vibration';
import { Button } from '@/shared/ui/Button';
import { useTheme } from '@/shared/ui/theme';
import {
  adjustRest,
  formatRestClock,
  remainingSeconds,
  REST_PRESETS_S,
  REST_STEP_S,
  restEndsAt,
  shiftEndsAt,
} from '../domain/restTimer';
import { getRestLength, setRestLength } from './restLength';

/** Often enough that the shown second never lags visibly; the time itself comes from the clock. */
const TICK_MS = 250;

/** Wall-clock time; read in the tick, in tap handlers and once on mount, never on a re-render. */
const readClock = () => Date.now();

type Props = {
  /** When the rest started (epoch ms, from `Date.now()` as the set was logged). */
  startedAt: number;
  onDismiss: () => void;
  /** Called with each length the player picks, already clamped, so it can be saved. */
  onLengthChange?: (seconds: number) => void;
};

/**
 * Counts down the rest after a set. Remount it (a new `key`) to start a new rest. Screen readers get
 * a label that changes once a second and one announcement at the end, never a spoken tick.
 */
export function RestTimer({ startedAt, onDismiss, onLengthChange }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [lengthS, setLengthS] = useState(getRestLength);
  const [endsAt, setEndsAt] = useState(() => restEndsAt(startedAt, getRestLength()));
  const [now, setNow] = useState(startedAt);
  // Mounted again after the rest already ran out (the screen showed an error, then reloaded): show
  // it as done without buzzing or announcing a second time.
  const [done, setDone] = useState(() => remainingSeconds(endsAt, readClock()) === 0);

  useEffect(() => {
    if (done) return;
    const id = setInterval(() => {
      const current = readClock();
      if (remainingSeconds(endsAt, current) > 0) {
        setNow(current);
        return;
      }
      setDone(true);
      vibrateBriefly();
      AccessibilityInfo.announceForAccessibility(t('restTimer.doneAnnouncement'));
    }, TICK_MS);
    return () => clearInterval(id);
  }, [done, endsAt, t]);

  const chooseLength = (seconds: number) => {
    const chosen = setRestLength(seconds);
    setLengthS(chosen);
    onLengthChange?.(chosen);
  };

  const pickPreset = (seconds: number) => {
    chooseLength(seconds);
    const current = readClock();
    setNow(current);
    setEndsAt(restEndsAt(current, seconds));
  };

  const adjust = (deltaS: number) => {
    chooseLength(adjustRest(lengthS, deltaS));
    const current = readClock();
    setNow(current);
    setEndsAt(shiftEndsAt(endsAt, current, deltaS));
  };

  if (done) {
    return (
      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.made }]}>
        <Text
          accessibilityRole="header"
          style={[styles.doneTitle, { color: theme.text }]}
          maxFontSizeMultiplier={1.5}
        >
          {t('restTimer.done')}
        </Text>
        <Text style={{ color: theme.textMuted }}>{t('restTimer.doneHint')}</Text>
        <Button label={t('restTimer.dismiss')} onPress={onDismiss} />
      </View>
    );
  }

  const left = remainingSeconds(endsAt, now);

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.primary }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
        {t('restTimer.title')}
      </Text>
      <Text
        accessible
        accessibilityRole="timer"
        accessibilityLabel={t('restTimer.remaining', { count: left })}
        style={[styles.clock, { color: theme.text }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={1.5}
      >
        {formatRestClock(left)}
      </Text>
      <Text style={[styles.length, { color: theme.textMuted }]}>
        {t('restTimer.length', { time: formatRestClock(lengthS) })}
      </Text>

      <View style={styles.row}>
        {REST_PRESETS_S.map((seconds) => {
          const selected = seconds === lengthS;
          return (
            <Pressable
              key={seconds}
              accessibilityRole="button"
              accessibilityLabel={t('restTimer.presetLabel', { count: seconds })}
              accessibilityState={{ selected }}
              onPress={() => pickPreset(seconds)}
              style={({ pressed }) => [
                styles.chip,
                {
                  backgroundColor: selected ? theme.primary : 'transparent',
                  borderColor: selected ? theme.primary : theme.fieldBorder,
                },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.chipText, { color: selected ? theme.onPrimary : theme.text }]}>
                {t('restTimer.preset', { seconds })}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.row}>
        <Button
          label={t('restTimer.less', { seconds: REST_STEP_S })}
          accessibilityLabel={t('restTimer.lessLabel', { count: REST_STEP_S })}
          variant="secondary"
          onPress={() => adjust(-REST_STEP_S)}
          style={styles.flex}
        />
        <Button
          label={t('restTimer.more', { seconds: REST_STEP_S })}
          accessibilityLabel={t('restTimer.moreLabel', { count: REST_STEP_S })}
          variant="secondary"
          onPress={() => adjust(REST_STEP_S)}
          style={styles.flex}
        />
        <Button
          label={t('restTimer.skip')}
          variant="secondary"
          onPress={onDismiss}
          style={styles.flex}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, borderWidth: 2, padding: 12, gap: 8 },
  title: { fontSize: 18, fontWeight: '700' },
  clock: {
    fontSize: 64,
    fontWeight: '800',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  length: { textAlign: 'center' },
  doneTitle: { fontSize: 32, fontWeight: '800' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexGrow: 1,
    minHeight: 48,
    minWidth: 56,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  chipText: { fontSize: 16, fontWeight: '700' },
  pressed: { opacity: 0.8 },
  flex: { flexGrow: 1, flexBasis: 88 },
});
