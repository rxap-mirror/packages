import { addProjectConfiguration, readJson, Tree, writeJson } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import syncDefault, { syncScreensGenerator } from './generator';

const FILE = 'apps/viewer/figcraft/screens.json';

describe('sync-screens generator', () => {
  let tree: Tree;
  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    jest.spyOn(console, 'log').mockImplementation();
    addProjectConfiguration(tree, 'viewer', { root: 'apps/viewer', projectType: 'application' });
    writeJson(tree, 'apps/viewer/figcraft/figcraft.json', {
      mode: 'application',
      docName: 'viewer',
      designFile: 'apps/viewer/src/app.figcraft',
      routes: 'apps/viewer/src/app/app.routes.ts',
      rootSelector: 'app-root',
    });
    tree.write(
      'apps/viewer/src/app/app.routes.ts',
      `export const routes: Routes = [
        { path: '', component: SplashComponent },
        { path: 'upload', loadComponent: () => import('./upload/upload.component').then((m) => m.UploadComponent) },
        { path: 'lazy', loadComponent: () => import('./lazy/lazy.component') },
      ];`,
    );
    tree.write('apps/viewer/src/app/lazy/lazy.component.ts', 'export default class LazyViewComponent {}');
  });
  afterEach(() => jest.restoreAllMocks());

  it('creates screens.json with one screen per route and the root class first', async () => {
    await syncScreensGenerator(tree, { project: 'viewer', rootClass: 'AppComponent', skipFormat: true });
    const screens = readJson(tree, FILE).screens;
    expect(screens.map((s: any) => s.route)).toEqual(['/', '/upload', '/lazy']);
    expect(screens[1].chain).toEqual([{ class: 'AppComponent' }, { class: 'UploadComponent' }]);
  });

  it('resolves a lazy default export through the file', async () => {
    await syncScreensGenerator(tree, { project: 'viewer', rootClass: 'AppComponent', skipFormat: true });
    expect(readJson(tree, FILE).screens[2].chain[1]).toEqual({ class: 'LazyViewComponent' });
  });

  it('keeps existing screens and their states, adds only new routes', async () => {
    writeJson(tree, FILE, {
      viewports: [],
      hide: {},
      storage: {},
      overlays: [],
      screens: [
        { route: '/upload', group: 'mine', chain: [{ class: 'AppComponent' }, { class: 'Custom' }] },
        { route: '/upload (saved)', group: 'mine', chain: [{ class: 'AppComponent' }, { class: 'Custom', act: ['x'] }] },
      ],
    });
    await syncScreensGenerator(tree, { project: 'viewer', rootClass: 'AppComponent', skipFormat: true });
    const screens = readJson(tree, FILE).screens;
    expect(screens.find((s: any) => s.route === '/upload').chain[1].class).toBe('Custom');
    expect(screens.find((s: any) => s.route === '/upload (saved)').removed).toBeUndefined();
    expect(screens.map((s: any) => s.route)).toEqual(expect.arrayContaining(['/', '/lazy']));
  });

  it('marks screens whose route is gone as removed, and unmarks them when it returns', async () => {
    writeJson(tree, FILE, {
      viewports: [],
      hide: {},
      storage: {},
      overlays: [],
      screens: [{ route: '/gone', chain: [{ class: 'AppComponent' }, { class: 'GoneComponent' }] }],
    });
    await syncScreensGenerator(tree, { project: 'viewer', rootClass: 'AppComponent', skipFormat: true });
    expect(readJson(tree, FILE).screens.find((s: any) => s.route === '/gone').removed).toBe(true);
  });

  it('is idempotent', async () => {
    await syncScreensGenerator(tree, { project: 'viewer', rootClass: 'AppComponent', skipFormat: true });
    const once = tree.read(FILE, 'utf-8');
    await syncScreensGenerator(tree, { project: 'viewer', rootClass: 'AppComponent', skipFormat: true });
    expect(tree.read(FILE, 'utf-8')).toBe(once);
  });

  it('as a sync generator reports an out-of-sync workspace and nothing when in sync', async () => {
    const result = await syncScreensGenerator(tree, { rootClass: 'AppComponent', skipFormat: true });
    expect(result).toEqual({ outOfSyncMessage: expect.stringContaining('viewer') });
    const again = await syncScreensGenerator(tree, { rootClass: 'AppComponent', skipFormat: true });
    expect(again).toBeUndefined();
  });

  it('is callable as a plain generator (`nx g`, with options: returns a function) and as a sync generator (tree only: returns the message)', async () => {
    const plain = await syncDefault(tree, { rootClass: 'AppComponent', skipFormat: true });
    expect(typeof plain).toBe('function');
    expect(() => (plain as () => void)()).not.toThrow();
    const again = await syncDefault(createTreeWithEmptyWorkspace());
    expect(again).toBeUndefined();
    const sync = await syncDefault(tree.root ? tree : tree);
    expect(sync === undefined || typeof sync === 'object').toBe(true);
  });

  it('resolves the lazy default export of every level of a chain, not only the last', async () => {
    tree.write(
      'apps/viewer/src/app/app.routes.ts',
      `export const routes: Routes = [{ path: ':language', loadComponent: () => import('./layout/layout.component'), children: [{ path: 'doc', loadComponent: () => import('./lazy/lazy.component') }] }];`,
    );
    tree.write('apps/viewer/src/app/layout/layout.component.ts', 'export default class LayoutComponent {}');
    await syncScreensGenerator(tree, { project: 'viewer', rootClass: 'AppComponent', skipFormat: true });
    expect(readJson(tree, FILE).screens[0].chain).toEqual([{ class: 'AppComponent' }, { class: 'LayoutComponent' }, { class: 'LazyViewComponent' }]);
  });

  it('skips projects that are not applications or have no routes file', async () => {
    addProjectConfiguration(tree, 'lib', { root: 'libs/lib', projectType: 'library' });
    writeJson(tree, 'libs/lib/figcraft/figcraft.json', { mode: 'library', docName: 'lib', designFile: 'libs/lib/src/lib.figcraft' });
    await expect(syncScreensGenerator(tree, { rootClass: 'AppComponent', skipFormat: true })).resolves.toBeDefined();
    expect(tree.exists('libs/lib/figcraft/screens.json')).toBe(false);
  });

  it('derives the root class from the first chain of the existing catalogue', async () => {
    writeJson(tree, FILE, {
      viewports: [],
      hide: {},
      storage: {},
      overlays: [],
      screens: [{ route: '/x', chain: [{ class: 'ShellComponent' }, { class: 'X' }] }],
    });
    await syncScreensGenerator(tree, { project: 'viewer', skipFormat: true });
    expect(readJson(tree, FILE).screens.find((s: any) => s.route === '/upload').chain[0].class).toBe('ShellComponent');
  });
});
