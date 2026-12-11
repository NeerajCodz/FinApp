import { useUndoSettlement as useSharedUndoSettlement } from '@finapp/ui/finance/use-undo-settlement';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { toast } from './toast';

/**
 * Undoes recorded settlements through the offline queue: applied on this device at once and
 * synced to the server (or straight away when online).
 */
export function useUndoSettlement() {
  const { userId, removeSettlement } = useLocalSync();
  return useSharedUndoSettlement({ userId, removeSettlement, toast });
}
