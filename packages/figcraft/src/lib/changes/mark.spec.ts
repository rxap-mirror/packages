import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import { hasZipTools, readFigcraftDoc } from '../io/zip';
import { generatedHash, generatedProps } from './hash';
import { markGenerated, markGeneratedFile } from './mark';

const nodes = (): Record<string, any> => ({
  p: { id: 'p', type: 'page', name: 'Components', children: ['f'] },
  f: { id: 'f', type: 'frame', name: 'Btn', parent: 'p', children: ['i', 'in'], width: 10, height: 10, plugin_data: { prismKey: 'lib/Btn' } },
  i: { id: 'i', type: 'instance', name: 'Icon', parent: 'f', component: 'f', width: 3, height: 3 },
  in: { id: 'in', type: 'frame', name: 'inside the instance', parent: 'i', source: 'f', width: 1, height: 1 },
});

describe('markGenerated', () => {
  it('writes fcGenerated and the property snapshot on non-instance layers, keeping other plugin data', () => {
    const n = nodes();
    const r = markGenerated(n);
    expect(n['f'].plugin_data.fcGenerated).toBe(generatedHash(n['f']));
    expect(JSON.parse(n['f'].plugin_data.fcGeneratedProps)).toEqual(JSON.parse(JSON.stringify(generatedProps(n['f']))));
    expect(n['f'].plugin_data.prismKey).toBe('lib/Btn');
    expect(n['p'].plugin_data.fcGenerated).toBeDefined();
    expect(r).toEqual({ marked: 2, skippedInstances: 1, skippedSource: 1 });
  });

  it('skips instances and layers with a source: they inherit their main component plugin data', () => {
    const n = nodes();
    markGenerated(n);
    expect(n['i'].plugin_data).toBeUndefined();
    expect(n['in'].plugin_data).toBeUndefined();
  });

  it('is idempotent: marking does not change the hash', () => {
    const n = nodes();
    markGenerated(n);
    const first = JSON.stringify(n);
    markGenerated(n);
    expect(JSON.stringify(n)).toBe(first);
  });

  it('can be limited to some ids and can leave out the snapshot', () => {
    const n = nodes();
    const r = markGenerated(n, { ids: ['f'], snapshot: false });
    expect(r.marked).toBe(1);
    expect(n['p'].plugin_data).toBeUndefined();
    expect(n['f'].plugin_data.fcGeneratedProps).toBeUndefined();
  });

  it('drops a stale snapshot when the new one does not fit', () => {
    const n = nodes();
    n['f'].plugin_data.fcGeneratedProps = '{"old":1}';
    for (const k of ['characters', 'description', 'overflow', 'blend', 'align_h', 'align_v', 'background', 'network', 'features', 'runs']) n['f'][k] = 'y'.repeat(480);
    markGenerated(n);
    expect(n['f'].plugin_data.fcGeneratedProps).toBeUndefined();
    expect(n['f'].plugin_data.fcGenerated).toBeDefined();
  });
});

(hasZipTools() ? describe : describe.skip)('markGeneratedFile', () => {
  it('marks the document inside a .figcraft file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-mark-'));
    try {
      fs.writeFileSync(path.join(dir, 'document.json'), JSON.stringify({ pages: ['p'], nodes: nodes() }));
      fs.writeFileSync(path.join(dir, 'extra.txt'), 'x');
      const file = path.join(dir, 'a.figcraft');
      execFileSync('zip', ['-q', '-X', '-D', '-r', file, 'document.json', 'extra.txt'], { cwd: dir });
      const r = markGeneratedFile(file);
      expect(r.marked).toBe(2);
      const doc = readFigcraftDoc<any>(file);
      expect(doc.nodes.f.plugin_data.fcGenerated).toMatch(/^[0-9a-f]{16}$/);
      expect(execFileSync('unzip', ['-l', file]).toString()).toContain('extra.txt');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
