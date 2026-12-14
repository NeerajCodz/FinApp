import type { Metadata } from 'next';
import TrashSettingsScreen from './screen';

export const metadata: Metadata = {
  title: 'Trash settings',
};

export default function TrashSettingsPage() {
  return <TrashSettingsScreen />;
}
