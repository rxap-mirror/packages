import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { hasZipTools, pack, readFigcraftDoc } from '../io/zip';
import { detectChanges, isStructural } from '../changes/detect';
import { markGenerated } from '../changes/mark';
import { stampManifests } from '../changes/manifest';
import { idsToNumbers } from './doc-ids';
import { keepIds } from './keep-ids';

const describeIfZip = hasZipTools() ? describe : describe.skip;

function write(dir: string, file: string, doc: any, library?: any) {
  const src = fs.mkdtempSync(path.join(dir, 'src-'));
  fs.writeFileSync(path.join(src, 'document.json'), JSON.stringify(doc));
  if (library) {
    fs.mkdirSync(path.join(src, 'library'));
    fs.writeFileSync(path.join(src, 'library/document.json'), JSON.stringify(library));
  }
  pack(src, file);
}

const baseDoc = (pageId: string, setId: string, extra: any = {}) => ({
  nodes: {
    [pageId]: { id: pageId, type: 'page', name: 'Components', children: [setId] },
    [setId]: { id: setId, type: 'component_set', name: 'Button', parent: pageId, children: [], plugin_data: { prismKey: 'p/Button' } },
  },
  pages: [pageId],
  next_id: Number(setId) + 1,
  variables: { collections: [], variables: [] },
  styles: [],
  ...extra,
});

describeIfZip('keepIds (needs zip and unzip)', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-keep-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('renumbers the rebuilt file to the previous ids and reports kept and new nodes', () => {
    const prev = path.join(dir, 'prev.figcraft');
    const next = path.join(dir, 'next.figcraft');
    write(dir, prev, baseDoc('5', '7'));
    write(dir, next, baseDoc('1', '2'));
    const stats = keepIds(prev, next);
    const doc = readFigcraftDoc(next);
    expect(Object.keys(doc.nodes).sort()).toEqual(['5', '7']);
    expect(doc.nodes['7'].parent).toBe('5');
    expect(stats.nodes).toMatchObject({ kept: 2, new: 0 });
  });

  it('keeps the ids of a file whose ids are numbers (figcraft-cli >= 0.19) and writes numbers back', () => {
    const prev = path.join(dir, 'prev.figcraft');
    const next = path.join(dir, 'next.figcraft');
    write(dir, prev, idsToNumbers(baseDoc('5', '7')));
    write(dir, next, idsToNumbers(baseDoc('1', '2')));
    const stats = keepIds(prev, next);
    expect(stats.nodes).toMatchObject({ kept: 2, new: 0, removed: 0 });
    const doc = JSON.parse(require('node:child_process').execFileSync('unzip', ['-p', next, 'document.json'], { encoding: 'utf8' }));
    expect(Object.keys(doc.nodes).sort()).toEqual(['5', '7']);
    expect(doc.nodes['7']).toMatchObject({ id: 7, parent: 5 });
    expect(doc.pages).toEqual([5]);
  });

  it('gives nodes without a match ids above everything the previous file and its library used', () => {
    const prev = path.join(dir, 'prev.figcraft');
    const next = path.join(dir, 'next.figcraft');
    write(dir, prev, baseDoc('5', '7'), { nodes: { 40: {} } });
    const doc = baseDoc('1', '2');
    (doc.nodes as any)['3'] = { id: '3', type: 'frame', name: 'new', parent: '1' };
    (doc.nodes['1'] as any).children.push('3');
    write(dir, next, doc);
    keepIds(prev, next);
    const out = readFigcraftDoc(next);
    expect(out.nodes['41']).toBeDefined();
    expect(out.next_id).toBeGreaterThan(41);
  });

  it('carries the previous published library over', () => {
    const prev = path.join(dir, 'prev.figcraft');
    const next = path.join(dir, 'next.figcraft');
    write(dir, prev, baseDoc('5', '7'), { nodes: {} });
    write(dir, next, baseDoc('1', '2'));
    keepIds(prev, next);
    const unzipped = fs.mkdtempSync(path.join(dir, 'o-'));
    require('node:child_process').execFileSync('unzip', ['-q', next, '-d', unzipped]);
    expect(fs.existsSync(path.join(unzipped, 'library/document.json'))).toBe(true);
  });

  it('carries hand pages over', () => {
    const prev = path.join(dir, 'prev.figcraft');
    const next = path.join(dir, 'next.figcraft');
    const p = baseDoc('5', '7');
    (p.nodes as any)['8'] = { id: '8', type: 'page', name: 'Third-party', children: ['9'] };
    (p.nodes as any)['9'] = { id: '9', type: 'frame', name: 'drawn', parent: '8', children: [] };
    p.pages.push('8');
    write(dir, prev, p);
    const n = baseDoc('1', '2');
    (n.nodes as any)['3'] = { id: '3', type: 'page', name: 'Third-party', children: [] };
    n.pages.push('3');
    write(dir, next, n);
    const stats = keepIds(prev, next, { handPages: ['Third-party'] });
    expect(stats.pages.pages).toEqual(['Third-party']);
    expect(readFigcraftDoc(next).nodes['9'].parent).toBe('8');
  });
});

