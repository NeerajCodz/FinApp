import { useLocalSearchParams } from 'expo-router';
import { ListAnalyticsScreen } from '@/components/lists/ListAnalyticsScreen';

export default function SharedListAnalyticsRoute() {
  const { token } = useLocalSearchParams<{ token: string }>();
  return token ? <ListAnalyticsScreen token={token} /> : null;
}
