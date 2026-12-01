import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseConfig } from '../config/config';
import type { CaptureIndex } from '../capture/cache-types';
import { hasZipTools, pack } from '../io/zip';
import { createBuildContext, loadComposeSets, newReport, readKit, resolveCli } from './context';
import { FakeFigcraftCli, tinyTheme } from './testing';
import { BuildError } from './types';

const config = parseConfig({ mode: 'library', docName: 'lib', designFile: 'lib.figcraft', kit: 'design/kit.figcraft', composition: 'design/kit.composition.json' });
const project = { name: 'ui', root: 'libs/ui', packageName: '@x/ui' };
const index = (name: string): CaptureIndex => ({ project: name, packageName: `@x/${name}`, root: `libs/${name}`, capturedAt: '', entries: [] });
const kit = { variables: new Set(['color/mat-sys-primary']), styles: new Set<string>(), nodes: {} };

describe('createBuildContext', () => {
  it('gathers what the old build kept in module globals', () => {
    const bc = createBuildContext(
      { workspaceRoot: '/ws', config, projects: [project], only: ['A'], overrides: { classes: { B: { skip: 'no' } } }, cli: new FakeFigcraftCli() },
      { kit, theme: tinyTheme(), fonts: new Set(['Roboto']), forge: 'https://x/blob/main', captures: { ui: index('ui') }, composeSets: {} },
    );
    expect(bc.kitName).toBe('kit');
    expect(bc.kitFile).toBe(path.resolve('/ws', 'design/kit.figcraft'));
    expect(bc.cacheRoot).toBe(path.resolve('/ws', 'tmp/figcraft-cache'));
    expect(bc.imagesDir).toBe(path.resolve('/ws', 'tmp/figcraft-cache/images'));
    expect(bc.only).toEqual(new Set(['A']));
    expect(bc.overrides.classes['B']).toEqual({ skip: 'no' });
    expect(bc.forge).toBe('https://x/blob/main');
    expect(bc.adapter.name).toBe('material');
    expect(bc.report).toEqual(newReport());
    expect(bc.imported.size).toBe(0);
    expect(bc.variantRefs.size).toBe(0);
  });

  it('builds only the projects that have a capture', () => {
    const bc = createBuildContext({ workspaceRoot: '/ws', config, projects: [project, { name: 'other', root: 'libs/other', packageName: '@x/other' }] }, { kit, theme: tinyTheme(), fonts: new Set(), forge: null, captures: { other: index('other') } });
    expect(bc.projects.map((p) => p.name)).toEqual(['other']);
  });

  it('fails without any capture, and without a kit', () => {
    expect(() => createBuildContext({ workspaceRoot: '/ws', config, projects: [project] }, { kit, theme: tinyTheme(), fonts: new Set(), forge: null, captures: {} })).toThrow(BuildError);
    expect(() => createBuildContext({ workspaceRoot: '/ws', config: { ...config, kit: undefined }, projects: [project] }, { theme: tinyTheme(), fonts: new Set(), captures: { ui: index('ui') } })).toThrow(/kit is required/);
  });

  it('counts the kit variables the capture binds to but the kit lacks', () => {
    const bc = createBuildContext({ workspaceRoot: '/ws', config, projects: [project] }, { kit: { ...kit, variables: new Set() }, theme: tinyTheme(), fonts: new Set(), forge: null, captures: { ui: index('ui') } });
    bc.tokens.color('var(--mat-sys-surface)', undefined, { r: 255, g: 255, b: 255, a: 1 }, { r: 0, g: 0, b: 0, a: 1 }, 'fill');
    expect(bc.report.notInKit).toEqual({ 'color/mat-sys-surface': 1 });
  });

  it('asks fontconfig once per family', () => {
    const calls: string[] = [];
    const bc = createBuildContext({ workspaceRoot: '/ws', config, projects: [project] }, { kit, theme: tinyTheme(), fonts: new Set(), forge: null, captures: { ui: index('ui') }, fontMatch: (f) => (calls.push(f), 'X') });
    expect([bc.fontMatch('A'), bc.fontMatch('A')]).toEqual(['X', 'X']);
    expect(calls).toEqual(['A']);
  });

  it('asks the cli for the fonts when no seam gives them', () => {
    const cli = new FakeFigcraftCli({ fonts: ['Inter'] });
    const bc = createBuildContext({ workspaceRoot: '/ws', config, projects: [project], cli }, { kit, theme: tinyTheme(), forge: null, captures: { ui: index('ui') } });
    expect([...bc.fonts]).toEqual(['Inter']);
  });
});

