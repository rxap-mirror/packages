import * as fs from 'node:fs';
import * as path from 'node:path';
import type { StepRef } from '../io/figcraft-cli';
import { emitLayer, hugTextWrapper, type LayerCtx } from './emit-layer';
import { BuildScript } from './script';
import { testContext } from './testing';
import type { BuildLayer } from './types';

const fixture = (name: string) => JSON.parse(fs.readFileSync(path.join(__dirname, '__fixtures__', name), 'utf8'));
const stepsOf = (s: BuildScript) => JSON.parse(JSON.stringify(s.steps));
const stubHelpers = { parent: (): StepRef => ({ $ref: 'H' }), next: () => ({ x: 40, y: 80 }), finish: () => undefined };
const ctxOf = (f: { decl: LayerCtx['decl']; dark: LayerCtx['dark'] }, extra: Partial<LayerCtx> = {}): LayerCtx => ({
  owner: 'Btn',
  ownerName: 'mat-button',
  decl: f.decl,
  dark: f.dark,
  backdrop: { $var: 'color/mat-sys-surface' },
  helpers: stubHelpers,
  ...extra,
});

describe('emitLayer (golden)', () => {
  it('a filled frame with a text bound to the kit variables', () => {
    const bc = testContext();
    const s = new BuildScript('t');
    const f = fixture('frame-text.input.json');
    const ref = emitLayer(bc, s, f.layer, { $ref: 'r0' }, ctxOf(f));
    expect(ref).toEqual({ $ref: 'r1' });
    expect(stepsOf(s)).toEqual(fixture('frame-text.steps.json'));
    expect(bc.report.layers).toBe(2);
    expect(bc.report.rawColors).toEqual({});
    expect(bc.tokens.stats.bound).toBe(2);
  });

  it('imports a variable once per file and refers to it by name afterwards', () => {
    const bc = testContext();
    const s = new BuildScript('t');
    const f = fixture('frame-text.input.json');
    emitLayer(bc, s, f.layer, { $ref: 'r0' }, ctxOf(f));
    const before = s.steps.length;
    emitLayer(bc, s, f.layer, { $ref: 'r0' }, ctxOf(f));
    expect(s.steps.slice(before).filter((st) => st.command === 'library.importVariable')).toEqual([]);
  });

  it('a root frame becomes a component; svg, polygon and a missing image are drawn as the old build did', () => {
    const bc = testContext();
    const s = new BuildScript('t');
    const f = fixture('media.input.json');
    emitLayer(bc, s, f.layer, { $ref: 'r0' }, ctxOf(f));
    expect(stepsOf(s)).toEqual(fixture('media.steps.json'));
    expect(bc.report).toMatchObject({ layers: 4, svgs: 1, images: 1 });
    expect([...bc.report.rawColors['Btn']]).toEqual(['#FF0000']);
    expect(s.svgs).toEqual([{ ref: 'r2', owner: 'Btn', markup: f.layer.children[0].markup, dark: [], decl: [], current: undefined }]);
  });

  it('an instance of a kit set with a slot: helper component, properties and slot insert', () => {
    const bc = testContext();
    const s = new BuildScript('t');
    const f = fixture('instance.input.json');
    emitLayer(bc, s, f.layer, { $ref: 'r0' }, ctxOf(f));
    expect(stepsOf(s)).toEqual(fixture('instance.steps.json'));
    expect(bc.report.instances).toBe(1);
    expect(bc.report.kitSets).toEqual({ 'Compose/mat-card': 1 });
  });

  it('an instance of a component of a linked library imports it from that library, not from the kit', () => {
    const bc = testContext({ composeSets: { 'Compose/mat-card': { component: 'Compose/mat-card', id: '1', library: 'ui-lib' } } });
    const s = new BuildScript('t');
    const f = fixture('instance.input.json');
    emitLayer(bc, s, f.layer, { $ref: 'r0' }, ctxOf(f));
    expect(s.steps.filter((st) => st.command === 'library.import').map((st) => st.params)).toEqual([{ library: 'ui-lib', component: 'Compose/mat-card' }]);
  });

  it('imports a kit component once per file', () => {
    const bc = testContext();
    const s = new BuildScript('t');
    const f = fixture('instance.input.json');
    emitLayer(bc, s, f.layer, { $ref: 'r0' }, ctxOf(f));
    emitLayer(bc, s, f.layer, { $ref: 'r0' }, ctxOf(f));
    expect(s.steps.filter((st) => st.command === 'library.import')).toHaveLength(1);
  });
});

