export type OnlineQueryState = 'offline' | 'loading' | 'empty' | 'ready';

export type ResolveOnlineQueryStateInput<T> = {
  isConnected: boolean;
  data: T | undefined;
  isEmpty?: (data: T) => boolean;
};

/**
 * Resolves the UI state of an online-backed query.
 * Evaluates connectivity before data presence so offline screens never show
 * infinite loaders or false empty states.
 */
export function resolveOnlineQueryState<T>({
  isConnected,
  data,
  isEmpty,
}: ResolveOnlineQueryStateInput<T>): OnlineQueryState {
  if (!isConnected) return 'offline';
  if (data === undefined) return 'loading';
  if (isEmpty) return isEmpty(data) ? 'empty' : 'ready';
  if (Array.isArray(data)) return data.length === 0 ? 'empty' : 'ready';
  if (data === null) return 'empty';
  return 'ready';
}
