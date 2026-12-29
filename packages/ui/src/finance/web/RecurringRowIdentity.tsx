import React, { type ReactNode } from 'react';
import { Repeat2 } from 'lucide-react';
import styles from './RecurringLayout.module.css';

/** Existing recurring row identity presentation. The parent supplies only
 * the actual authorized text; actions and schedule semantics stay outside. */
export function RecurringRowIdentity({ title, children }: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <span className={styles.identity}>
      <span className={styles.tile}>
        <Repeat2 size={17} aria-hidden="true" />
      </span>
      <span className={styles.rowText}>
        <strong>{title}</strong>
        {children}
      </span>
    </span>
  );
}

export function RecurringCadenceText({ children }: { children: ReactNode }) {
  return <span className={styles.cadence}>{children}</span>;
}
