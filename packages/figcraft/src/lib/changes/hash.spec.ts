import { EXCLUDED_KEYS, generatedHash, generatedProps, GENERATED_KEYS, snapshotOf, stableStringify, valueHash } from './hash';

const frame = (): any => ({
  id: '12',
  name: 'Btn',
  type: 'frame',
  parent: '3',
  children: ['13'],
  width: 24,
  height: 24.5,
  transform: [1, 0, 0, 1, 10, 20],
  fills: [{ type: 'solid', color: { r: 0.5, g: 0.25, b: 1, a: 1 }, opacity: 1, visible: true }],
  corners: { radii: [4, 4, 4, 4], smoothing: 0 },
  layout: { mode: 'horizontal', gap: 8, padding: [1, 2, 3, 4] },
  opacity: 0.9,
});

describe('stableStringify', () => {
  it('sorts object keys at every depth and keeps array order', () => {
    expect(stableStringify({ b: 1, a: { d: [2, 1], c: null } })).toBe('{"a":{"c":null,"d":[2,1]},"b":1}');
  });

  it('rounds numbers to three decimals and drops undefined', () => {
    expect(stableStringify({ a: 100.0004, b: 1.23456, c: undefined, d: -0 })).toBe('{"a":100,"b":1.235,"d":0}');
  });
});

describe('generatedHash', () => {
  it('is deterministic: a 16 character hex digest', () => {
    expect(generatedHash(frame())).toMatch(/^[0-9a-f]{16}$/);
    expect(generatedHash(frame())).toBe(generatedHash(frame()));
  });

  it('does not depend on the key order, at any depth', () => {
    const a = frame();
    const b: any = {};
    for (const k of Object.keys(a).reverse()) b[k] = a[k];
    b.fills = [{ visible: true, opacity: 1, color: { a: 1, b: 1, g: 0.25, r: 0.5 }, type: 'solid' }];
    expect(generatedHash(b)).toBe(generatedHash(a));
  });

  it.each([
    ['id', '99'],
    ['parent', '77'],
    ['children', ['1', '2']],
    ['plugin_data', { prismKey: 'x', fcGenerated: 'y' }],
    ['interactions', [{ trigger: { type: 'onClick' } }]],
    ['source', '5'],
    ['component', '5'],
    ['overrides', ['name']],
    ['props', { a: 1 }],
    ['bound', { fill: 'VariableID:1:1' }],
    ['styles', { fill: 'S:1' }],
    ['annotations', [{ text: 'x' }]],
    ['flows', []],
  ])('ignores %s', (key, value) => {
    expect(generatedHash({ ...frame(), [key]: value })).toBe(generatedHash(frame()));
  });

  it.each([
    ['name', 'Btn2'],
    ['type', 'rectangle'],
    ['width', 25],
    ['height', 30],
    ['transform', [1, 0, 0, 1, 11, 20]],
    ['fills', [{ type: 'solid', color: { r: 1, g: 0, b: 0, a: 1 } }]],
    ['strokes', [{ type: 'solid', color: { r: 1, g: 0, b: 0, a: 1 } }]],
    ['effects', [{ type: 'shadow' }]],
    ['corners', { radii: [8, 8, 8, 8], smoothing: 0 }],
    ['layout', { mode: 'horizontal', gap: 9, padding: [1, 2, 3, 4] }],
    ['child_layout', { sizing_h: 'fill' }],
    ['opacity', 0.5],
    ['visible', false],
    ['characters', 'hello'],
    ['style', { font_size: 12 }],
    ['clip', true],
  ])('changes with %s', (key, value) => {
    expect(generatedHash({ ...frame(), [key]: value })).not.toBe(generatedHash(frame()));
  });

  it('treats noise below a thousandth as the same geometry', () => {
    expect(generatedHash({ ...frame(), width: 24.0004 })).toBe(generatedHash(frame()));
    expect(generatedHash({ ...frame(), width: 24.002 })).not.toBe(generatedHash(frame()));
  });

  it('has no overlap between the generated and the excluded keys', () => {
    expect(GENERATED_KEYS.filter((k) => EXCLUDED_KEYS.includes(k))).toEqual([]);
  });
});

describe('generatedProps / snapshotOf', () => {
  it('keeps the present generated keys only', () => {
    expect(Object.keys(generatedProps(frame())).sort()).toEqual(['corners', 'fills', 'height', 'layout', 'name', 'opacity', 'transform', 'type', 'width']);
  });

  it('stores values inline and long values as a hash', () => {
    const snap = snapshotOf({ name: 'a', characters: 'x'.repeat(600) });
    expect(snap).toEqual({ name: 'a', characters: { $h: valueHash('x'.repeat(600)) } });
  });

  it('gives up when the snapshot is still too big', () => {
    const props: Record<string, unknown> = {};
    for (let i = 0; i < 40; i++) props[`k${i}`] = 'y'.repeat(300);
    expect(snapshotOf(props)).toBeUndefined();
  });
});
