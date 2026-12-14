import type { Metadata } from 'next';
import AppearanceSettingsScreen from './screen';

export const metadata: Metadata = {
  title: 'Appearance settings',
};

export default function AppearanceSettingsPage() {
  return <AppearanceSettingsScreen />;
}
