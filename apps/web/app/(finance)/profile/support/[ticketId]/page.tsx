import type { Metadata } from 'next';
import SupportTicketScreen from './screen';

export const metadata: Metadata = {
  title: 'Support ticket',
};

export default function SupportTicketPage() {
  return <SupportTicketScreen />;
}
