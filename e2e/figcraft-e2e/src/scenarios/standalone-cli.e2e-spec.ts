// Scenario (d): the `figcraft` CLI of the installed @rxap/figcraft in a plain directory WITHOUT Nx (the fork use case:
// a Bazel/pnpm repository that only runs capture, build, verify and changes).
import * as fs from 'node:fs';
import { componentSource, prismSite } from '../support/fixtures';
import { describeWith, KIT_FILE } from '../support/env';
import { expectExit } from '../support/expect';
import { readDoc, nodesOf, rewriteDoc } from '../support/figfile';
import { createPlainProject, Workspace } from '../support/workspace';
import * as path from 'node:path';

const ARGS = ['--root', '.', '--config', 'figcraft/figcraft.json'];
const DESIGN = 'demo.figcraft';
const COMPONENTS = [{ className: 'DemoButtonComponent', selector: 'demo-button', label: 'Save' }];

/** the files of the fork: figcraft.json, the "built" styleguide, the sources, the kit */
function writeProject(ws: Workspace) {
  ws.writeJson('figcraft/figcraft.json', { version: 1, mode: 'library', adapter: 'material', docName: 'demo', designFile: DESIGN, pageName: '@fork/demo', kit: 'design/angular-components.figcraft', prismOutputPath: 'dist/prism/demo' });
  ws.write('dist/prism/demo/index.html', prismSite(COMPONENTS));
  for (const c of COMPONENTS) ws.write(`src/lib/${c.selector}.component.ts`, componentSource(c));
  fs.mkdirSync(ws.path('design'), { recursive: true });
  fs.copyFileSync(KIT_FILE, ws.path('design/angular-components.figcraft'));
}

describe('standalone CLI: usage', () => {
  let ws: Workspace;
  beforeAll(async () => {
    ws = await createPlainProject('standalone-usage');
  });
  afterAll(() => ws?.remove());

  it('the plain directory has no Nx', () => {
    expect(ws.exists('node_modules/.bin/nx')).toBe(false);
    expect(ws.exists('nx.json')).toBe(false);
    expect(ws.exists('node_modules/.bin/figcraft')).toBe(true);
  });

  it('`figcraft --help` prints the usage and exits 0', async () => {
    const res = await ws.figcraft(['--help']);
    expectExit(res, 0, 'figcraft --help');
    expect(res.stdout).toContain('usage: figcraft <command> [options]');
    for (const command of ['capture', 'build', 'verify', 'changes', 'update-test']) expect(res.stdout).toContain(command);
  });

  it('an unknown command exits 1 and names it', async () => {
    const res = await ws.figcraft(['frobnicate']);
    expectExit(res, 1, 'figcraft frobnicate');
    expect(res.stderr).toContain('unknown command frobnicate');
  });

  it('no command exits 1 with the usage', async () => {
    const res = await ws.figcraft([]);
    expectExit(res, 1, 'figcraft');
    expect(res.stderr).toContain('usage: figcraft');
  });

  it('an unknown option exits 1', async () => {
    expectExit(await ws.figcraft(['capture', '--nonsense']), 1, 'figcraft capture --nonsense');
  });

  it('a missing config exits 1 with the path', async () => {
    const res = await ws.figcraft(['capture', ...ARGS]);
    expectExit(res, 1, 'figcraft capture (no config)');
    expect(res.stderr).toContain('figcraft config not found: figcraft/figcraft.json');
  });

  it('an invalid config exits 1 and lists the problems', async () => {
    ws.writeJson('figcraft/figcraft.json', { mode: 'nonsense' });
    const res = await ws.figcraft(['build', ...ARGS]);
    expectExit(res, 1, 'figcraft build (invalid config)');
    expect(res.stderr).toContain('mode must be one of');
    expect(res.stderr).toContain('docName is required');
  });
});

