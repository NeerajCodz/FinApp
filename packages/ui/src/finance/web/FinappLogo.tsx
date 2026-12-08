import type { CSSProperties } from 'react';
import styles from './FinappLogo.module.css';

export type FinappLogoVariant = 'primary' | 'admin' | 'transparent';

export function FinappLogo({
  size,
  variant = 'primary',
  className = '',
  decorative = false,
}: {
  size?: number | string;
  variant?: FinappLogoVariant;
  className?: string;
  decorative?: boolean;
}) {
  const dimension = typeof size === 'number' ? `${size}px` : size;
  const style: CSSProperties | undefined = dimension
    ? { width: dimension, height: dimension }
    : undefined;

  return (
    <span
      className={`${styles.logo}${className ? ` ${className}` : ''}`}
      data-variant={variant}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : 'Finapp logo'}
      aria-hidden={decorative ? true : undefined}
      style={style}
    />
  );
}
