import type { CacheEntry, CaptureFile, CaptureRecord } from '../capture/cache-types';
import { emitMissing, emitPage, entriesOf, helperArea, missingLines, missingOf } from './emit-page';
import { BuildScript } from './script';
import { testContext, TEST_PROJECT } from './testing';

const cap = (key: string, variant: number, state: number | null, extra: Partial<CaptureRecord> = {}): CaptureRecord => ({ key, variant, state, width: 100, height: 40, ...extra });
const entry = (className: string, extra: Partial<CacheEntry> = {}): CacheEntry => ({
  className,
  title: className,
  kind: 'component',
  selector: `x-${className.toLowerCase()}`,
  source: `libs/ui/src/lib/${className.toLowerCase()}.ts`,
  sections: [],
  description: '',
  parts: [],
  states: [],
  variants: [{ index: 0, name: 'A', description: null, template: null, inputs: null }],
  captures: [cap('0', 0, null)],
  ...extra,
});
const file: CaptureFile = { tree: { width: 100, height: 40, children: [] }, dark: {}, decl: {} };
const withEntries = (entries: CacheEntry[], extra: Parameters<typeof testContext>[0] = {}) =>
  testContext({
    captures: { ui: { project: 'ui', packageName: '@x/ui', root: 'libs/ui', capturedAt: '', entries } },
    readCapture: () => file,
    ...extra,
  });
const steps = (s: BuildScript) => JSON.parse(JSON.stringify(s.steps)) as { command: string; params: Record<string, any>; as?: string }[];

describe('entriesOf', () => {
  it('keeps what was drawn, honours --only and the skips (with their reason), sorted by component name', () => {
    const entries = [
      entry('Zed'),
      entry('Alpha'),
      entry('Failed', { captures: [cap('0', 0, null, { error: 'boom' })] }),
      entry('Skipped'),
      entry('Other'),
    ];
    const bc = withEntries(entries, { options: { overrides: { classes: { Skipped: { skip: 'no styleguide' }, Flag: { skip: true } } } } });
    expect(entriesOf(bc, TEST_PROJECT).map((e) => e.className)).toEqual(['Alpha', 'Other', 'Zed']);
    expect(bc.report.skipped).toEqual(['Skipped: no styleguide']);
    const only = withEntries(entries, { options: { only: ['Zed'] } });
    expect(entriesOf(only, TEST_PROJECT).map((e) => e.className)).toEqual(['Zed']);
  });
});

describe('missing', () => {
  const classes = [
    { kind: 'component' as const, selector: 'x-gone, [xGone]', className: 'GoneComponent', source: 'libs/ui/src/lib/gone.ts' },
    { kind: 'directive' as const, selector: '[xSkip]', className: 'SkipDirective', source: 'libs/ui/src/lib/skip.ts' },
    { kind: 'component' as const, selector: 'x-empty', className: 'EmptyComponent', source: 'libs/ui/src/lib/empty.ts' },
    { kind: 'component' as const, selector: 'x-alpha', className: 'Alpha', source: 'libs/ui/src/lib/alpha.ts' },
  ];

  it('lists the classes without a set, sorted by selector', () => {
    const bc = withEntries([entry('Alpha')], { selectorClasses: () => classes });
    const drawn = entriesOf(bc, TEST_PROJECT);
    expect(missingOf(bc, TEST_PROJECT, drawn).map((c) => c.className)).toEqual(['SkipDirective', 'EmptyComponent', 'GoneComponent']);
  });

  it('says why: a skip reason, a showcase that rendered nothing, or no showcase at all', () => {
    const bc = withEntries([entry('Alpha'), entry('EmptyComponent', { captures: [cap('0', 0, null, { empty: true })] })], {
      selectorClasses: () => classes,
      options: { overrides: { classes: { SkipDirective: { skip: 'internal' } } } },
    });
    const lines = missingLines(bc, TEST_PROJECT, missingOf(bc, TEST_PROJECT, entriesOf(bc, TEST_PROJECT)));
    expect(lines).toEqual([
      '[xSkip]  ·  SkipDirective (directive)  ·  internal  ·  libs/ui/src/lib/skip.ts',
      'x-empty  ·  EmptyComponent (component)  ·  showcase renders nothing  ·  libs/ui/src/lib/empty.ts',
      'x-gone  ·  GoneComponent (component)  ·  no @Showcase  ·  libs/ui/src/lib/gone.ts',
    ]);
  });

  it('emits a note section "Without a showcase" below the page with one text per class', () => {
    const bc = withEntries([entry('Alpha')], { selectorClasses: () => classes, kit: { styles: ['mat-sys-title-small', 'mat-sys-body-small'] } });
    const s = new BuildScript('t');
    const missing = missingOf(bc, TEST_PROJECT, entriesOf(bc, TEST_PROJECT));
    const height = emitMissing(bc, s, TEST_PROJECT, missing, 360);
    expect(height).toBe(80 + 48 + 3 * 24 + 40);
    const st = steps(s);
    expect(st.filter((x) => x.command === 'node.create').map((x) => [x.params['type'], x.params['name'] ?? null])).toEqual([
      ['section', 'Without a showcase'],
      ['frame', 'missing'],
      ['text', null],
      ['text', null],
      ['text', null],
      ['text', null],
    ]);
    expect(st[0].params).toMatchObject({ type: 'section', x: 0, y: 360, width: 1200, height });
    expect(st.filter((x) => x.command === 'library.applyStyle').map((x) => x.params['style'])).toEqual(['mat-sys-title-small', 'mat-sys-body-small', 'mat-sys-body-small', 'mat-sys-body-small']);
    expect(st.find((x) => x.params['props']?.pluginData)?.params['props'].pluginData).toEqual({ prismKey: 'ui/missing' });
  });
});

