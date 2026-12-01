import { CorruptDocumentError, ancestors, assertAcyclic, pageOfNode } from './ancestry';

const nodes = (spec: Record<string, string | undefined>, types: Record<string, string> = {}) =>
  Object.fromEntries(Object.entries(spec).map(([id, parent]) => [id, { id, name: id, type: types[id] ?? 'frame', parent }]));

describe('ancestry', () => {
  it('walks from a node up to its page, the node itself first', () => {
    const N = nodes({ p: undefined, a: 'p', b: 'a' }, { p: 'page' });
    expect([...ancestors(N, 'b')].map((n) => n.id)).toEqual(['b', 'a', 'p']);
    expect(pageOfNode(N, 'b')?.id).toBe('p');
  });

  it('stops at a detached node', () => {
    const N = nodes({ a: 'missing', b: 'a' });
    expect([...ancestors(N, 'b')].map((n) => n.id)).toEqual(['b', 'a']);
    expect(pageOfNode(N, 'b')).toBeUndefined();
  });

  it('throws a clear error instead of looping forever on a parent cycle', () => {
    const N = nodes({ a: 'b', b: 'c', c: 'a' });
    expect(() => [...ancestors(N, 'a')]).toThrow(CorruptDocumentError);
    expect(() => pageOfNode(N, 'a')).toThrow(/node a form a cycle/);
  });

  it('assertAcyclic checks every node once and names the first corrupt one', () => {
    expect(() => assertAcyclic(nodes({ p: undefined, a: 'p' }, { p: 'page' }))).not.toThrow();
    expect(() => assertAcyclic(nodes({ p: undefined, a: 'b', b: 'a' }, { p: 'page' }))).toThrow(CorruptDocumentError);
  });
});