describeIfZip('keepIds: designers\' structural edits (needs zip and unzip)', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-keep-struct-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  /** a generated page with a section, two generated children, as the build stamps it */
  const generated = (ids: { page: string; set: string; a: string; b: string }) => {
    const d: any = {
      nodes: {
        [ids.page]: { id: ids.page, type: 'page', name: 'Components', children: [ids.set] },
        [ids.set]: { id: ids.set, type: 'frame', name: 'Button', parent: ids.page, children: [ids.a, ids.b], width: 100, height: 50, transform: [1, 0, 0, 1, 0, 0], plugin_data: { prismKey: 'p/Button' } },
        [ids.a]: { id: ids.a, type: 'text', name: 'label', parent: ids.set, characters: 'Save' },
        [ids.b]: { id: ids.b, type: 'frame', name: 'icon', parent: ids.set, children: [], width: 4 },
      },
      pages: [ids.page],
      next_id: 100,
      variables: { collections: [], variables: [] },
      styles: [],
    };
    markGenerated(d.nodes, { ids: [ids.set, ids.a, ids.b] });
    stampManifests(d.nodes, [ids.page, ids.set, ids.a, ids.b]);
    return d;
  };

  it('carries a layer drawn by hand into a generated container to the rebuilt container and removes a deleted one again', () => {
    const prev = path.join(dir, 'prev.figcraft');
    const next = path.join(dir, 'next.figcraft');
    const old = generated({ page: '5', set: '7', a: '8', b: '9' });
    // the designer deleted the label and drew a frame (with a child) into the button
    delete old.nodes['8'];
    old.nodes['7'].children = ['9', '20'];
    old.nodes['20'] = { id: '20', type: 'frame', name: 'my note', parent: '7', children: ['21'] };
    old.nodes['21'] = { id: '21', type: 'text', name: 'note text', parent: '20' };
    write(dir, prev, old);
    write(dir, next, generated({ page: '1', set: '2', a: '3', b: '4' }));
    const changes = detectChanges(old).filter(isStructural);
    expect(changes.map((c) => c.property).sort()).toEqual(['added', 'deleted']);

    const result = keepIds(prev, next, { designChanges: changes });
    const doc = readFigcraftDoc(next);
    expect(doc.nodes['7'].children).toEqual(['9', '20']);
    expect(doc.nodes['20'].parent).toBe('7');
    expect(doc.nodes['21'].parent).toBe('20');
    expect(doc.nodes['8']).toBeUndefined(); // the rebuilt label got the old id, then was removed again
    expect(result.design.kept.map((c) => c.property).sort()).toEqual(['added', 'deleted']);
    expect(result.design.dropped).toEqual([]);
    // still design changes: the manifest is the generated one
    expect(detectChanges(doc).map((c) => [c.nodeId, c.property])).toEqual([['7', 'deleted'], ['20', 'added']]);
  });

  it('the hand-drawn layer keeps its id even when a generated layer of the same type could take it', () => {
    const prev = path.join(dir, 'prev.figcraft');
    const next = path.join(dir, 'next.figcraft');
    const old = generated({ page: '5', set: '7', a: '8', b: '9' });
    old.nodes['20'] = { id: '20', type: 'frame', name: 'my note', parent: '7', children: [] };
    old.nodes['7'].children.push('20');
    write(dir, prev, old);
    const rebuilt = generated({ page: '1', set: '2', a: '3', b: '4' });
    rebuilt.nodes['2'].children.push('6');
    rebuilt.nodes['6'] = { id: '6', type: 'frame', name: 'extra', parent: '2', children: [] };
    write(dir, next, rebuilt);
    keepIds(prev, next, { designChanges: detectChanges(old).filter(isStructural) });
    const doc = readFigcraftDoc(next);
    expect(doc.nodes['20'].name).toBe('my note');
    expect(doc.nodes['7'].children.filter((id: string) => doc.nodes[id].name === 'extra')).toHaveLength(1);
  });

  it('keeps the frames drawn directly on a generated page, below the generated content', () => {
    const prev = path.join(dir, 'prev.figcraft');
    const next = path.join(dir, 'next.figcraft');
    const old = generated({ page: '5', set: '7', a: '8', b: '9' });
    old.nodes['30'] = { id: '30', type: 'frame', name: 'sketch', parent: '5', children: [], transform: [1, 0, 0, 1, 10, 10], width: 20, height: 20 };
    old.nodes['5'].children.push('30');
    write(dir, prev, old);
    write(dir, next, generated({ page: '1', set: '2', a: '3', b: '4' }));
    const result = keepIds(prev, next);
    const doc = readFigcraftDoc(next);
    expect(doc.nodes['5'].children).toEqual(['7', '30']);
    expect(doc.nodes['30'].transform[5]).toBeGreaterThanOrEqual(50);
    expect(result.pages.frames).toEqual(['Components / sketch']);
  });
});

describeIfZip('keepIds on a corrupt previous file (needs zip and unzip)', () => {
  it('stops with a clear error instead of looping forever', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-keep-corrupt-'));
    try {
      const prev = path.join(dir, 'prev.figcraft');
      const next = path.join(dir, 'next.figcraft');
      const corrupt = baseDoc('5', '7');
      (corrupt.nodes['7'] as any).parent = '8';
      (corrupt.nodes as any)['8'] = { id: '8', type: 'frame', name: 'x', parent: '7', children: [] };
      write(dir, prev, corrupt);
      write(dir, next, baseDoc('1', '2'));
      expect(() => keepIds(prev, next)).toThrow(/corrupt.*cycle/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
