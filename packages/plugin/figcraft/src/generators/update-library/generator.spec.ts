import { addProjectConfiguration, readJson, Tree, writeJson } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { updateLibraryGenerator } from './generator';

describe('update-library generator', () => {
  let tree: Tree;
  let src: string;

  const writeSource = (version: string, sets: Record<string, unknown> = { 'Compose/mat-button': { v: 1 } }) => {
    fs.writeFileSync(path.join(src, 'kit.figcraft'), `figcraft-${version}`);
    fs.writeFileSync(path.join(src, 'kit.composition.json'), JSON.stringify({ library: { name: 'kit', version }, sets }));
  };

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'warn').mockImplementation();
    src = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-update-'));
    addProjectConfiguration(tree, 'viewer', { root: 'apps/viewer', projectType: 'application' });
    writeJson(tree, 'apps/viewer/figcraft/figcraft.json', {
      mode: 'application',
      docName: 'viewer',
      designFile: 'apps/viewer/src/app.figcraft',
      libraries: [{ name: 'kit', source: 'old', version: '1' }],
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(src, { recursive: true, force: true });
  });

  it('copies the file and the composition into designDir and records the version', async () => {
    writeSource('2');
    await updateLibraryGenerator(tree, { name: 'kit', source: src, skipFormat: true });
    expect(tree.read('design/kit.figcraft')!.toString()).toBe('figcraft-2');
    expect(readJson(tree, 'design/kit.composition.json').library.version).toBe('2');
    expect(readJson(tree, 'apps/viewer/figcraft/figcraft.json').libraries).toEqual([{ name: 'kit', source: src, version: '2' }]);
  });

  it('points kit and composition at the copied files of a project that has none, and leaves another kit and kit projects alone', async () => {
    addProjectConfiguration(tree, 'other', { root: 'apps/other', projectType: 'application' });
    writeJson(tree, 'apps/other/figcraft/figcraft.json', { mode: 'application', docName: 'o', designFile: 'o.figcraft', kit: 'design/another.figcraft', composition: 'design/another.composition.json' });
    addProjectConfiguration(tree, 'material', { root: 'packages/material', projectType: 'library' });
    writeJson(tree, 'packages/material/figcraft/figcraft.json', { mode: 'kit', docName: 'm', designFile: 'design/kit.figcraft' });
    writeSource('2');
    await updateLibraryGenerator(tree, { name: 'kit', source: src, skipFormat: true });
    expect(readJson(tree, 'apps/viewer/figcraft/figcraft.json')).toMatchObject({ kit: 'design/kit.figcraft', composition: 'design/kit.composition.json' });
    expect(readJson(tree, 'apps/other/figcraft/figcraft.json')).toMatchObject({ kit: 'design/another.figcraft', composition: 'design/another.composition.json' });
    expect(readJson(tree, 'packages/material/figcraft/figcraft.json').kit).toBeUndefined();
  });

  it('adds the library to projects that do not list it yet', async () => {
    writeJson(tree, 'apps/viewer/figcraft/figcraft.json', { mode: 'application', docName: 'v', designFile: 'a.figcraft' });
    writeSource('3');
    await updateLibraryGenerator(tree, { name: 'kit', source: src, skipFormat: true });
    expect(readJson(tree, 'apps/viewer/figcraft/figcraft.json').libraries[0]).toMatchObject({ name: 'kit', version: '3' });
  });

  it('refuses a downgrade unless forced', async () => {
    writeSource('2');
    await updateLibraryGenerator(tree, { name: 'kit', source: src, skipFormat: true });
    writeSource('1');
    await expect(updateLibraryGenerator(tree, { name: 'kit', source: src, skipFormat: true })).rejects.toThrow(/downgrade/);
    await updateLibraryGenerator(tree, { name: 'kit', source: src, force: true, skipFormat: true });
    expect(readJson(tree, 'design/kit.composition.json').library.version).toBe('1');
  });

  it('reports kit gaps whose set changed in the new version', async () => {
    writeSource('1', { 'Compose/mat-select': { v: 1 } });
    await updateLibraryGenerator(tree, { name: 'kit', source: src, skipFormat: true });
    tree.write('docs/design/figcraft-guidelines.md', '## Kit gaps\n\n- **Compose/mat-select** (`Select/0`): arrow sits left\n');
    writeSource('2', { 'Compose/mat-select': { v: 2 } });
    await updateLibraryGenerator(tree, { name: 'kit', source: src, skipFormat: true });
    expect((console.log as jest.Mock).mock.calls.flat().join('\n')).toContain('Compose/mat-select');
  });

  it('downloads a release URL', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
      const u = String(url);
      return new Response(u.endsWith('.json') ? JSON.stringify({ library: { name: 'kit', version: '5' }, sets: {} }) : 'figcraft-5');
    });
    await updateLibraryGenerator(tree, { name: 'kit', source: 'https://example.com/releases/5/kit', skipFormat: true });
    expect(tree.read('design/kit.figcraft')!.toString()).toBe('figcraft-5');
    expect(fetch).toHaveBeenCalledWith('https://example.com/releases/5/kit.figcraft');
  });

  it('fails clearly when the source has no library file', async () => {
    await expect(updateLibraryGenerator(tree, { name: 'kit', source: src, skipFormat: true })).rejects.toThrow(/kit\.figcraft/);
  });

  it('honours designDir', async () => {
    writeSource('2');
    await updateLibraryGenerator(tree, { name: 'kit', source: src, designDir: 'ui', skipFormat: true });
    expect(tree.exists('ui/kit.figcraft')).toBe(true);
  });
});
