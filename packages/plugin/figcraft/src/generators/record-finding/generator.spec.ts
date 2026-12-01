import { addProjectConfiguration, readJson, Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { recordFindingGenerator } from './generator';

const FILE = 'apps/viewer/figcraft/overrides.json';

describe('record-finding generator', () => {
  let tree: Tree;
  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    jest.spyOn(console, 'log').mockImplementation();
    addProjectConfiguration(tree, 'viewer', { root: 'apps/viewer', projectType: 'application' });
  });
  afterEach(() => jest.restoreAllMocks());

  it('accepts a finding with category and reason', async () => {
    await recordFindingGenerator(tree, { project: 'viewer', key: 'AppComponent/0 ', category: 'rendering', why: 'hinting', skipFormat: true });
    expect(readJson(tree, FILE).accept).toEqual([{ key: 'AppComponent/0 ', category: 'rendering', why: 'hinting' }]);
  });

  it('keeps the region', async () => {
    await recordFindingGenerator(tree, {
      project: 'viewer',
      key: 'X/0',
      category: 'fixture',
      why: 'fake data',
      region: '10,20,30,40',
      skipFormat: true,
    });
    expect(readJson(tree, FILE).accept[0].region).toEqual({ x: 10, y: 20, width: 30, height: 40 });
  });

  it('lists an override in docs/design/material-overrides.md', async () => {
    await recordFindingGenerator(tree, { project: 'viewer', key: 'Banner/0', category: 'override', why: 'restyled with !important', skipFormat: true });
    const doc = tree.read('apps/viewer/figcraft/material-overrides.md', 'utf-8')!;
    expect(doc).toContain('Banner/0');
    expect(doc).toContain('restyled with !important');
  });

  it('appends an override to figcraft.json#overridesDoc and creates no file under figcraft/', async () => {
    tree.write('apps/viewer/figcraft/figcraft.json', JSON.stringify({ version: 1, overridesDoc: 'docs/design/material-overrides.md' }));
    tree.write('docs/design/material-overrides.md', '# Material overrides\n\nCurated list.\n');
    await recordFindingGenerator(tree, { project: 'viewer', key: 'Banner/0', category: 'override', why: 'restyled', skipFormat: true });
    const doc = tree.read('docs/design/material-overrides.md', 'utf-8')!;
    expect(doc).toContain('Curated list.');
    expect(doc).toContain('`Banner/0`: restyled');
    expect(doc.match(/^# /gm)).toHaveLength(1);
    expect(tree.exists('apps/viewer/figcraft/material-overrides.md')).toBe(false);
  });

  it('creates the configured overridesDoc with the heading when it does not exist', async () => {
    tree.write('apps/viewer/figcraft/figcraft.json', JSON.stringify({ version: 1, overridesDoc: 'docs/overrides.md' }));
    await recordFindingGenerator(tree, { project: 'viewer', key: 'Banner/0', category: 'override', why: 'w', skipFormat: true });
    expect(tree.read('docs/overrides.md', 'utf-8')).toMatch(/^# Overrides of the design system/);
    expect(tree.exists('apps/viewer/figcraft/material-overrides.md')).toBe(false);
  });

  it('rejects an overridesDoc that is not a string', async () => {
    tree.write('apps/viewer/figcraft/figcraft.json', JSON.stringify({ version: 1, overridesDoc: 3 }));
    await expect(recordFindingGenerator(tree, { project: 'viewer', key: 'B', category: 'override', why: 'w', skipFormat: true })).rejects.toThrow(/overridesDoc/);
  });

  it('writes a kit gap into the profile with set, symptom and workaround', async () => {
    await recordFindingGenerator(tree, {
      project: 'viewer',
      key: 'Select/0',
      category: 'kit-gap',
      set: 'Compose/mat-select',
      why: 'arrow sits left',
      skipFormat: true,
    });
    const profile = tree.read('docs/design/figcraft-guidelines.md', 'utf-8')!;
    expect(profile).toContain('## Kit gaps');
    expect(profile).toContain('Compose/mat-select');
    expect(profile).toContain('arrow sits left');
    expect(readJson(tree, FILE).accept[0].set).toBe('Compose/mat-select');
  });

  it('does not repeat a doc entry when run twice', async () => {
    const options = { project: 'viewer', key: 'Banner/0', category: 'override' as const, why: 'w', skipFormat: true };
    await recordFindingGenerator(tree, options);
    const once = tree.read('apps/viewer/figcraft/material-overrides.md', 'utf-8');
    await recordFindingGenerator(tree, options);
    expect(tree.read('apps/viewer/figcraft/material-overrides.md', 'utf-8')).toBe(once);
  });

  it('rejects a bad region and missing reason', async () => {
    await expect(recordFindingGenerator(tree, { project: 'viewer', key: 'X', category: 'fixture', why: 'w', region: '1,2', skipFormat: true })).rejects.toThrow(/region/);
    await expect(recordFindingGenerator(tree, { project: 'viewer', key: 'X', category: 'fixture', why: '', skipFormat: true })).rejects.toThrow(/why/);
  });
});
