'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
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
  ownerToken?: symbol;
  resolve: (value: boolean) => void;
};

export type ConfirmQueueController = {
  enqueue: (options: ConfirmOptions, ownerToken?: symbol) => Promise<boolean>;
  settle: (expectedId: number, result: boolean) => void;
  cancelByOwner: (ownerToken: symbol) => void;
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
 * - Keying optional `ownerToken` allows unmounting an originating `useConfirm()` consumer to
 *   dismiss its pending confirmation even if `resetKey` did not change.
 */
export function createConfirmQueue(
  onActiveChange: (active: ConfirmQueueEntry | null) => void,
): ConfirmQueueController {
  let nextId = 1;
  let active: ConfirmQueueEntry | null = null;

  const enqueue = (options: ConfirmOptions, ownerToken?: symbol): Promise<boolean> => {
    if (active) {
      return Promise.resolve(false);
    }
    return new Promise<boolean>((resolve) => {
      const entry: ConfirmQueueEntry = { id: nextId++, options, ownerToken, resolve };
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

  const cancelByOwner = (ownerToken: symbol): void => {
    if (!active || active.ownerToken !== ownerToken) return;
    const toCancel = active;
    active = null;
    onActiveChange(null);
    toCancel.resolve(false);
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
    cancelByOwner,
    cancelAll,
    getActive: () => active,
  };
}

type ConfirmContextValue = {
  enqueue: (options: ConfirmOptions, ownerToken?: symbol) => Promise<boolean>;
  cancelByOwner: (ownerToken: symbol) => void;
};

const ConfirmContext = createContext<ConfirmContextValue | null>(null);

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

  const contextValue = useMemo<ConfirmContextValue>(
    () => ({
      enqueue: (options, ownerToken) => queueRef.current!.enqueue(options, ownerToken),
      cancelByOwner: (ownerToken) => {
        queueRef.current?.cancelByOwner(ownerToken);
      },
    }),
    [],
  );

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
    <ConfirmContext.Provider value={contextValue}>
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
  const ctx = useContext(ConfirmContext);
  const ownerRef = useRef<symbol | null>(null);
  if (!ownerRef.current) {
    ownerRef.current = Symbol('confirm-owner');
  }

  useEffect(() => {
    if (!ctx) return;
    const owner = ownerRef.current!;
    return () => {
      ctx.cancelByOwner(owner);
    };
  }, [ctx]);

  const confirm = useCallback<ConfirmFn>(
    (options) => (ctx ? ctx.enqueue(options, ownerRef.current!) : fallbackConfirm(options)),
    [ctx],
  );

  if (ctx) return confirm;
  if (process.env.NODE_ENV === 'development') {
    throw new Error('useConfirm must be used within a ConfirmDialogProvider.');
  }
  return fallbackConfirm;
}
