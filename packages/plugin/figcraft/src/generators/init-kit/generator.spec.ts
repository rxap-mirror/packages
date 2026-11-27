import { addProjectConfiguration, readJson, readProjectConfiguration, Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { initKitGenerator } from './generator';

describe('init-kit generator', () => {
  let tree: Tree;
  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'warn').mockImplementation();
    addProjectConfiguration(tree, 'material', {
      root: 'src/material',
      projectType: 'library',
      targets: { 'prism-build': { executor: 'nx:run-commands', options: {}, outputs: ['{workspaceRoot}/dist/prism/material'] } },
    });
  });
  afterEach(() => jest.restoreAllMocks());

  it('writes a kit figcraft.json that publishes the library', async () => {
    await initKitGenerator(tree, { projects: ['material'], libraryName: 'angular-components', skipFormat: true });
    expect(readJson(tree, 'src/material/figcraft/figcraft.json')).toMatchObject({
      mode: 'kit',
      adapter: 'material',
      docName: 'angular-components',
      designFile: 'src/material/angular-components.figcraft',
      compose: 'src/material/figcraft/compose.json',
      composition: 'src/material/angular-components.composition.json',
      publish: true,
    });
  });

  it('creates an empty compose.json with the contract keys', async () => {
    await initKitGenerator(tree, { projects: ['material'], libraryName: 'angular-components', skipFormat: true });
    expect(readJson(tree, 'src/material/figcraft/compose.json')).toEqual({});
  });

  it('adds the four targets and the update-test target', async () => {
    await initKitGenerator(tree, { projects: ['material'], libraryName: 'angular-components', skipFormat: true });
    const p = readProjectConfiguration(tree, 'material');
    expect(p.targets!['figcraft-build']).toBeDefined();
    expect(p.targets!['figcraft-update-test']).toEqual({
      executor: 'nx:run-commands',
      options: { command: 'figcraft update-test --config {projectRoot}/figcraft/figcraft.json' },
    });
  });

  it('declares the kit file as the output of the build', async () => {
    await initKitGenerator(tree, { projects: ['material'], libraryName: 'angular-components', skipFormat: true });
    expect(readProjectConfiguration(tree, 'material').targets!['figcraft-build'].options.output).toBe('src/material/angular-components.figcraft');
  });

  it('honours designFile and composition', async () => {
    await initKitGenerator(tree, {
      projects: ['material'],
      libraryName: 'kit',
      designFile: 'design/kit.figcraft',
      composition: 'design/kit.composition.json',
      skipFormat: true,
    });
    expect(readJson(tree, 'src/material/figcraft/figcraft.json')).toMatchObject({
      designFile: 'design/kit.figcraft',
      composition: 'design/kit.composition.json',
    });
  });

  it('is idempotent and requires projects and a library name', async () => {
    await initKitGenerator(tree, { projects: ['material'], libraryName: 'k', skipFormat: true });
    const once = tree.read('src/material/figcraft/figcraft.json', 'utf-8');
    await initKitGenerator(tree, { projects: ['material'], libraryName: 'k', skipFormat: true });
    expect(tree.read('src/material/figcraft/figcraft.json', 'utf-8')).toBe(once);
    await expect(initKitGenerator(tree, { libraryName: 'k', skipFormat: true })).rejects.toThrow(/projects/);
    await expect(initKitGenerator(tree, { projects: ['material'], skipFormat: true } as any)).rejects.toThrow(/libraryName/);
  });
});
