import { useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button } from '@/shared/ui/Button';
import { InlineError } from '@/shared/ui/StateViews';
import { useTheme } from '@/shared/ui/theme';
import type { Exercise } from '../domain/exercise';
import {
  FIELDS_BY_TYPE,
  parseSetInput,
  setToInput,
  type SetField,
  type SetFieldError,
  type SetInput,
  type SetValues,
} from '../domain/workout';

type Props = {
  exercise: Exercise;
  /** Rejecting shows an inline error; the typed values are kept so the user can retry. */
  onSubmit: (values: SetValues) => Promise<void>;
  /** Editing a saved set: the form starts from these values and offers `onCancel`. */
  initial?: SetValues;
  onCancel?: () => void;
  /** Logging a new set: the form starts from these values (the last set of the exercise), ready to log or change. */
  prefill?: SetValues;
};

const INTEGER_FIELDS: readonly SetField[] = ['reps', 'duration'];

/** Numeric inputs for one exercise's measurement type. Validation lives in the domain (`parseSetInput`). */
export function SetForm({ exercise, onSubmit, initial, onCancel, prefill }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [input, setInput] = useState<SetInput>(() => {
    const start = initial ?? prefill;
    return start ? setToInput(exercise.measurementType, start) : {};
  });
  const [errors, setErrors] = useState<Partial<Record<SetField, SetFieldError>>>({});
  const [saveFailed, setSaveFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const busy = useRef(false);

  const label = (field: SetField) =>
    field === 'weight' ? t('setForm.weight', { unit: 'kg' }) : t(`setForm.${field}`);

  const submit = async () => {
    if (busy.current) return;
    const parsed = parseSetInput(exercise.measurementType, input);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    busy.current = true;
    setSubmitting(true);
    setErrors({});
    setSaveFailed(false);
    try {
      await onSubmit(parsed.values);
    } catch {
      setSaveFailed(true);
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.form}>
      <View style={styles.fields}>
        {FIELDS_BY_TYPE[exercise.measurementType].map((field) => {
          const error = errors[field];
          return (
            <View key={field} style={styles.field}>
              <Text style={[styles.label, { color: theme.textMuted }]}>{label(field)}</Text>
              <TextInput
                testID={`set-input-${field}`}
                accessibilityLabel={label(field)}
                value={input[field] ?? ''}
                onChangeText={(text) => setInput((prev) => ({ ...prev, [field]: text }))}
                keyboardType={INTEGER_FIELDS.includes(field) ? 'number-pad' : 'decimal-pad'}
                returnKeyType="done"
                maxLength={8}
                style={[
                  styles.input,
                  {
                    color: theme.text,
                    backgroundColor: theme.surface,
                    borderColor: error ? theme.missed : theme.fieldBorder,
                  },
                ]}
              />
              {error ? (
                <InlineError message={t(`setForm.${error}`, { field: label(field) })} />
              ) : null}
            </View>
          );
        })}
      </View>
      {saveFailed ? <InlineError message={t('workout.actionError')} /> : null}
      <Button
        label={initial ? t('workout.saveSet') : t('workout.addSet')}
        onPress={submit}
        disabled={submitting}
      />
      {onCancel ? (
        <Button label={t('common.cancel')} variant="secondary" onPress={onCancel} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 8 },
  fields: { flexDirection: 'row', gap: 12 },
  field: { flex: 1, gap: 4 },
  label: { fontSize: 14, fontWeight: '600' },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 20,
    fontWeight: '600',
  },
});
