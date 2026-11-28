import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CATALOG, getEntry } from './catalog';
import {
  buildPlaygroundSchema,
  buildPlaygroundSnippet,
  controlFromProp,
  getInitialPlaygroundState,
  getPlaygroundSchema,
  serializeJsxProps,
} from './playground';

describe('controlFromProp', () => {
  it('turns string-literal unions into selects with the declared default', () => {
    expect(
      controlFromProp({
        name: 'variant',
        type: "'primary' | 'ghost'",
        description: '',
        defaultValue: "'ghost'",
      }),
    ).toEqual({
      name: 'variant',
      label: 'Variant',
      kind: 'select',
      options: ['primary', 'ghost'],
      defaultValue: 'ghost',
    });
  });

  it('maps booleans and numbers, using override ranges', () => {
    expect(
      controlFromProp({ name: 'loop', type: 'boolean', description: '', defaultValue: 'true' }),
    ).toMatchObject({ kind: 'boolean', defaultValue: true });
    expect(
      controlFromProp(
        { name: 'size', type: 'number', description: '', defaultValue: '24' },
        { ranges: { size: { min: 12, max: 64, step: 2 } } },
      ),
    ).toMatchObject({ kind: 'number', min: 12, max: 64, step: 2, defaultValue: 24 });
  });

  it('skips handlers, excluded props and optional strings without a preset', () => {
    expect(
      controlFromProp({ name: 'onPress', type: '(event) => void', description: '' }),
    ).toBeNull();
    expect(
      controlFromProp({ name: 'title', type: 'string', description: '' }, { exclude: ['title'] }),
    ).toBeNull();
    expect(controlFromProp({ name: 'placeholder', type: 'string', description: '' })).toBeNull();
    expect(
      controlFromProp(
        { name: 'placeholder', type: 'string', description: '' },
        { defaults: { placeholder: 'Search' } },
      ),
    ).toMatchObject({ kind: 'text', defaultValue: 'Search' });
  });
});

describe('schemas and snippets', () => {
  it('derives the Button playground with children text', () => {
    const schema = buildPlaygroundSchema(getEntry('button')!)!;
    expect(schema.childrenProp).toBe('children');
    expect(schema.controls.map((control) => control.name)).toEqual([
      'children',
      'variant',
      'size',
      'disabled',
    ]);
  });

  it('omits props that equal the component default', () => {
    const schema = getPlaygroundSchema('button')!;
    const state = getInitialPlaygroundState(schema);
    expect(serializeJsxProps(schema, state)).toBe('');
    expect(serializeJsxProps(schema, { ...state, variant: 'ghost', disabled: true })).toBe(
      'variant="ghost" disabled',
    );
  });

  it('writes a complete, copyable example', () => {
    const schema = getPlaygroundSchema('button')!;
    const snippet = buildPlaygroundSnippet(schema, {
      ...getInitialPlaygroundState(schema),
      size: 'lg',
      children: 'Save "draft"',
    });
    expect(snippet).toBe(
      `import { Button } from '@finapp/ui/web';\n\nexport function Example() {\n  return <Button size="lg">Save "draft"</Button>;\n}`,
    );
  });

  it('escapes quotes in attribute values and keeps fixed props', () => {
    const schema = getPlaygroundSchema('icon-button')!;
    expect(serializeJsxProps(schema, { label: 'Say "hi"', variant: 'outline' })).toBe(
      'label="Say &quot;hi&quot;" children={<Plus size={18} />}',
    );
  });

  it('writes false for booleans whose default is true', () => {
    const schema = getPlaygroundSchema('donut-chart')!;
    const state = getInitialPlaygroundState(schema);
    expect(serializeJsxProps(schema, { ...state, legend: false })).toContain('legend={false}');
  });

  it('has a live Playground demo for every entry that gets a schema', () => {
    const demosDir = new URL('../demos/', import.meta.url);
    const playgrounds = new Set<string>();
    for (const file of readdirSync(demosDir).filter((name) => name.endsWith('.tsx'))) {
      const source = readFileSync(new URL(file, demosDir), 'utf8');
      const parts = source.split(/^ {2}'?([a-z0-9-]+)'?: \{$/m);
      for (let i = 1; i < parts.length; i += 2) {
        const body = parts[i + 1]!.split('\n  },\n')[0]!;
        if (body.includes('Playground:')) playgrounds.add(parts[i]!);
      }
    }
    const missing = CATALOG.filter(
      (entry) => buildPlaygroundSchema(entry) && !playgrounds.has(entry.slug),
    ).map((entry) => entry.slug);
    expect(missing).toEqual([]);
  });
});
