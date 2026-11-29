import React from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import { FinaiAssistantScreen } from '@finapp/ui/ai';
import { useFinaiAssistant } from '@/hooks/useFinaiAssistant';
import { useFinaiDecide } from '@/hooks/useFinaiDecide';
import { pickFinaiFiles } from '@/hooks/finaiFiles';
import { toast } from '@/lib/toast';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { ChatRouteOptions } from '@/components/ChatRouteOptions';

export default function FinaiScreen() {
  const { userId, isConnected } = useLocalSync();
  const live = Boolean(userId && isConnected);
  // "Open" on a FinAI toast links here with the chat to show.
  const { c: requested } = useLocalSearchParams<{ c?: string }>();
  const assistant = useFinaiAssistant(live, requested ?? null);
  const { select } = assistant;
  React.useEffect(() => {
    if (requested) select(requested);
  }, [requested, select]);
  const decide = useFinaiDecide();
  const finaiSettings = useQuery(api.ai.settings.get, live ? {} : 'skip');
  return (
    <>
      <ChatRouteOptions />
      <FinaiAssistantScreen
        available={assistant.available && live}
        conversations={assistant.conversations}
        activeId={assistant.activeId}
        onSelect={assistant.select}
        onDelete={(id) => void assistant.remove(id)}
        messages={assistant.messages}
        loading={assistant.loading}
        canLoadOlder={assistant.canLoadOlder}
        onLoadOlder={assistant.loadOlder}
        draft={assistant.draft}
        onDraftChange={assistant.setDraft}
        onSend={(text) => void assistant.send(text)}
        sending={assistant.sending}
        error={
          !userId
            ? 'Sign in to chat with FinAI.'
            : isConnected
              ? assistant.error
              : 'You’re offline. Reconnect to chat with FinAI.'
        }
        onDecide={decide}
        showSteps={finaiSettings?.showSteps !== false}
        attachments={assistant.attachments}
        onAttach={
          finaiSettings?.allowAttachments === false
            ? undefined
            : (source) => {
                pickFinaiFiles(source)
                  .then((picked) => picked.length && assistant.attach(picked))
                  .catch((cause: unknown) =>
                    toast.error(
                      cause instanceof Error && cause.message === 'CAMERA_PERMISSION'
                        ? 'Allow camera access in Settings to take a photo.'
                        : 'Couldn’t open the picker.',
                    ),
                  );
              }
        }
        onRemoveAttachment={assistant.removeAttachment}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      />
    </>
  );
}
