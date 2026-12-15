import type { Metadata } from 'next';
import PersonalAccountDetailScreen from './screen';

export const metadata: Metadata = {
  title: 'Account details',
};

export default function PersonalAccountDetailPage() {
  return <PersonalAccountDetailScreen />;
}
