'use client';

import React, { useId } from 'react';

export type AccessibleTableProps = Omit<React.TableHTMLAttributes<HTMLTableElement>, 'children'> & {
  caption: string;
  captionHidden?: boolean;
  captionClassName?: string;
  wrapperClassName?: string;
  wrapperStyle?: React.CSSProperties;
  children: React.ReactNode;
};

export type TableHeadProps = React.HTMLAttributes<HTMLTableSectionElement>;

export type TableHeaderCellProps = Omit<
  React.ThHTMLAttributes<HTMLTableCellElement>,
  'children' | 'scope'
> & {
  scope?: 'col' | 'row' | 'colgroup' | 'rowgroup';
  visuallyHidden?: boolean;
  children: React.ReactNode;
};

const VISIBLE_CAPTION_STYLE: React.CSSProperties = {
  captionSide: 'top',
  padding: '0.5rem 0',
  textAlign: 'left',
  fontWeight: 600,
  color: 'var(--finapp-foreground)',
};

export function AccessibleTable({
  caption,
  captionHidden = false,
  captionClassName,
  wrapperClassName,
  wrapperStyle,
  children,
  ...tableProps
}: AccessibleTableProps) {
  const captionId = useId();
  const resolvedCaptionClass = captionHidden
    ? captionClassName
      ? `finapp-sr-only ${captionClassName}`
      : 'finapp-sr-only'
    : captionClassName;

  return (
    <div
      role="region"
      aria-labelledby={captionId}
      tabIndex={0}
      className={wrapperClassName}
      style={wrapperClassName ? wrapperStyle : { overflowX: 'auto', ...wrapperStyle }}
    >
      <table {...tableProps}>
        <caption
          id={captionId}
          className={resolvedCaptionClass}
          style={captionHidden || captionClassName ? undefined : VISIBLE_CAPTION_STYLE}
        >
          {caption}
        </caption>
        {children}
      </table>
    </div>
  );
}

export function TableHead({ children, ...props }: TableHeadProps) {
  return <thead {...props}>{children}</thead>;
}

export function TableHeaderCell({
  scope = 'col',
  visuallyHidden = false,
  children,
  ...props
}: TableHeaderCellProps) {
  return (
    <th scope={scope} {...props}>
      {visuallyHidden ? <span className="finapp-sr-only">{children}</span> : children}
    </th>
  );
}
