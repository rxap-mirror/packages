import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { hasZipTools, pack, readFigcraftDoc } from '../io/zip';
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
