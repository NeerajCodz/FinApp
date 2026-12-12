import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(__dirname, '../..');

function read(relativePath: string): string {
  return readFileSync(resolve(repoRoot, relativePath), 'utf8');
}

describe('accessibility focus-ring tokens and static CSS scroll padding', () => {
  it('defines centralized focus-ring and chrome-offset tokens in packages/ui/src/web/styles.css', () => {
    const css = read('packages/ui/src/web/styles.css');

    expect(css).toContain('--finapp-focus-ring-width: 2px;');
    expect(css).toContain('--finapp-focus-ring-offset: 2px;');
    expect(css).toContain('--finapp-focus-ring-color: var(--finapp-ring);');
    expect(css).toContain('--finapp-focus-ring-halo:');
    expect(css).toContain('--finapp-chrome-top-offset:');
    expect(css).toContain('--finapp-chrome-bottom-offset:');
    expect(css).toContain(":root[data-update-banner='visible']");
    expect(css).toContain('.finapp-input-group:has(:focus-visible)');
    expect(css).toContain('.finapp-input-group:focus-within');
  });

  it('adds focus-ring rules to search wrappers across apps/web and packages/ui', () => {
    const financeCss = read('apps/web/app/finance.css');
    expect(financeCss).toContain('.activity-search:has(:focus-visible)');
    expect(financeCss).toContain('.activity-search:focus-within');
    expect(financeCss).toContain('.finance-home-search:has(:focus-visible)');
    expect(financeCss).toContain('.finance-home-search:focus-within');
    expect(financeCss).toContain('.people-search:has(:focus-visible)');

    const mcpCss = read('apps/web/app/(finance)/settings/ai/mcp/mcp.module.css');
    expect(mcpCss).toContain('.search:has(:focus-visible)');
    expect(mcpCss).toContain('.search:focus-within');

    const accountsCss = read('packages/ui/src/finance/web/AccountsExperience.module.css');
    expect(accountsCss).toContain('.searchBox:has(:focus-visible)');
    expect(accountsCss).toContain('.searchBox:focus-within');

    const categoriesCss = read('packages/ui/src/finance/web/CategoriesOverview.module.css');
    expect(categoriesCss).toContain('.search:has(:focus-visible)');
    expect(categoriesCss).toContain('.search:focus-within');

    const peopleHubCss = read('packages/ui/src/finance/web/PeopleHub.module.css');
    expect(peopleHubCss).toContain('.search:has(:focus-visible)');
    expect(peopleHubCss).toContain('.search:focus-within');
  });

  it('restores a visible inset focus outline on list action menu items', () => {
    const listCss = read('apps/web/components/finance/lists/ListScreens.module.css');

    expect(listCss).toMatch(
      /\.menuItem:focus-visible\s*\{[^}]*outline:\s*var\(--finapp-focus-ring-width,\s*2px\)\s+solid\s+var\(--finapp-focus-ring-color,\s*var\(--finapp-ring\)\);[^}]*outline-offset:\s*calc\(var\(--finapp-focus-ring-width,\s*2px\)\s*\*\s*-1\);/s,
    );
    expect(listCss).not.toMatch(/\.menuItem:focus-visible\s*\{[^}]*outline:\s*none;/s);
  });

  it('applies static scroll-padding offsets to html and workspace scroll containers', () => {
    const globalsCss = read('apps/web/app/globals.css');
    expect(globalsCss).toMatch(
      /html\s*\{[^}]*scroll-padding-top:\s*var\(--finapp-chrome-top-offset,\s*24px\);[^}]*scroll-padding-bottom:\s*var\(--finapp-chrome-bottom-offset,\s*180px\);/s,
    );

    const workspaceCss = read('packages/ui/src/finance/web/FinanceWorkspace.module.css');
    expect(workspaceCss).toMatch(
      /\.main\s*\{[^}]*scroll-padding-top:\s*var\(--finapp-chrome-top-offset,\s*24px\);[^}]*scroll-padding-bottom:\s*var\(--finapp-chrome-bottom-offset,\s*180px\);/s,
    );
    expect(workspaceCss).toMatch(
      /\.content\s*\{[^}]*scroll-padding-top:\s*var\(--finapp-chrome-top-offset,\s*24px\);[^}]*scroll-padding-bottom:\s*var\(--finapp-chrome-bottom-offset,\s*180px\);/s,
    );
  });

  it('toggles data-update-banner="visible" on documentElement in UpdateBanner', () => {
    const bannerSource = read('apps/web/components/finance/UpdateBanner.tsx');
    expect(bannerSource).toContain(
      "document.documentElement.setAttribute('data-update-banner', 'visible')",
    );
    expect(bannerSource).toContain(
      "document.documentElement.removeAttribute('data-update-banner')",
    );
  });
});