describe('helperArea', () => {
  it('creates its section on first use and sizes it at the end', () => {
    const s = new BuildScript('t');
    const h = helperArea(s, 700);
    expect(s.steps).toEqual([]);
    expect(h.next(100, 50)).toEqual({ x: 40, y: 80 });
    expect(h.next(200, 30)).toEqual({ x: 220, y: 80 });
    expect(h.next(2300, 10)).toEqual({ x: 40, y: 80 + 50 + 80 });
    const parent = h.parent();
    expect(h.parent()).toEqual(parent);
    h.finish();
    const st = steps(s);
    expect(st[0]).toEqual({ command: 'node.create', params: { type: 'section', x: 0, y: 700, width: 400, height: 400, name: 'Slot content', select: false }, as: 'r1' });
    expect(st[1].params['props']).toEqual({ width: 40 + 2300 + 40, height: 80 + 50 + 80 + 10 + 40 });
  });

  it('adds nothing when no slot content was drawn', () => {
    const s = new BuildScript('t');
    helperArea(s, 0).finish();
    expect(s.steps).toEqual([]);
  });
});

describe('emitPage', () => {
  it('draws nested sections as top-level ones when the page has no classes of its own, and notes the missing', () => {
    const entries = [entry('Btn', { sections: ['forms'] }), entry('Icon', { sections: ['forms', 'icons'] }), entry('Card', { sections: ['layout'] })];
    const bc = withEntries(entries, {
      selectorClasses: () => [{ kind: 'component', selector: 'x-gone', className: 'Gone', source: 'libs/ui/src/lib/gone.ts' }],
    });
    const s = new BuildScript('t');
    expect(emitPage(bc, s, TEST_PROJECT)).toBe(3);
    const st = steps(s);
    const sections = st.filter((x) => x.command === 'node.create' && x.params['type'] === 'section');
    expect(sections.map((x) => [x.params['name'], x.params['parent'] ?? null])).toEqual([
      ['forms', null],
      ['icons', { $ref: 'r1' }],
      ['layout', null],
      ['Without a showcase', null],
    ]);
    // top-level sections stacked 160 apart, then the note section below them
    const ys = sections.filter((x) => !x.params['parent']).map((x) => x.params['y']);
    expect(ys[0]).toBe(0);
    expect(ys[1]).toBe(sections[0].params['height'] + 160);
    expect(ys[2]).toBe(ys[1] + sections[2].params['height'] + 160);
    expect(st.find((x) => x.params['props']?.pluginData?.prismKey === 'ui/section/forms/icons')).toBeDefined();
    // the section fill of nested sections is the lower container
    expect(st.filter((x) => x.command === 'library.importVariable').map((x) => x.params['variable'])).toEqual(['color/mat-sys-surface', 'color/mat-sys-surface-container-low', 'color/mat-sys-surface-container', 'color/mat-sys-on-surface-variant']);
  });

  it('wraps a page whose classes sit directly in the library in one section named like the library folder', () => {
    const bc = withEntries([entry('Btn'), entry('Icon', { sections: ['icons'] })]);
    const s = new BuildScript('t');
    emitPage(bc, s, TEST_PROJECT);
    const sections = steps(s).filter((x) => x.command === 'node.create' && x.params['type'] === 'section');
    expect(sections.map((x) => [x.params['name'], x.params['parent'] ?? null])).toEqual([
      ['ui', null],
      ['icons', { $ref: 'r1' }],
    ]);
  });

  it('draws nothing for a library without classes and without missing ones', () => {
    const bc = withEntries([]);
    const s = new BuildScript('t');
    expect(emitPage(bc, s, TEST_PROJECT)).toBe(0);
    expect(s.steps).toEqual([]);
  });

  it('draws only the given entries, and the missing ones only when asked', () => {
    const bc = withEntries([entry('Btn'), entry('Icon')], { selectorClasses: () => [{ kind: 'component', selector: 'x-gone', className: 'Gone', source: 'g.ts' }] });
    const s = new BuildScript('t');
    expect(emitPage(bc, s, TEST_PROJECT, { entries: [entry('Btn')], missing: false })).toBe(1);
    expect(steps(s).some((x) => x.params['name'] === 'Without a showcase')).toBe(false);
  });
});
