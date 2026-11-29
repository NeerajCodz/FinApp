import { describe, expect, it } from 'vitest';
import { normalizeTocItems, resolveActiveTocId, slugify } from './toc';

describe('toc', () => {
  it('slugifies headings', () => {
    expect(slugify('Props playground')).toBe('props-playground');
    expect(slugify('  Café & Crème!  ')).toBe('cafe-creme');
    expect(slugify('***')).toBe('section');
  });

  it('normalizes collected headings', () => {
    expect(
      normalizeTocItems([
        { id: 'intro', label: 'Intro', level: 2 },
        { id: '', label: 'Props   table', level: 3 },
        { id: 'intro', label: 'Intro again', level: 4 },
        { id: 'x', label: '   ', level: 2 },
      ]),
    ).toEqual([
      { id: 'intro', label: 'Intro', level: 2 },
      { id: 'props-table', label: 'Props table', level: 3 },
      { id: 'intro-2', label: 'Intro again', level: 2 },
    ]);
  });

  it('picks the last heading above the activation line', () => {
    const positions = [
      { id: 'a', top: -400 },
      { id: 'b', top: 80 },
      { id: 'c', top: 600 },
    ];
    expect(resolveActiveTocId(positions)).toBe('b');
    expect(resolveActiveTocId(positions, { activationOffset: 40 })).toBe('a');
    expect(resolveActiveTocId(positions, { isNearBottom: true })).toBe('c');
    expect(resolveActiveTocId([{ id: 'only', top: 900 }])).toBe('only');
    expect(resolveActiveTocId([])).toBeNull();
  });
});
