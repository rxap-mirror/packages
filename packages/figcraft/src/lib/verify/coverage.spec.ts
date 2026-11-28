import { emptyOverrides } from '../catalog/catalog';
import { checkCoverage, CoverageProject } from './coverage';
import { at, buildDoc } from './doc.test-support';

const doc = (extra: Parameters<typeof buildDoc>[1] = [], setName = 'app-btn, [appBtn]') =>
  buildDoc(
    ['p1', 'p2'],
    [
      { id: 'p1', type: 'page', name: 'Components' },
      { id: 'p2', type: 'page', name: 'Library components' },
      { id: 's', type: 'componentSet', name: setName, parent: 'p1', plugin_data: { prismKey: 'lib/BtnComponent' }, ...at(0, 0, 10, 10) },
      { id: 'v0', type: 'component', name: 'v=0', parent: 's', plugin_data: { prismKey: 'lib/BtnComponent/0' } },
      ...extra,
    ],
  );
const cap = (over: Record<string, unknown> = {}) => ({ key: '0', variant: 0, state: null, ...over });
const project = (captures: any[] | null = [cap()], over: Partial<CoverageProject> = {}): CoverageProject => ({
  name: 'lib',
  packageName: '@x/lib',
  classes: [{ kind: 'component', selector: 'app-btn, [appBtn]', className: 'BtnComponent', source: 'libs/lib/btn.ts' }],
  index: { entries: captures ? [{ className: 'BtnComponent', captures }] : [] },
  ...over,
});
const run = (d: ReturnType<typeof doc>, p: CoverageProject, extra: Record<string, unknown> = {}) =>
  checkCoverage({ doc: d, projects: [p], overrides: emptyOverrides(), tiers: {}, ...extra } as any);

describe('checkCoverage', () => {
  it('is clean for a class with its set and variant, and lists the variant to compare', () => {
    const r = run(doc(), project());
    expect(r.findings).toEqual([]);
    expect(r.counts).toEqual({ classes: 1, sets: 1, variants: 1 });
    expect(r.visualItems).toEqual([
      { key: 'lib/BtnComponent/0', id: 'v0', project: 'lib', className: 'BtnComponent', capKey: '0', overlay: false },
    ]);
  });

  it('marks an overlay capture', () => {
    const r = run(doc(), project([cap({ overlayOver: '/x' })]));
    expect(r.visualItems[0].overlay).toBe(true);
  });

  it('lists a class without a capture as uncovered, with the skip reason when there is one', () => {
    const none = run(doc(), project(null));
    expect(none.uncovered).toEqual([
      { project: '@x/lib', className: 'BtnComponent', kind: 'component', selector: 'app-btn, [appBtn]', source: 'libs/lib/btn.ts', reason: 'no @Showcase' },
    ]);
    const overrides = emptyOverrides();
    overrides.classes['BtnComponent'] = { skip: 'third party' };
    expect(run(doc(), project(null), { overrides }).uncovered[0].reason).toBe('third party');
  });

  it('a skipped but captured class is left alone', () => {
    const overrides = emptyOverrides();
    overrides.classes['BtnComponent'] = { skip: 'third party' };
    const r = run(buildDoc(['p1'], [{ id: 'p1', type: 'page', name: 'Components' }]), project(), { overrides });
    expect(r.findings).toEqual([]);
    expect(r.uncovered).toEqual([]);
    expect(r.counts.sets).toBe(0);
  });

  const noSet = buildDoc(['p1'], [{ id: 'p1', type: 'page', name: 'Components' }]);

  it('reports captures without a component set', () => {
    expect(run(noSet, project()).findings).toEqual([{ check: 'coverage', item: '@x/lib BtnComponent', message: 'no component set' }]);
  });

  it('reports why nothing was captured when every capture failed', () => {
    const r = run(noSet, project([cap({ error: 'boom' }), cap({ key: '1', empty: true }), cap({ key: '2', excluded: 'hidden' })]));
    expect(r.findings[0].message).toBe('nothing captured (boom; empty; hidden)');
  });

  it('a class whose every variant renders nothing is listed as empty, not a finding, each variant by name', () => {
    const r = run(noSet, project([cap({ empty: true }), cap({ key: '1', excluded: 'x' })]));
    expect(r.findings).toEqual([]);
    expect(r.empty).toEqual(['@x/lib BtnComponent 0: renders nothing', '@x/lib BtnComponent 1: x']);
  });

  it('checks the page against the build report tier, by selector then class name', () => {
    expect(run(doc(), project(), { tiers: { 'app-btn': 'Library components' } }).findings).toEqual([
      { check: 'coverage', item: 'BtnComponent', message: 'on page "Components", not "Library components"' },
    ]);
    expect(run(doc(), project(), { tiers: { BtnComponent: 'Components' } }).findings).toEqual([]);
  });

  it('wants the set named after the selector', () => {
    expect(run(doc([], 'something'), project()).findings).toEqual([
      { check: 'coverage', item: 'BtnComponent', message: 'component set named "something", not "app-btn"' },
    ]);
  });

  it('reports a missing variant and a capture error; empty variants are listed', () => {
    const r = run(doc(), project([cap(), cap({ key: '1' }), cap({ key: '2', error: 'x' }), cap({ key: '3', empty: true }), cap({ key: '4', excluded: 'e' })]));
    expect(r.findings).toEqual([
      { check: 'coverage', item: 'lib/BtnComponent/1', message: 'variant missing' },
      { check: 'coverage', item: 'BtnComponent 2', message: 'x' },
    ]);
    expect(r.empty).toEqual(['@x/lib BtnComponent 3: renders nothing', '@x/lib BtnComponent 4: e']);
    expect(r.counts.variants).toBe(1);
  });

  it('a project without a capture index has every class uncovered', () => {
    const r = run(doc(), project(null, { index: undefined }));
    expect(r.uncovered).toHaveLength(1);
  });
});
