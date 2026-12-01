import {
  carryPages,
  dropDeleted,
  handFrameRoots,
  mergeAnnotationCategories,
  matchAssets,
  matchNodes,
  renameStrings,
  renumber,
  subtree,
  type FigDoc,
} from './keep-ids-core';

/** Builds a minimal document: pages with nested children given as [id, type, name, key?, children?]. */
type Spec = [string, string, string, string?, Spec[]?];
function doc(pages: Spec[], extra: Partial<FigDoc> = {}): FigDoc {
  const nodes: FigDoc['nodes'] = {};
  const add = (s: Spec, parent?: string) => {
    const [id, type, name, key, kids] = s;
    nodes[id] = {
      id,
      type,
      name,
      ...(parent !== undefined && { parent }),
      ...(key && { plugin_data: { prismKey: key } }),
      children: (kids ?? []).map((k) => k[0]),
    };
    (kids ?? []).forEach((k) => add(k, id));
  };
  pages.forEach((p) => add(p));
  return {
    nodes,
    pages: pages.map((p) => p[0]),
    next_id: 1000,
    variables: { collections: [], variables: [] },
    styles: [],
    ...extra,
  } as FigDoc;
}

describe('matchNodes', () => {
  it('matches pages by name and nodes by prismKey anywhere in the old file', () => {
    const prev = doc([['1', 'page', 'A', undefined, [['2', 'frame', 'sec', undefined, [['3', 'component_set', 'x', 'p/X']]]]]]);
    const next = doc([['10', 'page', 'A', undefined, [['11', 'frame', 'other', undefined, [['12', 'component_set', 'y', 'p/X']]]]]]);
    const map = matchNodes(prev, next);
    expect(map.get('10')).toBe('1');
    expect(map.get('12')).toBe('3'); // moved to another section, same key
    expect(map.get('11')).toBe('2'); // same type in order under the matched parent
  });

  it('also matches the hidden page of FigCraft\'s library copies (not listed in `pages`), so identical files keep every id', () => {
    const lib = (ids: string[]): Spec => [ids[0], 'page', 'Library components', undefined, [[ids[1], 'component', 'copy', 'kit/Button']]];
    const prev = doc([['1', 'page', 'A']]);
    const next = doc([['10', 'page', 'A']]);
    for (const [d, ids] of [[prev, ['5', '6']], [next, ['50', '60']]] as const) {
      const hidden = doc([lib([...ids])]);
      Object.assign(d.nodes, hidden.nodes);
    }
    const map = matchNodes(prev, next);
    expect(map.get('50')).toBe('5');
    expect(map.get('60')).toBe('6');
  });

  it('matches layers that share a prismKey (a section of the same name on two pages) each to the one on its own page', () => {
    const prev = doc([
      ['1', 'page', 'Components', undefined, [['2', 'section', 'ui', 'p/section/ui']]],
      ['3', 'page', 'Patterns', undefined, [['4', 'section', 'ui', 'p/section/ui']]],
    ]);
    const next = doc([
      ['10', 'page', 'Components', undefined, [['11', 'section', 'ui', 'p/section/ui']]],
      ['12', 'page', 'Patterns', undefined, [['13', 'section', 'ui', 'p/section/ui']]],
    ]);
    const map = matchNodes(prev, next);
    expect(map.get('11')).toBe('2');
    expect(map.get('13')).toBe('4');
  });

  it('matches by type and name before type and order', () => {
    const prev = doc([['1', 'page', 'A', undefined, [['2', 'text', 'one'], ['3', 'text', 'two']]]]);
    const next = doc([['10', 'page', 'A', undefined, [['11', 'text', 'two'], ['12', 'text', 'three']]]]);
    const map = matchNodes(prev, next);
    expect(map.get('11')).toBe('3');
    expect(map.get('12')).toBe('2');
  });

  it('never matches a keyed node by position', () => {
    const prev = doc([['1', 'page', 'A', undefined, [['2', 'frame', 'f', 'p/Old']]]]);
    const next = doc([['10', 'page', 'A', undefined, [['11', 'frame', 'f', 'p/New']]]]);
    expect(matchNodes(prev, next).has('11')).toBe(false);
  });

  it('ignores the key of instances and of layers inside one (they copy the main component)', () => {
    const prev = doc([['1', 'page', 'A', undefined, [['2', 'instance', 'i', 'p/Main']]]]);
    const next = doc([['10', 'page', 'A', undefined, [['11', 'instance', 'i', 'p/Main']]]]);
    expect(matchNodes(prev, next).get('11')).toBe('2'); // by type + name, not by key
  });

  it('does not match a page that has no counterpart', () => {
    const prev = doc([['1', 'page', 'A']]);
    const next = doc([['10', 'page', 'B']]);
    expect(matchNodes(prev, next).size).toBe(0);
  });
});

