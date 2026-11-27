import type { CacheEntry, CaptureFile } from '../capture/cache-types';
import type { ComposeSets } from '../capture/jobs';
import { composeGeometry, composeSetsOf, emitComposeSet, fitToCapture, slotInRoot, type ComposeSetGroup } from './emit-compose';
import { BuildScript } from './script';
import { testContext, TEST_PROJECT } from './testing';
import type { BuildLayer } from './types';

type Step = { command: string; params: Record<string, any>; as?: string };

const compose: ComposeSets = {
  'mat-card': {
    class: 'MatCard',
    variants: { appearance: { default: 'outlined', values: { filled: '.mat-mdc-card-filled' } } },
    text: { title: '.title' },
    boolean: { actions: '.actions' },
    slots: { content: '.content' },
  },
  'mat-divider': { class: 'MatDivider' },
};

const text = (prop?: string): BuildLayer => ({ type: 'text', fcId: 't', name: 'title', x: 4, y: 4, width: 40, height: 20, characters: 'Title', fontFamily: 'Roboto', fontStyle: 'Regular', fontSize: 14, letterSpacing: 0, textAlign: 'left', fontWeight: 400, color: { r: 0, g: 0, b: 0, a: 1 }, ...(prop && { prop }) });
const root = (extra: Record<string, unknown> = {}, children: BuildLayer[] = [text('title'), { type: 'frame', fcId: 'a', name: 'actions', x: 0, y: 30, width: 100, height: 20, bool: 'actions' }, { type: 'frame', fcId: 'c', name: 'content', x: 0, y: 50, width: 100, height: 10, slot: 'content' }]) =>
  ({ type: 'frame', fcId: 'r', name: 'mat-card', x: 0, y: 0, width: 100, height: 60, composeRoot: true, children, ...extra }) as BuildLayer;

const entryOf = (variants: string[], widths: number[]): CacheEntry => ({
  className: 'MatCard',
  title: 'MatCard',
  kind: 'component',
  selector: 'mat-card',
  source: 'src/material/card/card.ts',
  sections: ['card'],
  description: '',
  parts: [],
  states: [],
  variants: variants.map((name, index) => ({ index, name, description: null, template: `<mat-card>\n</mat-card>\n`, inputs: null })),
  captures: widths.map((w, i) => ({ key: String(i), variant: i, state: null, width: w, height: 60 })),
});

function setup(entry: CacheEntry, treeOf: (cap: string) => CaptureFile['tree'] = () => ({ width: 100, height: 60, children: [root()] })) {
  const bc = testContext({
    config: { mode: 'kit', compose: 'figcraft/compose.json' },
    captures: { ui: { project: 'ui', packageName: '@x/ui', root: 'libs/ui', capturedAt: '', entries: [entry] } },
    readCapture: (_p, _e, cap) => ({ tree: treeOf(cap.key), dark: {}, decl: {} }),
    options: { compose },
    forge: 'https://forge/blob/main',
  });
  return { bc, get group() { return composeSetsOf(bc, [entry])[0]; } };
}

describe('composeSetsOf', () => {
  it('groups the captures of `compose <set>: …` variants by set, in compose.json order, and leaves the showcase captures out', () => {
    const e = entryOf(['compose mat-divider: ', 'compose mat-card: appearance=filled', 'Default', 'compose mat-card: appearance=outlined'], [10, 20, 30, 40]);
    const { bc } = setup(e);
    const groups = composeSetsOf(bc, [e]);
    expect(groups.map((g) => [g.key, g.items.map((i) => i.cap.key)])).toEqual([['mat-card', ['1', '3']], ['mat-divider', ['0']]]);
    expect(groups[0].items[0].cv.props).toEqual({ appearance: 'filled' });
  });

  it('names the set that is not in compose.json', () => {
    const e = entryOf(['compose nope: a=b'], [10]);
    const { bc } = setup(entryOf(['Default'], [10]));
    expect(() => composeSetsOf(bc, [e])).toThrow('MatCard: "nope" is no set of compose.json');
  });
});

