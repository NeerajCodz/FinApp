import type { PickedFile } from '@finapp/ui/ai/composer-files';
import { useFinaiAssistant as useSharedFinaiAssistant } from '@finapp/ui/ai/hooks';
import type { NativeSource } from './finaiFiles';

const resolveMobileUpload = async (file: PickedFile<NativeSource>) => {
  const blob = await (await fetch(file.source.uri)).blob();
  return {
    body: blob,
    contentType: file.source.mimeType || blob.type || 'application/octet-stream',
  };
};

/** State and actions for the FinAI assistant screen (mobile). */
export function useFinaiAssistant(enabled: boolean, initialId: string | null = null) {
  return useSharedFinaiAssistant(enabled, initialId, resolveMobileUpload);
}
