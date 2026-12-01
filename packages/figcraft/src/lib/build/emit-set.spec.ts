import type { CacheEntry, CaptureFile, CaptureRecord } from '../capture/cache-types';
import { emitComponentSet, fixedLayers, withoutFixed } from './emit-set';
import { BuildScript } from './script';
import { testContext, TEST_PROJECT } from './testing';
import type { BuildLayer } from './types';

const cap = (key: string, variant: number, state: number | null, extra: Partial<CaptureRecord> = {}): CaptureRecord => ({ key, variant, state, width: 100, height: 40, ...extra });
const entry = (captures: CaptureRecord[], extra: Partial<CacheEntry> = {}): CacheEntry => ({
  className: 'Btn',
  title: 'Btn',
  kind: 'component',
  selector: 'x-btn, [xBtn]',
  source: 'libs/ui/src/lib/btn.ts',
  sections: [],
  description: '',
  parts: [],
  states: ['Hover'],
  variants: [{ index: 0, name: 'Primary', description: null, template: '<x-btn></x-btn>', inputs: null }],
  captures,
  ...extra,
});
const file = (children: BuildLayer[] = []): CaptureFile => ({ tree: { width: 100, height: 40, children }, dark: {}, decl: {} });
const steps = (s: BuildScript) => JSON.parse(JSON.stringify(s.steps)) as { command: string; params: Record<string, any>; as?: string }[];

