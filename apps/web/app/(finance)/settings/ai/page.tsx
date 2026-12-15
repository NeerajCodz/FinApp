import type { Metadata } from 'next';
import AiSettingsScreen from './screen';

export const metadata: Metadata = {
  title: 'AI settings',
};

export default function AiSettingsPage() {
  return <AiSettingsScreen />;
}
