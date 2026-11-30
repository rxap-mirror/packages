import { assertNoConflicts, changesExitCode, conflictsForBuild, DesignChangesError, detectChanges, formatChanges } from './detect';
import { markGenerated } from './mark';
import { stampManifests } from './manifest';

const doc = (): any => ({
  pages: ['p'],
  nodes: {
    p: { id: 'p', type: 'page', name: 'Components', children: ['s'] },
    s: { id: 's', type: 'componentSet', name: 'app-btn', parent: 'p', children: ['v'], width: 100, height: 40, plugin_data: { prismKey: 'lib/BtnComponent', fcSource: 'libs/lib/btn.component.ts' } },
    v: { id: 'v', type: 'component', name: 'v=0', parent: 's', children: ['t', 'i'], width: 80, height: 32, fills: [{ type: 'solid', color: { r: 1, g: 0, b: 0, a: 1 } }], plugin_data: { prismKey: 'lib/BtnComponent/0' } },
    t: { id: 't', type: 'text', name: 'span', parent: 'v', characters: 'Save', style: { font_size: 14, font_family: 'Rubik' } },
    i: { id: 'i', type: 'instance', name: 'icon', parent: 'v', component: 'v', width: 12, height: 12 },
    in: { id: 'in', type: 'frame', name: 'in icon', parent: 'i', source: 'v', width: 12, height: 12 },
  },
});
const marked = () => {
  const d = doc();
  markGenerated(d.nodes);
  return d;
};

describe('detectChanges', () => {
  it('finds nothing in a document that was only marked', () => {
    expect(detectChanges(marked())).toEqual([]);
    expect(changesExitCode([])).toBe(0);
  });

  it('reports a changed property with old and new value, the page and the owning variant', () => {
    const d = marked();
    d.nodes.v.fills = [{ type: 'solid', color: { r: 0, g: 0, b: 1, a: 1 } }];
    expect(detectChanges(d)).toEqual([
      {
        nodeId: 'v',
        name: 'v=0',
        page: 'Components',
        property: 'fills',
        oldValue: [{ type: 'solid', color: { r: 1, g: 0, b: 0, a: 1 } }],
        newValue: [{ type: 'solid', color: { r: 0, g: 0, b: 1, a: 1 } }],
        prismKey: 'lib/BtnComponent/0',
        source: 'libs/lib/btn.component.ts',
      },
    ]);
  });

  it('walks up to the owning prism key and source hint of a child layer', () => {
    const d = marked();
    d.nodes.t.characters = 'Store';
    const [c] = detectChanges(d);
    expect(c).toMatchObject({ nodeId: 't', property: 'characters', oldValue: 'Save', newValue: 'Store', prismKey: 'lib/BtnComponent/0', source: 'libs/lib/btn.component.ts' });
  });

  it('reports every changed property of a layer, in the order of the generated keys', () => {
    const d = marked();
    d.nodes.v.width = 90;
    d.nodes.v.name = 'renamed';
    d.nodes.v.opacity = 0.5;
    expect(detectChanges(d).map((c) => [c.property, c.oldValue, c.newValue])).toEqual([
      ['name', 'v=0', 'renamed'],
      ['width', 80, 90],
      ['opacity', undefined, 0.5],
    ]);
  });

  it('reports a removed property with no new value, and a changed nested object as a whole', () => {
    const d = marked();
    delete d.nodes.v.fills;
    d.nodes.t.style = { font_size: 16, font_family: 'Rubik' };
    const out = detectChanges(d);
    expect(out.find((c) => c.property === 'fills')).toMatchObject({ oldValue: expect.any(Array), newValue: undefined });
    expect(out.find((c) => c.property === 'style')).toMatchObject({ oldValue: { font_size: 14, font_family: 'Rubik' }, newValue: { font_size: 16, font_family: 'Rubik' } });
  });

  it('ignores instances, layers with a source and layers that were never marked', () => {
    const d = marked();
    d.nodes.i.width = 99;
    d.nodes.in.width = 99;
    d.nodes.extra = { id: 'extra', type: 'frame', name: 'by hand', parent: 'v', width: 1 };
    expect(detectChanges(d)).toEqual([]);
  });

  it('does not report a change of ids, interactions or plugin data', () => {
    const d = marked();
    d.nodes.v.interactions = [{ trigger: { type: 'onClick' } }];
    d.nodes.v.plugin_data.stay = 'x';
    d.nodes.v.children = ['t'];
    expect(detectChanges(d)).toEqual([]);
  });

  it('without a snapshot reports the layer once, property "*"', () => {
    const d = doc();
    markGenerated(d.nodes, { snapshot: false });
    d.nodes.v.width = 90;
    const out = detectChanges(d);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ nodeId: 'v', property: '*' });
    expect(out[0].oldValue).toBeUndefined();
    expect((out[0].newValue as any).width).toBe(90);
  });

  it('with a hashed (too long) old value reports the change without the old value', () => {
    const d = doc();
    d.nodes.t.characters = 'x'.repeat(600);
    markGenerated(d.nodes);
    d.nodes.t.characters = 'y'.repeat(600);
    const [c] = detectChanges(d);
    expect(c).toMatchObject({ property: 'characters', newValue: 'y'.repeat(600) });
    expect(c.oldValue).toBeUndefined();
    // unchanged long value: nothing
    d.nodes.t.characters = 'x'.repeat(600);
    expect(detectChanges(d)).toEqual([]);
  });

  it('asks the caller for a source file when the plugin data has none', () => {
    const d = marked();
    delete d.nodes.s.plugin_data.fcSource;
    d.nodes.v.width = 1;
    expect(detectChanges(d)[0].source).toBeUndefined();
    expect(detectChanges(d, { sourceOf: (key) => `src/${key}.ts` })[0].source).toBe('src/lib/BtnComponent/0.ts');
  });

  it('a layer outside any page has an empty page name', () => {
    const d = marked();
    d.nodes.v.parent = 'gone';
    d.nodes.v.width = 1;
    expect(detectChanges(d)[0].page).toBe('');
  });
});

