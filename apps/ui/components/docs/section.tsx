import React from 'react';

/** A page section whose heading feeds the on-page table of contents. */
export function Section({
  id,
  title,
  level = 2,
  description,
  actions,
  children,
}: {
  id: string;
  title: string;
  level?: 2 | 3;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <section className="sc-section" aria-labelledby={id}>
      <div className="sc-section__head">
        <div>
          <Heading
            id={id}
            className={level === 2 ? 'sc-h2' : 'sc-h3'}
            data-toc={title}
            data-toc-level={level}
          >
            {title}
          </Heading>
          {description ? (
            <p className="sc-muted" style={{ margin: '6px 0 0', maxWidth: '70ch' }}>
              {description}
            </p>
          ) : null}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function PageHeader({
  eyebrow,
  title,
  lede,
  children,
}: {
  eyebrow: string;
  title: string;
  lede?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header>
      <p className="sc-eyebrow">{eyebrow}</p>
      <h1 className="sc-title">{title}</h1>
      {lede ? <p className="sc-lede">{lede}</p> : null}
      {children ? (
        <div className="sc-row" style={{ marginTop: 16 }}>
          {children}
        </div>
      ) : null}
    </header>
  );
}
