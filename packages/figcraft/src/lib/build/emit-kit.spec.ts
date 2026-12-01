import type { KitNode } from '../adapters/adapter';
import { emitPartGeometry, emitTextOverrides, kitLayers, kitRoom } from './emit-kit';
import { BuildScript } from './script';
import { testContext } from './testing';

const node = (n: Partial<KitNode> & { id: string; name: string }): KitNode => ({ type: 'frame', ...n });

/** A kit with `Compose/mat-form-field`: a root without auto layout and an `infix` part 6.75px down. */
const kitWith = () =>
  testContext({
    kit: {
      nodes: {
        '1': node({ id: '1', name: 'field', children: ['2'] }),
        '2': node({ id: '2', name: 'infix', transform: [1, 0, 0, 1, 0, 6.75] }),
      },
    },
    composeSets: { 'Compose/mat-form-field': { component: 'Compose/mat-form-field', id: '1' } },
  });

const part = (name: string, extra: Record<string, unknown> = {}) => ({ name, x: 0, y: 0, width: 100, height: 20, padding: [0, 0, 0, 0], ...extra });

describe('kitLayers', () => {
  it('lists the layers of the kit variant in tree order, the root first as :root', () => {
    const layers = kitLayers(kitWith(), 'Compose/mat-form-field', {});
    expect(layers?.map((l) => [l.id, l.name, l.parent, l.y])).toEqual([
      ['1', ':root', null, 0],
      ['2', 'infix', '1', 6.75],
    ]);
  });

  it('reads the layers of a set of a linked library from that library', () => {
    const bc = testContext({
      composeSets: { 'Compose/x': { component: 'Compose/x', id: '7', library: 'ui-lib' } },
    });
    Object.assign(bc, { libraryNodes: (l: string) => (l === 'ui-lib' ? { '7': node({ id: '7', name: 'x', children: ['8'] }), '8': node({ id: '8', name: 'part' }) } : undefined) });
    expect(kitLayers(bc, 'Compose/x', {})?.map((l) => [l.id, l.name])).toEqual([
      ['7', ':root'],
      ['8', 'part'],
    ]);
  });

  it('is null for a component the composition does not know', () => {
    expect(kitLayers(kitWith(), 'Compose/other', {})).toBeNull();
  });

  it('picks the variant named by the properties of a component set', () => {
    const bc = testContext({
      kit: {
        nodes: {
          S: node({ id: 'S', name: 'set', type: 'component_set', children: ['A', 'B'] }),
          A: node({ id: 'A', name: 'size=small' }),
          B: node({ id: 'B', name: 'size=large', children: ['C'] }),
          C: node({ id: 'C', name: 'label', type: 'text' }),
        },
      },
      composeSets: { 'Compose/x': { component: 'Compose/x', id: 'S', type: 'componentSet', variants: { size: { default: 'small' } } } },
    });
    expect(kitLayers(bc, 'Compose/x', { size: 'large' })?.map((l) => l.name)).toEqual([':root', 'label']);
    expect(kitLayers(bc, 'Compose/x', undefined)?.map((l) => l.name)).toEqual([':root']);
  });
});

describe('kitRoom', () => {
  it('is the room the kit holds above the first part that the app does not', () => {
    expect(kitRoom(kitWith(), { type: 'instance', component: 'Compose/mat-form-field', variants: {}, parts: [part('infix')] })).toBe(6.75);
  });

  it('is 0 for sets without geometry handling, without captured parts, or with an auto-layout root', () => {
    const bc = kitWith();
    expect(kitRoom(bc, { type: 'instance', component: 'Compose/other', parts: [part('infix')] })).toBe(0);
    expect(kitRoom(bc, { type: 'instance', component: 'Compose/mat-form-field', parts: [] })).toBe(0);
    const layouted = testContext({
      kit: { nodes: { '1': node({ id: '1', name: 'field', layout: { mode: 'vertical' }, children: ['2'] }), '2': node({ id: '2', name: 'infix', transform: [1, 0, 0, 1, 0, 6.75] }) } },
      composeSets: { 'Compose/mat-form-field': { component: 'Compose/mat-form-field', id: '1' } },
    });
    expect(kitRoom(layouted, { type: 'instance', component: 'Compose/mat-form-field', parts: [part('infix')] })).toBe(0);
  });
});

