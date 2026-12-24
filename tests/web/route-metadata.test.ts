import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatDocumentTitle } from '@finapp/ui/web';

const queryMock = vi.fn();

vi.mock('convex/browser', () => ({
  ConvexHttpClient: class MockConvexHttpClient {
    query = queryMock;
  },
}));

vi.mock('convex/nextjs', () => ({
  preloadQuery: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  notFound: vi.fn(),
}));

import { generateMetadata as generateProfileMetadata } from '../../apps/web/app/profile/[username]/page';
import {
  dynamic as sharedListDynamic,
  fetchCache as sharedListFetchCache,
  generateMetadata as generateSharedListMetadata,
} from '../../apps/web/app/list/shared/[token]/page';

const repoRoot = resolve(process.cwd(), '../..');
const webAppDir = join(repoRoot, 'apps/web/app');
const adminAppDir = join(repoRoot, 'apps/admin/app');

const REDIRECT_ONLY_ROUTES = new Set([
  '(finance)/add/page.tsx',
  '(finance)/settle/[userId]/page.tsx',
  '(finance)/transactions/page.tsx',
  'lists/shared/[token]/page.tsx',
  'shared-list/[token]/page.tsx',
]);

const SHARED_ADMIN_LAYOUTS = new Set([
  'apps/admin/app/layout.tsx',
  'apps/admin/app/(console)/layout.tsx',
]);

function collectPages(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      results.push(...collectPages(full));
    } else if (entry === 'page.tsx') {
      results.push(full);
    }
  }
  return results.sort();
}

function toPosix(pathValue: string): string {
  return pathValue.split(sep).join('/');
}

