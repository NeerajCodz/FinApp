import type React from 'react';
import type { PlaygroundState } from '@/lib/playground';

export interface Demo {
  /** The snippet shown on the Code tab. */
  code: string;
  Preview: React.ComponentType;
  /** Renders the component from the props playground's state. */
  Playground?: React.ComponentType<{ state: PlaygroundState }>;
  /** Let the preview fill the stage instead of centring it. */
  stretch?: boolean;
}

export const str = (state: PlaygroundState, key: string, fallback = '') =>
  typeof state[key] === 'string' ? (state[key] as string) : fallback;
export const num = (state: PlaygroundState, key: string, fallback = 0) =>
  typeof state[key] === 'number' ? (state[key] as number) : fallback;
export const bool = (state: PlaygroundState, key: string, fallback = false) =>
  typeof state[key] === 'boolean' ? (state[key] as boolean) : fallback;
/** A select value narrowed to the component's union (the control only offers valid options). */
export const pick = <T extends string>(state: PlaygroundState, key: string, fallback: T) =>
  (typeof state[key] === 'string' ? state[key] : fallback) as T;