describe('emitPartGeometry', () => {
  it('sizes the matched kit layers like the app parts and moves the instance up by the room the kit holds', () => {
    const bc = kitWith();
    const s = new BuildScript('t');
    emitPartGeometry(bc, s, 'r1', { type: 'instance', component: 'Compose/mat-form-field', variants: {}, y: 50, height: 40, parts: [part('infix')] });
    expect(JSON.parse(JSON.stringify(s.steps))).toEqual([
      { command: 'node.find', params: { root: { $ref: 'r1' }, name: 'infix', limit: 1 }, as: 'r1' },
      { command: 'node.set', params: { ids: [{ $ref: 'r1', field: 'ids/0' }], props: { width: 100, height: 20 } } },
      { command: 'node.set', params: { ids: [{ $ref: 'r1' }], props: { y: 43.25, height: 46.75 } } },
    ]);
  });

  it('does not move an instance that sits in an auto-layout frame', () => {
    const s = new BuildScript('t');
    emitPartGeometry(kitWith(), s, 'r1', { type: 'instance', component: 'Compose/mat-form-field', variants: {}, y: 50, height: 40, inFlow: true, parts: [part('infix')] });
    expect(s.steps).toHaveLength(2);
  });

  it('does nothing for a set that is drawn as the kit has it', () => {
    const s = new BuildScript('t');
    emitPartGeometry(kitWith(), s, 'r1', { type: 'instance', component: 'Compose/other', parts: [part('infix')] });
    expect(s.steps).toEqual([]);
  });
});

describe('emitTextOverrides', () => {
  it('aligns and wraps texts, restyles a unit text and recolours icon texts', () => {
    const bc = testContext();
    const s = new BuildScript('t');
    s.ref(); // r1 is the instance
    emitTextOverrides(bc, s, 'r1', {
      type: 'instance',
      textAligns: { title: { align: 'center', width: 99 } },
      textFonts: { suffix: { fontFamily: 'Roboto', fontStyle: 'Regular', fontSize: 14, color: { r: 0, g: 0, b: 0, a: 1 } } },
      texts: { suffix: 'MB' },
      iconColors: { avatar: { r: 255, g: 0, b: 0, a: 1 } },
    });
    expect(JSON.parse(JSON.stringify(s.steps))).toEqual([
      { command: 'node.find', params: { root: { $ref: 'r1' }, name: 'title', type: 'TEXT', limit: 1 }, as: 'r2' },
      { command: 'node.set', params: { ids: { $ref: 'r2', field: 'ids' }, props: { textAutoResize: 'height', width: 100, textAlign: 'center' } } },
      { command: 'node.find', params: { root: { $ref: 'r1' }, name: 'suffix', type: 'TEXT', limit: 1 }, as: 'r3' },
      {
        command: 'text.style',
        params: { id: { $ref: 'r3', field: 'ids/0' }, start: 0, end: 2, fontFamily: 'Roboto', fontStyle: 'Regular', fontSize: 14, textFills: [{ type: 'solid', color: '#000000' }] },
      },
      { command: 'node.set', params: { ids: { $ref: 'r3', field: 'ids' }, props: { width: 36, textAlign: 'center' } } },
      { command: 'node.find', params: { root: { $ref: 'r1' }, name: 'avatar', type: 'TEXT', limit: 1 }, as: 'r4' },
      { command: 'node.set', params: { ids: { $ref: 'r4', field: 'ids' }, props: { fill: '#FF0000' } } },
    ]);
  });
});
