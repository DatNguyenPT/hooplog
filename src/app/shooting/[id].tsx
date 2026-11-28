import { useLocalSearchParams } from 'expo-router';

import { ShootingSession } from '@/features/shooting/ui/ShootingSession';

export default function ShootingRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ShootingSession id={id} />;
}
