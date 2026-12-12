import React from 'react';
import { groupErrorMessage } from './groupSettle';

export type UndoSettlementToast = {
  info: (message: string, options: { description: string }) => void;
  error: (message: string, options: { description: string }) => void;
};

export type UseUndoSettlementOptions = {
  userId: string | null | undefined;
  removeSettlement: (localId: string) => Promise<{ queued: boolean }>;
  toast: UndoSettlementToast;
};

/**
 * Undoes recorded settlements through the offline queue: applied on this device at once and
 * synced to the server (or straight away when online).
 */
export function useUndoSettlement({ userId, removeSettlement, toast }: UseUndoSettlementOptions) {
  return React.useCallback(
    async (localIds: readonly string[]) => {
      if (!userId || !localIds.length) return false;
      try {
        let queued = false;
        for (const localId of localIds) queued = (await removeSettlement(localId)).queued || queued;
        toast.info(localIds.length > 1 ? 'Payments undone' : 'Payment undone', {
          description: queued
            ? 'Undone on this device. It syncs when you are back online.'
            : 'The balance is open again.',
        });
        return true;
      } catch (cause) {
        toast.error('Could not undo the payment', {
          description: groupErrorMessage(cause, 'Try again.'),
        });
        return false;
      }
    },
    [removeSettlement, toast, userId],
  );
}