describe('composeGeometry', () => {
  it('puts the values of the first variant property across, one row per combination of the others, 24px apart in 20px padding', () => {
    const set = { key: 'k', spec: { variants: { a: { values: {} }, b: { values: {} } } }, items: [] } as unknown as ComposeSetGroup;
    const it = (a: string, b: string, w: number, h: number) => ({ cv: { props: { a, b } }, cap: { width: w, height: h } }) as never;
    set.items = [it('x', 'p', 10, 5), it('y', 'p', 30, 8), it('x', 'q', 12, 9)];
    const g = composeGeometry(set);
    expect(g.cells.map((c) => [c.x, c.y])).toEqual([[20, 20], [20 + 12 + 24, 20], [20, 20 + 8 + 24]]);
    expect([g.width, g.height]).toEqual([20 * 2 + 12 + 30 + 24, 20 * 2 + 8 + 9 + 24]);
  });

  it('has no padding for a set without variant properties', () => {
    const set = { key: 'k', spec: {}, items: [{ cv: { props: {} }, cap: { width: 10, height: 5 } }] } as unknown as ComposeSetGroup;
    expect(composeGeometry(set)).toMatchObject({ width: 10, height: 5, cells: [{ x: 0, y: 0 }] });
  });
});

describe('slotInRoot', () => {
  it('moves the content of a root that is the slot into a frame that becomes the slot, the root keeping paint and padding', () => {
    const r = slotInRoot({ type: 'frame', name: 'list', slot: 'items', x: 0, y: 0, width: 100, height: 80, padding: [8, 4, 8, 4], layout: 'vertical', gap: 2, fill: { r: 1, g: 1, b: 1, a: 1 }, children: [{ type: 'frame', name: 'row', x: 4, y: 8, width: 92, height: 20 }] } as BuildLayer);
    expect(r['slot']).toBeUndefined();
    expect(r.children).toHaveLength(1);
    expect(r.children?.[0]).toMatchObject({ name: 'items', slot: 'items', x: 4, y: 8, width: 92, height: 64, layout: 'vertical', gap: 2, sizingH: 'fixed', sizingV: 'hug', layoutSizingH: 'fill' });
    expect(r.children?.[0].children?.[0]).toMatchObject({ x: 0, y: 0 });
    expect(r).toMatchObject({ layout: 'vertical', gap: 0, padding: [8, 4, 8, 4], sizingV: 'hug', fill: { r: 1, g: 1, b: 1, a: 1 } });
  });
});

describe('fitToCapture', () => {
  it('grows an unpainted root to the captured bounds, a painted root or one with auto layout keeps its box', () => {
    const plain = fitToCapture({ type: 'frame', x: 5, y: 6, width: 10, height: 10, children: [{ type: 'frame', x: 1, y: 1 }] } as BuildLayer, 40, 30);
    expect(plain).toMatchObject({ x: 0, y: 0, width: 40, height: 30, children: [{ x: 6, y: 7 }] });
    const painted = { type: 'frame', x: 5, y: 6, width: 10, height: 10, fill: { r: 0, g: 0, b: 0, a: 1 } } as BuildLayer;
    expect(fitToCapture(painted, 40, 30)).toBe(painted);
    const aligned = { type: 'frame', x: 0, y: 0, width: 40, height: 30 } as BuildLayer;
    expect(fitToCapture(aligned, 40, 30)).toBe(aligned);
  });
});

