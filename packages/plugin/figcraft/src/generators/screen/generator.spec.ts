import { addProjectConfiguration, readJson, Tree, writeJson } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { screenGenerator } from './generator';

const FILE = 'apps/viewer/figcraft/screens.json';

describe('screen generator', () => {
  let tree: Tree;
  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    jest.spyOn(console, 'log').mockImplementation();
    addProjectConfiguration(tree, 'viewer', { root: 'apps/viewer', projectType: 'application' });
    writeJson(tree, FILE, {
      viewports: [{ name: '1440', width: 1440, height: 900 }],
      hide: {},
      storage: {},
      screens: [{ route: '/upload', group: 'upload', chain: [{ class: 'AppComponent' }, { class: 'UploadComponent' }] }],
      overlays: [],
    });
  });
  afterEach(() => jest.restoreAllMocks());

  it('adds a state with act steps', async () => {
    await screenGenerator(tree, { project: 'viewer', route: '/upload', label: 'saved', act: ["button:has-text('Save')"], skipFormat: true });
    const c = readJson(tree, FILE);
    expect(c.screens[1]).toMatchObject({ route: '/upload (saved)', chain: [{}, { act: ["button:has-text('Save')"], label: 'saved' }] });
  });

  it('adds an overlay', async () => {
    await screenGenerator(tree, {
      project: 'viewer',
      route: '/upload',
      label: 'qr',
      overlay: 'QrCodeDialogComponent',
      click: ['[edQrCode]'],
      level: ['UploadComponent'],
      skipFormat: true,
    });
    expect(readJson(tree, FILE).overlays[0]).toMatchObject({ class: 'QrCodeDialogComponent', over: ['/upload'] });
  });

  it('flags edge cases with viewports', async () => {
    await screenGenerator(tree, { project: 'viewer', route: '/upload', label: 'long', edgeCase: true, viewports: ['390'], skipFormat: true });
    expect(readJson(tree, FILE).screens[1]).toMatchObject({ edgeCase: true, viewports: ['390'] });
  });

  it('adds a new route when a chain is given', async () => {
    await screenGenerator(tree, { project: 'viewer', route: '/new', chain: ['AppComponent', 'NewComponent'], group: 'new', skipFormat: true });
    expect(readJson(tree, FILE).screens[1]).toEqual({ route: '/new', group: 'new', chain: [{ class: 'AppComponent' }, { class: 'NewComponent' }] });
  });

  it('is idempotent', async () => {
    const options = { project: 'viewer', route: '/upload', label: 'saved', act: ['a'], skipFormat: true };
    await screenGenerator(tree, options);
    const once = tree.read(FILE, 'utf-8');
    await screenGenerator(tree, options);
    expect(tree.read(FILE, 'utf-8')).toBe(once);
  });

  it('fails clearly for an unknown route and without a project', async () => {
    await expect(screenGenerator(tree, { project: 'viewer', route: '/nope', label: 'x', skipFormat: true })).rejects.toThrow(/unknown route/);
    await expect(screenGenerator(tree, { route: '/upload', label: 'x', skipFormat: true } as any)).rejects.toThrow(/project/);
  });

  it('creates screens.json when the project has none', async () => {
    tree.delete(FILE);
    await screenGenerator(tree, { project: 'viewer', route: '/a', chain: ['AppComponent', 'A'], skipFormat: true });
    expect(readJson(tree, FILE).screens).toHaveLength(1);
    expect(readJson(tree, FILE).viewports).toHaveLength(2);
  });
});
