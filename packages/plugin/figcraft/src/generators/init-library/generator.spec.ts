import { addProjectConfiguration, readJson, readProjectConfiguration, Tree, writeJson } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { initLibraryGenerator } from './generator';

function addLib(tree: Tree, name: string, root: string, npm = `@scope/${name}`) {
  addProjectConfiguration(tree, name, {
    root,
    sourceRoot: `${root}/src`,
    projectType: 'library',
    tags: [],
    targets: { 'prism-build': { executor: 'nx:run-commands', options: { command: 'x' }, outputs: [`{workspaceRoot}/dist/prism/${name}`] } },
  });
  writeJson(tree, `${root}/package.json`, { name: npm });
}

describe('init-library generator', () => {
  let tree: Tree;
  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'warn').mockImplementation();
    addLib(tree, 'tour', 'packages/tour');
  });
  afterEach(() => jest.restoreAllMocks());

  it('writes figcraft.json for the library with its own design file by default', async () => {
    await initLibraryGenerator(tree, { project: 'tour', skipFormat: true });
    expect(readJson(tree, 'packages/tour/figcraft/figcraft.json')).toMatchObject({
      mode: 'library',
      adapter: 'material',
      docName: 'tour',
      designFile: 'packages/tour/src/tour.figcraft',
      pageName: '@scope/tour',
      prismOutputPath: 'dist/prism/tour',
    });
  });

  it('adds the four explicit targets and the figcraft tag', async () => {
    await initLibraryGenerator(tree, { project: 'tour', skipFormat: true });
    const p = readProjectConfiguration(tree, 'tour');
    expect(p.tags).toContain('figcraft');
    for (const t of ['capture', 'build', 'verify', 'changes']) {
      expect(p.targets![`figcraft-${t}`]).toMatchObject({
        executor: `@rxap/plugin-figcraft:${t}`,
        options: { config: '{projectRoot}/figcraft/figcraft.json' },
      });
    }
  });

  it('declares the design file as the output of the build', async () => {
    await initLibraryGenerator(tree, { project: 'tour', skipFormat: true });
    expect(readProjectConfiguration(tree, 'tour').targets!['figcraft-build'].options.output).toBe('packages/tour/src/tour.figcraft');
  });

  it('a second run leaves project.json byte-identical', async () => {
    await initLibraryGenerator(tree, { project: 'tour', skipFormat: true });
    const once = tree.read('packages/tour/project.json', 'utf-8');
    await initLibraryGenerator(tree, { project: 'tour', skipFormat: true });
    expect(tree.read('packages/tour/project.json', 'utf-8')).toBe(once);
  });

  it('adds its targets to project.json without rewriting what is there (comment keys, key order)', async () => {
    const original = {
      name: 'tour',
      $schema: '../../node_modules/nx/schemas/project-schema.json',
      root: 'packages/tour',
      sourceRoot: 'packages/tour/src',
      projectType: 'library',
      tags: [],
      targets: {
        'prism-build': {
          executor: 'nx:run-commands',
          outputs: ['{workspaceRoot}/dist/prism/tour'],
          defaultConfiguration: 'production',
          options: { command: 'x' },
          configurations: { '// dev-fixture': 'a comment, not a configuration', production: { command: 'y' } },
        },
      },
    };
    tree.write('packages/tour/project.json', JSON.stringify(original, null, 2) + '\n');
    await initLibraryGenerator(tree, { project: 'tour', skipFormat: true });
    const after = readJson(tree, 'packages/tour/project.json');
    expect(after.targets['prism-build']).toEqual(original.targets['prism-build']);
    expect(Object.keys(after.targets['prism-build'])).toEqual(Object.keys(original.targets['prism-build']));
    expect(after.targets['figcraft-build'].executor).toBe('@rxap/plugin-figcraft:build');
    expect(after.tags).toEqual(['figcraft']);
  });

  it('creates empty overrides.json and runs init for the workspace', async () => {
    await initLibraryGenerator(tree, { project: 'tour', skipFormat: true });
    expect(readJson(tree, 'packages/tour/figcraft/overrides.json').accept).toEqual([]);
    expect(readJson(tree, 'nx.json').targetDefaults['figcraft-build'].dependsOn).toContain('^figcraft-build');
    expect(tree.read('.gitattributes', 'utf-8')).toContain('*.figcraft');
  });

  it('lets several libraries share one design file, each with its own page', async () => {
    addLib(tree, 'table', 'packages/table');
    await initLibraryGenerator(tree, {
      projects: ['tour', 'table'],
      designFile: 'packages/shared.figcraft',
      group: '- Material',
      skipFormat: true,
    });
    for (const n of ['tour', 'table']) {
      expect(readJson(tree, `packages/${n}/figcraft/figcraft.json`)).toMatchObject({
        designFile: 'packages/shared.figcraft',
        group: '- Material',
        pageName: `@scope/${n}`,
      });
    }
  });

  it('writes the kit file and its composition when given', async () => {
    await initLibraryGenerator(tree, { project: 'tour', kit: 'design/kit.figcraft', composition: 'design/kit.composition.json', skipFormat: true });
    expect(readJson(tree, 'packages/tour/figcraft/figcraft.json')).toMatchObject({ kit: 'design/kit.figcraft', composition: 'design/kit.composition.json' });
  });

  it('names the document with docName, shared by libraries that share a file', async () => {
    addLib(tree, 'table', 'packages/table');
    await initLibraryGenerator(tree, { projects: ['tour', 'table'], docName: 'rxap', designFile: 'packages/rxap.figcraft', skipFormat: true });
    expect(readJson(tree, 'packages/tour/figcraft/figcraft.json').docName).toBe('rxap');
    expect(readJson(tree, 'packages/table/figcraft/figcraft.json').docName).toBe('rxap');
  });

  it('honours pageName and publish', async () => {
    await initLibraryGenerator(tree, { project: 'tour', pageName: 'Tour', publish: true, skipFormat: true });
    expect(readJson(tree, 'packages/tour/figcraft/figcraft.json')).toMatchObject({ pageName: 'Tour', publish: true });
  });

  it('keeps an existing figcraft.json unless overwrite is set', async () => {
    writeJson(tree, 'packages/tour/figcraft/figcraft.json', { mode: 'library', docName: 'custom', designFile: 'x.figcraft' });
    await initLibraryGenerator(tree, { project: 'tour', skipFormat: true });
    expect(readJson(tree, 'packages/tour/figcraft/figcraft.json').docName).toBe('custom');
    await initLibraryGenerator(tree, { project: 'tour', overwrite: true, skipFormat: true });
    expect(readJson(tree, 'packages/tour/figcraft/figcraft.json').docName).toBe('tour');
  });

  it('is idempotent', async () => {
    await initLibraryGenerator(tree, { project: 'tour', skipFormat: true });
    const files = ['packages/tour/figcraft/figcraft.json', 'packages/tour/figcraft/overrides.json', 'nx.json', 'package.json'];
    const once = files.map((f) => tree.read(f, 'utf-8'));
    await initLibraryGenerator(tree, { project: 'tour', skipFormat: true });
    expect(files.map((f) => tree.read(f, 'utf-8'))).toEqual(once);
    expect(readProjectConfiguration(tree, 'tour').tags!.filter((t) => t === 'figcraft')).toHaveLength(1);
  });

  it('skips applications and warns about libraries without a prism-build target', async () => {
    addProjectConfiguration(tree, 'app', { root: 'apps/app', projectType: 'application' });
    addProjectConfiguration(tree, 'plain', { root: 'packages/plain', projectType: 'library' });
    await initLibraryGenerator(tree, { projects: ['app', 'plain'], skipFormat: true });
    expect(tree.exists('apps/app/figcraft/figcraft.json')).toBe(false);
    expect(tree.exists('packages/plain/figcraft/figcraft.json')).toBe(false);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('prism-build'));
  });

  it('requires a project or projects', async () => {
    await expect(initLibraryGenerator(tree, { skipFormat: true })).rejects.toThrow(/project/);
  });
});
