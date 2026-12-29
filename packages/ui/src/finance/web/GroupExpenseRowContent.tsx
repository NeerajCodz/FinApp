import React from 'react';
import styles from './GroupSettle.module.css';

/** Shared existing FinApp row content only. The host retains its own icon,
 * layout, timeline markers, authorized text and optional operations. */
export function GroupExpenseRowContent({ title, secondary, amountText }: {
  title: string;
  secondary: string;
  amountText: string;
}) {
  return (
    <>
      <span className={styles.choiceCopy}>
        <strong>{title}</strong>
        <small>{secondary}</small>
      </span>
      <strong className={styles.amount}>{amountText}</strong>
    </>
  );
}
