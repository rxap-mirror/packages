import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { loadProject } from './load-project';

describe('loadProject', () => {
  let root: string;
  const write = (f: string, v: unknown) => {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), typeof v === 'string' ? v : JSON.stringify(v));
  };
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-load-'));
    write('apps/a/figcraft/figcraft.json', { mode: 'application', docName: 'a', designFile: 'apps/a/src/a.figcraft', prismOutputPath: 'dist/prism/a' });
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('parses the config with defaults and reads the catalogues next to it', () => {
    write('apps/a/figcraft/screens.json', { screens: [{ route: '/' }] });
    write('apps/a/figcraft/overrides.json', { classes: { X: { skip: 'r' } } });
    const p = loadProject(root, 'apps/a/figcraft/figcraft.json');
    expect(p.config.hinting).toBe('none');
    expect(p.projectRoot).toBe('apps/a');
    expect(p.screens).toEqual({ screens: [{ route: '/' }] });
    expect(p.overrides).toEqual({ classes: { X: { skip: 'r' } } });
    expect(p.prismDist).toBe(path.join(root, 'dist/prism/a'));
  });

  it('leaves missing catalogues undefined', () => {
    const p = loadProject(root, 'apps/a/figcraft/figcraft.json');
    expect(p.screens).toBeUndefined();
    expect(p.prototype).toBeUndefined();
  });

  it('reads compose.json and the composition of a kit', () => {
    write('apps/a/figcraft/figcraft.json', { mode: 'kit', docName: 'k', designFile: 'k.figcraft', compose: 'apps/a/figcraft/compose.json', composition: 'k.composition.json' });
    write('apps/a/figcraft/compose.json', { 'mat-button': {} });
    write('k.composition.json', { sets: { 'mat-button': { set: 'Compose/mat-button' } } });
    const p = loadProject(root, 'apps/a/figcraft/figcraft.json');
    expect(p.compose).toEqual({ 'mat-button': {} });
    expect(p.composition).toEqual({ sets: { 'mat-button': { set: 'Compose/mat-button' } } });
  });

  it('names the file and the problems of an invalid config', () => {
    write('apps/a/figcraft/figcraft.json', { mode: 'nope' });
    expect(() => loadProject(root, 'apps/a/figcraft/figcraft.json')).toThrow(/apps\/a\/figcraft\/figcraft\.json[\s\S]*mode/);
  });

  it('fails clearly when the config is missing', () => {
    expect(() => loadProject(root, 'nope/figcraft.json')).toThrow(/nope\/figcraft\.json/);
  });
});
