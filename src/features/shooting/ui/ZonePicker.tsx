import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useTheme } from '@/shared/ui/theme';
import { SHOT_ZONES, type ShotZone } from '../domain/zones';
import { useZoneLabel } from './zoneLabels';

type Props = {
  /** null = "No zone". */
  zone: ShotZone | null;
  onChange: (zone: ShotZone | null) => void;
};

const OPTIONS: readonly (ShotZone | null)[] = [null, ...SHOT_ZONES];

/**
 * Where the next shots are taken from: "No zone" and the six zones as one row of radio chips.
 * The row scrolls sideways, so it keeps one line on a 320 dp screen and at large font sizes
 * instead of pushing the Made and Missed buttons down.
 */
export function ZonePicker({ zone, onChange }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const label = useZoneLabel();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t('session.zonePickerLabel')}>
      {/* The scroll bar stays visible: it shows that more zones are off to the side. */}
      <ScrollView horizontal contentContainerStyle={styles.row} style={styles.scroll}>
        {OPTIONS.map((option) => {
          const selected = option === zone;
          return (
            <Pressable
              key={option ?? 'none'}
              accessibilityRole="radio"
              accessibilityLabel={label(option)}
              accessibilityState={{ selected, checked: selected }}
              onPress={() => {
                if (!selected) onChange(option);
              }}
              style={[
                styles.chip,
                {
                  backgroundColor: selected ? theme.primary : 'transparent',
                  // fieldBorder keeps an unselected chip's outline at 3:1 against the page.
                  borderColor: selected ? theme.primary : theme.fieldBorder,
                },
              ]}
            >
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.5}
                style={[styles.text, { color: selected ? theme.onPrimary : theme.text }]}
              >
                {label(option)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  row: { gap: 8 },
  chip: {
    minHeight: 48,
    minWidth: 48,
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { fontSize: 15, fontWeight: '600' },
});
