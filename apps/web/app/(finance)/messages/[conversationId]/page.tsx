import type { Metadata } from 'next';
import DirectConversationScreen from './screen';

export const metadata: Metadata = {
  title: 'Conversation',
};

export default function DirectConversationPage() {
  return <DirectConversationScreen />;
}
