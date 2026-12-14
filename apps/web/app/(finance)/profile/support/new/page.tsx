import type { Metadata } from 'next';
import NewSupportTicketScreen from './screen';

export const metadata: Metadata = {
  title: 'New support ticket',
};

export default function NewSupportTicketPage() {
  return <NewSupportTicketScreen />;
}
