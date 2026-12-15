import type { Metadata } from 'next';
import NotificationsScreen from './screen';

export const metadata: Metadata = {
  title: 'Notifications',
};

export default function NotificationsPage() {
  return <NotificationsScreen />;
}
