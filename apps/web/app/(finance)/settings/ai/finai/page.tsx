import type { Metadata } from 'next';
import FinaiSettingsScreen from './screen';

export const metadata: Metadata = {
  title: 'FinAI settings',
};

export default function FinaiSettingsPage() {
  return <FinaiSettingsScreen />;
}
