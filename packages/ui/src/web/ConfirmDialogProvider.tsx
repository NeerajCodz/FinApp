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
 * Pure FIFO confirmation queue controller shared by ConfirmDialogProvider and unit tests.
 * Keying settlement on `expectedId` prevents `AlertDialog`'s `onConfirm -> onClose` sequence
 * from settling the next queued dialog after a confirmation.
 */
export function createConfirmQueue(
  onActiveChange: (active: ConfirmQueueEntry | null) => void,
): ConfirmQueueController {
  let nextId = 1;
  let active: ConfirmQueueEntry | null = null;
  const pending: ConfirmQueueEntry[] = [];

  const enqueue = (options: ConfirmOptions): Promise<boolean> =>
    new Promise<boolean>((resolve) => {
      const entry: ConfirmQueueEntry = { id: nextId++, options, resolve };
      if (!active) {
        active = entry;
        onActiveChange(active);
      } else {
        pending.push(entry);
      }
    });

  const settle = (expectedId: number, result: boolean): void => {
    if (!active || active.id !== expectedId) return;
    const settled = active;
    active = pending.shift() ?? null;
    onActiveChange(active);
    settled.resolve(result);
  };

  const cancelAll = (): void => {
    const toCancel: ConfirmQueueEntry[] = [];
    if (active) {
      toCancel.push(active);
      active = null;
    }
    while (pending.length > 0) {
      const item = pending.shift();
      if (item) toCancel.push(item);
    }
    onActiveChange(null);
    for (const item of toCancel) {
      item.resolve(false);
    }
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

export function ConfirmDialogProvider({ children }: ConfirmDialogProviderProps) {
  const [active, setActive] = useState<ConfirmQueueEntry | null>(null);
  const queueRef = useRef<ConfirmQueueController | null>(null);
  if (!queueRef.current) {
    queueRef.current = createConfirmQueue(setActive);
  }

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