describe('renumber', () => {
  it('renames ids, parents, children, sources, flows, interactions and page lists', () => {
    const d = doc([['10', 'page', 'A', undefined, [['11', 'frame', 'f'], ['12', 'instance', 'i']]]]);
    (d.nodes['12'] as any).source = '11';
    (d.nodes['12'] as any).interactions = [{ actions: [{ dest: '11', blocks: [{ actions: [{ dest: '10' }] }] }] }];
    (d.nodes['11'] as any).flows = [{ name: 'x', start: '12' }];
    d.current_page = '10';
    renumber(d, new Map([['10', '1'], ['11', '2'], ['12', '3']]));
    expect(Object.keys(d.nodes).sort()).toEqual(['1', '2', '3']);
    expect(d.nodes['3'].parent).toBe('1');
    expect(d.nodes['1'].children).toEqual(['2', '3']);
    expect((d.nodes['3'] as any).source).toBe('2');
    expect((d.nodes['3'] as any).interactions[0].actions[0].dest).toBe('2');
    expect((d.nodes['3'] as any).interactions[0].actions[0].blocks[0].actions[0].dest).toBe('1');
    expect((d.nodes['2'] as any).flows[0].start).toBe('3');
    expect(d.pages).toEqual(['1']);
    expect(d.current_page).toBe('1');
  });

  it('remaps the copy table of linked library components', () => {
    const d = doc([['10', 'page', 'A']], {
      libraries: { components: [{ library: 'L', key: 'k', root: '10', ids: { kit: '10' } }] },
    } as any);
    renumber(d, new Map([['10', '1']]));
    expect(d.libraries!.components![0]).toMatchObject({ root: '1', ids: { kit: '1' } });
  });
});

describe('renameStrings', () => {
  it('renames values and keys but leaves text content alone', () => {
    const out = renameStrings({ a: 'old', old: 1, characters: 'old', plugin_data: { x: 'old' }, list: ['old'] }, new Map([['old', 'new']]));
    expect(out).toEqual({ a: 'new', new: 1, characters: 'old', plugin_data: { x: 'old' }, list: ['new'] });
  });
});

describe('subtree', () => {
  it('lists a node and all descendants', () => {
    const d = doc([['1', 'page', 'A', undefined, [['2', 'frame', 'f', undefined, [['3', 'text', 't']]]]]]);
    expect(subtree(d, '1')).toEqual(['1', '2', '3']);
    expect(subtree(d, 'missing')).toEqual([]);
  });
});

describe('matchAssets', () => {
  const withVars = (ids: { coll: string; mode: string; variable: string; style: string }): Partial<FigDoc> => ({
    variables: {
      collections: [{ id: ids.coll, name: 'mat-sys', modes: [{ id: ids.mode, name: 'Light' }] }],
      variables: [{ id: ids.variable, name: 'color/x', collection: ids.coll }],
    },
    styles: [{ id: ids.style, name: 'Body', type: 'text' }],
  });

  it('maps new ids to the ids of the same-named assets in the previous file', () => {
    const prev = doc([], withVars({ coll: 'VariableCollectionId:1', mode: 'VariableCollectionId:1/mode1', variable: 'VariableID:7', style: 'S:3' }));
    const next = doc([], withVars({ coll: 'VariableCollectionId:9', mode: 'VariableCollectionId:9/mode1', variable: 'VariableID:2', style: 'S:1' }));
    const map = matchAssets(prev, next);
    expect(map.get('VariableCollectionId:9')).toBe('VariableCollectionId:1');
    expect(map.get('VariableCollectionId:9/mode1')).toBe('VariableCollectionId:1/mode1');
    expect(map.get('VariableID:2')).toBe('VariableID:7');
    expect(map.get('S:1')).toBe('S:3');
  });

  it('allocates fresh ids above the previous ones for new assets', () => {
    const prev = doc([], withVars({ coll: 'VariableCollectionId:1', mode: 'm', variable: 'VariableID:7', style: 'S:3' }));
    const next = doc([], {
      variables: { collections: [], variables: [{ id: 'VariableID:1', name: 'brand-new', collection: 'c' }] },
      styles: [],
    } as any);
    expect(matchAssets(prev, next).get('VariableID:1')).toBe('VariableID:8');
  });

  it('leaves copies of a linked library alone', () => {
    const prev = doc([], withVars({ coll: 'VariableCollectionId:1', mode: 'm', variable: 'VariableID:7', style: 'S:3' }));
    const next = doc([], {
      variables: { collections: [{ id: 'abcdef012345:VariableCollectionId:4', name: 'mat-sys', modes: [] }], variables: [{ id: 'abcdef012345:VariableID:28', name: 'color/x', collection: 'abcdef012345:VariableCollectionId:4' }] },
      styles: [{ id: 'abcdef012345:S:2', name: 'Body', type: 'text' }],
    } as any);
    expect(matchAssets(prev, next).size).toBe(0);
  });

  it('drops identity mappings', () => {
    const same = withVars({ coll: 'VariableCollectionId:1', mode: 'VariableCollectionId:1/mode1', variable: 'VariableID:7', style: 'S:3' });
    expect(matchAssets(doc([], same), doc([], same)).size).toBe(0);
  });
});