function isUseClientFile(source: string): boolean {
  return /^\s*['"]use client['"]/.test(source);
}

function hasMetadataTitleExport(source: string): boolean {
  if (/\bexport\s+(?:async\s+)?function\s+generateMetadata\b/.test(source)) {
    return true;
  }
  if (/\bexport\s+const\s+generateMetadata\b/.test(source)) {
    return true;
  }
  const metadataMatch = source.match(
    /\bexport\s+const\s+metadata(?:\s*:\s*Metadata)?\s*=\s*\{([\s\S]*?)\n\};/,
  );
  if (!metadataMatch) return false;
  return /\btitle\s*:/.test(metadataMatch[1] ?? '');
}

function extractStaticTitle(
  source: string,
): { value: string; isAbsolute: boolean; hasTemplate: boolean } | null {
  const metadataMatch = source.match(
    /\bexport\s+const\s+metadata(?:\s*:\s*Metadata)?\s*=\s*\{([\s\S]*?)\n\};/,
  );
  if (!metadataMatch) return null;
  const body = metadataMatch[1] ?? '';

  const absoluteMatch = body.match(/\btitle\s*:\s*\{\s*absolute\s*:\s*(['"`])((?:\\.|(?!\1).)+)\1/);
  if (absoluteMatch?.[2]) {
    return { value: absoluteMatch[2], isAbsolute: true, hasTemplate: false };
  }

  const defaultMatch = body.match(
    /\btitle\s*:\s*\{[\s\S]*?\bdefault\s*:\s*(['"`])((?:\\.|(?!\1).)+)\1[\s\S]*?\}/,
  );
  if (defaultMatch?.[2]) {
    const hasTemplate = /\btemplate\s*:\s*['"`]%s\s*[·—]\s*Finapp(?:\s+Admin)?['"`]/.test(body);
    return { value: defaultMatch[2], isAbsolute: false, hasTemplate };
  }

  const stringMatch = body.match(/\btitle\s*:\s*(['"`])((?:\\.|(?!\1).)+)\1/);
  if (stringMatch?.[2]) {
    return { value: stringMatch[2], isAbsolute: false, hasTemplate: false };
  }

  return null;
}

function hasSegmentLayoutTitle(appRoot: string, pageFile: string): boolean {
  let current = dirname(pageFile);
  const resolvedRoot = resolve(appRoot);
  while (resolve(current) !== resolvedRoot) {
    const layoutPath = join(current, 'layout.tsx');
    try {
      if (statSync(layoutPath).isFile()) {
        const layoutSource = readFileSync(layoutPath, 'utf8');
        if (!isUseClientFile(layoutSource) && hasMetadataTitleExport(layoutSource)) {
          return true;
        }
      }
    } catch {
      // No layout.tsx in this segment.
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return false;
}

type AuditResult = {
  missingMetadata: string[];
  clientPages: string[];
  duplicateSuffixes: string[];
  duplicateTitles: Array<{ title: string; routes: string[] }>;
  invalidRedirectExemptions: string[];
};

function auditRouteMetadata(appRoot: string, redirectExemptions: ReadonlySet<string>): AuditResult {
  const pages = collectPages(appRoot);
  const missingMetadata: string[] = [];
  const clientPages: string[] = [];
  const duplicateSuffixes: string[] = [];
  const invalidRedirectExemptions: string[] = [];
  const titleToRoutes = new Map<string, string[]>();

  for (const pageFile of pages) {
    const rel = toPosix(relative(appRoot, pageFile));
    const source = readFileSync(pageFile, 'utf8');

    if (redirectExemptions.has(rel)) {
      if (isUseClientFile(source) || !/\bredirect\s*\(/.test(source)) {
        invalidRedirectExemptions.push(rel);
      }
      continue;
    }

    if (isUseClientFile(source)) {
      clientPages.push(rel);
      continue;
    }

    const pageHasMeta = hasMetadataTitleExport(source);
    const segmentHasMeta = hasSegmentLayoutTitle(appRoot, pageFile);

    if (!pageHasMeta && !segmentHasMeta) {
      missingMetadata.push(rel);
      continue;
    }

    const staticTitle = extractStaticTitle(source);
    if (staticTitle) {
      if (!staticTitle.isAbsolute && /[—·]\s*Finapp\s*$/i.test(staticTitle.value)) {
        duplicateSuffixes.push(`${rel} (${staticTitle.value})`);
      }
      const existing = titleToRoutes.get(staticTitle.value) ?? [];
      existing.push(rel);
      titleToRoutes.set(staticTitle.value, existing);
    }
  }

  const duplicateTitles = [...titleToRoutes.entries()]
    .filter(([, routes]) => routes.length > 1)
    .map(([title, routes]) => ({ title, routes }));

  return {
    missingMetadata,
    clientPages,
    duplicateSuffixes,
    duplicateTitles,
    invalidRedirectExemptions,
  };
}

function auditAdminRoutes() {
  const pages = collectPages(adminAppDir);
  const missing: string[] = [];
  const clientWithMetadata: string[] = [];
  const duplicatedBrand: string[] = [];
  const nonLeafLayoutMissingTemplate: string[] = [];

  for (const pagePath of pages) {
    const pageRel = toPosix(relative(repoRoot, pagePath));
    const pageSource = readFileSync(pagePath, 'utf8');
    const pageIsClient = isUseClientFile(pageSource);
    const pageHasMeta = hasMetadataTitleExport(pageSource);
    const pageStaticTitle = extractStaticTitle(pageSource);

    if (pageIsClient && pageHasMeta) {
      clientWithMetadata.push(pageRel);
    }

    let resolvedTitle = !pageIsClient ? pageStaticTitle : null;
    let covered = !pageIsClient && pageHasMeta;

    if (!covered) {
      const pageDir = dirname(pagePath);
      const siblingLayoutPath = join(pageDir, 'layout.tsx');
      const siblingLayoutRel = toPosix(relative(repoRoot, siblingLayoutPath));
      if (existsSync(siblingLayoutPath) && !SHARED_ADMIN_LAYOUTS.has(siblingLayoutRel)) {
        const layoutSource = readFileSync(siblingLayoutPath, 'utf8');
        const layoutIsClient = isUseClientFile(layoutSource);
        const layoutHasMeta = hasMetadataTitleExport(layoutSource);
        const layoutStaticTitle = extractStaticTitle(layoutSource);

        if (layoutIsClient && layoutHasMeta) {
          clientWithMetadata.push(siblingLayoutRel);
        }

        if (!layoutIsClient && layoutHasMeta) {
          covered = true;
          resolvedTitle = layoutStaticTitle;
          const hasChildRoutes = pages.some(
            (candidate) => candidate !== pagePath && candidate.startsWith(`${pageDir}${sep}`),
          );
          if (hasChildRoutes && !layoutStaticTitle?.hasTemplate) {
            nonLeafLayoutMissingTemplate.push(siblingLayoutRel);
          }
        }
      }
    }

    if (!covered) {
      missing.push(pageRel);
    }

    if (
      resolvedTitle &&
      !resolvedTitle.isAbsolute &&
      /\bfinapp(?:\s+admin)?\b/i.test(resolvedTitle.value)
    ) {
      duplicatedBrand.push(`${pageRel} ("${resolvedTitle.value}")`);
    }
  }

  return { pages, missing, clientWithMetadata, duplicatedBrand, nonLeafLayoutMissingTemplate };
}

describe('web route metadata coverage', () => {
  it('configures root layout metadata.title with default and %s — Finapp template', () => {
    const rootLayout = readFileSync(join(webAppDir, 'layout.tsx'), 'utf8');
    expect(rootLayout).toMatch(
      /title\s*:\s*\{[\s\S]*?default\s*:\s*['"]Finapp — Money, in sync['"]/,
    );
    expect(rootLayout).toMatch(/title\s*:\s*\{[\s\S]*?template\s*:\s*['"]%s — Finapp['"]/);
  });

  it('ensures every non-redirect page.tsx exports metadata, generateMetadata, or inherits a segment layout title', () => {
    const result = auditRouteMetadata(webAppDir, REDIRECT_ONLY_ROUTES);
    expect(result.invalidRedirectExemptions).toEqual([]);
    expect(result.clientPages).toEqual([]);
    expect(result.missingMetadata).toEqual([]);
    expect(result.duplicateSuffixes).toEqual([]);
    expect(result.duplicateTitles).toEqual([]);
  });

  it('fails the audit when a route omits metadata or is a client component page', () => {
    const tempApp = mkdtempSync(join(tmpdir(), 'finapp-route-meta-'));
    try {
      mkdirSync(join(tempApp, 'missing'), { recursive: true });
      writeFileSync(
        join(tempApp, 'missing/page.tsx'),
        'export default function MissingMetaPage() { return <div>No metadata</div>; }\n',
        'utf8',
      );

      mkdirSync(join(tempApp, 'client-only'), { recursive: true });
      writeFileSync(
        join(tempApp, 'client-only/page.tsx'),
        "'use client';\nexport default function ClientOnlyPage() { return <div>Client</div>; }\n",
        'utf8',
      );

      mkdirSync(join(tempApp, 'with-layout'), { recursive: true });
      writeFileSync(
        join(tempApp, 'with-layout/layout.tsx'),
        "import type { Metadata } from 'next';\nexport const metadata: Metadata = {\n  title: 'Section',\n};\nexport default function L({ children }: { children: React.ReactNode }) { return children; }\n",
        'utf8',
      );
      writeFileSync(
        join(tempApp, 'with-layout/page.tsx'),
        'export default function ChildPage() { return <div>Child</div>; }\n',
        'utf8',
      );

      const result = auditRouteMetadata(tempApp, new Set());
      expect(result.missingMetadata).toEqual(['missing/page.tsx']);
      expect(result.clientPages).toEqual(['client-only/page.tsx']);
    } finally {
      rmSync(tempApp, { recursive: true, force: true });
    }
  });
});

describe('admin route metadata coverage', () => {
  it('configures root layout metadata.title with default and %s · Finapp Admin template', () => {
    const rootLayout = readFileSync(join(adminAppDir, 'layout.tsx'), 'utf8');
    expect(rootLayout).toMatch(/\btitle\s*:\s*\{[\s\S]*?\bdefault\s*:\s*['"]Finapp Admin['"]/);
    expect(rootLayout).toMatch(/\btemplate\s*:\s*['"]%s · Finapp Admin['"]/);
  });

  it('ensures every page.tsx under apps/admin/app exports a server-rendered title without brand duplication', () => {
    const result = auditAdminRoutes();
    expect(result.pages.length).toBeGreaterThan(0);
    expect(result.missing, 'Admin routes missing server metadata title').toEqual([]);
    expect(result.clientWithMetadata, 'Admin client modules exporting Next.js metadata').toEqual(
      [],
    );
    expect(result.duplicatedBrand, 'Admin routes duplicating the brand suffix').toEqual([]);
    expect(
      result.nonLeafLayoutMissingTemplate,
      'Admin non-leaf segment layouts resetting title.template',
    ).toEqual([]);
  });
});

describe('formatDocumentTitle', () => {
  it('formats dynamic titles with the app suffix and ignores blank values', () => {
    expect(formatDocumentTitle('Weekend trip', 'Finapp', '—')).toBe('Weekend trip — Finapp');
    expect(formatDocumentTitle('  Ticket #42  ', 'Finapp Admin')).toBe('Ticket #42 · Finapp Admin');
    expect(formatDocumentTitle('', 'Finapp')).toBeNull();
    expect(formatDocumentTitle('   ', 'Finapp')).toBeNull();
    expect(formatDocumentTitle(null, 'Finapp')).toBeNull();
    expect(formatDocumentTitle(undefined, 'Finapp')).toBeNull();
  });
});

describe('dynamic public route generateMetadata', () => {
  const originalConvexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;

  afterEach(() => {
    queryMock.mockReset();
    if (originalConvexUrl === undefined) {
      delete process.env.NEXT_PUBLIC_CONVEX_URL;
    } else {
      process.env.NEXT_PUBLIC_CONVEX_URL = originalConvexUrl;
    }
  });

  it('returns descriptive titles and safe fallbacks for public profiles', async () => {
    process.env.NEXT_PUBLIC_CONVEX_URL = 'https://example.convex.cloud';
    queryMock.mockResolvedValueOnce({ username: 'alex', displayName: 'Alex Rivera' });

    const found = await generateProfileMetadata({ params: Promise.resolve({ username: '@Alex' }) });
    expect(found.title).toBe('Alex Rivera (@alex)');

    queryMock.mockResolvedValueOnce(null);
    const missing = await generateProfileMetadata({
      params: Promise.resolve({ username: 'nobody_here' }),
    });
    expect(missing.title).toBe('Profile not found');

    queryMock.mockRejectedValueOnce(new Error('network error'));
    const failed = await generateProfileMetadata({
      params: Promise.resolve({ username: 'offline_user' }),
    });
    expect(failed.title).toBe('@offline_user');

    const invalid = await generateProfileMetadata({ params: Promise.resolve({ username: '!' }) });
    expect(invalid.title).toBe('Profile not found');
  });

  it('returns descriptive titles and safe fallbacks for shared lists without caching', async () => {
    expect(sharedListDynamic).toBe('force-dynamic');
    expect(sharedListFetchCache).toBe('force-no-store');

    process.env.NEXT_PUBLIC_CONVEX_URL = 'https://example.convex.cloud';
    queryMock.mockResolvedValueOnce({ name: 'Kyoto trip' });

    const found = await generateSharedListMetadata({
      params: Promise.resolve({ token: 'tok_123' }),
    });
    expect(found.title).toBe('Kyoto trip');

    queryMock.mockResolvedValueOnce(null);
    const missing = await generateSharedListMetadata({
      params: Promise.resolve({ token: 'tok_missing' }),
    });
    expect(missing.title).toBe('Shared list');

    queryMock.mockRejectedValueOnce(new Error('convex unreachable'));
    const failed = await generateSharedListMetadata({
      params: Promise.resolve({ token: 'tok_err' }),
    });
    expect(failed.title).toBe('Shared list');

    delete process.env.NEXT_PUBLIC_CONVEX_URL;
    const noUrl = await generateSharedListMetadata({
      params: Promise.resolve({ token: 'tok_nourl' }),
    });
    expect(noUrl.title).toBe('Shared list');
  });
});
