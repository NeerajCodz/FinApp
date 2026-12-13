import type { Metadata } from 'next';
import SyncSettingsScreen from './screen';

export const metadata: Metadata = {
  title: 'Sync settings',
};

export default function SyncSettingsPage() {
  return <SyncSettingsScreen />;
}
