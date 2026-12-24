import Link from 'next/link';
import type { ReactNode } from 'react';
import { SkipLink, ThemeProvider } from '@finapp/ui/web';
import { FinappLogo } from '@finapp/ui/finance';

export function AuthFrame({
  eyebrow,
  title,
  description,
  children,
  footer,
  brandMark = false,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
  footer: ReactNode;
  brandMark?: boolean;
}) {
  return (
    <ThemeProvider forcedMode="dark">
      <div className="auth-layout">
        <SkipLink href="#main" />
        <header className="auth-header">
          <Link href="/welcome" className="auth-home-link">
            <span aria-hidden="true">←</span> Back to welcome
          </Link>
        </header>
        <div className="auth-stage">
          <aside className="auth-story" aria-label="About your Finapp account">
            <div className="auth-story-copy">
              <span className="auth-story-index">YOUR MONEY. YOUR MOMENT.</span>
              {brandMark && (
                <div className="auth-story-mark">
                  <FinappLogo className="auth-story-mark-logo" decorative />
                </div>
              )}
              <p>
                Less noise.
                <br />
                <span>More clarity.</span>
              </p>
              <span className="auth-story-detail">
                Spending, saving, and shared expenses. One clear place to make sense of it all.
              </span>
            </div>
            <span className="auth-story-foot">
              PRIVATE BY DEFAULT <i aria-hidden="true" /> ALWAYS YOURS
            </span>
          </aside>
          <main id="main" tabIndex={-1} className="auth-content" aria-labelledby="auth-title">
            <div className="auth-card">
              <span className="auth-eyebrow">{eyebrow}</span>
              <h1 id="auth-title">{title}</h1>
              <p className="auth-description">{description}</p>
              <div className="auth-form">{children}</div>
              <div className="auth-footer">{footer}</div>
            </div>
          </main>
        </div>
        <footer className="auth-legal">
          Your account stays yours. <Link href="/privacy">Read our privacy notes</Link>
        </footer>
      </div>
    </ThemeProvider>
  );
}
