import type { Metadata } from 'next';
import CurrencySettingsScreen from './screen';

export const metadata: Metadata = {
  title: 'Currency settings',
};

export default function CurrencySettingsPage() {
  return <CurrencySettingsScreen />;
}
