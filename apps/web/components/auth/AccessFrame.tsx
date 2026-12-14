import type { ReactNode } from 'react';
import { SkipLink, ThemeProvider } from '@finapp/ui/web';

type AccessFrameAsideProps =
  | {
      aside: ReactNode;
      asideLabel: string;
      layoutVariant?: 'default' | 'login';
    }
  | {
      aside?: undefined;
      asideLabel?: never;
      layoutVariant?: never;
    };

export type AccessFrameProps = AccessFrameAsideProps & {
  brand: ReactNode;
  headerAction?: ReactNode;
  footer: ReactNode;
  skipLabel?: string;
  children: ReactNode;
};

export function AccessFrame({
  brand,
  headerAction,
  aside,
  asideLabel,
  layoutVariant = 'default',
  footer,
  skipLabel = 'Skip to content',
  children,
}: AccessFrameProps) {
  return (
    <ThemeProvider forcedMode="dark">
      <div className="mcp-access-page">
        <SkipLink href="#main">{skipLabel}</SkipLink>
        <header className="mcp-access-header">
          {brand}
          {headerAction}
        </header>
        {aside ? (
          <div
            className={`mcp-access-layout${layoutVariant === 'login' ? ' mcp-access-layout--login' : ''}`}
          >
            <aside className="mcp-access-story" aria-label={asideLabel}>
              {aside}
            </aside>
            <main id="main" tabIndex={-1} className="mcp-access-main">
              {children}
            </main>
          </div>
        ) : (
          <main id="main" tabIndex={-1} className="mcp-access-main">
            {children}
          </main>
        )}
        <footer className="mcp-access-footer">{footer}</footer>
      </div>
    </ThemeProvider>
  );
}
