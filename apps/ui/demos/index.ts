import { chartDemos } from './charts';
import type { Demo } from './types';
import { displayDemos } from './web-display';
import { formDemos } from './web-forms';
import { overlayDemos } from './web-overlays';

/** Live demos keyed by catalog slug. */
export const DEMOS: Readonly<Record<string, Demo>> = {
  ...formDemos,
  ...displayDemos,
  ...overlayDemos,
  ...chartDemos,
};

export function getDemo(slug: string): Demo | undefined {
  return DEMOS[slug];
}

export type { Demo };
