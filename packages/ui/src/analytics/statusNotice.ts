export type AnalyticsStatusNoticeInput = {
  isConnected: boolean;
  rangeLoading: boolean;
  groupRangeLoading?: boolean;
  hasCoreError: boolean;
  hasRangeError: boolean;
  hasGroupRangeError?: boolean;
  hasAuxiliaryError?: boolean;
};

export type AnalyticsStatusNoticeState = {
  kind: 'loading' | 'offline' | 'error';
  role: 'status' | 'alert';
  message: string;
  showRetry: boolean;
  isDestructive: boolean;
};

export function resolveAnalyticsStatusNotice(
  input: AnalyticsStatusNoticeInput,
): AnalyticsStatusNoticeState | null {
  if (input.hasCoreError) {
    return {
      kind: 'error',
      role: 'alert',
      message: "Couldn't load analytics right now.",
      showRetry: true,
      isDestructive: true,
    };
  }

  if (input.rangeLoading || input.groupRangeLoading) {
    return {
      kind: 'loading',
      role: 'status',
      message: input.rangeLoading ? 'Refreshing transactions…' : 'Refreshing shared activity…',
      showRetry: false,
      isDestructive: false,
    };
  }

  if (!input.isConnected) {
    return {
      kind: 'offline',
      role: 'status',
      message: "You're offline. Showing saved data for this period.",
      showRetry: false,
      isDestructive: false,
    };
  }

  if (input.hasRangeError || input.hasGroupRangeError || input.hasAuxiliaryError) {
    return {
      kind: 'error',
      role: 'alert',
      message: "Some data for this period couldn't be loaded. Showing saved data.",
      showRetry: true,
      isDestructive: true,
    };
  }

  return null;
}
