'use client';

import { toast } from 'sonner';
import { useFinaiDecide as useSharedFinaiDecide } from '@finapp/ui/ai/hooks';

/** Confirms or cancels a FinAI card as the signed-in user, with toasts for the outcome. */
export function useFinaiDecide() {
  return useSharedFinaiDecide(toast);
}