describe('carryPages', () => {
  const lib = (extra: Partial<FigDoc> = {}) => ({ libraries: { components: [] }, imageIndex: [], comments: [], ...extra });

  it('moves the content of a hand page into the empty rebuilt page', () => {
    const prev = doc([
      ['1', 'page', 'Generated'],
      ['2', 'page', 'Third-party', undefined, [['3', 'frame', 'drawn']]],
    ], lib());
    const next = doc([['20', 'page', 'Generated'], ['21', 'page', 'Third-party']], lib());
    const stats = carryPages(prev, next, ['Third-party']);
    expect(stats.pages).toEqual(['Third-party']);
    expect(stats.layers).toBe(1);
    expect(next.nodes['21'].children).toEqual(['3']);
    expect(next.nodes['3'].parent).toBe('21');
  });

  it('appends a page the build does not know at all', () => {
    const prev = doc([['1', 'page', 'Mine', undefined, [['2', 'frame', 'x']]]], lib());
    const next = doc([['20', 'page', 'Generated']], lib());
    const stats = carryPages(prev, next, []);
    expect(stats.pages).toEqual(['Mine']);
    expect(next.pages).toEqual(['20', '1']);
  });

  it('does not carry the Library components page', () => {
    const prev = doc([['1', 'page', 'Library components', undefined, [['2', 'frame', 'x']]]], lib());
    const next = doc([['20', 'page', 'Generated']], lib());
    expect(carryPages(prev, next, []).pages).toEqual([]);
  });

  it('redirects instances of linked library components to the new local copy', () => {
    const prev = doc([['1', 'page', 'Hand', undefined, [['2', 'instance', 'inst']]]], lib({
      libraries: { components: [{ library: 'L', key: 'k', root: '90', ids: { kit1: '90' } }] },
    } as any));
    (prev.nodes['2'] as any).component = '90';
    const next = doc([['20', 'page', 'Hand']], lib({
      libraries: { components: [{ library: 'L', key: 'k', root: '95', ids: { kit1: '95' } }] },
    } as any));
    carryPages(prev, next, ['Hand']);
    expect((next.nodes['2'] as any).component).toBe('95');
  });

  it('reports instances whose main component no longer exists', () => {
    const prev = doc([['1', 'page', 'Hand', undefined, [['2', 'instance', 'ghost']]]], lib());
    (prev.nodes['2'] as any).component = '777';
    const next = doc([['20', 'page', 'Hand']], lib());
    expect(carryPages(prev, next, ['Hand']).dangling).toEqual(['Hand: ghost (#2)']);
  });

  it('keeps comments of surviving pages and copies used images through the callback', () => {
    const prev = doc([['1', 'page', 'Hand', undefined, [['2', 'rectangle', 'img']]]], lib({
      comments: [{ page: '1', text: 'keep' }, { page: '99', text: 'drop' }],
      imageIndex: [{ hash: 'abcdef0123456789abcdef' }],
    } as any));
    (prev.nodes['2'] as any).fills = [{ image: 'abcdef0123456789abcdef' }];
    const next = doc([['1', 'page', 'Hand']], lib()); // ids are already renumbered when pages are carried
    const copied: string[] = [];
    carryPages(prev, next, ['Hand'], (hash) => copied.push(hash));
    expect(next.comments!.map((c: any) => c.text)).toEqual(['keep']);
    expect(copied).toEqual(['abcdef0123456789abcdef']);
  });

  it('raises next_id above every node', () => {
    const prev = doc([['1', 'page', 'Hand', undefined, [['2500', 'frame', 'x']]]], lib());
    const next = doc([['20', 'page', 'Hand']], lib());
    carryPages(prev, next, ['Hand']);
    expect(next.next_id).toBeGreaterThanOrEqual(2501);
  });
});

