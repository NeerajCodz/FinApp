'use client';

import React from 'react';

export type SkipLinkProps = React.AnchorHTMLAttributes<HTMLAnchorElement> & {
  href?: string;
  children?: React.ReactNode;
};

/**
 * Visually hidden bypass link that appears at the top-left of the viewport on keyboard focus,
 * allowing keyboard and screen reader users to jump straight to the primary `<main>` landmark.
 */
export function SkipLink({
  href = '#main',
  children = 'Skip to content',
  className,
  ...props
}: SkipLinkProps) {
  return (
    <a {...props} href={href} className={['finapp-skip-link', className].filter(Boolean).join(' ')}>
      {children}
    </a>
  );
}
