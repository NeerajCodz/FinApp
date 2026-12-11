'use client';

import { toast } from 'sonner';
import { useUndoSettlement as useSharedUndoSettlement } from '@finapp/ui/finance/use-undo-settlement';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';

/**
 * Undoes recorded settlements through the offline queue: applied on this device at once and
 * synced to the server (or straight away when online).
 */
export function useUndoSettlement() {
  const { userId, removeSettlement } = useBrowserSync();
  return useSharedUndoSettlement({ userId, removeSettlement, toast });
}
