import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(__dirname, '../..');

function read(relativePath: string): string {
  return readFileSync(resolve(repoRoot, relativePath), 'utf8');
}

describe('standardized shell SkipLink and top-level landmarks', () => {
  it('adds SkipLink, focusable main, and named nav to admin Shell', () => {
    const source = read('apps/admin/components/Shell.tsx');

    expect(source).toContain('<SkipLink href="#main" />');
    expect(source).toContain('<nav className="admin-nav" aria-label="Admin sections">');
    expect(source).toContain('<main id="main" className="admin-main" tabIndex={-1}>');
  });

  it('keeps header, aside, and footer outside main in AuthFrame', () => {
    const source = read('apps/web/components/auth/AuthFrame.tsx');

    expect(source).toContain('<div className="auth-layout">');
    expect(source).not.toContain('<main className="auth-layout">');
    expect(source).toContain('<SkipLink href="#main" />');
    expect(source).toContain(
      '<main id="main" tabIndex={-1} className="auth-content" aria-labelledby="auth-title">',
    );
    expect(source.indexOf('<SkipLink href="#main" />')).toBeLessThan(
      source.indexOf('<header className="auth-header">'),
    );
    expect(source.indexOf('</aside>')).toBeLessThan(source.indexOf('<main id="main"'));
    expect(source.indexOf('</main>')).toBeLessThan(
      source.indexOf('<footer className="auth-legal">'),
    );
  });

  it('keeps header and footer outside main in WelcomePage and preserves .auth-welcome > .auth-legal', () => {
    const source = read('apps/web/app/welcome/page.tsx');
    const css = read('apps/web/app/auth.css');

    expect(source).toContain('<div className="auth-welcome">');
    expect(source).not.toContain('<main className="auth-welcome">');
    expect(source).toContain('<SkipLink href="#main" />');
    expect(source).toContain('<main id="main" tabIndex={-1} className="auth-welcome-main">');
    expect(source.indexOf('<SkipLink href="#main" />')).toBeLessThan(
      source.indexOf('<header className="auth-header">'),
    );
    expect(source.indexOf('</main>')).toBeLessThan(
      source.indexOf('<footer className="auth-legal">'),
    );
    expect(css).toContain('.auth-welcome > .auth-legal');
    expect(css).toContain('.auth-welcome-main');
  });

  it('uses shared AccessFrame across MCP login, MCP authorize, and OAuth consent screens', () => {
    const frame = read('apps/web/components/auth/AccessFrame.tsx');
    const login = read('apps/web/app/mcp/login/screen.tsx');
    const authorize = read('apps/web/app/mcp/authorize/screen.tsx');
    const consent = read('apps/web/app/oauth/consent/screen.tsx');
    const css = read('apps/web/app/mcp/auth.css');

    expect(frame).toContain('<div className="mcp-access-page">');
    expect(frame).toContain('<SkipLink href="#main">{skipLabel}</SkipLink>');
    expect(frame).toContain('<aside className="mcp-access-story" aria-label={asideLabel}>');
    expect(frame).toContain('<main id="main" tabIndex={-1} className="mcp-access-main">');
    expect(frame.indexOf('</main>')).toBeLessThan(
      frame.indexOf('<footer className="mcp-access-footer">'),
    );

    expect(login).toContain("from '@/components/auth/AccessFrame'");
    expect(login).not.toContain('#mcp-login-title');
    expect(login).toContain('asideLabel="About connecting an MCP client"');

    expect(authorize).toContain("from '@/components/auth/AccessFrame'");
    expect(authorize).not.toContain('mcp-access-skip');
    expect(authorize).toContain('asideLabel="About this connection request"');

    expect(consent).toContain("from '@/components/auth/AccessFrame'");
    expect(consent).toContain('asideLabel="About this app access request"');

    expect(css).toContain('.mcp-access-page a:not(.finapp-skip-link)');
  });

  it('wraps workspace content and ClientCredentials inside main#mcp-main with top-level nav and footer', () => {
    const dashboard = read('packages/ui/src/mcp/index.tsx');
    const client = read('apps/web/app/mcp/dashboard/client.tsx');

    expect(dashboard).toContain('<div className="mcp-workspace">');
    expect(dashboard).not.toContain('<main className="mcp-workspace">');
    expect(dashboard).toContain('<SkipLink href="#mcp-main" />');
    expect(dashboard).toContain('<main id="mcp-main" tabIndex={-1}>');
    expect(dashboard.indexOf('<SkipLink href="#mcp-main" />')).toBeLessThan(
      dashboard.indexOf('<nav className="mcp-topbar"'),
    );
    expect(dashboard.indexOf('</nav>')).toBeLessThan(
      dashboard.indexOf('<main id="mcp-main" tabIndex={-1}>'),
    );
    expect(dashboard.indexOf('{children}')).toBeLessThan(dashboard.indexOf('</main>'));
    expect(dashboard.indexOf('</main>')).toBeLessThan(
      dashboard.indexOf('<footer className="mcp-workspace-footer">'),
    );

    expect(client).toMatch(/<McpDashboard[\s\S]*<ClientCredentials[\s\S]*<\/McpDashboard>/);
  });

  it('reuses SkipLink and moves sc-footer out of sc-main inside apps/ui SiteShell', () => {
    const shell = read('apps/ui/components/shell/site-shell.tsx');
    const css = read('apps/ui/app/showcase.css');

    expect(shell).toContain('<SkipLink href="#main" />');
    expect(shell).not.toContain('className="sc-skip"');
    expect(shell).toContain('<div className="sc-content">');
    expect(shell).toContain('<main id="main" className="sc-main" tabIndex={-1}>');
    expect(shell.indexOf('</main>')).toBeLessThan(shell.indexOf('<footer className="sc-footer">'));
    expect(css).toContain('.sc-content {');
  });
});
