import { describe, expect, it } from 'vitest';
import { resolveOnlineQueryState } from '../../packages/ui/src/finance/onlineQueryState';

describe('resolveOnlineQueryState', () => {
  it('returns offline whenever disconnected regardless of data state', () => {
    expect(resolveOnlineQueryState({ isConnected: false, data: undefined })).toBe('offline');
    expect(resolveOnlineQueryState({ isConnected: false, data: [] })).toBe('offline');
    expect(resolveOnlineQueryState({ isConnected: false, data: ['item'] })).toBe('offline');
    expect(resolveOnlineQueryState({ isConnected: false, data: null })).toBe('offline');
    expect(
      resolveOnlineQueryState({
        isConnected: false,
        data: { items: ['a'] },
        isEmpty: (value) => value.items.length === 0,
      }),
    ).toBe('offline');
  });

  it('returns loading when connected and data is undefined', () => {
    expect(resolveOnlineQueryState({ isConnected: true, data: undefined })).toBe('loading');
    expect(
      resolveOnlineQueryState({
        isConnected: true,
        data: undefined,
        isEmpty: () => true,
      }),
    ).toBe('loading');
  });

  it('returns empty for empty arrays and null values when connected', () => {
    expect(resolveOnlineQueryState({ isConnected: true, data: [] })).toBe('empty');
    expect(resolveOnlineQueryState({ isConnected: true, data: null })).toBe('empty');
  });

  it('returns ready for non-empty arrays and non-null objects when connected', () => {
    expect(resolveOnlineQueryState({ isConnected: true, data: [{ id: 1 }] })).toBe('ready');
    expect(resolveOnlineQueryState({ isConnected: true, data: { id: 'list-1' } })).toBe('ready');
  });

  it('uses custom isEmpty predicate when provided', () => {
    expect(
      resolveOnlineQueryState({
        isConnected: true,
        data: { incoming: [], outgoing: [] },
        isEmpty: (value) => value.incoming.length === 0 && value.outgoing.length === 0,
      }),
    ).toBe('empty');

    expect(
      resolveOnlineQueryState({
        isConnected: true,
        data: { incoming: [{ id: '1' }], outgoing: [] },
        isEmpty: (value) => value.incoming.length === 0 && value.outgoing.length === 0,
      }),
    ).toBe('ready');
  });
});
