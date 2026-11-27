// Scenario (a): the generators of the published @rxap/plugin-figcraft in a fresh Nx workspace.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { expectExit } from '../support/expect';
import { writeApplication, writeLibrary } from '../support/fixtures';
import { RUN_DIR_ENV } from '../support/paths';
import { createWorkspace, Workspace } from '../support/workspace';

const LFS_RULE = '*.figcraft filter=lfs diff=lfs merge=lfs -text';

describe('generators', () => {
  let ws: Workspace;
  const g = (generator: string, ...args: string[]) => ws.nx('g', `@rxap/plugin-figcraft:${generator}`, '--no-interactive', ...args);
  /** runs a generator twice: the second run must not change a file */
  const idempotent = async (generator: string, ...args: string[]) => {
    expectExit(await g(generator, ...args), 0, `g ${generator}`);
    await ws.commit(`after ${generator}`);
    expectExit(await g(generator, ...args), 0, `g ${generator} (second run)`);
    expect(await ws.dirty()).toBe('');
  };

  beforeAll(async () => {
    ws = await createWorkspace('generators');
    writeLibrary(ws, { name: 'ui-core', components: [{ className: 'CoreButtonComponent', selector: 'core-button', label: 'Save' }] });
    writeLibrary(ws, { name: 'ui-forms', dependsOn: ['ui-core'], components: [{ className: 'FormCardComponent', selector: 'form-card', label: 'Card', look: 'card' }] });
    writeApplication(ws, {
      name: 'viewer',
      dependsOn: ['ui-forms'],
      routes: [
        { path: '', component: 'HomeComponent', selector: 'viewer-home', label: 'Home' },
        { path: 'settings', component: 'SettingsComponent', selector: 'viewer-settings', label: 'Settings' },
      ],
    });
    await ws.commit('fixtures');
  });
  afterAll(() => ws?.remove());

  it('the workspace sees the fixtures and the plugin from the local registry', async () => {
    const res = await ws.nx('show', 'projects');
    expectExit(res, 0, 'nx show projects');
    expect(res.stdout).toContain('ui-core');
    expect(res.stdout).toContain('viewer');
    const list = await ws.nx('list', '@rxap/plugin-figcraft');
    expectExit(list, 0, 'nx list');
    for (const name of ['init', 'init-library', 'init-application', 'sync-screens', 'screen', 'link', 'record-finding', 'update-library', 'init-kit']) {
      expect(list.stdout).toContain(name);
    }
    for (const executor of ['capture', 'build', 'verify', 'changes']) expect(list.stdout).toContain(executor);
  });

  describe('init', () => {
    it('sets up target defaults, the LFS rule, the cache ignore and the devDependencies', async () => {
      expectExit(await g('init'), 0, 'g init');
      const nx = ws.json('nx.json');
      // the design files the build writes are no inputs of capture; the build depends on its dependencies' design files (^default)
      const inputs = ['default', '{projectRoot}/figcraft/**/*', '{workspaceRoot}/design/*.figcraft'];
      expect(nx.targetDefaults['figcraft-capture'].inputs).toEqual(expect.arrayContaining(inputs));
      expect(nx.targetDefaults['figcraft-capture'].inputs.join()).toContain('!');
      expect(nx.targetDefaults['figcraft-capture']).toMatchObject({ cache: true, dependsOn: ['prism-build'], outputs: ['{workspaceRoot}/tmp/figcraft-cache/{projectName}'] });
      expect(nx.targetDefaults['figcraft-build'].inputs).toEqual(expect.arrayContaining([...inputs, '^default']));
      expect(nx.targetDefaults['figcraft-build']).toMatchObject({ cache: true, dependsOn: ['^figcraft-build', 'figcraft-capture'], outputs: ['{options.output}'] });
      expect(nx.targetDefaults['figcraft-verify']).toMatchObject({ cache: false, dependsOn: ['figcraft-build'] });
      expect(nx.targetDefaults['figcraft-changes']).toMatchObject({ cache: false });
      expect(ws.read('.gitattributes')).toContain(LFS_RULE);
      expect(ws.read('.gitignore')).toContain('tmp/figcraft-cache');
      const pkg = ws.json('package.json');
      expect(pkg.devDependencies['@rxap/figcraft']).toBeDefined();
      expect(pkg.devDependencies['playwright']).toBeDefined();
    });

    it('is idempotent: a second run changes no file', async () => {
      await ws.commit('after init');
      expectExit(await g('init'), 0, 'g init (second run)');
      expect(await ws.dirty()).toBe('');
      expect(ws.read('.gitattributes').split(LFS_RULE).length - 1).toBe(1);
    });
  });

  describe('init-library', () => {
    it('writes figcraft.json, overrides.json and explicit targets for two libraries', async () => {
      expectExit(await g('init-library', '--projects=ui-core', '--projects=ui-forms'), 0, 'g init-library');
      for (const name of ['ui-core', 'ui-forms']) {
        const root = `libs/${name}`;
        expect(ws.json(`${root}/figcraft/figcraft.json`)).toMatchObject({
          version: 1,
          mode: 'library',
          adapter: 'material',
          docName: name,
          designFile: `${root}/src/${name}.figcraft`,
          pageName: `@e2e/${name}`,
          prismOutputPath: `dist/prism/${name}`,
        });
        expect(ws.exists(`${root}/figcraft/overrides.json`)).toBe(true);
        const project = ws.json(`${root}/project.json`);
        // explicit targets in project.json: nothing is inferred
        for (const executor of ['capture', 'build', 'verify', 'changes']) {
          const options = { config: '{projectRoot}/figcraft/figcraft.json', ...(executor === 'build' && { output: `${root}/src/${name}.figcraft` }) };
          expect(project.targets[`figcraft-${executor}`]).toEqual({ executor: `@rxap/plugin-figcraft:${executor}`, options });
        }
        expect(project.tags).toContain('figcraft');
      }
    });

    it('merges the target defaults into the project (dependsOn the dependency first)', async () => {
      const res = await ws.nx('show', 'project', 'ui-forms', '--json');
      expectExit(res, 0, 'nx show project');
      const project = JSON.parse(res.stdout);
      expect(project.targets['figcraft-build'].dependsOn).toEqual(['^figcraft-build', 'figcraft-capture']);
      expect(project.targets['figcraft-capture'].dependsOn).toEqual(['prism-build']);
      expect(project.targets['figcraft-verify'].executor).toBe('@rxap/plugin-figcraft:verify');
    });

    it('is idempotent: a second run changes no file', async () => {
      await ws.commit('after init-library');
      expectExit(await g('init-library', '--projects=ui-core', '--projects=ui-forms'), 0, 'g init-library (second run)');
      expect(await ws.dirty()).toBe('');
    });

    it('skips a project without a prism-build target with a warning', async () => {
      ws.writeJson('libs/plain/project.json', { name: 'plain', projectType: 'library', sourceRoot: 'libs/plain/src', targets: {} });
      const res = await g('init-library', '--project=plain');
      expectExit(res, 0, 'g init-library plain');
      expect(res.output).toContain('has no prism-build target');
      expect(ws.exists('libs/plain/figcraft/figcraft.json')).toBe(false);
      fs.rmSync(ws.path('libs/plain'), { recursive: true, force: true });
    });
  });

  describe('init-application', () => {
    it('writes the config, the screens from the router, the profile and the sync generator target', async () => {
      expectExit(await g('init-application', '--project=viewer'), 0, 'g init-application');
      const root = 'apps/viewer';
      expect(ws.json(`${root}/figcraft/figcraft.json`)).toMatchObject({
        mode: 'application',
        docName: 'viewer',
        designFile: `${root}/src/app.figcraft`,
        sourceRoot: `${root}/src/app`,
        rootSelector: 'app-root',
        routes: `${root}/src/app/app.routes.ts`,
        viewports: [1440, 390],
        prismOutputPath: 'dist/prism/viewer',
      });
      const screens = ws.json(`${root}/figcraft/screens.json`);
      expect(screens.screens.map((s: { route: string }) => s.route).sort()).toEqual(['/', '/settings']);
      expect(screens.screens[0].chain.map((c: { class: string }) => c.class)).toContain('AppComponent');
      for (const f of ['overrides.json', 'prototype.json', 'material-overrides.md']) expect(ws.exists(`${root}/figcraft/${f}`)).toBe(true);
      expect(ws.exists('docs/design/figcraft-guidelines.md')).toBe(true);
      const project = ws.json(`${root}/project.json`);
      expect(project.targets['figcraft-build']).toMatchObject({ executor: '@rxap/plugin-figcraft:build', syncGenerators: ['@rxap/plugin-figcraft:sync-screens'] });
    });

    it('is idempotent in content: a second run changes no setting', async () => {
      await ws.commit('after init-application');
      const before = ws.json('apps/viewer/project.json');
      expectExit(await g('init-application', '--project=viewer'), 0, 'g init-application (second run)');
      expect(ws.json('apps/viewer/project.json')).toEqual(before);
      // everything except the key order of project.json is byte-identical
      expect((await ws.dirty()).split('\n').filter((l) => l && !l.endsWith('apps/viewer/project.json'))).toEqual([]);
    });

    it('a second init-application run leaves project.json byte-identical', async () => {
      expect(await ws.dirty()).toBe('');
    });

    it('refuses a library', async () => {
      const res = await g('init-application', '--project=ui-core');
      expect(res.code).not.toBe(0);
      expect(res.output).toContain('is not an application');
    });
  });

  describe('sync-screens as an Nx sync generator', () => {
    it('`nx sync:check` is green while the router and screens.json agree', async () => {
      expectExit(await ws.nx('sync:check'), 0, 'nx sync:check');
    });

    it('`nx sync:check` fails for a new route, `nx sync` adds the screen, then the check is green again', async () => {
      await ws.commit('before route');
      const routes = ws.read('apps/viewer/src/app/app.routes.ts');
      ws.write('apps/viewer/src/app/app.routes.ts', routes.replace("];", "  { path: 'about', component: HomeComponent },\n];"));
      const check = await ws.nx('sync:check');
      expect(check.code).not.toBe(0);
      expect(check.output).toMatch(/screens\.json is out of sync with the routes of: viewer/);
      expectExit(await ws.nx('sync'), 0, 'nx sync');
      const screens = ws.json('apps/viewer/figcraft/screens.json');
      expect(screens.screens.map((s: { route: string }) => s.route)).toContain('/about');
      expectExit(await ws.nx('sync:check'), 0, 'nx sync:check after sync');
    });

    it('marks a vanished route instead of deleting its screen', async () => {
      await ws.commit('before removal');
      const routes = ws.read('apps/viewer/src/app/app.routes.ts');
      ws.write('apps/viewer/src/app/app.routes.ts', routes.replace("  { path: 'about', component: HomeComponent },\n", ''));
      expectExit(await ws.nx('sync'), 0, 'nx sync');
      const about = ws.json('apps/viewer/figcraft/screens.json').screens.find((s: { route: string }) => s.route === '/about');
      expect(about).toMatchObject({ removed: true });
    });

    it('the generator itself is idempotent', async () => {
      await ws.commit('after removal');
      expectExit(await g('sync-screens'), 0, 'g sync-screens');
      expect(await ws.dirty()).toBe('');
    });
  });

  describe('screen, link, record-finding', () => {
    it('screen adds a state with act steps and a screen with a chain', async () => {
      expectExit(await g('screen', '--project=viewer', '--route=/settings', '--label=dialog open', '--act=click:button'), 0, 'g screen (state)');
      expectExit(await g('screen', '--project=viewer', '--route=/help', '--chain=AppComponent', '--chain=HomeComponent', '--group=Help'), 0, 'g screen (screen)');
      const screens = ws.json('apps/viewer/figcraft/screens.json').screens;
      expect(screens.find((s: { route: string }) => s.route === '/help')).toMatchObject({ group: 'Help', chain: [{ class: 'AppComponent' }, { class: 'HomeComponent' }] });
      // a state is a screen of its own: the route with the label, the act steps on the last class of the chain
      const state = screens.find((s: { route: string }) => s.route === '/settings (dialog open)');
      expect(state.chain.at(-1)).toMatchObject({ class: 'SettingsComponent', label: 'dialog open', act: ['click:button'] });
    });

    it('link adds a prototype link', async () => {
      expectExit(await g('link', '--project=viewer', '--screen=/', '--on=Settings', '--to=/settings'), 0, 'g link');
      expect(JSON.stringify(ws.json('apps/viewer/figcraft/prototype.json'))).toContain('/settings');
    });

    it('record-finding writes an override with a reason and the audit note; a kit gap goes into the profile', async () => {
      expectExit(await g('record-finding', '--project=viewer', '--key=HomeComponent/0', '--category=override', '--why=restyled on purpose'), 0, 'g record-finding override');
      expectExit(await g('record-finding', '--project=viewer', '--key=SettingsComponent/0', '--category=kit-gap', '--why=no switch in the kit', '--set=mat-slide-toggle'), 0, 'g record-finding kit-gap');
      expect(JSON.stringify(ws.json('apps/viewer/figcraft/overrides.json'))).toContain('restyled on purpose');
      expect(ws.read('apps/viewer/figcraft/material-overrides.md')).toContain('restyled on purpose');
      expect(ws.read('docs/design/figcraft-guidelines.md')).toContain('mat-slide-toggle');
    });

    it('record-finding rejects an unknown category', async () => {
      const res = await g('record-finding', '--project=viewer', '--key=X/0', '--category=nonsense', '--why=x');
      expect(res.code).not.toBe(0);
    });

    it('record-finding is idempotent for the same finding', async () => {
      await idempotent('record-finding', '--project=viewer', '--key=HomeComponent/0', '--category=override', '--why=restyled on purpose');
    });
  });

  describe('update-library', () => {
    let source: string;
    const writeKit = (version: string, sets: Record<string, unknown>) => {
      fs.mkdirSync(source, { recursive: true });
      fs.writeFileSync(path.join(source, 'e2e-kit.figcraft'), `fake kit v${version}`);
      fs.writeFileSync(path.join(source, 'e2e-kit.composition.json'), JSON.stringify({ library: { name: 'e2e-kit', version }, sets }));
    };
    beforeAll(() => {
      source = path.join(process.env[RUN_DIR_ENV] as string, 'kit-source');
    });

    it('copies the file and the composition and records the version in every figcraft.json', async () => {
      writeKit('1', { 'mat-slide-toggle': { variants: 1 } });
      expectExit(await g('update-library', '--name=e2e-kit', `--source=${source}`), 0, 'g update-library');
      expect(ws.read('design/e2e-kit.figcraft')).toBe('fake kit v1');
      expect(ws.json('design/e2e-kit.composition.json').library.version).toBe('1');
      for (const root of ['libs/ui-core', 'libs/ui-forms', 'apps/viewer']) {
        expect(ws.json(`${root}/figcraft/figcraft.json`).libraries).toEqual([{ name: 'e2e-kit', source, version: '1' }]);
      }
    });

    it('refuses a downgrade without --force and allows it with it', async () => {
      await ws.commit('kit 1');
      writeKit('0', {});
      const res = await g('update-library', '--name=e2e-kit', `--source=${source}`);
      expect(res.code).not.toBe(0);
      expect(res.output).toContain('downgrade of e2e-kit from 1 to 0');
      expectExit(await g('update-library', '--name=e2e-kit', `--source=${source}`, '--force'), 0, 'g update-library --force');
      expect(ws.json('design/e2e-kit.composition.json').library.version).toBe('0');
    });

    it('reports the kit gaps whose set changed in the new version', async () => {
      writeKit('2', { 'mat-slide-toggle': { variants: 2 } });
      const res = await g('update-library', '--name=e2e-kit', `--source=${source}`);
      expectExit(res, 0, 'g update-library 2');
      expect(res.output).toContain('kit gaps whose set changed in e2e-kit 2');
      expect(res.output).toContain('mat-slide-toggle');
    });

    it('fails for a source without the files', async () => {
      const res = await g('update-library', '--name=e2e-kit', `--source=${path.join(source, 'missing')}`);
      expect(res.code).not.toBe(0);
    });
  });
});
