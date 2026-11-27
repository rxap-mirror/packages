// Scenario (e): an application with routes: init-application, then figcraft-build (its libraries first) and figcraft-verify.
// The build needs the ApplicationMode of the published @rxap/figcraft; while that still throws "not implemented" the
// pipeline scenario is registered as todo and only the generator part runs.
import * as fs from 'node:fs';
import { createApplicationWorkspace } from '../support/design';
import { capabilities, describeWith } from '../support/env';
import { expectExit } from '../support/expect';
import { nodesOf, readDoc } from '../support/figfile';
import { taskLog } from '../support/design';
import { Workspace } from '../support/workspace';

const APP = 'apps/viewer/src/app.figcraft';

describeWith(['playwright', 'chromium', 'figcraftCli', 'zip', 'kit'], 'application', () => {
  let ws: Workspace;
  beforeAll(async () => {
    ws = await createApplicationWorkspace('application');
  });
  afterAll(() => ws?.remove());

  it('init-application produced the screens of the router and the application config', () => {
    expect(ws.json('apps/viewer/figcraft/figcraft.json')).toMatchObject({ mode: 'application', rootSelector: 'app-root', prismOutputPath: 'dist/prism/viewer' });
    expect(ws.json('apps/viewer/figcraft/screens.json').screens.map((s: { route: string }) => s.route).sort()).toEqual(['/', '/settings']);
  });

  it('the task graph of viewer:figcraft-build builds the libraries it uses first', async () => {
    expectExit(await ws.nx('run', 'viewer:figcraft-build', '--graph=graph.json'), 0, 'nx run --graph');
    const deps = ws.json<{ tasks: { dependencies: Record<string, { id: string }[]> } }>('graph.json').tasks.dependencies;
    expect(deps['viewer:figcraft-build'].map((d) => d.id).sort()).toEqual(['ui-forms:figcraft-build', 'viewer:figcraft-capture']);
    expect(deps['ui-forms:figcraft-build'].map((d) => d.id)).toContain('ui-core:figcraft-build');
  });

  if (capabilities().applicationMode) {
    it('figcraft-build writes the application design file, linking the libraries', async () => {
      const res = await ws.nx('run', 'viewer:figcraft-build', '--outputStyle=static');
      expectExit(res, 0, 'nx run viewer:figcraft-build');
      const order = taskLog(res.output).map((t) => t.task);
      expect(order.indexOf('ui-core:figcraft-build')).toBeLessThan(order.indexOf('ui-forms:figcraft-build'));
      expect(order.indexOf('ui-forms:figcraft-build')).toBeLessThan(order.indexOf('viewer:figcraft-build'));
      expect(fs.statSync(ws.path(APP)).size).toBeGreaterThan(10_000);
      const pages = nodesOf(readDoc(ws.path(APP)), 'page').map((p) => p.name);
      // the tiers of the application, then the screens of the router
      for (const page of ['Components', 'Views', 'Screens']) expect(pages).toContain(page);
    });

    it('figcraft-verify runs and writes its report', async () => {
      const res = await ws.nx('run', 'viewer:figcraft-verify', '--outputStyle=static');
      expectExit(res, [0, 1], 'nx run viewer:figcraft-verify');
      expect(res.output).toMatch(/\d+ finding\(s\); report: /);
    });

    it('figcraft-changes exits 0 right after the build', async () => {
      expectExit(await ws.nx('run', 'viewer:figcraft-changes', '--outputStyle=static'), 0, 'nx run viewer:figcraft-changes');
    });
  } else {
    it.todo('figcraft-build writes the application design file (ApplicationMode of the published package is not implemented yet)');
    it.todo('figcraft-verify runs on the application design file');
    it.todo('figcraft-changes exits 0 right after the build');
  }
});
