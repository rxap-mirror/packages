// Component spec: the Migration annotations survive a rebuild through keepIds - built twice with the real figcraft-cli on the
// application fixture, the annotation (category Migration) is on the same instance after the second build, and the
// category it names still exists. Skipped, with a warning, without figcraft-cli, zip or the kit.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseConfig } from '../config/config';
import { createFigcraftCli, hasFigcraftCli } from '../io/figcraft-cli';
import { hasZipTools, readFigcraftDoc } from '../io/zip';
import type { DocNodes } from '../model/types';
import { annotateMigrations } from './annotations';
import { buildProject } from './build';
import type { BuildOptions, PostProcessContext, PostProcessor } from './types';

const fixture = path.join(__dirname, '__fixtures__/old-parity-app');
const kit = path.resolve(__dirname, '../../../../angular/angular-components.figcraft');
const missing = [!hasFigcraftCli() && 'figcraft-cli', !hasZipTools() && 'zip/unzip', !fs.existsSync(kit) && 'the kit file'].filter(Boolean);
if (missing.length) console.warn(`[figcraft] annotations keepIds component spec skipped: ${missing.join(', ')} not available`);
const describeIfTools = missing.length ? describe.skip : describe;

interface Annotation {
  label: string;
  category: string;
}
type AnnotatedDoc = { nodes: DocNodes & Record<string, { annotations?: Annotation[] }>; annotation_categories?: { id: string; name: string }[] };

// The fixture's variants hold no kit instance (it has no composition), so this processor puts one into the first variant, then
// lets the real `annotateMigrations` annotate it (the accept of the options matches every variant).
const withInstance: PostProcessor = {
  name: 'withInstance',
  async run(context: PostProcessContext): Promise<void> {
    const [[, variant], [, other]] = [...context.variantIds].filter(([, id]) => id !== undefined);
    await context.cli.run([{ command: 'instance.create', params: { component: Number(other), parent: Number(variant), x: 2, y: 2 } }], { in: context.file, out: context.file, label: 'with-instance' });
    await annotateMigrations.run(context);
  },
};

