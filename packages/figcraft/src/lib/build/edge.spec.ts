import type { CacheEntry } from '../capture/cache-types';
import { isEdgeVariant, splitEdge } from './edge';

const variant = (index: number, name: string, edgeCase?: true) => ({ index, name, description: null, template: null, inputs: null, ...(edgeCase && { edgeCase }) });
const entry = (variants: CacheEntry['variants'], captures: [number, string, Partial<CacheEntry['captures'][number]>?][]): CacheEntry => ({
  className: 'List',
  title: 'List',
  kind: 'component',
  selector: 'x-list',
  source: 'a/list.ts',
  sections: [],
  description: '',
  parts: [],
  states: [],
  variants,
  captures: captures.map(([v, key, extra]) => ({ key, variant: v, state: null, width: 10, height: 10, ...extra })),
});

describe('isEdgeVariant', () => {
  it('is a variant with edgeCase: true or a name that starts with edge (any case)', () => {
    expect(isEdgeVariant(variant(0, 'Default'))).toBe(false);
    expect(isEdgeVariant(variant(0, 'Long text', true))).toBe(true);
    expect(isEdgeVariant(variant(0, 'Edge: empty'))).toBe(true);
    expect(isEdgeVariant(variant(0, 'edge case many'))).toBe(true);
    expect(isEdgeVariant(variant(0, 'Knowledge'))).toBe(false);
  });
});

describe('splitEdge', () => {
  const e = entry([variant(0, 'Default'), variant(1, 'Many items', true), variant(2, 'edge: empty')], [[0, '0'], [0, '0-s0', { state: 0 }], [1, '1'], [2, '2']]);

  it('moves the captures of the edge variants into an entry of their own, the rest stays', () => {
    const { normal, edge } = splitEdge(e);
    expect(normal.captures.map((c) => c.key)).toEqual(['0', '0-s0']);
    expect(edge?.captures.map((c) => c.key)).toEqual(['1', '2']);
    expect(edge?.className).toBe('List');
    expect(edge?.variants).toBe(e.variants);
  });

  it('keeps a class without edge variants as it is', () => {
    const plain = entry([variant(0, 'Default')], [[0, '0']]);
    expect(splitEdge(plain)).toEqual({ normal: plain, edge: null });
  });

  it('keeps a class whose every drawn variant is an edge case on its normal page (its set must exist there)', () => {
    const only = entry([variant(0, 'Default'), variant(1, 'Many', true)], [[0, '0', { empty: true }], [1, '1']]);
    expect(splitEdge(only)).toEqual({ normal: only, edge: null });
  });

  it('ignores captures that were not drawn when deciding', () => {
    const failing = entry([variant(0, 'Default'), variant(1, 'Many', true)], [[0, '0', { error: 'x' }], [1, '1'], [0, '0-s0', { state: 0 }]]);
    expect(splitEdge(failing).edge?.captures.map((c) => c.key)).toEqual(['1']);
    expect(splitEdge(failing).normal.captures.map((c) => c.key)).toEqual(['0', '0-s0']);
  });
});
