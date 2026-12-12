'use client';

import type { PickedFile } from '@finapp/ui/ai/composer-files';
import { useFinaiAssistant as useSharedFinaiAssistant } from '@finapp/ui/ai/hooks';

const resolveWebUpload = (file: PickedFile<File>) => ({
  body: file.source,
  contentType: file.source.type || 'application/octet-stream',
});

/** State and actions for the FinAI assistant screen (web). */
export function useFinaiAssistant(enabled: boolean, initialId: string | null = null) {
  return useSharedFinaiAssistant(enabled, initialId, resolveWebUpload);
}
