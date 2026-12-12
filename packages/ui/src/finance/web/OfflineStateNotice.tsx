'use client';

import React from 'react';
import { WifiOff } from 'lucide-react';
import styles from './OfflineStateNotice.module.css';

export type OfflineStateNoticeProps = {
  title?: string;
  description: string;
  onRetry?: () => void | Promise<void>;
  retryLabel?: string;
  compact?: boolean;
  className?: string;
};

/** Inline offline status notice for online-backed sections and screens. */
export function OfflineStateNotice({
  title = 'You are offline',
  description,
  onRetry,
  retryLabel = 'Retry connection',
  compact = false,
  className,
}: OfflineStateNoticeProps) {
  const [checking, setChecking] = React.useState(false);

  const handleRetry = async () => {
    if (!onRetry || checking) return;
    setChecking(true);
    try {
      await onRetry();
    } finally {
      setChecking(false);
    }
  };

  return (
    <div
      role="status"
      className={`${styles.notice} ${compact ? styles.compact : ''} ${className ?? ''}`.trim()}
    >
      <div className={styles.content}>
        <span className={styles.icon} aria-hidden="true">
          <WifiOff size={compact ? 18 : 20} />
        </span>
        <div className={styles.copy}>
          <strong className={styles.title}>{title}</strong>
          <p className={styles.description}>{description}</p>
        </div>
      </div>
      {onRetry ? (
        <button
          type="button"
          className={styles.retry}
          disabled={checking}
          onClick={() => void handleRetry()}
        >
          {checking ? 'Checking…' : retryLabel}
        </button>
      ) : null}
    </div>
  );
}