// Layers on a generated page that nobody generated (a designer drew them: no marker, no prismKey) and layers drawn by
// hand into a generated container survive a rebuild.
describe('hand-drawn layers on generated pages', () => {
  const lib = (extra: Partial<FigDoc> = {}) => ({ libraries: { components: [] }, imageIndex: [], comments: [], ...extra });
  const at = (n: any, x: number, y: number, w: number, h: number) => Object.assign(n, { transform: [1, 0, 0, 1, x, y], width: w, height: h });
  const stamp = (n: any) => (n.plugin_data = { ...n.plugin_data, fcGenerated: 'aaaaaaaaaaaaaaaa' });

  /** the previous file: a stamped Edge Cases page with a generated section and two hand frames */
  const previous = () => {
    const d = doc(
      [['1', 'page', 'Edge Cases', undefined, [['2', 'section', 'gen', 'p/section', [['3', 'frame', 'inner']]], ['4', 'frame', 'sketch'], ['5', 'text', 'note']]]],
      lib(),
    );
    stamp(d.nodes['2']);
    stamp(d.nodes['3']);
    at(d.nodes['2'], 0, 0, 500, 300);
    at(d.nodes['4'], 20, 40, 100, 50);
    at(d.nodes['5'], 140, 60, 80, 20);
    return d;
  };
  /** the rebuilt page: the generated section grew to 700 px */
  const rebuilt = () => {
    const d = doc([['1', 'page', 'Edge Cases', undefined, [['2', 'section', 'gen', 'p/section', [['3', 'frame', 'inner']]]]]], lib());
    stamp(d.nodes['2']);
    at(d.nodes['2'], 0, 0, 500, 700);
    return d;
  };

  describe('handFrameRoots', () => {
    it('lists the top-level layers of a stamped generated page that have neither a marker nor a prismKey', () => {
      expect(handFrameRoots(previous(), rebuilt(), [])).toEqual([{ root: '4', page: 'Edge Cases' }, { root: '5', page: 'Edge Cases' }]);
    });

    it('lists nothing for a hand page, a page the build does not know, or a page that was never stamped', () => {
      expect(handFrameRoots(previous(), rebuilt(), ['Edge Cases'])).toEqual([]);
      const unknown = doc([['10', 'page', 'Other']], lib());
      expect(handFrameRoots(previous(), unknown, [])).toEqual([]);
      const old = previous();
      delete old.nodes['2'].plugin_data;
      delete old.nodes['3'].plugin_data;
      expect(handFrameRoots(old, rebuilt(), [])).toEqual([]);
    });
  });

  describe('carryPages: top-level hand frames', () => {
    it('re-attaches them after the generated content, below its bottom edge, keeping their arrangement', () => {
      const prev = previous();
      const next = rebuilt();
      const stats = carryPages(prev, next, []);
      expect(next.nodes['1'].children).toEqual(['2', '4', '5']);
      expect(next.nodes['4'].parent).toBe('1');
      const y = (id: string) => next.nodes[id].transform[5];
      expect(y('4')).toBeGreaterThanOrEqual(700 + 40);
      expect(y('5') - y('4')).toBe(60 - 40);
      expect(next.nodes['4'].transform[4]).toBe(20); // sideways untouched
      expect(stats.frames).toEqual(['Edge Cases / sketch', 'Edge Cases / note']);
      expect(stats.layers).toBe(2);
    });

    it('does not move frames that already sit below the generated content', () => {
      const prev = previous();
      at(prev.nodes['4'], 20, 900, 100, 50);
      at(prev.nodes['5'], 140, 920, 80, 20);
      const next = rebuilt();
      carryPages(prev, next, []);
      expect(next.nodes['4'].transform[5]).toBe(900);
      expect(next.nodes['5'].transform[5]).toBe(920);
    });

    it('is stable: carried again over the same generated content, nothing moves', () => {
      const first = rebuilt();
      carryPages(previous(), first, []);
      const second = rebuilt();
      carryPages(first, second, []);
      expect(second.nodes['4'].transform).toEqual(first.nodes['4'].transform);
    });

    it('carries the children of a hand frame and its images', () => {
      const prev = previous();
      prev.nodes['4'].children = ['6'];
      prev.nodes['6'] = { id: '6', type: 'rectangle', name: 'img', parent: '4', fills: [{ image: 'abcdef0123456789abcdef' }] } as any;
      prev.imageIndex = [{ hash: 'abcdef0123456789abcdef' }];
      const next = rebuilt();
      const copied: string[] = [];
      carryPages(prev, next, [], (h) => copied.push(h));
      expect(next.nodes['6'].parent).toBe('4');
      expect(copied).toEqual(['abcdef0123456789abcdef']);
      expect(next.next_id).toBeGreaterThan(6);
    });

    it('leaves layers with a marker or a prismKey to the build, and a page without stamps untouched', () => {
      const prev = previous();
      stamp(prev.nodes['5']);
      const next = rebuilt();
      carryPages(prev, next, []);
      expect(next.nodes['1'].children).toEqual(['2', '4']);
    });
  });

  describe('carryPages: layers drawn into a generated container', () => {
    const hand = (d: FigDoc) => {
      d.nodes['3'].children = ['7'];
      d.nodes['7'] = { id: '7', type: 'frame', name: 'by hand', parent: '3', children: ['8'], transform: [1, 0, 0, 1, 4, 5] } as any;
      d.nodes['8'] = { id: '8', type: 'text', name: 'label', parent: '7' } as any;
      return d;
    };

    it('clones the subtree under the container with the same id, at its old position', () => {
      const prev = hand(previous());
      prev.nodes['3'].children = ['9', '7'];
      prev.nodes['9'] = { id: '9', type: 'text', name: 'gen', parent: '3' } as any;
      const next = rebuilt();
      next.nodes['3'].children = ['30', '31'];
      next.nodes['30'] = { id: '30', type: 'text', name: 'gen', parent: '3' } as any;
      next.nodes['31'] = { id: '31', type: 'text', name: 'gen2', parent: '3' } as any;
      const stats = carryPages(prev, next, [], undefined, [{ root: '7', parent: '3', index: 1 }]);
      expect(next.nodes['3'].children).toEqual(['30', '7', '31']);
      expect(next.nodes['7'].parent).toBe('3');
      expect(next.nodes['8'].parent).toBe('7');
      expect(next.nodes['7'].transform).toEqual([1, 0, 0, 1, 4, 5]); // not moved: only page-level frames are placed
      expect(stats.grafted.kept).toEqual([{ root: '7', parent: '3', index: 1 }]);
      expect(stats.grafted.dropped).toEqual([]);
    });

    it('drops a graft whose container is gone from the rebuilt file, or whose ids are taken', () => {
      const prev = hand(previous());
      const next = rebuilt();
      delete next.nodes['3'];
      next.nodes['2'].children = [];
      const stats = carryPages(prev, next, [], undefined, [{ root: '7', parent: '3' }]);
      expect(stats.grafted.dropped.map((g) => g.root)).toEqual(['7']);
      expect(next.nodes['7']).toBeUndefined();
      const clash = rebuilt();
      clash.nodes['8'] = { id: '8', type: 'text', name: 'other', parent: '3' } as any;
      const again = carryPages(prev, clash, [], undefined, [{ root: '7', parent: '3' }]);
      expect(again.grafted.dropped.map((g) => g.root)).toEqual(['7']);
      expect(clash.nodes['8'].name).toBe('other');
    });

    it('points a hand-drawn instance of a linked library component at the new copy', () => {
      const prev = hand(previous());
      prev.nodes['8'] = { id: '8', type: 'instance', name: 'kit button', parent: '7', component: '90' } as any;
      prev.libraries = { components: [{ library: 'L', key: 'k', root: '90', ids: { kit1: '90' } }] };
      const next = rebuilt();
      next.libraries = { components: [{ library: 'L', key: 'k', root: '95', ids: { kit1: '95' } }] };
      carryPages(prev, next, [], undefined, [{ root: '7', parent: '3' }]);
      expect(next.nodes['8'].component).toBe('95');
    });
  });

  describe('matchNodes: reserved layers', () => {
    it('does not hand the id of a hand-drawn layer to a generated one of the same type', () => {
      const prev = previous();
      prev.nodes['3'].children = ['7'];
      prev.nodes['7'] = { id: '7', type: 'frame', name: 'by hand', parent: '3', children: [] } as any;
      prev.nodes['3'].children = ['7'];
      const next = rebuilt();
      next.nodes['3'].children = ['31'];
      next.nodes['31'] = { id: '31', type: 'frame', name: 'generated', parent: '3', children: [] } as any;
      expect(matchNodes(prev, next).get('31')).toBe('7'); // by type in order, as before
      expect(matchNodes(prev, next, ['7']).has('31')).toBe(false);
    });
  });
});

