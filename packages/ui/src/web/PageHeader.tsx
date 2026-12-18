'use client';

import React from 'react';
import { Heading, type HeadingVariant } from './typography';

export type PageHeaderProps = Omit<React.HTMLAttributes<HTMLElement>, 'title'> & {
  title: React.ReactNode;
  titleVariant?: HeadingVariant;
  subtitle?: React.ReactNode;
  eyebrow?: React.ReactNode;
  leading?: React.ReactNode;
  actions?: React.ReactNode;
  headingClassName?: string;
  titleClassName?: string;
  subtitleClassName?: string;
  actionsClassName?: string;
};

/**
 * Shared page header primitive that always renders its title as an `<h1>`
 * via {@link Heading} so every screen exposes a single top-level page heading.
 */
export function PageHeader({
  title,
  titleVariant = 'title',
  subtitle,
  eyebrow,
  leading,
  actions,
  className,
  headingClassName,
  titleClassName,
  subtitleClassName,
  actionsClassName,
  ...props
}: PageHeaderProps) {
  return (
    <header className={['finapp-page-header', className].filter(Boolean).join(' ')} {...props}>
      {leading}
      <div className={['finapp-page-header__heading', headingClassName].filter(Boolean).join(' ')}>
        {eyebrow}
        <Heading level={1} variant={titleVariant} className={titleClassName}>
          {title}
        </Heading>
        {subtitle !== undefined &&
          subtitle !== null &&
          (typeof subtitle === 'string' ? (
            <p
              className={['finapp-page-header__subtitle', subtitleClassName]
                .filter(Boolean)
                .join(' ')}
            >
              {subtitle}
            </p>
          ) : (
            subtitle
          ))}
      </div>
      {actions !== undefined && actions !== null && (
        <div
          className={['finapp-page-header__actions', actionsClassName].filter(Boolean).join(' ')}
        >
          {actions}
        </div>
      )}
    </header>
  );
}
