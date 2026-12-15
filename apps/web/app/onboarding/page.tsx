import type { Metadata } from 'next';
import OnboardingScreen from './screen';

export const metadata: Metadata = {
  title: 'Onboarding',
};

export default function OnboardingPage() {
  return <OnboardingScreen />;
}