describe('emitComponentSet', () => {
  it('draws one variant component per capture, combines them and names the set like the selector', () => {
    const bc = testContext({ readCapture: () => file() });
    const s = new BuildScript('t');
    s.helpers = { parent: () => ({ $ref: 'H' }), next: () => ({ x: 0, y: 0 }), finish: () => undefined };
    emitComponentSet(bc, s, { $ref: 'S' }, entry([cap('0', 0, null), cap('0-s0', 0, 0)]), TEST_PROJECT, { x: 40, y: 80 }, new Set());
    const st = steps(s);
    expect(st.map((x) => x.command)).toEqual([
      'library.importVariable',
      'node.create',
      'node.set',
      'node.create',
      'node.set',
      'component.combineVariants',
      'node.set',
    ]);
    expect(st[1].params).toMatchObject({ type: 'component', parent: { $ref: 'S' }, x: 60, y: 100, width: 100, height: 40, name: 'variant=Primary, state=default' });
    expect(st[2].params['props']).toEqual({ pluginData: { prismKey: 'ui/Btn/0' }, description: '<x-btn></x-btn>' });
    expect(st[3].params).toMatchObject({ x: 184, y: 100, name: 'variant=Primary, state=Hover' });
    expect(st[5]).toEqual({ command: 'component.combineVariants', params: { ids: [{ $ref: 'r1' }, { $ref: 'r2' }] }, as: 'r3' });
    expect(st[6].params).toEqual({
      ids: [{ $ref: 'r3' }],
      props: {
        name: 'x-btn',
        description: "Btn · Component · import from '@x/ui'\nSelector: x-btn, [xBtn]",
        pluginData: { prismKey: 'ui/Btn' },
      },
    });
    expect([...bc.variantRefs.keys()]).toEqual(['Btn/0', 'Btn/0-s0']);
    expect(bc.variantRefs.get('Btn/0')).toEqual({ script: s, ref: 'r1' });
  });

  it('adds a dev resource that links the source in the forge', () => {
    const bc = testContext({ readCapture: () => file(), forge: 'https://gitlab.com/a/b/-/blob/main' });
    const s = new BuildScript('t');
    s.helpers = { parent: () => ({ $ref: 'H' }), next: () => ({ x: 0, y: 0 }), finish: () => undefined };
    emitComponentSet(bc, s, { $ref: 'S' }, entry([cap('0', 0, null)]), TEST_PROJECT, { x: 0, y: 0 }, new Set());
    const last = steps(s).pop();
    expect(last).toEqual({
      command: 'devResource.add',
      params: { id: { $ref: 'r2' }, url: 'https://gitlab.com/a/b/-/blob/main/libs/ui/src/lib/btn.ts', name: 'btn.ts' },
    });
  });

  it('keeps names unique: a second set with the same selector gets the class in brackets', () => {
    const bc = testContext({ readCapture: () => file() });
    const s = new BuildScript('t');
    s.helpers = { parent: () => ({ $ref: 'H' }), next: () => ({ x: 0, y: 0 }), finish: () => undefined };
    const used = new Set(['x-btn']);
    emitComponentSet(bc, s, { $ref: 'S' }, entry([cap('0', 0, null)]), TEST_PROJECT, { x: 0, y: 0 }, used);
    expect(steps(s).filter((x) => x.command === 'node.set').pop()?.params['props'].name).toBe('x-btn (Btn)');
    expect(used.has('x-btn (Btn)')).toBe(true);
  });

  it('adds a viewport property to the variant names of a set drawn for screens, with the label of a labelled level', () => {
    const bc = testContext({ readCapture: () => file() });
    const s = new BuildScript('t');
    s.helpers = { parent: () => ({ $ref: 'H' }), next: () => ({ x: 0, y: 0 }), finish: () => undefined };
    const e = entry([cap('0', 0, null), cap('0@390', 0, null, { viewport: '390' }), cap('0@390:hint', 0, null, { viewport: '390', outletFor: 'hint' })], { states: [] });
    emitComponentSet(bc, s, { $ref: 'S' }, e, TEST_PROJECT, { x: 0, y: 0 }, new Set());
    const names = steps(s)
      .filter((x) => x.command === 'node.create')
      .map((x) => x.params['name']);
    expect(names).toEqual(['variant=Primary, state=default, viewport=canvas', 'variant=Primary, state=default, viewport=390', 'variant=Primary, state=default, viewport=390 (hint)']);
  });

  it('turns the outlet of a layout into a slot property bound on every variant, below what the layout pins to the window', () => {
    const bc = testContext({
      readCapture: () =>
        file([
          { type: 'frame', name: 'header', x: 0, y: 0, width: 100, height: 10 },
          { type: 'frame', name: 'toast', fixed: true, x: 0, y: 30, width: 100, height: 10 },
        ]),
    });
    const s = new BuildScript('t');
    s.helpers = { parent: () => ({ $ref: 'H' }), next: () => ({ x: 0, y: 0 }), finish: () => undefined };
    const e = entry([cap('0', 0, null, { outlets: [{ x: 0, y: 10, width: 100, height: 20, scroll: true }] }), cap('1', 1, null, { outlets: [{ x: 0, y: 10, width: 100, height: 20 }] })], {
      states: [],
      variants: [
        { index: 0, name: 'A', description: null, template: null, inputs: null },
        { index: 1, name: 'B', description: null, template: null, inputs: null },
      ],
    });
    emitComponentSet(bc, s, { $ref: 'S' }, e, TEST_PROJECT, { x: 0, y: 0 }, new Set());
    const st = steps(s);
    const created = st.filter((x) => x.command === 'node.create').map((x) => x.params['name']);
    expect(created).toEqual(['variant=A, state=default', 'header', 'router-outlet', 'toast', 'variant=B, state=default', 'header', 'router-outlet', 'toast']);
    const slot = st.filter((x) => x.command === 'component.makeSlot' || x.command === 'component.bindProperty');
    expect(slot.map((x) => x.command)).toEqual(['component.makeSlot', 'component.bindProperty']);
    expect(slot[0].params).toEqual({ id: { $ref: 'r3' }, name: 'router-outlet' });
    expect(slot[1].params).toMatchObject({ property: 'router-outlet', field: 'slot' });
    const sets = st.filter((x) => x.command === 'node.set' && x.params['props']?.overflow !== undefined);
    expect(sets.map((x) => x.params['props'])).toEqual([
      { layout: 'vertical', sizingH: 'fixed', sizingV: 'fixed', clip: true, overflow: 'vertical' },
      { layout: 'vertical', sizingH: 'fixed', sizingV: 'fixed', clip: false, overflow: 'none' },
    ]);
  });
});

describe('withoutFixed / fixedLayers', () => {
  const tree: BuildLayer[] = [
    { type: 'frame', name: 'a', x: 5, y: 5, children: [{ type: 'frame', name: 'pinned', fixed: true, x: 1, y: 2 }, { type: 'frame', name: 'b', x: 3, y: 3 }] },
    { type: 'frame', name: 'top', fixed: true, x: 10, y: 20 },
  ];
  it('drops the pinned layers at any depth', () => {
    expect(withoutFixed(tree).map((l) => [l.name, (l.children ?? []).map((c) => c.name)])).toEqual([['a', ['b']]]);
  });
  it('lists the pinned layers in the root coordinates', () => {
    expect(fixedLayers(tree).map((l) => [l.name, l.x, l.y])).toEqual([
      ['pinned', 6, 7],
      ['top', 10, 20],
    ]);
  });
});
