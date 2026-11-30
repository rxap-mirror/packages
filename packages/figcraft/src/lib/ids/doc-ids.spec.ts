import { idsToNumbers, idsToStrings, usesNumericIds } from './doc-ids';

// figcraft-cli >= 0.19 writes node ids as JSON numbers (`"id": 5`, `"children": [6]`), older ones as strings
const numeric = () => ({
  nodes: {
    '1': { id: 1, type: 'page', name: 'P', children: [2], flows: [{ start: 2 }] },
    '2': { id: 2, type: 'frame', name: 'F', parent: 1, children: [3], interactions: [{ actions: [{ dest: 2 }] }] },
    '3': { id: 3, type: 'instance', name: 'I', parent: 2, source: 2, component: 2, characters: '7' },
  },
  pages: [1],
  current_page: 1,
  next_id: 4,
  libraries: { components: [{ library: 'l', key: 'k', root: 3, ids: { a: 3 } }] },
  comments: [{ page: 1, anchor: 2 }],
  variables: { collections: [], variables: [] },
  styles: [],
});

describe('document ids', () => {
  it('detects numeric ids', () => {
    expect(usesNumericIds(numeric() as never)).toBe(true);
    expect(usesNumericIds(idsToStrings(numeric() as never))).toBe(false);
  });

  it('turns every id field into a string, and back', () => {
    const doc = idsToStrings(numeric() as never) as any;
    expect(doc.nodes['2']).toMatchObject({ id: '2', parent: '1', children: ['3'], interactions: [{ actions: [{ dest: '2' }] }] });
    expect(doc.nodes['3']).toMatchObject({ source: '2', component: '2', characters: '7' });
    expect(doc.nodes['1'].flows).toEqual([{ start: '2' }]);
    expect(doc.pages).toEqual(['1']);
    expect(doc.current_page).toBe('1');
    expect(doc.libraries.components[0]).toMatchObject({ root: '3', ids: { a: '3' } });
    expect(doc.comments[0]).toEqual({ page: '1', anchor: '2' });
    expect(doc.next_id).toBe(4);
    expect(idsToNumbers(doc)).toEqual(numeric());
  });

  it('leaves a document with string ids as it is', () => {
    const strings = idsToStrings(numeric() as never);
    expect(idsToStrings(strings)).toEqual(strings);
  });
});
