import { readJson, Tree, updateJson } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { assertFigcraftCliVersion } from '@rxap/figcraft';
import { initGenerator, PLAYWRIGHT_VERSION } from './generator';

jest.mock('@rxap/figcraft', () => ({ ...jest.requireActual('@rxap/figcraft'), assertFigcraftCliVersion: jest.fn() }));

describe('init generator', () => {
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    jest.spyOn(console, 'log').mockImplementation();
  });

  afterEach(() => jest.restoreAllMocks());

  it('chains the targets through targetDefaults', async () => {
    await initGenerator(tree, { skipFormat: true });
    const defaults = readJson(tree, 'nx.json').targetDefaults;
    expect(defaults['figcraft-capture'].dependsOn).toEqual(['prism-build']);
    expect(defaults['figcraft-build'].dependsOn).toEqual(['^figcraft-build', 'figcraft-capture']);
    expect(defaults['figcraft-verify'].dependsOn).toEqual(['figcraft-build']);
    expect(defaults['figcraft-changes'].dependsOn).toBeUndefined();
  });

  it('caches capture, but never the build: restoring a cached design file would overwrite a designer\'s edits', async () => {
    await initGenerator(tree, { skipFormat: true });
    const defaults = readJson(tree, 'nx.json').targetDefaults;
    expect(defaults['figcraft-build'].cache).toBe(false);
    expect(defaults['figcraft-build'].outputs).toBeUndefined();
    expect(defaults['figcraft-capture'].cache).toBe(true);
    expect(defaults['figcraft-verify'].cache).toBe(false);
    expect(defaults['figcraft-build'].inputs).toEqual(
      expect.arrayContaining(['{projectRoot}/figcraft/**/*', '{workspaceRoot}/design/*.figcraft']),
    );
    expect(defaults['figcraft-capture'].outputs).toEqual(['{workspaceRoot}/tmp/figcraft-cache/{projectName}']);
  });

  it('turns the cache off of a build default an older init wrote', async () => {
    updateJson(tree, 'nx.json', (j) => {
      j.targetDefaults = { 'figcraft-build': { cache: true, outputs: ['{options.output}'] } };
      return j;
    });
    await initGenerator(tree, { skipFormat: true });
    const build = readJson(tree, 'nx.json').targetDefaults['figcraft-build'];
    expect(build.cache).toBe(false);
    expect(build.outputs).toBeUndefined();
  });

  it('invalidates a build when a dependency changed, but never because of a design file', async () => {
    await initGenerator(tree, { skipFormat: true });
    const inputs: string[] = readJson(tree, 'nx.json').targetDefaults['figcraft-build'].inputs;
    expect(inputs).toContain('^default');
    const exclude = inputs.indexOf('!{workspaceRoot}/**/*.figcraft');
    expect(exclude).toBeGreaterThan(-1);
    // the kit file is an input again after the exclusion, so a new kit version still invalidates
    expect(inputs.indexOf('{workspaceRoot}/design/*.figcraft')).toBeGreaterThan(exclude);
    for (const t of ['figcraft-capture', 'figcraft-verify', 'figcraft-changes']) {
      expect(readJson(tree, 'nx.json').targetDefaults[t].inputs).toContain('!{workspaceRoot}/**/*.figcraft');
    }
  });

  it('excludes design files from the default input, so a build never invalidates the next one', async () => {
    updateJson(tree, 'nx.json', (j) => {
      j.namedInputs = { default: ['{projectRoot}/**/*', 'sharedGlobals'], sharedGlobals: [] };
      return j;
    });
    await initGenerator(tree, { skipFormat: true });
    const named = readJson(tree, 'nx.json').namedInputs.default;
    expect(named).toEqual(['{projectRoot}/**/*', 'sharedGlobals', '!{projectRoot}/**/*.figcraft']);
    await initGenerator(tree, { skipFormat: true });
    expect(readJson(tree, 'nx.json').namedInputs.default).toEqual(named); // idempotent
  });

  it('creates the default input when the workspace has none', async () => {
    updateJson(tree, 'nx.json', (j) => {
      delete j.namedInputs;
      return j;
    });
    await initGenerator(tree, { skipFormat: true });
    expect(readJson(tree, 'nx.json').namedInputs.default).toEqual(['{projectRoot}/**/*', '!{projectRoot}/**/*.figcraft']);
  });

  it('warns when figcraft-cli is too old, and carries on', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation();
    (assertFigcraftCliVersion as jest.Mock).mockImplementationOnce(() => {
      throw new Error('figcraft-cli 0.18.1 is too old; figcraft-cli >= 0.19.0 is required');
    });
    await initGenerator(tree, { skipFormat: true });
    expect(warn.mock.calls.flat().join('\n')).toContain('0.19.0');
    expect(readJson(tree, 'nx.json').targetDefaults['figcraft-build']).toBeDefined();
  });

  it('stores *.figcraft files in git lfs and ignores the capture cache', async () => {
    await initGenerator(tree, { skipFormat: true });
    expect(tree.read('.gitattributes', 'utf-8')).toContain('*.figcraft filter=lfs diff=lfs merge=lfs -text');
    expect(tree.read('.gitignore', 'utf-8')).toContain('tmp/figcraft-cache');
  });

  it('adds @rxap/figcraft and playwright as devDependencies and keeps a newer playwright', async () => {
    updateJson(tree, 'package.json', (j) => {
      j.devDependencies = { playwright: '9.0.0' };
      return j;
    });
    await initGenerator(tree, { skipFormat: true });
    const pkg = readJson(tree, 'package.json');
    expect(pkg.devDependencies['@rxap/figcraft']).toBeDefined();
    expect(pkg.devDependencies['playwright']).toBe('9.0.0');
  });

  it('raises an older playwright to the supported version', async () => {
    updateJson(tree, 'package.json', (j) => {
      j.devDependencies = { playwright: '1.0.0' };
      return j;
    });
    await initGenerator(tree, { skipFormat: true });
    expect(readJson(tree, 'package.json').devDependencies['playwright']).toBe(PLAYWRIGHT_VERSION);
  });

  it('is idempotent', async () => {
    await initGenerator(tree, { skipFormat: true });
    const snapshot = Object.fromEntries(
      ['nx.json', '.gitattributes', '.gitignore', 'package.json'].map((f) => [f, tree.read(f, 'utf-8')]),
    );
    await initGenerator(tree, { skipFormat: true });
    for (const [f, content] of Object.entries(snapshot)) expect(tree.read(f, 'utf-8')).toBe(content);
  });

  it('does not duplicate an existing lfs rule', async () => {
    tree.write('.gitattributes', '*.figcraft filter=lfs diff=lfs merge=lfs -text\n');
    await initGenerator(tree, { skipFormat: true });
    expect(tree.read('.gitattributes', 'utf-8')!.match(/\*\.figcraft/g)).toHaveLength(1);
  });

  it('honours the designDir option in the inputs', async () => {
    await initGenerator(tree, { skipFormat: true, designDir: 'ui-design' });
    const inputs = readJson(tree, 'nx.json').targetDefaults['figcraft-build'].inputs;
    expect(inputs).toContain('{workspaceRoot}/ui-design/*.figcraft');
  });

  it('records the invocation in a serialized schematic file at the workspace root', async () => {
    await initGenerator(tree, { skipFormat: true });
    const change = tree.listChanges().find((c) => /(^|\/)schematics?\.yaml$/.test(c.path));
    expect(change).toBeDefined();
    expect(change!.content!.toString()).toContain('@rxap/plugin-figcraft');
  });
});
