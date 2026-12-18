'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertDialog } from './overlay';

export type ConfirmOptions = {
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
};

export type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

export type ConfirmDialogProviderProps = {
  children: React.ReactNode;
  /**
   * Scope key (for example, route pathname + active user ID). Whenever this value changes,
   * any open confirmation dialog is dismissed and resolved to `false` so prompts cannot
   * outlive their route or account session.
   */
  resetKey?: string | number | null;
};

export type ConfirmQueueEntry = {
  id: number;
  options: ConfirmOptions;
  resolve: (value: boolean) => void;
};

export type ConfirmQueueController = {
  enqueue: (options: ConfirmOptions) => Promise<boolean>;
  settle: (expectedId: number, result: boolean) => void;
  cancelAll: () => void;
  getActive: () => ConfirmQueueEntry | null;
};

/**
 * Pure single-flight confirmation controller shared by ConfirmDialogProvider and unit tests.
 * - Rejects overlapping `enqueue` calls while a confirmation is already active (resolving `false`)
 *   so double-clicks or rapid re-triggers cannot queue duplicate destructive actions.
 * - Clears `active` before resolving so sequential `await confirm(A)` -> `await confirm(B)` works.
 * - Keying settlement on `expectedId` prevents `AlertDialog`'s `onConfirm -> onClose` sequence
 *   from double-settling or dismissing a subsequent dialog.
 */
export function createConfirmQueue(
  onActiveChange: (active: ConfirmQueueEntry | null) => void,
): ConfirmQueueController {
  let nextId = 1;
  let active: ConfirmQueueEntry | null = null;

  const enqueue = (options: ConfirmOptions): Promise<boolean> => {
    if (active) {
      return Promise.resolve(false);
    }
    return new Promise<boolean>((resolve) => {
      const entry: ConfirmQueueEntry = { id: nextId++, options, resolve };
      active = entry;
      onActiveChange(active);
    });
  };

  const settle = (expectedId: number, result: boolean): void => {
    if (!active || active.id !== expectedId) return;
    const settled = active;
    active = null;
    onActiveChange(null);
    settled.resolve(result);
  };

  const cancelAll = (): void => {
    if (!active) return;
    const toCancel = active;
    active = null;
    onActiveChange(null);
    toCancel.resolve(false);
  };

  return {
    enqueue,
    settle,
    cancelAll,
    getActive: () => active,
  };
}

const ConfirmContext = createContext<ConfirmFn | null>(null);

const fallbackConfirm: ConfirmFn = () => Promise.resolve(false);

export function ConfirmDialogProvider({ children, resetKey }: ConfirmDialogProviderProps) {
  const [active, setActive] = useState<ConfirmQueueEntry | null>(null);
  const queueRef = useRef<ConfirmQueueController | null>(null);
  if (!queueRef.current) {
    queueRef.current = createConfirmQueue(setActive);
  }
  const prevResetKeyRef = useRef(resetKey);

  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      queueRef.current?.cancelAll();
    }
  }, [resetKey]);

  useEffect(() => {
    const queue = queueRef.current;
    return () => {
      queue?.cancelAll();
    };
  }, []);

  const confirm = useCallback<ConfirmFn>((options) => {
    return queueRef.current!.enqueue(options);
  }, []);

  const activeId = active?.id ?? null;

  const handleClose = useCallback(() => {
    if (activeId !== null) {
      queueRef.current?.settle(activeId, false);
    }
  }, [activeId]);

  const handleConfirm = useCallback(() => {
    if (activeId !== null) {
      queueRef.current?.settle(activeId, true);
    }
  }, [activeId]);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <AlertDialog
        key={active?.id ?? 'idle'}
        visible={active !== null}
        onClose={handleClose}
        onConfirm={handleConfirm}
        title={active?.options.title}
        description={active?.options.description}
        confirmLabel={active?.options.confirmLabel}
        cancelLabel={active?.options.cancelLabel}
        destructive={active?.options.destructive}
      />
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const confirm = useContext(ConfirmContext);
  if (confirm) return confirm;
  if (process.env.NODE_ENV === 'development') {
    throw new Error('useConfirm must be used within a ConfirmDialogProvider.');
  }
  return fallbackConfirm;
}
