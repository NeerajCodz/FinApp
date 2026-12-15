import type { Metadata } from 'next';
import GroupSettingsScreen from './screen';

export const metadata: Metadata = {
  title: 'Group settings',
};

export default function GroupSettingsPage() {
  return <GroupSettingsScreen />;
}
