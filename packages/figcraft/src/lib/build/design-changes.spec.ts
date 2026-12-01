import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { detectChanges } from '../changes/detect';
import { markGenerated } from '../changes/mark';
import { hasZipTools, pack, readFigcraftDoc } from '../io/zip';
import { applyDesignChanges, markGeneratedLayers } from './design-changes';
import { BuildScript } from './script';
import { FakeFigcraftCli, testContext } from './testing';
import type { PageResult, PageSpec, PostProcessContext } from './types';

const describeIfZip = hasZipTools() ? describe : describe.skip;

const doc = () => ({
  pages: ['p0', 'p1', 'p2', 'p3'],
  nodes: {
    p0: { id: 'p0', type: 'page', name: 'Overview', children: ['o'] },
    o: { id: 'o', type: 'section', name: 'lib', parent: 'p0', children: [], width: 10 },
    p1: { id: 'p1', type: 'page', name: 'Third-party', children: ['h'] },
    h: { id: 'h', type: 'frame', name: 'by hand', parent: 'p1', children: [], width: 5 },
    p2: { id: 'p2', type: 'page', name: 'Components', children: ['s'] },
    s: { id: 's', type: 'component_set', name: 'x-btn', parent: 'p2', children: ['i'], width: 100 },
    i: { id: 'i', type: 'instance', name: 'inst', parent: 's', component: 's', width: 3 },
    p3: { id: 'p3', type: 'page', name: 'Library components', children: ['c'] },
    c: { id: 'c', type: 'component', name: 'copy of a kit component', parent: 'p3', children: [], width: 7 },
  },
});

describeIfZip('markGeneratedLayers', () => {
  let dir: string;
  beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-mark-'))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const page = (name: string, kind: PageSpec['kind']): PageResult => ({ page: { name, kind, select: true }, script: new BuildScript(name), results: [], ids: new Map() });
  const context = (): PostProcessContext => {
    const src = fs.mkdtempSync(path.join(dir, 'doc-'));
    fs.writeFileSync(path.join(src, 'document.json'), JSON.stringify(doc()));
    const file = `${src}.figcraft`;
    pack(src, file);
    return {
      bc: testContext(),
      file,
      cli: new FakeFigcraftCli(),
      pages: [page('Overview', 'overview'), page('Third-party', 'hand'), page('Components', 'tier'), page('Library components', 'hand')],
      svgs: [],
      variantIds: new Map(),
    };
  };

  it('stamps the layers of the generated pages, not the pages, hand pages, instances or the library copies', async () => {
    const c = context();
    await markGeneratedLayers.run(c);
    const nodes = readFigcraftDoc<ReturnType<typeof doc>>(c.file).nodes as Record<string, { plugin_data?: Record<string, string> }>;
    const marked = Object.entries(nodes).filter(([, n]) => n.plugin_data?.['fcGenerated']).map(([id]) => id);
    expect(marked.sort()).toEqual(['o', 's']);
  });

  it('stores the children manifest on the generated pages and the layers with children, not on hand pages, instances or library copies', async () => {
    const c = context();
    await markGeneratedLayers.run(c);
    const nodes = readFigcraftDoc<ReturnType<typeof doc>>(c.file).nodes as Record<string, { plugin_data?: Record<string, string> }>;
    const stamped = Object.entries(nodes).filter(([, n]) => n.plugin_data?.['fcChildren'] !== undefined).map(([id]) => id);
    expect(stamped.sort()).toEqual(['o', 'p0', 'p2', 's']);
  });

  it('a layer deleted or drawn in by hand afterwards is a design change', async () => {
    const c = context();
    await markGeneratedLayers.run(c);
    const d = readFigcraftDoc<ReturnType<typeof doc>>(c.file) as any;
    d.nodes.s.children.push('x');
    d.nodes.x = { id: 'x', type: 'frame', name: 'by hand', parent: 's', children: [] };
    delete d.nodes.o;
    d.nodes.p0.children = [];
    expect(detectChanges(d).map((x) => [x.nodeId, x.name, x.property])).toEqual([['p0', 'lib', 'deleted'], ['x', 'by hand', 'added']]);
  });

  it('is what detectChanges compares against: an edit afterwards is a change, an untouched file has none', async () => {
    const c = context();
    await markGeneratedLayers.run(c);
    const d = readFigcraftDoc<ReturnType<typeof doc>>(c.file);
    expect(detectChanges(d as never)).toEqual([]);
    d.nodes.s.width = 120;
    expect(detectChanges(d as never).map((x) => [x.nodeId, x.property, x.oldValue, x.newValue])).toEqual([['s', 'width', 100, 120]]);
  });
});

describeIfZip('applyDesignChanges', () => {
  it('sets the edited value on the node with the same id in the new file, removes a property that was removed, skips what is gone', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-apply-'));
    try {
      const d = doc();
      markGenerated(d.nodes as never);
      const src = path.join(dir, 'doc');
      fs.mkdirSync(src);
      fs.writeFileSync(path.join(src, 'document.json'), JSON.stringify(d));
      const file = path.join(dir, 'a.figcraft');
      pack(src, file);
      const result = applyDesignChanges(file, [
        { nodeId: 's', name: 'x-btn', page: 'Components', property: 'width', oldValue: 100, newValue: 120 },
        { nodeId: 'o', name: 'lib', page: 'Overview', property: 'width', oldValue: 10 },
        { nodeId: 'gone', name: 'x', page: 'Components', property: 'width', newValue: 1 },
        { nodeId: 'h', name: 'x', page: 'Components', property: '*', newValue: {} },
      ]);
      const nodes = readFigcraftDoc<ReturnType<typeof doc>>(file).nodes as Record<string, Record<string, unknown>>;
      expect(nodes['s']['width']).toBe(120);
      expect('width' in nodes['o']).toBe(false);
      expect(result.applied.map((c) => c.nodeId)).toEqual(['s', 'o']);
      expect(result.dropped.map((c) => c.nodeId)).toEqual(['gone', 'h']);
      // the marker still holds the generated value: the kept edit stays a design change
      expect(detectChanges({ nodes } as never).map((x) => [x.nodeId, x.property])).toEqual(expect.arrayContaining([['s', 'width'], ['o', 'width']]));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('carries the edit of a layer inside an instance (a `*` change with all its generated properties)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-apply-'));
    try {
      const src = path.join(dir, 'doc');
      fs.mkdirSync(src);
      fs.writeFileSync(path.join(src, 'document.json'), JSON.stringify({ pages: [], nodes: { l: { id: 'l', type: 'text', name: 'label', source: 'k', characters: 'Save', width: 30 }, t: { id: 't', type: 'text', name: 'x', characters: 'a' } } }));
      const file = path.join(dir, 'a.figcraft');
      pack(src, file);
      const result = applyDesignChanges(file, [
        { nodeId: 'l', name: 'label', page: 'Views', property: '*', newValue: { type: 'text', name: 'label', characters: 'Store', width: 30 } },
        { nodeId: 't', name: 'x', page: 'Views', property: '*', newValue: { characters: 'b' } },
      ]);
      const nodes = readFigcraftDoc<any>(file).nodes;
      expect(nodes['l'].characters).toBe('Store');
      expect(nodes['t'].characters).toBe('a'); // a layer outside an instance has a snapshot: `*` there means it cannot be applied
      expect(result.applied.map((c) => c.nodeId)).toEqual(['l']);
      expect(result.dropped.map((c) => c.nodeId)).toEqual(['t']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