describeWith(['playwright', 'chromium', 'figcraftCli', 'zip', 'kit'], 'standalone CLI: capture, build, verify, changes', () => {
  let ws: Workspace;
  beforeAll(async () => {
    ws = await createPlainProject('standalone-pipeline');
    writeProject(ws);
  });
  afterAll(() => ws?.remove());

  it('capture renders the styleguide with the installed playwright and writes the cache', async () => {
    const res = await ws.figcraft(['capture', ...ARGS]);
    expectExit(res, 0, 'figcraft capture');
    // the project is named after the root folder
    const index = ws.json('tmp/figcraft-cache/project/index.json');
    expect(index.entries.map((e: { className: string }) => e.className)).toEqual(['DemoButtonComponent']);
    expect(ws.exists('tmp/figcraft-cache/tokens.project.json')).toBe(true);
    expect(ws.exists('tmp/figcraft-cache/project/DemoButtonComponent/0.json')).toBe(true);
  });

  it('build writes the design file', async () => {
    const res = await ws.figcraft(['build', ...ARGS]);
    expectExit(res, 0, 'figcraft build');
    const doc = readDoc(ws.path(DESIGN));
    expect(nodesOf(doc, 'page').map((p) => p.name)).toEqual(['Overview', '@fork/demo']);
    expect(nodesOf(doc, 'componentSet').map((s) => s.name)).toEqual(['demo-button']);
  });

  it('verify writes its report and exits 0 (no findings) or 2 (findings)', async () => {
    const res = await ws.figcraft(['verify', ...ARGS]);
    expectExit(res, [0, 2], 'figcraft verify');
    const m = /(\d+) finding\(s\); report: (\S+)/.exec(res.stdout);
    expect(m).not.toBeNull();
    expect(fs.existsSync(path.resolve(ws.dir, m?.[2] as string))).toBe(true);
    expect(res.code === 0).toBe(Number(m?.[1]) === 0);
  });

  it('verify --checks coverage restricts the checks', async () => {
    expectExit(await ws.figcraft(['verify', ...ARGS, '--checks', 'coverage']), [0, 2], 'figcraft verify --checks coverage');
  });

  it('changes exits 0 right after the build', async () => {
    const res = await ws.figcraft(['changes', ...ARGS]);
    expectExit(res, 0, 'figcraft changes');
    expect(res.stdout).toContain('No design changes');
  });

  it('after a designer edit: changes exits 2, build exits 2, build --keep-design-changes exits 0 and keeps it', async () => {
    let edited = '';
    rewriteDoc(ws.path(DESIGN), (doc) => {
      const target = Object.values(doc.nodes).find((n) => n.plugin_data?.['fcGenerated'] && n.type === 'frame' && Array.isArray(n.fills) && n.fills.length > 0);
      if (!target) throw new Error('no generated frame with a fill');
      edited = String(target.name);
      target.fills = [{ type: 'solid', color: '#FF00FF', opacity: 1, visible: true }];
    });
    const changes = await ws.figcraft(['changes', ...ARGS]);
    expectExit(changes, 2, 'figcraft changes (edited)');
    expect(changes.stdout).toContain(edited);

    const aborted = await ws.figcraft(['build', ...ARGS]);
    expectExit(aborted, 2, 'figcraft build (edited)');
    expect(aborted.stderr).toContain('design change');

    expectExit(await ws.figcraft(['build', ...ARGS, '--keep-design-changes']), 0, 'figcraft build --keep-design-changes');
    expect(JSON.stringify(Object.values(readDoc(ws.path(DESIGN)).nodes).filter((n) => n.name === edited))).toContain('FF00FF');
  });

  it('capture --only runs for the named class', async () => {
    const res = await ws.figcraft(['capture', ...ARGS, '--only', 'DemoButtonComponent']);
    expectExit(res, 0, 'figcraft capture --only');
  });

  // TODO(bug-1, @rxap/figcraft cli/cli.ts): the capture command passes `overrides.json#classes` where `{ classes }` is expected,
  // so it crashes ("Cannot read properties of undefined (reading '<Class>')") as soon as figcraft/overrides.json exists.
  // `it.failing` passes while the bug exists; when it is fixed it fails: make it a plain `it`.
  it.failing('TODO(bug-1): capture works when figcraft/overrides.json exists', async () => {
    ws.writeJson('figcraft/overrides.json', { defaults: { maxDiff: 0.1, minPixels: 200, tile: 16, tileShare: 0.12, minTiles: 4, edge: 40 }, classes: {}, accept: [] });
    const res = await ws.figcraft(['capture', ...ARGS]);
    expectExit(res, 0, 'figcraft capture (with overrides.json)');
  });
});