describe('emitLayer (frame details)', () => {
  const frame = (extra: Record<string, unknown>) => ({ type: 'frame', fcId: 'f', name: 'box', x: 1, y: 2, width: 30, height: 20, ...extra });
  const run = (layer: BuildLayer, ctx: Partial<LayerCtx> = {}) => {
    const bc = testContext();
    const s = new BuildScript('t');
    emitLayer(bc, s, layer, { $ref: 'r0' }, { owner: 'O', ownerName: 'o', backdrop: '#EEEEEE', decl: {}, dark: {}, ...ctx });
    return { bc, s, steps: stepsOf(s) as { command: string; params: Record<string, any> }[] };
  };

  it('draws borders as inside strokes, one weight for equal sides, per-side weights otherwise', () => {
    const c = { r: 1, g: 2, b: 3, a: 1 };
    const uniform = run(frame({ border: [{ w: 1, c }, { w: 1, c }, { w: 1, c }, { w: 1, c }] })).steps.find((s) => s.command === 'node.create');
    expect(uniform?.params['props']).toMatchObject({ stroke: '#010203', strokeAlign: 'inside', strokeWeight: 1, fill: 'none' });
    const sided = run(frame({ border: [null, null, { w: 2, c, dashed: true }, null] })).steps.find((s) => s.command === 'node.create');
    expect(sided?.params['props']).toMatchObject({ strokeTopWeight: 0, strokeBottomWeight: 2, strokeLeftWeight: 0, dashes: [4, 4] });
  });

  it('casts an unfilled frame with a shadow from the backdrop and maps the shadows to FigCraft effects', () => {
    const effects = [{ type: 'dropShadow', color: { r: 255, g: 0, b: 0, a: 0.5 }, offset: { x: 0, y: 2 }, radius: 4, spread: 1 }];
    const create = run(frame({ effects })).steps.find((s) => s.command === 'node.create');
    expect(create?.params['props']).toMatchObject({
      fill: '#EEEEEE',
      effects: [{ type: 'dropShadow', color: { r: 1, g: 0, b: 0, a: 0.5 }, offset: { x: 0, y: 2 }, radius: 4, spread: 1, visible: true, blend: 'normal' }],
    });
  });

  it('applies the kit elevation style instead of effects when the CSS declares a level', () => {
    const bc = testContext({ kit: { styles: ['mat-sys-level1'] } });
    const s = new BuildScript('t');
    const effects = [{ type: 'dropShadow', color: { r: 0, g: 0, b: 0, a: 0.2 }, offset: { x: 0, y: 1 }, radius: 2, spread: 0 }];
    const decl = { f: { 'box-shadow': 'var(--mat-sys-level1, 0 1px 2px rgba(0,0,0,.2))' } };
    emitLayer(bc, s, frame({ effects }), { $ref: 'r0' }, { owner: 'O', ownerName: 'o', backdrop: '#EEEEEE', decl, dark: {} });
    const steps = stepsOf(s);
    expect(steps[0].params.props.effects).toBeUndefined();
    expect(steps[1]).toEqual({ command: 'library.applyStyle', params: { library: 'kit', style: 'mat-sys-level1', ids: [{ $ref: 'r1' }] } });
  });

  it('adds a backdrop blur effect, converting the CSS deviation', () => {
    const create = run(frame({ backdropBlur: 6 })).steps.find((s) => s.command === 'node.create');
    expect(create?.params['props']['effects']).toEqual([{ type: 'backgroundBlur', radius: 12, visible: true }]);
  });

  it('sets auto layout last, after the children, and keeps a clickable frame marked', () => {
    const { steps } = run(
      frame({
        layout: 'horizontal',
        gap: 4,
        padding: [1, 2, 3, 4],
        mainAlign: 'start',
        crossAlign: 'center',
        sizingH: 'hug',
        sizingV: 'fixed',
        pluginData: { click: '/home' },
        children: [{ type: 'frame', name: 'inner', x: 0, y: 0, width: 5, height: 5 }],
      }),
    );
    expect(steps[0].params['props']['pluginData']).toEqual({ click: '/home' });
    const last = steps[steps.length - 1];
    expect(last).toEqual({
      command: 'node.set',
      params: {
        ids: [{ $ref: 'r1' }],
        props: { layout: 'horizontal', gap: 4, padding: [1, 2, 3, 4], strokesIncluded: false, mainAlign: 'start', crossAlign: 'center', sizingH: 'hug', sizingV: 'fixed' },
      },
    });
  });

  it('draws a background image that is an svg as a clipped child named background-image', () => {
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'figcraft-img-'));
    fs.mkdirSync(path.join(dir, 'images'));
    fs.writeFileSync(path.join(dir, 'images', 'bg.svg'), '<svg width="10" height="10" viewBox="0 0 10 10"><rect/></svg>');
    try {
      const bc = testContext({ cacheRoot: dir });
      const s = new BuildScript('t');
      emitLayer(bc, s, frame({ bgImage: { file: 'bg.svg', size: '10px 10px', repeat: 'repeat' } }), { $ref: 'r0' }, { owner: 'O', ownerName: 'o', backdrop: '#EEEEEE', decl: {}, dark: {} });
      const cmds = s.steps.map((st) => st.command);
      expect(cmds).toEqual(['node.create', 'node.set', 'file.import', 'node.reparent', 'node.set']);
      expect(s.steps[1].params).toEqual({ ids: [{ $ref: 'r1' }], props: { clip: true } });
      expect(s.steps[4].params).toEqual({ ids: [{ $ref: 'r2' }], props: { name: 'background-image', x: 0, y: 0 } });
      expect(bc.report.images).toBe(1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('places a raster image from the cache and falls back to a rectangle for a missing file', () => {
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'figcraft-img-'));
    fs.mkdirSync(path.join(dir, 'images'));
    fs.writeFileSync(path.join(dir, 'images', 'p.png'), 'x');
    try {
      const bc = testContext({ cacheRoot: dir });
      const s = new BuildScript('t');
      emitLayer(bc, s, { type: 'image', name: 'p', file: 'p.png', fit: 'contain', x: 1, y: 2, width: 3, height: 4, radius: [2, 2, 2, 2] }, { $ref: 'r0' }, { owner: 'O', ownerName: 'o', backdrop: '#fff', decl: {}, dark: {} });
      expect(stepsOf(s)).toEqual([
        { command: 'image.place', params: { path: path.join(dir, 'images', 'p.png'), parent: { $ref: 'r0' }, x: 1, y: 2, width: 3, height: 4, name: 'p', mode: 'fit' }, as: 'r1' },
        { command: 'node.set', params: { ids: [{ $ref: 'r1' }], props: { cornerRadius: [2, 2, 2, 2] } } },
      ]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('emitLayer (composable variants)', () => {
  const text = (extra: Record<string, unknown>) => ({ type: 'text', fcId: 't', name: 'label', x: 0, y: 0, width: 40, height: 20, characters: 'Label', fontFamily: 'Roboto', fontStyle: 'Regular', fontSize: 14, letterSpacing: 0, textAlign: 'left', fontWeight: 400, color: { r: 0, g: 0, b: 0, a: 1 }, ...extra });
  const box = (extra: Record<string, unknown>) => ({ type: 'frame', fcId: 'b', name: 'part', x: 0, y: 0, width: 10, height: 10, ...extra });
  const root = (extra: Record<string, unknown>, children: unknown[]) => ({ type: 'frame', fcId: 'r', name: 'root', x: 0, y: 0, width: 100, height: 50, children, ...extra }) as BuildLayer;
  type Step = { command: string; params: Record<string, any>; as?: string };
  const run = (layer: BuildLayer, compose: boolean, mode: 'library' | 'kit' = 'library') => {
    const bc = testContext({ config: { mode, compose: 'figcraft/compose.json' } });
    const s = new BuildScript('t');
    const reg = { text: {}, bool: {}, slot: {} } as NonNullable<LayerCtx['compose']>;
    emitLayer(bc, s, layer, { $ref: 'r0' }, { owner: 'O', ownerName: 'o', backdrop: '#EEEEEE', decl: {}, dark: {}, ...(compose && { compose: reg }) });
    return { reg, steps: stepsOf(s) as Step[] };
  };
  const created = (steps: Step[], name: string): string | undefined => steps.find((st) => st.command === 'node.create' && st.params['name'] === name)?.as;

  it('registers the text of a text property, the optional parts and the slots by name', () => {
    const { reg, steps } = run(root({}, [text({ prop: 'label' }), box({ bool: 'showIcon', name: 'icon' }), box({ slot: 'content', name: 'body' })]), true);
    expect(reg.text).toEqual({ label: [created(steps, 'label')] });
    expect(reg.bool).toEqual({ showIcon: [created(steps, 'icon')] });
    expect(reg.slot).toEqual({ content: [created(steps, 'body')] });
  });

  it('registers nothing without a registry', () => {
    const { reg } = run(root({}, [text({ prop: 'label' }), box({ bool: 'x' })]), false);
    expect(reg).toEqual({ text: {}, bool: {}, slot: {} });
  });

  it('attaches the parts of a root without auto layout to the edges they sit at, so a resized instance stretches them', () => {
    const { steps } = run(
      root({}, [box({ name: 'outline', x: 0, y: 0, width: 100, height: 50 }), box({ name: 'suffix', x: 80, y: 10, width: 20, height: 20 }), box({ name: 'start', x: 10, y: 10 }), text({ x: 10, y: 10 })]),
      true,
    );
    const set = (name: string) => steps.find((st) => st.command === 'node.set' && st.params['ids'][0].$ref === created(steps, name))?.params['props']?.constraints;
    expect(set('outline')).toEqual({ horizontal: 'leftRight', vertical: 'topBottom' });
    expect(set('suffix')).toEqual({ horizontal: 'right', vertical: 'top' });
    expect(set('start')).toBeUndefined();
    // a text grows downwards: never attached to the bottom
    expect(steps.filter((st) => st.params?.['props']?.constraints).length).toBe(2);
  });

  it('sizes the children of an auto layout the way the capture says, absolute ones keep their place (composable variants and the kit)', () => {
    const layout = root({ layout: 'horizontal', gap: 8, padding: [0, 0, 0, 0], mainAlign: 'min', crossAlign: 'min', sizingH: 'fixed', sizingV: 'fixed' }, [
      box({ name: 'fills', layoutSizingH: 'fill', layoutSizingV: 'fill' }),
      text({ name: 'wrapping', layoutSizingH: 'fill' }),
      text({ name: 'row text' }),
      box({ name: 'badge', layoutAbsolute: true, x: 5, y: 6 }),
    ]);
    for (const [compose, mode] of [[true, 'library'], [false, 'kit']] as const) {
      const { steps } = run(layout, compose, mode);
      const props = (name: string) => steps.find((st) => st.command === 'node.set' && st.params['ids'][0].$ref === created(steps, name) && !st.params['props'].constraints)?.params['props'];
      expect(props('fills')).toEqual({ sizingH: 'fill', sizingV: 'fill' });
      expect(props('wrapping')).toEqual({ sizingH: 'fill', textAutoResize: 'height' });
      expect(props('row text')).toEqual({ textAutoResize: 'widthAndHeight' });
      expect(props('badge')).toEqual({ absolute: true, x: 5, y: 6 });
    }
  });

  it('leaves the children of a library alone: no sizing, no constraints', () => {
    const { steps } = run(root({ layout: 'horizontal', gap: 0, padding: [0, 0, 0, 0] }, [box({ name: 'fills', layoutSizingH: 'fill' }), text({ name: 'row text' })]), false, 'library');
    expect(steps.filter((st) => st.command === 'node.set' && st.params['ids'][0].$ref !== 'r1').length).toBe(0);
  });
});

describe('hugTextWrapper', () => {
  const text = (y: number, w: number, h = 20): BuildLayer => ({ type: 'text', name: 't', x: 0, y, width: w, height: h, lineHeight: 20, characters: 'x' });
  it('a box that only wraps one line of text becomes a row that hugs it', () => {
    const box: BuildLayer = { type: 'frame', name: 'span.truncate', x: 32, y: 0, width: 126, height: 20, children: [text(0, 126)] };
    expect(hugTextWrapper(box)).toMatchObject({ layout: 'horizontal', sizingH: 'hug', sizingV: 'hug' });
  });
  it('a column of one-line texts (an eyebrow above a title) hugs its widest text', () => {
    const box: BuildLayer = { type: 'frame', name: 'div.flex-col', x: 0, y: 0, width: 150, height: 44, children: [text(0, 80), text(24, 150)] };
    expect(hugTextWrapper(box)).toMatchObject({ layout: 'vertical', hugColumn: true, gap: 4, sizingH: 'hug' });
  });
  it('leaves boxes alone that paint something, hold a wrapping text, are wider than their text or already have a layout', () => {
    const base = { type: 'frame', name: 'b', x: 0, y: 0, width: 100, height: 20 };
    expect(hugTextWrapper({ ...base, fill: { r: 0, g: 0, b: 0, a: 1 }, children: [text(0, 100)] })).not.toHaveProperty('layout');
    expect(hugTextWrapper({ ...base, children: [text(0, 100, 60)] })).not.toHaveProperty('layout');
    expect(hugTextWrapper({ ...base, children: [text(0, 60)] })).not.toHaveProperty('layout');
    expect(hugTextWrapper({ ...base, layout: 'vertical', children: [text(0, 100)] })).toHaveProperty('layout', 'vertical');
  });
});