describeIfTools('Migration annotations through keepIds (figcraft-cli)', () => {
  let dir: string;
  let out: string;
  let options: BuildOptions;
  /** node id -> its annotations, as `[label, category name]` */
  const annotated = (): Record<string, [string, string | undefined][]> => {
    const doc = readFigcraftDoc<AnnotatedDoc>(out);
    const names = new Map((doc.annotation_categories ?? []).map((c) => [c.id, c.name]));
    return Object.fromEntries(
      Object.values(doc.nodes)
        .filter((n) => (n['annotations'] as Annotation[] | undefined)?.length)
        .map((n) => [String(n.id), (n['annotations'] as Annotation[]).map((a): [string, string | undefined] => [a.label, names.get(a.category)])]),
    );
  };

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-annot-keep-'));
    fs.cpSync(path.join(fixture, 'capture'), path.join(dir, 'tmp/figcraft-cache'), { recursive: true });
    fs.cpSync(path.join(fixture, 'app-src'), path.join(dir, 'apps/viewer/src/app'), { recursive: true });
    for (const f of fs.readdirSync(path.join(dir, 'apps/viewer/src/app'), { recursive: true, encoding: 'utf8' }).filter((x) => x.endsWith('.ts.txt'))) {
      fs.renameSync(path.join(dir, 'apps/viewer/src/app', f), path.join(dir, 'apps/viewer/src/app', f.slice(0, -4)));
    }
    fs.cpSync(path.join(fixture, 'catalogs'), path.join(dir, 'apps/viewer/figcraft'), { recursive: true });
    out = path.join(dir, 'out/app.figcraft');
    options = {
      workspaceRoot: dir,
      config: parseConfig({ ownInstances: false, mode: 'application', docName: 'viewer', designFile: 'out/app.figcraft', kit, rootSelector: 'ed-root', routes: 'src/app/app.routes.ts', sourceRoot: 'src/app', annotations: true }),
      projects: [{ name: 'viewer', root: 'apps/viewer', packageName: 'viewer' }],
      forge: { kind: 'none' },
      postProcessors: [withInstance],
      catalogs: { overrides: { defaults: {}, classes: {}, accept: [{ key: '.', category: 'override', why: 'restyled outside the theme' }] } },
    };
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('the annotation is on the same instance after the second build, with the category Migration', async () => {
    const first = await buildProject(options);
    expect(first.report.annotations).toBeGreaterThan(0);
    const before = annotated();
    expect(Object.keys(before).length).toBe(first.report.annotations);
    for (const notes of Object.values(before)) expect(notes).toEqual([['restyled outside the theme', 'Migration']]);
    const nodesBefore = readFigcraftDoc<AnnotatedDoc>(out).nodes;
    for (const id of Object.keys(before)) expect(nodesBefore[id]?.type).toBe('instance');

    await buildProject(options);
    const after = annotated();
    expect(after).toEqual(before);
    const nodesAfter = readFigcraftDoc<AnnotatedDoc>(out).nodes;
    for (const id of Object.keys(after)) {
      expect(nodesAfter[id]?.type).toBe('instance');
      expect(nodesAfter[id]?.name).toBe(nodesBefore[id]?.name);
      expect(nodesAfter[id]?.parent).toBe(nodesBefore[id]?.parent);
    }
    // the category exists once
    const categories = readFigcraftDoc<AnnotatedDoc>(out).annotation_categories ?? [];
    expect(categories.filter((c) => c.name === 'Migration')).toHaveLength(1);

    // a third build with the cli reading the file back: the annotations are listed through the real command
    const cli = createFigcraftCli({ scriptsDir: path.join(dir, 'scripts') });
    const listed = await cli.run([{ command: 'annotation.list', params: { page: 'all' } }], { in: out, label: 'list' });
    const list = (listed[0].result as { annotations: { id: number; label: string; category: { name: string } }[] }).annotations;
    expect(list.map((a) => String(a.id)).sort()).toEqual(Object.keys(after).sort());
    expect(new Set(list.map((a) => a.category.name))).toEqual(new Set(['Migration']));
  }, 240000);

  it('keeps the categories a designer added and the annotations on hand-drawn layers, whatever ids the categories get in the new build', async () => {
    const cli = createFigcraftCli({ scriptsDir: path.join(dir, 'hand-scripts') });
    await buildProject(options);
    const doc = readFigcraftDoc<AnnotatedDoc & { pages: string[] }>(out);
    const thirdParty = Object.values(doc.nodes).find((n) => n.type === 'page' && n.name === 'Third-party');
    const pageIndex = doc.pages.map(String).indexOf(String(thirdParty?.id));
    const created = await cli.run(
      [
        { command: 'annotation.addCategory', params: { name: 'Review' } },
        { command: 'page.select', params: { index: pageIndex } },
        { command: 'node.create', params: { type: 'frame', x: 0, y: 0, width: 50, height: 50, name: 'reviewed by hand', select: false } },
      ],
      { in: out, out, label: 'review-category' },
    );
    const handId = created[2].id as number;
    await cli.run([{ command: 'annotation.add', params: { id: handId, label: 'check the spacing', category: 'Review' } }], { in: out, out, label: 'review-note' });
    const before = annotated();
    expect(before[String(handId)]).toEqual([['check the spacing', 'Review']]);

    await buildProject(options);
    const after = annotated();
    expect(after[String(handId)]).toEqual([['check the spacing', 'Review']]);
    expect(Object.fromEntries(Object.entries(after).filter(([id]) => id !== String(handId)))).toEqual(Object.fromEntries(Object.entries(before).filter(([id]) => id !== String(handId))));
    const names = (readFigcraftDoc<AnnotatedDoc>(out).annotation_categories ?? []).map((c) => c.name);
    expect(names.filter((n) => n === 'Migration')).toHaveLength(1);
    expect(names.filter((n) => n === 'Review')).toHaveLength(1);
  }, 240000);
});