describe('emitComposeSet', () => {
  const run = (e = entryOf(['compose mat-card: appearance=outlined', 'compose mat-card: appearance=filled'], [100, 110])) => {
    const { bc, group } = setup(e);
    const s = new BuildScript('t');
    emitComposeSet(bc, s, { $ref: 'sec' }, group, TEST_PROJECT, { x: 10, y: 20 });
    return { bc, s, steps: JSON.parse(JSON.stringify(s.steps)) as Step[] };
  };
  const named = (steps: Step[], name: string) => steps.find((st) => st.command === 'node.create' && st.params['name'] === name);

  it('draws each variant as the captured root, named by its property values, and combines them into `Compose/<key>`', () => {
    const { steps, bc } = run();
    expect(steps.filter((st) => st.command === 'node.create' && st.params['name'] === 'appearance=outlined').map((st) => [st.params['x'], st.params['y'], st.params['parent']])).toEqual([[10 + 20, 20 + 20, { $ref: 'sec' }]]);
    expect(named(steps, 'appearance=filled')?.params['x']).toBe(10 + 20 + 100 + 24);
    expect(steps.filter((st) => st.command === 'component.combineVariants')).toHaveLength(1);
    const set = steps.find((st) => st.command === 'node.set' && st.params['props']?.name === 'Compose/mat-card');
    expect(set?.params['props']).toMatchObject({ pluginData: { prismKey: 'ui/compose/mat-card' } });
    expect(set?.params['props'].description).toContain("Composable mat-card · MatCard · import from '@x/ui/card'");
    expect(bc.composed.get('mat-card')).toMatchObject({ name: 'Compose/mat-card', prismKey: 'ui/compose/mat-card', className: 'MatCard', variants: { appearance: ['outlined', 'filled'] }, text: ['title'], boolean: ['actions'], slot: ['content'] });
  });

  it('keys the variants like any other capture and keeps the template as their description', () => {
    const { steps } = run();
    const set = steps.filter((st) => st.command === 'node.set' && st.params['props']?.pluginData?.prismKey?.startsWith('ui/MatCard/'));
    expect(set.map((s) => s.params['props'].pluginData.prismKey)).toEqual(['ui/MatCard/0', 'ui/MatCard/1']);
    expect(set[0].params['props'].description).toBe('<mat-card>\n</mat-card>');
  });

  it('creates the properties on the first variant and binds the same layers of the others', () => {
    const { steps } = run();
    const cmds = (c: string) => steps.filter((st) => st.command === c);
    expect(cmds('component.addProperty').map((st) => [st.params['name'], st.params['type']])).toEqual([['title', 'text'], ['actions', 'boolean']]);
    expect(cmds('component.makeSlot').map((st) => st.params['name'])).toEqual(['content']);
    expect(cmds('component.bindProperty').map((st) => [st.params['property'], st.params['field']])).toEqual([['title', 'characters'], ['actions', 'visible'], ['content', 'slot']]);
  });

  it('links the source in the forge', () => {
    expect(run().steps.find((st) => st.command === 'devResource.add')?.params).toMatchObject({ url: 'https://forge/blob/main/src/material/card/card.ts', name: 'card.ts' });
  });

  it('a set without variant properties is one main component, named like the set', () => {
    const e = entryOf(['compose mat-divider: '], [10]);
    const bc = setup(e).bc;
    const group = composeSetsOf(bc, [e])[0];
    const s = new BuildScript('t');
    emitComposeSet(bc, s, { $ref: 'sec' }, group, TEST_PROJECT, { x: 0, y: 0 });
    const steps = JSON.parse(JSON.stringify(s.steps)) as Step[];
    expect(steps.some((st) => st.command === 'component.combineVariants')).toBe(false);
    expect(steps.find((st) => st.command === 'node.create' && st.params['name'] === 'Compose/mat-divider')).toBeDefined();
  });

  it('fails loudly where compose.json and the capture disagree', () => {
    expect(() => run(entryOf(['compose mat-card: appearance=weird'], [100]))).toThrow('mat-card: appearance=weird is not a value of compose.json');
    expect(() => run(entryOf(['compose mat-card: appearance=outlined, size=big'], [100]))).toThrow('mat-card: no variant property size in compose.json');
    const e = entryOf(['compose mat-card: appearance=outlined'], [100]);
    const { bc, group } = setup(e, () => ({ width: 100, height: 60, children: [root({ composeRoot: false })] }));
    expect(() => emitComposeSet(bc, new BuildScript('t'), { $ref: 's' }, group, TEST_PROJECT, { x: 0, y: 0 })).toThrow('mat-card: capture MatCard/0 has no root');
    const lacking = setup(e, () => ({ width: 100, height: 60, children: [root({}, [text('title')])] }));
    expect(() => emitComposeSet(lacking.bc, new BuildScript('t'), { $ref: 's' }, lacking.group, TEST_PROJECT, { x: 0, y: 0 })).toThrow('mat-card: boolean actions was not captured in any variant');
  });
});
