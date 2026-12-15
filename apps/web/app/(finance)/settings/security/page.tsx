import type { Metadata } from 'next';
import SecuritySettingsScreen from './screen';

export const metadata: Metadata = {
  title: 'Security settings',
};

export default function SecuritySettingsPage() {
  return <SecuritySettingsScreen />;
}
