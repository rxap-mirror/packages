import type { CacheEntry, CaptureRecord } from '../capture/cache-types';
import { measure, sectionTree, setDescription, setGeometry, shelf, GAP, SET_PAD, SIDE, TOP, VGAP, SECTION_GAP, ROW_MAX } from './geometry';

const cap = (key: string, variant: number, state: number | null, width: number, height: number, extra: Partial<CaptureRecord> = {}): CaptureRecord => ({
  key,
  variant,
  state,
  width,
  height,
  ...extra,
});

const entry = (className: string, captures: CaptureRecord[], extra: Partial<CacheEntry> = {}): CacheEntry => ({
  className,
  title: className,
  kind: 'component',
  selector: `x-${className.toLowerCase()}`,
  source: `libs/ui/src/lib/${className}.ts`,
  sections: [],
  description: '',
  parts: [],
  states: [],
  variants: [{ index: 0, name: 'A', description: null, template: null, inputs: null }],
  captures,
  ...extra,
});

describe('canvas constants (figcraft-design rule 6a)', () => {
  it('are the arrangement of the old pipeline', () => {
    expect([GAP, SIDE, TOP, SECTION_GAP, ROW_MAX, VGAP, SET_PAD]).toEqual([80, 40, 80, 160, 2400, 24, 20]);
  });
});

describe('setGeometry', () => {
  it('lays one row per variant and one column per state', () => {
    const e = entry('Btn', [cap('0', 0, null, 100, 40), cap('0-s0', 0, 0, 110, 44), cap('1', 1, null, 90, 30)], {
      states: ['Hover'],
      variants: [
        { index: 0, name: 'A', description: null, template: null, inputs: null },
        { index: 1, name: 'B', description: null, template: null, inputs: null },
      ],
    });
    const g = setGeometry(e);
    expect(g.cells.map((c) => [c.cap.key, c.x, c.y])).toEqual([
      ['0', 20, 20],
      ['0-s0', 20 + 100 + 24, 20],
      ['1', 20, 20 + 44 + 24],
    ]);
    expect(g.width).toBe(20 * 2 + 100 + 110 + 24);
    expect(g.height).toBe(20 * 2 + 44 + 30 + 24);
  });

  it('leaves out captures that failed, are empty or excluded', () => {
    const e = entry('Btn', [cap('0', 0, null, 10, 10), cap('1', 1, null, 99, 99, { error: 'x' }), cap('2', 2, null, 99, 99, { empty: true }), cap('3', 3, null, 99, 99, { excluded: 'r' })]);
    expect(setGeometry(e).cells.map((c) => c.cap.key)).toEqual(['0']);
  });

  it('puts a labelled capture of a variant in a row of its own (regression: it landed on the base row)', () => {
    const e = entry('Layout', [
      cap('0@390', 0, null, 390, 800, { viewport: '390' }),
      cap('0@390:hint-dismissed', 0, null, 390, 700, { viewport: '390', outletFor: 'hint-dismissed' }),
      cap('0@1440', 0, null, 1440, 900, { viewport: '1440' }),
    ]);
    const g = setGeometry(e);
    const at = Object.fromEntries(g.cells.map((c) => [c.cap.key, [c.x, c.y]]));
    expect(new Set(g.cells.map((c) => `${c.x},${c.y}`)).size).toBe(3);
    expect(at['0@390']).toEqual([20, 20]);
    expect(at['0@390:hint-dismissed'][1]).toBe(20 + 800 + 24);
    expect(at['0@1440'][1]).toBe(20 + 800 + 24 + 700 + 24);
  });
});

describe('shelf', () => {
  it('packs left to right and wraps below the tallest item at ROW_MAX', () => {
    const items = [{ width: 1500, height: 100 }, { width: 800, height: 50 }, { width: 100, height: 10 }];
    const r = shelf(items, TOP);
    expect(r.pos).toEqual([
      { x: 40, y: 80 },
      { x: 40, y: 80 + 100 + 80 },
      { x: 40 + 800 + 80, y: 80 + 100 + 80 },
    ]);
    expect(r.width).toBe(SIDE + 1500 + SIDE);
    expect(r.height).toBe(100 + 80 + 50);
  });

  it('is empty for no items', () => {
    expect(shelf([], TOP)).toEqual({ pos: [], width: SIDE, height: 0 });
  });
});

describe('sectionTree / measure', () => {
  const a = entry('A', [cap('0', 0, null, 100, 50)], { sections: ['forms'] });
  const b = entry('B', [cap('0', 0, null, 100, 50)], { sections: ['forms', 'inputs'] });
  const c = entry('C', [cap('0', 0, null, 100, 50)], { sections: [] });

  it('builds one node per folder, keyed by the path', () => {
    const t = sectionTree('ui', [a, b, c]);
    expect(t.name).toBe('ui');
    expect(t.entries.map((e) => e.className)).toEqual(['C']);
    const forms = t.children.get('forms');
    expect(forms?.key).toBe('/forms');
    expect(forms?.children.get('inputs')?.key).toBe('/forms/inputs');
  });

  it('sizes sets in a shelf at the top and stacks nested sections below, sorted by name', () => {
    const m = measure(sectionTree('ui', [a, b, c]));
    expect(m.sets).toHaveLength(1);
    expect(m.kids.map((k) => k.name)).toEqual(['forms']);
    const forms = m.kids[0];
    expect(forms.at).toEqual({ x: SIDE, y: TOP + 50 + 2 * SET_PAD + GAP });
    expect(m.width).toBe(Math.max(m.setShelf.width, forms.width + SIDE * 2));
    expect(m.height).toBe(forms.at.y + forms.height + SIDE);
  });

  it('gives a section without sets a minimum width of 400', () => {
    const m = measure(sectionTree('ui', []));
    expect(m.width).toBe(400);
    expect(m.height).toBe(TOP - GAP + SIDE);
  });
});

describe('setDescription', () => {
  it('names class, kind, import, selector, description, variants and parts', () => {
    const e = entry('Btn', [], {
      selector: 'x-btn, [xBtn]',
      description: 'A button.',
      variants: [
        { index: 0, name: 'Primary', description: 'The main action', template: null, inputs: null },
        { index: 1, name: 'Plain', description: null, template: null, inputs: null },
      ],
      parts: [{ className: 'BtnIcon', selector: 'x-btn-icon' }],
    });
    expect(setDescription(e, { packageName: '@x/ui' })).toBe(
      [
        "Btn · Component · import from '@x/ui'",
        'Selector: x-btn, [xBtn]',
        '',
        'A button.',
        '',
        'Variants:',
        '- Primary: The main action',
        '',
        'Parts: x-btn-icon (BtnIcon)',
      ].join('\n'),
    );
  });

  it('says Directive for directives and skips the optional blocks', () => {
    const e = entry('D', [], { kind: 'directive', selector: null });
    expect(setDescription(e, { packageName: '@x/ui' })).toBe("D · Directive · import from '@x/ui'");
  });
});
