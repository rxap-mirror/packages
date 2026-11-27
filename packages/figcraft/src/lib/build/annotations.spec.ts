import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { AcceptEntry } from '../catalog/catalog';
import { hasZipTools, pack } from '../io/zip';
import { annotateMigrations } from './annotations';
import { BuildScript } from './script';
import { FakeFigcraftCli, testContext } from './testing';
import type { BuildOptions, PostProcessContext } from './types';

const describeIfZip = hasZipTools() ? describe : describe.skip;
type Step = { command: string; params: Record<string, any> };

/** variant 100 (ui/Card/0): frame 101 with the instances 102 (10,10 50x20) and 103 (200,200 50x20); variant 200 (ui/Other/0) with instance 201. */
const nodes = () => ({
  '1': { id: '1', type: 'page', name: 'Components', children: ['100', '200'] },
  '100': { id: '100', type: 'component', name: 'variant=Default', parent: '1', children: ['101'], transform: [1, 0, 0, 1, 0, 0] },
  '101': { id: '101', type: 'frame', name: 'div', parent: '100', children: ['102', '103'], transform: [1, 0, 0, 1, 5, 5] },
  '102': { id: '102', type: 'instance', name: 'button', parent: '101', transform: [1, 0, 0, 1, 10, 10], width: 50, height: 20 },
  '103': { id: '103', type: 'instance', name: 'button', parent: '101', transform: [1, 0, 0, 1, 200, 200], width: 50, height: 20 },
  '200': { id: '200', type: 'component', name: 'variant=Default', parent: '1', children: ['201'], transform: [1, 0, 0, 1, 0, 0] },
  '201': { id: '201', type: 'instance', name: 'button', parent: '200', transform: [1, 0, 0, 1, 0, 0], width: 50, height: 20 },
});
const accept = (extra: Partial<AcceptEntry>): AcceptEntry => ({ key: 'Card/0', category: 'override', why: 'restyled with !important', ...extra });

describeIfZip('annotateMigrations', () => {
  let dir: string;
  beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-annot-'))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  function run(accepts: AcceptEntry[], options: Partial<BuildOptions> = {}, categories: string[] = []) {
    const src = fs.mkdtempSync(path.join(dir, 'doc-'));
    fs.writeFileSync(path.join(src, 'document.json'), JSON.stringify({ nodes: nodes(), pages: ['1'] }));
    const file = `${src}.figcraft`;
    pack(src, file);
    const cli = new FakeFigcraftCli({ respond: (step) => (step.command === 'annotation.categories' ? { categories: categories.map((name) => ({ name })) } : undefined) });
    const bc = testContext({ options: { catalogs: { overrides: { defaults: {}, classes: {}, accept: accepts } }, ...options } });
    const variantIds = new Map<string, string | number | undefined>([['Card/0', 100], ['Other/0', 200], ['Gone/0', undefined]]);
    const context: PostProcessContext = { bc, file, cli, pages: [{ page: { name: 'C', kind: 'tier', select: true }, script: new BuildScript('c'), results: [], ids: new Map() }], svgs: [], variantIds };
    const steps = async (): Promise<Step[]> => {
      await annotateMigrations.run(context);
      return cli.runs.filter((r) => r.opts.label === 'annotations').flatMap((r) => r.script as Step[]);
    };
    return { bc, cli, steps };
  }
  const adds = (steps: Step[]) => steps.filter((s) => s.command === 'annotation.add').map((s) => [s.params['id'], s.params['label'], s.params['category']]);

  it('puts a Migration annotation on every instance in the variants an override accept names, with the reason', async () => {
    const t = run([accept({})], {}, ['Migration']);
    expect(adds(await t.steps())).toEqual([
      ['102', 'restyled with !important', 'Migration'],
      ['103', 'restyled with !important', 'Migration'],
    ]);
    expect(t.bc.report.annotations).toBe(2);
  });

  it('creates the category when the file has none', async () => {
    const steps = await run([accept({})]).steps();
    expect(steps[0]).toMatchObject({ command: 'annotation.addCategory', params: { name: 'Migration' } });
  });

  it('matches the pattern like verify does: on `<project>/<Class>/<key> (<mode>)`', async () => {
    expect(adds(await run([accept({ key: 'ui/Other/0 \\(dark\\)' })], {}, ['Migration']).steps()).map((a) => a[0])).toEqual(['201']);
    expect(adds(await run([accept({ key: '(Card|Other)/' })], {}, ['Migration']).steps()).map((a) => a[0])).toEqual(['102', '103', '201']);
  });

  it('only the instances that meet the region of the accept (in the coordinates of the variant)', async () => {
    expect(adds(await run([accept({ region: { x: 0, y: 0, width: 30, height: 30 } })], {}, ['Migration']).steps()).map((a) => a[0])).toEqual(['102']);
  });

  it('ignores accepts of other categories and variants that were not drawn, annotates an instance once', async () => {
    const t = run([accept({ category: 'kit-gap', set: 'x' }), accept({ key: 'Gone/0' }), accept({ key: 'Card/0' }), accept({ key: 'ui/Card', why: 'second' })], {}, ['Migration']);
    expect(adds(await t.steps()).map((a) => [a[0], a[1]])).toEqual([['102', 'restyled with !important'], ['103', 'restyled with !important']]);
  });

  it('does nothing when annotations are switched off (option or config), or without accepts', async () => {
    expect((await run([accept({})], { annotations: false }).steps())).toEqual([]);
    const off = run([accept({})]);
    Object.assign(off.bc.config, { annotations: false });
    expect(await off.steps()).toEqual([]);
    expect(await run([]).steps()).toEqual([]);
  });

  it('the option wins over the config', async () => {
    const t = run([accept({})], { annotations: true }, ['Migration']);
    Object.assign(t.bc.config, { annotations: false });
    expect((await t.steps()).length).toBeGreaterThan(0);
  });
});
