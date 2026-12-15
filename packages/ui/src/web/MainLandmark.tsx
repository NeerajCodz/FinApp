'use client';

import React from 'react';

export type MainLandmarkProps = React.HTMLAttributes<HTMLElement> & {
  id?: string;
  tabIndex?: number;
};

/**
 * Programmatically focusable `<main>` landmark paired with `SkipLink` so keyboard and
 * screen reader users can bypass repeated navigation and land directly in primary content.
 */
export function MainLandmark({
  id = 'main',
  tabIndex = -1,
  className,
  children,
  ...props
}: MainLandmarkProps) {
  return (
    <main
      {...props}
      id={id}
      tabIndex={tabIndex}
      className={['finapp-main-landmark', className].filter(Boolean).join(' ')}
    >
      {children}
    </main>
  );
}
