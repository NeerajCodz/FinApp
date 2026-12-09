import { useLocalSearchParams } from 'expo-router';
import { ListAnalyticsScreen } from '@/components/lists/ListAnalyticsScreen';

export default function ListAnalyticsRoute() {
  const { id, linkToken } = useLocalSearchParams<{ id: string; linkToken?: string }>();
  return id ? <ListAnalyticsScreen listId={id} linkToken={linkToken} /> : null;
}
