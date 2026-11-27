import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { readJson, walk, writeJson } from './fs';

describe('fs helpers', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-fs-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('writeJson creates folders and readJson reads it back', () => {
    const file = path.join(dir, 'a/b/c.json');
    writeJson(file, { x: 1 });
    expect(fs.readFileSync(file, 'utf8')).toBe('{\n  "x": 1\n}\n');
    expect(readJson(file)).toEqual({ x: 1 });
  });

  it('walk yields files, skipping node_modules and dot folders', () => {
    for (const f of ['a.txt', 'sub/b.txt', 'node_modules/c.txt', '.git/d.txt']) writeJson(path.join(dir, f), {});
    const files = [...walk(dir)].map((f) => path.relative(dir, f)).sort();
    expect(files).toEqual(['a.txt', 'sub/b.txt']);
  });
});
