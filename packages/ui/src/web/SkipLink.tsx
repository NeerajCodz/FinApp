'use client';

import React from 'react';

export type SkipLinkProps = React.AnchorHTMLAttributes<HTMLAnchorElement> & {
  href?: string;
  children?: React.ReactNode;
};

function resolveTargetId(href: string): string | null {
  if (!href.startsWith('#') || href.length <= 1) return null;
  const raw = href.slice(1);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * Visually hidden bypass link that appears at the top-left of the viewport on keyboard focus,
 * allowing keyboard and screen reader users to jump straight to the primary `<main>` landmark.
 */
export function SkipLink({
  href = '#main',
  children = 'Skip to content',
  className,
  onClick,
  ...props
}: SkipLinkProps) {
  const handleClick: React.MouseEventHandler<HTMLAnchorElement> = (event) => {
    onClick?.(event);
    if (event.defaultPrevented || typeof document === 'undefined') return;
    const targetId = resolveTargetId(href);
    if (!targetId) return;
    const target = document.getElementById(targetId);
    if (!target) return;
    if (!target.hasAttribute('tabindex')) {
      target.setAttribute('tabindex', '-1');
    }
    target.focus();
  };

  return (
    <a
      {...props}
      href={href}
      onClick={handleClick}
      className={['finapp-skip-link', className].filter(Boolean).join(' ')}
    >
      {children}
    </a>
  );
}