describe('changesExitCode / conflictsForBuild', () => {
  it('is 2 while changes are open', () => {
    const d = marked();
    d.nodes.v.width = 1;
    expect(changesExitCode(detectChanges(d))).toBe(2);
  });

  it('lists the open changes a rebuild would overwrite, none with keepDesignChanges', () => {
    const d = marked();
    d.nodes.v.width = 1;
    expect(conflictsForBuild(d)).toHaveLength(1);
    expect(conflictsForBuild(d, { keepDesignChanges: true })).toEqual([]);
    expect(conflictsForBuild(marked())).toEqual([]);
  });

  it('assertNoConflicts aborts with the list', () => {
    const d = marked();
    d.nodes.v.width = 1;
    expect(() => assertNoConflicts(d)).toThrow(DesignChangesError);
    try {
      assertNoConflicts(d);
    } catch (e) {
      expect((e as DesignChangesError).changes).toHaveLength(1);
      expect((e as Error).message).toContain('keepDesignChanges');
      expect((e as Error).message).toContain('v=0');
    }
    expect(() => assertNoConflicts(d, { keepDesignChanges: true })).not.toThrow();
    expect(() => assertNoConflicts(marked())).not.toThrow();
  });
});

describe('formatChanges', () => {
  it('prints one line per change, long values shortened', () => {
    const d = marked();
    d.nodes.t.characters = 'x'.repeat(300);
    d.nodes.v.width = 90;
    const text = formatChanges(detectChanges(d));
    expect(text).toContain('Components / v=0 (lib/BtnComponent/0): width 80 -> 90');
    expect(text).toContain('characters "Save" -> "');
    expect(text).toContain('…');
    expect(formatChanges([])).toBe('No design changes.');
  });
});

