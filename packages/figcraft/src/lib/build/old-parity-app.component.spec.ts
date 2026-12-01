// Parity with the old application pipeline: the page scripts of the viewer's tools/figcraft/build.mjs, recorded for the
// fixture capture in __fixtures__/old-parity-app (a root layout, two views, a dialog, a pattern, a component, screens,
// an overlay screen and a prototype), must equal what buildProject produces in application mode. Needs figcraft-cli:
// the Screens page instances the variants by the node ids FigCraft gave them. The goldens are the kept scripts of the
// old build run on the same fixture (`__fixtures__/old-parity-app/README.md` says how to record them again).
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseConfig } from '../config/config';
import { hasFigcraftCli } from '../io/figcraft-cli';
import { hasZipTools } from '../io/zip';
import { buildProject } from './build';
import type { BuildOptions } from './types';

const fixture = path.join(__dirname, '__fixtures__/old-parity-app');
const kit = path.resolve(__dirname, '../../../../angular/angular-components.figcraft');
const missing = [!hasFigcraftCli() && 'figcraft-cli', !hasZipTools() && 'zip/unzip', !fs.existsSync(kit) && 'the kit file'].filter(Boolean);
if (missing.length) console.warn(`[figcraft] old-parity-app spec skipped: ${missing.join(', ')} not available`);
const describeIfPossible = missing.length ? describe.skip : describe;

describeIfPossible('application mode equals the old build', () => {
  let dir: string;
  let scripts: string;
  const golden = (name: string): unknown => JSON.parse(fs.readFileSync(path.join(fixture, 'old-scripts', `${name}.json`), 'utf8').split('%KIT%').join(kit));
  const kept = (name: string): unknown => JSON.parse(fs.readFileSync(path.join(scripts, `${name}.json`), 'utf8'));

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-parity-app-'));
    fs.cpSync(path.join(fixture, 'capture'), path.join(dir, 'tmp/figcraft-cache'), { recursive: true });
    // the sources are stored as `.ts.txt` so the compiler and the coverage leave them alone
    fs.cpSync(path.join(fixture, 'app-src'), path.join(dir, 'apps/viewer/src/app'), { recursive: true });
    for (const f of fs.readdirSync(path.join(dir, 'apps/viewer/src/app'), { recursive: true, encoding: 'utf8' }).filter((x) => x.endsWith('.ts.txt'))) {
      fs.renameSync(path.join(dir, 'apps/viewer/src/app', f), path.join(dir, 'apps/viewer/src/app', f.slice(0, -4)));
    }
    fs.cpSync(path.join(fixture, 'catalogs'), path.join(dir, 'apps/viewer/figcraft'), { recursive: true });
    scripts = path.join(dir, 'tmp/figcraft-cache/scripts');
    const options: BuildOptions = {
      workspaceRoot: dir,
      config: parseConfig({ ownInstances: false, mode: 'application', docName: 'viewer', designFile: 'out/app.figcraft', kit, rootSelector: 'ed-root', routes: 'apps/viewer/src/app/app.routes.ts', sourceRoot: 'apps/viewer/src/app' }),
      projects: [{ name: 'viewer', root: 'apps/viewer', packageName: 'viewer' }],
      forge: { kind: 'gitlab', baseUrl: 'https://gitlab.com/rxap/packages', branch: 'development' },
      keepScripts: true,
    };
    await buildProject(options);
  }, 120000);
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it.each(['page-1', 'page-2', 'page-3', 'page-4', 'page-5', 'page-6', 'page-7', 'page-8', 'page-9', 'page-10'])('draws %s like the old build', (name) => {
    expect(kept(name)).toEqual(golden(name));
  });

  it.each(['prototype-find', 'prototype-wire'])('wires the prototype like the old build (%s)', (name) => {
    expect(kept(name)).toEqual(golden(name));
  });

  it('draws the overview like the old build, but for the documented text deviation', () => {
    const strip = (steps: any[]) => steps.filter((s) => !(s.command === 'node.create' && s.params.type === 'text') && !(s.command === 'node.create' && s.params.name === 'viewer'));
    expect(strip(kept('page-0') as any[]).map((s) => s.command)).toEqual(strip(golden('page-0') as any[]).map((s) => s.command));
  });
});
