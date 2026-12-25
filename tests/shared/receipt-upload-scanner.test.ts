import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const states: unknown[] = [];
const refs: { current: unknown }[] = [];
const effectDeps: (readonly unknown[] | undefined)[] = [];
let stateCursor = 0;
let refCursor = 0;
let effectCursor = 0;

function resetHooks() {
  states.length = 0;
  refs.length = 0;
  effectDeps.length = 0;
  stateCursor = 0;
  refCursor = 0;
  effectCursor = 0;
}

function renderHook<T>(render: () => T): T {
  stateCursor = 0;
  refCursor = 0;
  effectCursor = 0;
  return render();
}

vi.mock('react', () => {
  const useState = <T>(initial: T | (() => T)) => {
    const index = stateCursor++;
    if (!(index in states)) {
      states[index] = typeof initial === 'function' ? (initial as () => T)() : initial;
    }
    const setState = (next: T | ((current: T) => T)) => {
      states[index] =
        typeof next === 'function' ? (next as (current: T) => T)(states[index] as T) : next;
    };
    return [states[index] as T, setState] as const;
  };
  const useRef = <T>(initial: T) => {
    const index = refCursor++;
    if (!(index in refs)) refs[index] = { current: initial };
    return refs[index] as { current: T };
  };
  const useEffect = (effect: () => void | (() => void), deps?: readonly unknown[]) => {
    const index = effectCursor++;
    const prev = effectDeps[index];
    const changed =
      !prev ||
      !deps ||
      prev.length !== deps.length ||
      deps.some((dep, i) => !Object.is(dep, prev[i]));
    if (changed) {
      effectDeps[index] = deps ? [...deps] : undefined;
      effect();
    }
  };
  const useCallback = <T extends (...args: never[]) => unknown>(fn: T) => fn;
  return {
    default: { useState, useRef, useEffect, useCallback },
    useState,
    useRef,
    useEffect,
    useCallback,
  };
});

import { useReceiptUploadScanner, type ReceiptDraft } from '../../packages/ui/src/ai/receiptScan';

const sampleDraft: ReceiptDraft = {
  title: 'Corner Cafe',
  merchant: 'Corner Cafe',
  occurredAt: Date.UTC(2026, 10, 20, 12),
  currency: 'INR',
  amountMinor: 50400n,
  items: [
    { id: 'scan-1', title: 'Cold coffee', amountMinor: 30000n, quantity: 2 },
    { id: 'scan-2', title: 'Sandwich', amountMinor: 20400n, lowConfidence: true },
  ],
  taxMinor: 0n,
  lowConfidence: ['occurredAt'],
  warnings: [],
};

describe('useReceiptUploadScanner', () => {
  beforeEach(() => {
    resetHooks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects invalid files before uploading and sets error phase', async () => {
    const generateUploadUrl = vi.fn();
    const parse = vi.fn();
    const onFields = vi.fn();
    const onCurrencyChange = vi.fn();

    let hook = renderHook(() =>
      useReceiptUploadScanner({
        currency: 'INR',
        generateUploadUrl,
        parse,
        onFields,
        onCurrencyChange,
      }),
    );

    const result = await hook.scanUpload({
      body: new Blob(['pdf'], { type: 'application/pdf' }),
      mimeType: 'application/pdf',
      fileName: 'bill.pdf',
      size: 120,
    });
    expect(result).toBeNull();
    expect(generateUploadUrl).not.toHaveBeenCalled();

    hook = renderHook(() =>
      useReceiptUploadScanner({
        currency: 'INR',
        generateUploadUrl,
        parse,
        onFields,
        onCurrencyChange,
      }),
    );
    expect(hook.phase).toBe('error');
    expect(hook.error).toMatch(/JPEG/);
  });

  it('uploads via fetch, parses, invokes onSuccess before onFields, and reacts to currency precision changes', async () => {
    const order: string[] = [];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ storageId: 'storage-123' }),
    } as Response);
    const generateUploadUrl = vi.fn(async () => ({
      uploadUrl: 'https://upload.example.test/put',
      ticket: 'ticket-1',
    }));
    const registerUpload = vi.fn(async () => undefined);
    const parse = vi.fn(async () => sampleDraft);
    const onSuccess = vi.fn(() => {
      order.push('success');
    });
    const onFields = vi.fn(() => {
      order.push('fields');
    });
    const onCurrencyChange = vi.fn();
    const onReview = vi.fn();

    let currency = 'INR';
    const render = () =>
      renderHook(() =>
        useReceiptUploadScanner({
          currency,
          generateUploadUrl,
          registerUpload,
          parse,
          onFields,
          onCurrencyChange,
          onReview,
          onSuccess,
        }),
      );

    const hook = render();
    const fields = await hook.scanUpload({
      body: new Blob(['img'], { type: 'image/jpeg' }),
      mimeType: 'image/jpg',
      fileName: 'receipt.jpg',
      size: 2048,
    });

    expect(fetchMock).toHaveBeenCalledWith('https://upload.example.test/put', {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg' },
      body: expect.any(Blob),
    });
    expect(registerUpload).toHaveBeenCalledWith({
      storageId: 'storage-123',
      ticket: 'ticket-1',
    });
    expect(parse).toHaveBeenCalledWith({
      storageId: 'storage-123',
      ticket: 'ticket-1',
      currency: 'INR',
    });
    expect(order).toEqual(['success', 'fields']);
    expect(fields?.amount).toBe('504.00');
    expect(onFields).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Corner Cafe', amount: '504.00' }),
      expect.objectContaining({ fields: ['occurredAt'], itemIds: ['scan-2'] }),
    );

    // Switching to USD (same 2 minor digits) refreshes review without rescaling amounts.
    currency = 'USD';
    render();
    expect(onCurrencyChange).not.toHaveBeenCalled();
    expect(onReview).toHaveBeenCalledWith(
      expect.objectContaining({
        fields: expect.arrayContaining(['currency']),
        warnings: expect.arrayContaining([expect.stringMatching(/INR.*USD/)]),
      }),
    );

    // Switching to JPY (0 minor digits) triggers precision rescaling and refreshes review.
    currency = 'JPY';
    render();
    expect(onCurrencyChange).toHaveBeenCalledWith('USD', 'JPY');
    expect(onReview).toHaveBeenCalledTimes(2);
  });
});