describe('dropDeleted', () => {
  const entry = (extra = {}) => ({ container: '3', hash: 'aaaaaaaa', type: 'frame', name: 'inner', ...extra });
  const next = () => {
    const d = doc([['1', 'page', 'P', undefined, [['3', 'section', 's', undefined, [['4', 'frame', 'inner', undefined, [['5', 'text', 't']]], ['6', 'frame', 'other']]]]]]);
    d.nodes['4'].plugin_data = { fcGenerated: 'aaaaaaaa11111111' };
    return d;
  };

  it('removes the layer with the same marker from the container, with its subtree', () => {
    const d = next();
    const out = dropDeleted(d, [entry()]);
    expect(d.nodes['3'].children).toEqual(['6']);
    expect(Object.keys(d.nodes).sort()).toEqual(['1', '3', '6']);
    expect(out).toEqual({ kept: [entry()], dropped: [] });
  });

  it('falls back to the single layer of that type and name when the generated look changed', () => {
    const d = next();
    const out = dropDeleted(d, [entry({ hash: 'bbbbbbbb' })]);
    expect(d.nodes['3'].children).toEqual(['6']);
    expect(out.kept).toHaveLength(1);
  });

  it('reports what it cannot find: the container or the layer is gone from the rebuilt file', () => {
    const d = next();
    const out = dropDeleted(d, [entry({ container: '99' }), entry({ hash: 'cccccccc', name: 'nothing' })]);
    expect(out.dropped).toHaveLength(2);
    expect(d.nodes['3'].children).toEqual(['4', '6']);
  });
});

