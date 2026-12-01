// Component spec: builds a tiny kit (foundations, a showcased class, one composable set) with the real figcraft-cli, publishes
// it as a library and checks the file and composition.json. Skipped, with a warning, without figcraft-cli or zip.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { hasFigcraftCli } from '../io/figcraft-cli';
import { hasZipTools, readFigcraftDoc } from '../io/zip';
import type { DocNodes } from '../model/types';
import { buildProject } from './build';
import { writeTinyKit } from './kit-fixture.test-support';
import type { BuildOptions } from './types';

const fixture = path.join(__dirname, '__fixtures__/kit-foundations');
const missing = [!hasFigcraftCli() && 'figcraft-cli', !hasZipTools() && 'zip/unzip'].filter(Boolean);
if (missing.length) console.warn(`[figcraft] kit build component spec skipped: ${missing.join(', ')} not available`);
const describeIfTools = missing.length ? describe.skip : describe;

describeIfTools('buildProject in kit mode (figcraft-cli)', () => {
  let dir: string;
  let options: BuildOptions;
  const nodes = () => readFigcraftDoc<{ nodes: DocNodes }>(path.join(dir, 'out/kit.figcraft')).nodes;
  const composition = () => JSON.parse(fs.readFileSync(path.join(dir, 'out/kit.composition.json'), 'utf8'));

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-kit-'));
    options = writeTinyKit(dir, path.join(fixture, 'theme.json'));
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('writes the kit: foundations, the component set, the composable set, the published library and composition.json', async () => {
    const result = await buildProject(options);
    expect(result.published).toBe('yes');
    expect(result.report.composed).toBe(1);
    const n = nodes();
    const byKey = (k: string) => Object.values(n).find((x) => x.plugin_data?.['prismKey'] === k);
    expect(byKey('material/compose/mat-divider')?.name).toBe('Compose/mat-divider');
    expect(byKey('material/MatDivider')?.name).toBe('mat-divider');
    const doc = readFigcraftDoc<{ variables: { collections: { name: string }[] }; styles: { name: string }[] }>(path.join(dir, 'out/kit.figcraft'));
    expect(doc.variables.collections.map((c) => c.name)).toEqual(['mat-sys', 'mat-components']);
    expect(doc.styles.map((s) => s.name)).toEqual(expect.arrayContaining(['mat-sys-body-large', 'mat-sys-level1']));
    const c = composition();
    expect(Object.keys(c)).toEqual(['_doc', 'library', 'sets']);
    expect(c.library).toMatchObject({ name: 'angular-components', version: 1 });
    expect(c.sets['mat-divider']).toMatchObject({ component: 'Compose/mat-divider', id: Number(byKey('material/compose/mat-divider')?.id), type: 'component', class: 'MatDivider', import: '@angular/material/divider', root: 'mat-divider' });
  }, 120000);

  it('keeps the library id and the ids of the sets across a rebuild (files linking the kit keep working)', async () => {
    const before = composition();
    await buildProject(options);
    const after = composition();
    expect(after.library.id).toBe(before.library.id);
    expect(after.sets['mat-divider'].id).toBe(before.sets['mat-divider'].id);
  }, 120000);
});