describe('deleted and added layers', () => {
  const withManifest = () => {
    const d = doc();
    markGenerated(d.nodes);
    delete d.nodes.p.plugin_data.fcGenerated; // the build does not mark pages
    stampManifests(d.nodes, Object.keys(d.nodes).filter((id) => !d.nodes[id].source && d.nodes[id].type !== 'instance'));
    return d;
  };
  const drop = (d: any, id: string) => {
    const parent = d.nodes[d.nodes[id].parent];
    parent.children = parent.children.filter((c: string) => c !== id);
    delete d.nodes[id];
  };

  it('finds nothing in a document that was only marked and stamped', () => {
    expect(detectChanges(withManifest())).toEqual([]);
  });

  it('reports a generated layer a designer deleted, on its container, with the page and the owning key', () => {
    const d = withManifest();
    drop(d, 't');
    expect(detectChanges(d)).toEqual([
      {
        nodeId: 'v',
        parent: 'v',
        name: 'span',
        page: 'Components',
        property: 'deleted',
        oldValue: { hash: expect.any(String), type: 'text', name: 'span' },
        prismKey: 'lib/BtnComponent/0',
        source: 'libs/lib/btn.component.ts',
      },
    ]);
  });

  it('reports a layer drawn by hand into a generated container', () => {
    const d = withManifest();
    d.nodes.h = { id: 'h', type: 'frame', name: 'my note', parent: 'v', children: [], width: 5 };
    d.nodes.v.children.push('h');
    expect(detectChanges(d)).toEqual([
      { nodeId: 'h', parent: 'v', name: 'my note', page: 'Components', property: 'added', newValue: 'frame', prismKey: 'lib/BtnComponent/0', source: 'libs/lib/btn.component.ts' },
    ]);
  });

  it('a deleted top-level layer is found through the manifest of the page; a hand frame on the page is no change', () => {
    const d = withManifest();
    d.nodes.hand = { id: 'hand', type: 'frame', name: 'sketch', parent: 'p', children: [] };
    d.nodes.p.children.push('hand');
    expect(detectChanges(d)).toEqual([]);
    drop(d, 's');
    expect(detectChanges(d).map((c) => [c.nodeId, c.name, c.property])).toEqual([['p', 'app-btn', 'deleted']]);
  });

  it('a container without a manifest (built before it existed) is not checked', () => {
    const d = doc();
    markGenerated(d.nodes);
    drop(d, 't');
    d.nodes.h = { id: 'h', type: 'frame', name: 'x', parent: 'v' };
    d.nodes.v.children.push('h');
    expect(detectChanges(d)).toEqual([]);
  });

  it('is part of what a rebuild refuses to overwrite, unless it keeps design changes', () => {
    const d = withManifest();
    drop(d, 't');
    expect(conflictsForBuild(d).map((c) => c.property)).toEqual(['deleted']);
    expect(() => assertNoConflicts(d)).toThrow(/deleted/);
    expect(conflictsForBuild(d, { keepDesignChanges: true })).toEqual([]);
    expect(changesExitCode(detectChanges(d))).toBe(2);
  });

  it('formats them as one line each', () => {
    const d = withManifest();
    drop(d, 't');
    d.nodes.h = { id: 'h', type: 'frame', name: 'my note', parent: 'v' };
    d.nodes.v.children.push('h');
    expect(formatChanges(detectChanges(d))).toBe(
      '- Components / span (lib/BtnComponent/0): deleted [libs/lib/btn.component.ts]\n- Components / my note (lib/BtnComponent/0): added [libs/lib/btn.component.ts]',
    );
  });

  it('does not loop on a corrupt document whose parents form a cycle', () => {
    const d = withManifest();
    d.nodes.s.parent = 'v';
    d.nodes.t.characters = 'x';
    expect(() => detectChanges(d)).toThrow(/corrupt/);
  });
});

describe('formatChanges of a layer inside an instance', () => {
  it('shows the new text instead of the whole snapshot', () => {
    const text = formatChanges([{ nodeId: 'l', name: 'label', page: 'Views', property: '*', newValue: { type: 'text', characters: 'Abort', width: 40 } }]);
    expect(text).toBe('- Views / label: edited, now characters "Abort"');
  });
  it('names the properties when there is no text', () => {
    const text = formatChanges([{ nodeId: 'l', name: 'icon', page: 'Views', property: '*', newValue: { type: 'frame', visible: false } }]);
    expect(text).toBe('- Views / icon: edited, now type, visible');
  });
});
