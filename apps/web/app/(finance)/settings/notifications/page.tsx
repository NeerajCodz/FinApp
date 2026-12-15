import type { Metadata } from 'next';
import NotificationSettingsScreen from './screen';

export const metadata: Metadata = {
  title: 'Notification settings',
};

export default function NotificationSettingsPage() {
  return <NotificationSettingsScreen />;
}
