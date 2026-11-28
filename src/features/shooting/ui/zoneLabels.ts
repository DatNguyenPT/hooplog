import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import type { ShotZone } from '../domain/zones';

/** The name of a zone, or "No zone" for null. */
export function useZoneLabel(): (zone: ShotZone | null) => string {
  const { t } = useTranslation();
  return useCallback((zone) => t(`zones.${zone ?? 'none'}`), [t]);
}