describe('the context reads the cache', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-ctx-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('reads index.json, tokens.<project>.json and a capture file', () => {
    const cache = path.join(dir, 'tmp/figcraft-cache');
    fs.mkdirSync(path.join(cache, 'ui/Btn'), { recursive: true });
    fs.writeFileSync(path.join(cache, 'ui/index.json'), JSON.stringify(index('ui')));
    fs.writeFileSync(path.join(cache, 'tokens.ui.json'), JSON.stringify(tinyTheme()));
    fs.writeFileSync(path.join(cache, 'ui/Btn/0.json'), JSON.stringify({ tree: { width: 1, height: 1, children: [] }, dark: {}, decl: {} }));
    const bc = createBuildContext({ workspaceRoot: dir, config, projects: [project] }, { kit, fonts: new Set(), forge: null });
    expect(bc.captures['ui'].project).toBe('ui');
    expect(bc.readCapture(project, { className: 'Btn' } as never, { key: '0' } as never).tree.width).toBe(1);
  });

  it('loads the composable sets of the composition files, later files winning', () => {
    const a = path.join(dir, 'a.json');
    const b = path.join(dir, 'b.json');
    fs.writeFileSync(a, JSON.stringify({ sets: { 'Compose/x': { component: 'Compose/x', id: '1' }, 'Compose/y': { component: 'Compose/y', id: '2' } } }));
    fs.writeFileSync(b, JSON.stringify({ sets: { 'Compose/x': { component: 'Compose/x', id: '9' } } }));
    expect(loadComposeSets([{ file: a, library: 'kit' }, { file: path.join(dir, 'missing.json'), library: 'x' }, { file: b, library: 'other' }])).toEqual({
      'Compose/x': { component: 'Compose/x', id: '9', library: 'other' },
      'Compose/y': { component: 'Compose/y', id: '2', library: 'kit' },
    });
  });
});

const describeIfZip = hasZipTools() ? describe : describe.skip;
describeIfZip('readKit', () => {
  it('reads variable and style names and the layers of the kit file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-kit-'));
    try {
      const src = path.join(dir, 'src');
      fs.mkdirSync(src);
      fs.writeFileSync(
        path.join(src, 'document.json'),
        JSON.stringify({ variables: { variables: { a: { name: 'color/x' }, b: { name: 'shape/y' } } }, styles: [{ name: 'mat-sys-level1' }], nodes: { n1: { id: 'n1', name: 'N', type: 'frame' } } }),
      );
      pack(src, path.join(dir, 'kit.figcraft'));
      const info = readKit(path.join(dir, 'kit.figcraft'));
      expect([...info.variables]).toEqual(['color/x', 'shape/y']);
      expect([...info.styles]).toEqual(['mat-sys-level1']);
      expect(Object.keys(info.nodes)).toEqual(['n1']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('resolveCli', () => {
  it('prefers the cli of the options', () => {
    const cli = new FakeFigcraftCli();
    expect(resolveCli({ workspaceRoot: '/ws', config, projects: [], cli })).toBe(cli);
  });
  it('creates the real one otherwise', () => {
    expect(typeof resolveCli({ workspaceRoot: '/ws', config, projects: [] }).run).toBe('function');
  });
});
