// Parity with the old pipeline: the page scripts of tools/figcraft/build.mjs (rxap.figcraft's generator), recorded for
// the fixture capture in __fixtures__/old-parity, must equal what buildProject produces in library mode. The one
// difference is the documented overview text (DEVIATION in LibraryMode.emitOverview).
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseConfig } from '../config/config';
import { hasZipTools } from '../io/zip';
import { buildProject } from './build';
import { FakeFigcraftCli } from './testing';

const fixture = path.join(__dirname, '__fixtures__/old-parity');
const kit = path.resolve(__dirname, '../../../../angular/angular-components.figcraft');
const missing = [!hasZipTools() && 'zip/unzip', !fs.existsSync(kit) && 'the kit file'].filter(Boolean);
if (missing.length) console.warn(`[figcraft] old-parity spec skipped: ${missing.join(', ')} not available`);
const describeIfPossible = missing.length ? describe.skip : describe;

describeIfPossible('library mode equals the old build', () => {
  let dir: string;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-parity-'));
    fs.cpSync(path.join(fixture, 'capture'), path.join(dir, 'tmp/figcraft-cache'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'packages/angular/ui/src/lib'), { recursive: true });
    // a component without a showcase: the page notes it in "Without a showcase"
    fs.writeFileSync(path.join(dir, 'packages/angular/ui/src/lib/gone.ts'), "import { Component } from '@angular/core';\n@Component({ selector: 'x-gone', template: '' })\nexport class GoneComponent {}\n");
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  const golden = (name: string): unknown => JSON.parse(fs.readFileSync(path.join(fixture, 'old-scripts', `${name}.json`), 'utf8').split('%KIT%').join(kit));

  it('produces the same page scripts', async () => {
    const cli = new FakeFigcraftCli({ fonts: ['DejaVu Sans'] });
    await buildProject({
      workspaceRoot: dir,
      config: parseConfig({ ownInstances: false, mode: 'library', docName: 'rxap', designFile: 'out.figcraft', kit, group: '- Angular' }),
      projects: [{ name: 'ui', root: 'packages/angular/ui', packageName: '@x/ui' }],
      cli,
      forge: { kind: 'gitlab', baseUrl: 'https://gitlab.com/rxap/packages', branch: 'development' },
    });
    const script = (label: string) => JSON.parse(JSON.stringify(cli.runs.find((r) => r.opts.label === label)?.script));
    // DEVIATION: the overview names the tool `@rxap/figcraft`, not `tools/figcraft`.
    const page0 = JSON.parse(JSON.stringify(golden('page-0')).replace('(tools/figcraft)', '(@rxap/figcraft)'));
    expect(script('page-0')).toEqual(page0);
    expect(script('page-1')).toEqual(golden('page-1'));
    expect(script('page-2')).toEqual(golden('page-2'));
  });
});
