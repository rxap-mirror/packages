import { addProjectConfiguration, readJson, readProjectConfiguration, Tree, writeJson } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { DEFAULT_OVERLAY_OPENERS } from '@rxap/figcraft';
import { initApplicationGenerator } from './generator';

describe('init-application generator', () => {
  let tree: Tree;
  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'warn').mockImplementation();
    addProjectConfiguration(tree, 'viewer', {
      root: 'apps/viewer',
      sourceRoot: 'apps/viewer/src',
      projectType: 'application',
      tags: [],
      targets: { 'prism-build': { executor: 'nx:run-commands', options: {}, outputs: ['{workspaceRoot}/dist/prism/viewer'] } },
    });
    tree.write(
      'apps/viewer/src/main.ts',
      `import { bootstrapApplication } from '@angular/platform-browser';\nimport { AppComponent } from './app/app.component';\nbootstrapApplication(AppComponent, appConfig);`,
    );
    tree.write(
      'apps/viewer/src/app/app.component.ts',
      `@Component({ selector: 'ed-root', template: '' })\n@Showcase({})\nexport class AppComponent {}`,
    );
    tree.write(
      'apps/viewer/src/app/app.routes.ts',
      `export const routes: Routes = [{ path: '', component: SplashComponent }, { path: 'upload', component: UploadComponent }];`,
    );
    tree.write('apps/viewer/src/app/hero.component.ts', `@Component({ selector: 'ed-hero', template: '', styles: ['::ng-deep .mat-mdc-button { color: red !important }'] })\nexport class HeroComponent {}`);
  });
  afterEach(() => jest.restoreAllMocks());

  it('reads root selector, router file and class from the bootstrap component', async () => {
    await initApplicationGenerator(tree, { project: 'viewer', skipFormat: true });
    expect(readJson(tree, 'apps/viewer/figcraft/figcraft.json')).toMatchObject({
      mode: 'application',
      adapter: 'material',
      docName: 'viewer',
      designFile: 'apps/viewer/src/app.figcraft',
      rootSelector: 'ed-root',
      routes: 'apps/viewer/src/app/app.routes.ts',
      sourceRoot: 'apps/viewer/src/app',
      viewports: [1440, 390],
      prismOutputPath: 'dist/prism/viewer',
    });
  });

  it('seeds screens.json from the router with the bootstrap class as root', async () => {
    await initApplicationGenerator(tree, { project: 'viewer', skipFormat: true });
    const screens = readJson(tree, 'apps/viewer/figcraft/screens.json').screens;
    expect(screens.map((s: any) => s.route)).toEqual(['/', '/upload']);
    expect(screens[0].chain[0]).toEqual({ class: 'AppComponent' });
  });

  it('creates empty overrides.json and prototype.json', async () => {
    await initApplicationGenerator(tree, { project: 'viewer', skipFormat: true });
    expect(readJson(tree, 'apps/viewer/figcraft/overrides.json').accept).toEqual([]);
    expect(readJson(tree, 'apps/viewer/figcraft/prototype.json')).toEqual({ flows: [], links: [] });
  });

  it('adds the targets, the sync generator and the tag', async () => {
    await initApplicationGenerator(tree, { project: 'viewer', skipFormat: true });
    const p = readProjectConfiguration(tree, 'viewer');
    expect(p.tags).toContain('figcraft');
    expect(Object.keys(p.targets!).filter((t) => t.startsWith('figcraft-')).sort()).toEqual([
      'figcraft-build',
      'figcraft-capture',
      'figcraft-changes',
      'figcraft-verify',
    ]);
    expect(p.targets!['figcraft-build'].syncGenerators).toEqual(['@rxap/plugin-figcraft:sync-screens']);
  });

  it('declares the design file as the output of the build, so Nx can restore it from the cache', async () => {
    await initApplicationGenerator(tree, { project: 'viewer', skipFormat: true });
    expect(readProjectConfiguration(tree, 'viewer').targets!['figcraft-build'].options.output).toBe('apps/viewer/src/app.figcraft');
  });

  it('a second run leaves project.json byte-identical', async () => {
    await initApplicationGenerator(tree, { project: 'viewer', skipFormat: true });
    const once = tree.read('apps/viewer/project.json', 'utf-8');
    await initApplicationGenerator(tree, { project: 'viewer', skipFormat: true });
    expect(tree.read('apps/viewer/project.json', 'utf-8')).toBe(once);
  });

  it('writes the design profile from a template unless skipped', async () => {
    await initApplicationGenerator(tree, { project: 'viewer', skipFormat: true });
    const profile = tree.read('docs/design/figcraft-guidelines.md', 'utf-8')!;
    expect(profile).toContain('# FigCraft guidelines');
    expect(profile).toContain('viewer');
    tree.delete('docs/design/figcraft-guidelines.md');
    await initApplicationGenerator(tree, { project: 'viewer', skipProfile: true, skipFormat: true });
    expect(tree.exists('docs/design/figcraft-guidelines.md')).toBe(false);
  });

  it('lists the overrides of the design system found in the sources as an audit', async () => {
    await initApplicationGenerator(tree, { project: 'viewer', skipFormat: true });
    const audit = tree.read('apps/viewer/figcraft/material-overrides.md', 'utf-8')!;
    expect(audit).toContain('app/hero.component.ts');
    expect(audit).toMatch(/::ng-deep/);
    expect(audit).toMatch(/!important/);
    expect(audit).not.toContain('app.component.ts');
  });

  it('with overridesDoc writes the audit there, records it in figcraft.json and creates no file under figcraft/', async () => {
    await initApplicationGenerator(tree, { project: 'viewer', overridesDoc: 'docs/design/material-overrides.md', skipFormat: true });
    expect(readJson(tree, 'apps/viewer/figcraft/figcraft.json').overridesDoc).toBe('docs/design/material-overrides.md');
    expect(tree.read('docs/design/material-overrides.md', 'utf-8')).toContain('app/hero.component.ts');
    expect(tree.exists('apps/viewer/figcraft/material-overrides.md')).toBe(false);
  });

  it('keeps an existing overridesDoc untouched', async () => {
    tree.write('docs/design/material-overrides.md', '# Curated\n');
    await initApplicationGenerator(tree, { project: 'viewer', overridesDoc: 'docs/design/material-overrides.md', skipFormat: true });
    expect(tree.read('docs/design/material-overrides.md', 'utf-8')).toBe('# Curated\n');
    expect(tree.exists('apps/viewer/figcraft/material-overrides.md')).toBe(false);
  });

  it('does not record overridesDoc in figcraft.json when the option is not set', async () => {
    await initApplicationGenerator(tree, { project: 'viewer', skipFormat: true });
    expect(readJson(tree, 'apps/viewer/figcraft/figcraft.json')).not.toHaveProperty('overridesDoc');
  });

  it('warns about components without a @Showcase', async () => {
    await initApplicationGenerator(tree, { project: 'viewer', skipFormat: true });
    const warned = (console.warn as jest.Mock).mock.calls.flat().join('\n');
    expect(warned).toContain('HeroComponent');
    expect(warned).toContain('@rxap/plugin-ng-prism');
    expect(warned).not.toContain('AppComponent');
  });

  it('prefills the overlay openers with the defaults, so they can be adjusted in figcraft.json', async () => {
    await initApplicationGenerator(tree, { project: 'viewer', skipFormat: true });
    const openers = readJson(tree, 'apps/viewer/figcraft/figcraft.json').overlayOpeners;
    expect(openers).toEqual(DEFAULT_OVERLAY_OPENERS);
    expect(openers.length).toBeGreaterThan(0);
  });

  it('sees a @Showcase written before the @Component, with generics and nested braces', async () => {
    tree.write(
      'apps/viewer/src/app/before.component.ts',
      [
        "@Showcase<BeforeComponent>({ title: 'Before', variants: [{ name: 'a', inputs: { x: { y: 1 } } }] })",
        "@Component({ selector: 'ed-before', template: '' })",
        'export class BeforeComponent {}',
        '',
        "@Component({ selector: 'ed-after', template: '' })",
        'export class AfterComponent {}',
      ].join('\n'),
    );
    await initApplicationGenerator(tree, { project: 'viewer', skipFormat: true });
    const warned = (console.warn as jest.Mock).mock.calls.flat().join('\n');
    expect(warned).not.toContain('BeforeComponent');
    expect(warned).toContain('AfterComponent');
  });

  it('honours the options', async () => {
    await initApplicationGenerator(tree, {
      project: 'viewer',
      docName: 'Viewer App',
      designFile: 'apps/viewer/design/v.figcraft',
      rootSelector: 'x-root',
      viewports: [1280],
      skipFormat: true,
    });
    expect(readJson(tree, 'apps/viewer/figcraft/figcraft.json')).toMatchObject({
      docName: 'Viewer App',
      designFile: 'apps/viewer/design/v.figcraft',
      rootSelector: 'x-root',
      viewports: [1280],
    });
  });

  it('keeps existing catalogues, is idempotent', async () => {
    writeJson(tree, 'apps/viewer/figcraft/prototype.json', { flows: [], links: [{ on: '/', text: 'x', to: '/y' }] });
    await initApplicationGenerator(tree, { project: 'viewer', skipFormat: true });
    expect(readJson(tree, 'apps/viewer/figcraft/prototype.json').links).toHaveLength(1);
    const files = ['apps/viewer/figcraft/figcraft.json', 'apps/viewer/figcraft/screens.json', 'nx.json'];
    const once = files.map((f) => tree.read(f, 'utf-8'));
    await initApplicationGenerator(tree, { project: 'viewer', skipFormat: true });
    expect(files.map((f) => tree.read(f, 'utf-8'))).toEqual(once);
  });

  it('refuses a library project', async () => {
    addProjectConfiguration(tree, 'lib', { root: 'libs/lib', projectType: 'library' });
    await expect(initApplicationGenerator(tree, { project: 'lib', skipFormat: true })).rejects.toThrow(/application/);
  });
});