describe('mergeAnnotationCategories', () => {
  const cat = (id: string, name: string) => ({ id, name, color: { r: 0, g: 0, b: 0, a: 1 } });
  const withNotes = (cats: any[], notes: Record<string, string>) => {
    const d = doc([['1', 'page', 'P', undefined, Object.keys(notes).map((id): Spec => [id, 'frame', `n${id}`])]]);
    for (const [id, category] of Object.entries(notes)) (d.nodes[id] as any).annotations = [{ label: `note ${id}`, category }];
    d.annotation_categories = cats;
    return d;
  };
  const defaults = [cat('development', 'Development'), cat('content', 'Content')];

  it('keeps the categories of the previous file and adds the new ones, by name', () => {
    const prev = withNotes([...defaults, cat('custom-1', 'Review')], {});
    const next = withNotes([...defaults, cat('custom-1', 'Migration')], { '2': 'custom-1', '3': 'development' });
    const map = mergeAnnotationCategories(prev, next);
    expect(next.annotation_categories!.map((c: any) => [c.id, c.name])).toEqual([['development', 'Development'], ['content', 'Content'], ['custom-1', 'Review'], ['custom-2', 'Migration']]);
    expect(map.get('custom-1')).toBe('custom-2');
    // the annotations of the rebuilt layers follow their category
    expect((next.nodes['2'] as any).annotations[0].category).toBe('custom-2');
    expect((next.nodes['3'] as any).annotations[0].category).toBe('development');
  });

  it('a category both files have keeps the id of the previous file', () => {
    const prev = withNotes([...defaults, cat('custom-2', 'Migration')], {});
    const next = withNotes([...defaults, cat('custom-1', 'Migration')], { '2': 'custom-1' });
    mergeAnnotationCategories(prev, next);
    expect(next.annotation_categories!.map((c: any) => c.id)).toEqual(['development', 'content', 'custom-2']);
    expect((next.nodes['2'] as any).annotations[0].category).toBe('custom-2');
  });

  it('does nothing for files without annotation categories', () => {
    const prev = doc([['1', 'page', 'P']]);
    const next = doc([['1', 'page', 'P']]);
    expect(mergeAnnotationCategories(prev, next).size).toBe(0);
    expect(next.annotation_categories).toBeUndefined();
  });
});
