import React, { type ReactNode } from 'react';
import styles from './CategoriesOverview.module.css';

/** Original category row identity layout. The caller retains its actions,
 * icon selection and any independently authorized descriptive copy. */
export function CategoryRowIdentity({ name, icon, children }: {
  name: string;
  icon: ReactNode;
  children?: ReactNode;
}) {
  return (
    <span className={styles.categoryName}>
      <span className={styles.icon} aria-hidden="true">{icon}</span>
      <span className={styles.identity}>
        <strong>{name}</strong>
        {children}
      </span>
    </span>
  );
}
