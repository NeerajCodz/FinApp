import type { Metadata } from 'next';
import ReportScreen from './screen';

export const metadata: Metadata = {
  title: 'Report an issue',
};

export default function ReportPage() {
  return <ReportScreen />;
}
