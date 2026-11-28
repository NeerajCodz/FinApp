import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { listWidgets } from '@finapp/widgets';
import { illustrationScenes } from '@finapp/ui/illustrations/scenes';
import { BLOCKS, BLOCK_CATEGORIES, countBlocksByCategory, filterBlocks, getBlock } from './blocks';
import { getEntry } from './catalog';
import { buildAddCommand, buildRunCommand } from './clipboard';
import { tokenize } from './highlight';
import { FINAPP_ICONS, FINAPP_ICON_ALIASES, searchIcons, strokeForWeight } from './icons';
import { NATIVE_ONLY, nativeParityEntries } from './native';
import { buildSearchTargets, searchTargets, widgetAnchor } from './search';
import { NAV_LINKS, sectionForPath } from './site';
import { readRepoFile, valueExports } from './testing/source';

describe('blocks', () => {
  it('has unique ids, known categories and related catalog entries', () => {
    expect(new Set(BLOCKS.map((block) => block.id)).size).toBe(BLOCKS.length);
    for (const block of BLOCKS) {
      expect(BLOCK_CATEGORIES).toContain(block.category);
      for (const slug of block.related) expect(getEntry(slug), slug).toBeDefined();
    }
  });

  it('has a live render for every block', () => {
    const source = readFileSync(new URL('../demos/blocks.tsx', import.meta.url), 'utf8');
    for (const block of BLOCKS) expect(source).toContain(`'${block.id}':`);
  });

  it('filters by query and category', () => {
    expect(filterBlocks('split').map((block) => block.id)).toContain('block-split-form');
    expect(filterBlocks('', 'Budgets').every((block) => block.category === 'Budgets')).toBe(true);
    expect(filterBlocks('HomeDashboard')[0]?.id).toBe('block-home-dashboard');
    const counts = countBlocksByCategory();
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(BLOCKS.length);
    expect(getBlock('nope')).toBeUndefined();
  });
});

describe('icons', () => {
  it('matches the exports of @finapp/ui/icons/native and their Lucide glyphs', () => {
    const source = readRepoFile('packages/ui/src/icons/native.tsx');
    const exported = valueExports(source);
    const documented = new Set([
      ...FINAPP_ICONS.map((icon) => icon.name),
      ...Object.keys(FINAPP_ICON_ALIASES),
    ]);
    expect([...exported].sort()).toEqual([...documented].sort());
    for (const icon of FINAPP_ICONS) {
      expect(source, icon.name).toMatch(
        new RegExp(
          `\\b${icon.lucide} as Lucide\\w+[\\s\\S]*export const ${icon.name} = withWeight`,
        ),
      );
    }
  });

  it('searches names, glyphs and tags, and maps weights like withWeight', () => {
    expect(searchIcons('goal').map((icon) => icon.name)).toContain('Target');
    expect(searchIcons('Settings').map((icon) => icon.name)).toEqual(['Gear']);
    expect([strokeForWeight('light'), strokeForWeight('regular'), strokeForWeight('bold')]).toEqual(
      [1.4, 1.8, 2.2],
    );
  });
});

describe('native docs', () => {
  it('documents native-only exports that exist', () => {
    const native = valueExports(readRepoFile('packages/ui/src/native/index.tsx'));
    for (const entry of NATIVE_ONLY) expect(native.has(entry.name), entry.name).toBe(true);
    expect(nativeParityEntries().length).toBeGreaterThan(50);
  });
});

describe('search', () => {
  const targets = buildSearchTargets({
    widgets: listWidgets(),
    illustrations: Object.keys(illustrationScenes),
  });

  it('indexes pages, components, blocks, widgets, icons and illustrations', () => {
    const groups = new Set(targets.map((target) => target.group));
    expect([...groups].sort()).toEqual(
      ['Blocks', 'Charts', 'Components', 'Icons', 'Illustrations', 'Pages', 'Widgets'].sort(),
    );
    expect(new Set(targets.map((target) => target.id)).size).toBe(targets.length);
  });

  it('ranks and groups results, showing pages for an empty query', () => {
    const results = searchTargets('donut', targets);
    expect(results[0]!.group).toBe('Charts');
    expect(results[0]!.items[0]!.title).toBe('Donut Chart');
    expect(searchTargets('', targets).map((group) => group.group)).toEqual(['Pages']);
    expect(searchTargets('qqqqqq', targets)).toEqual([]);
    expect(searchTargets('a', targets, 2).every((group) => group.items.length <= 2)).toBe(true);
  });

  it('makes URL-safe widget anchors', () => {
    expect(widgetAnchor('spending.byCategory')).toBe('widget-spending-byCategory');
  });
});

describe('site', () => {
  it('maps paths to sections', () => {
    expect(sectionForPath('/')).toBe('overview');
    expect(sectionForPath('/components/button')).toBe('components');
    expect(sectionForPath('/docs/getting-started/')).toBe('getting-started');
    expect(sectionForPath('/unknown')).toBe('overview');
    expect(NAV_LINKS.filter((link) => link.primary).length).toBeGreaterThan(4);
  });
});

describe('clipboard commands', () => {
  it('links workspace packages with Bun', () => {
    expect(buildAddCommand('apps/web/')).toBe('bun add --cwd apps/web @finapp/ui@workspace:*');
    expect(buildAddCommand('', ['@finapp/ui', '@finapp/widgets'])).toBe(
      'bun add @finapp/ui@workspace:* @finapp/widgets@workspace:*',
    );
    expect(buildAddCommand('apps\\web')).toBe('bun add --cwd apps/web @finapp/ui@workspace:*');
    expect(buildRunCommand('dev:ui')).toBe('bun run dev:ui');
  });
});

describe('highlight', () => {
  it('tokenizes without losing text', () => {
    const code = `import { Button } from '@finapp/ui/web';\n// note\n<Button size={42}>Hi</Button>`;
    const tokens = tokenize(code);
    expect(tokens.map((token) => token.text).join('')).toBe(code);
    expect(tokens.find((token) => token.kind === 'keyword')?.text).toBe('import');
    expect(
      tokens.some((token) => token.kind === 'string' && token.text === "'@finapp/ui/web'"),
    ).toBe(true);
    expect(tokens.some((token) => token.kind === 'comment')).toBe(true);
    expect(tokens.some((token) => token.kind === 'tag' && token.text === '<Button')).toBe(true);
    expect(tokens.some((token) => token.kind === 'number' && token.text === '42')).toBe(true);
  });
});
