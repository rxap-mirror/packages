import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { hasZipTools, pack, readFigcraftDoc, unpack } from './zip';

const describeIfZip = hasZipTools() ? describe : describe.skip;

describeIfZip('zip helpers (needs zip and unzip)', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-zip-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('packs a folder with document.json first and unpacks it again', () => {
    const src = path.join(dir, 'src');
    fs.mkdirSync(path.join(src, 'library'), { recursive: true });
    fs.writeFileSync(path.join(src, 'document.json'), '{"a":1}');
    fs.writeFileSync(path.join(src, 'library/manifest.json'), '{}');
    const file = path.join(dir, 'x.figcraft');
    pack(src, file);
    const out = unpack(file);
    try {
      expect(fs.readFileSync(path.join(out, 'document.json'), 'utf8')).toBe('{"a":1}');
      expect(fs.existsSync(path.join(out, 'library/manifest.json'))).toBe(true);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });

  it('readFigcraftDoc reads only the document', () => {
    const src = path.join(dir, 'src');
    fs.mkdirSync(src);
    fs.writeFileSync(path.join(src, 'document.json'), '{"name":"n"}');
    const file = path.join(dir, 'x.figcraft');
    pack(src, file);
    expect(readFigcraftDoc(file)).toEqual({ name: 'n' });
  });

  it('fails clearly for a missing file', () => {
    expect(() => unpack(path.join(dir, 'nope.figcraft'))).toThrow();
  });
});
