// Component spec: build, edit a node in the design file, detect the change, refuse the rebuild, keep the edit with
// `keepDesignChanges` - with the real figcraft-cli on the application fixture. Hand pages and the nodes carried over are
// never marked or flagged. Skipped, with a warning, without figcraft-cli, zip or the kit.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DesignChangesError, detectChanges, isStructural } from '../changes/detect';
import { parseConfig } from '../config/config';
import { createFigcraftCli, hasFigcraftCli } from '../io/figcraft-cli';
import { hasZipTools, readFigcraftDoc } from '../io/zip';
import type { DocNodes } from '../model/types';
import { buildProject } from './build';
import type { BuildOptions } from './types';

const fixture = path.join(__dirname, '__fixtures__/old-parity-app');
const kit = path.resolve(__dirname, '../../../../angular/angular-components.figcraft');
const missing = [!hasFigcraftCli() && 'figcraft-cli', !hasZipTools() && 'zip/unzip', !fs.existsSync(kit) && 'the kit file'].filter(Boolean);
if (missing.length) console.warn(`[figcraft] design changes component spec skipped: ${missing.join(', ')} not available`);
const describeIfTools = missing.length ? describe.skip : describe;

describeIfTools('design changes (figcraft-cli)', () => {
  let dir: string;
  let out: string;
  let options: BuildOptions;
  const nodesOf = () => readFigcraftDoc<{ nodes: DocNodes }>(out).nodes;
  const byKey = (nodes: DocNodes, key: string) => Object.values(nodes).find((n) => n.plugin_data?.['prismKey'] === key && n.type !== 'instance');

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-changes-'));
    fs.cpSync(path.join(fixture, 'capture'), path.join(dir, 'tmp/figcraft-cache'), { recursive: true });
    fs.cpSync(path.join(fixture, 'app-src'), path.join(dir, 'apps/viewer/src/app'), { recursive: true });
    for (const f of fs.readdirSync(path.join(dir, 'apps/viewer/src/app'), { recursive: true, encoding: 'utf8' }).filter((x) => x.endsWith('.ts.txt'))) {
      fs.renameSync(path.join(dir, 'apps/viewer/src/app', f), path.join(dir, 'apps/viewer/src/app', f.slice(0, -4)));
    }
    fs.cpSync(path.join(fixture, 'catalogs'), path.join(dir, 'apps/viewer/figcraft'), { recursive: true });
    out = path.join(dir, 'out/app.figcraft');
    options = {
      workspaceRoot: dir,
      config: parseConfig({ mode: 'application', docName: 'viewer', designFile: 'out/app.figcraft', kit, rootSelector: 'ed-root', routes: 'src/app/app.routes.ts', sourceRoot: 'src/app', annotations: false }),
      projects: [{ name: 'viewer', root: 'apps/viewer', packageName: 'viewer' }],
      forge: { kind: 'none' },
    };
    await buildProject(options);
  }, 120000);
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('stamps the generated layers: no change in a fresh build, no mark on pages, instances or hand pages', () => {
    const nodes = nodesOf();
    const marked = Object.values(nodes).filter((n) => n.plugin_data?.['fcGenerated']);
    expect(marked.length).toBeGreaterThan(20);
    expect(marked.filter((n) => n.type === 'page' || n.type === 'instance')).toEqual([]);
    expect(detectChanges({ nodes })).toEqual([]);
  });

  it('detects an edit, refuses the rebuild, and with keepDesignChanges keeps the edit and the hand-drawn frame', async () => {
    const cli = createFigcraftCli({ scriptsDir: path.join(dir, 'edit-scripts') });
    const before = nodesOf();
    const card = byKey(before, 'viewer/CardComponent');
    expect(card).toBeDefined();
    const width = (card?.['width'] as number) + 10;
    const thirdParty = Object.values(before).find((n) => n.type === 'page' && n.name === 'Third-party');
    const pageIndex = (readFigcraftDoc<{ pages: string[] }>(out).pages).indexOf(thirdParty?.id as string);
    await cli.run(
      [
        { command: 'node.set', params: { ids: [Number(card?.id)], props: { width } } },
        { command: 'page.select', params: { index: pageIndex } },
        { command: 'node.create', params: { type: 'frame', x: 0, y: 0, width: 50, height: 50, name: 'by hand', select: false } },
      ],
      { in: out, out, label: 'edit' },
    );

    // the edit is a design change, the hand-drawn frame is not
    const edited = detectChanges({ nodes: nodesOf() });
    expect(edited.map((c) => [c.nodeId, c.property, c.newValue])).toEqual([[card?.id, 'width', width]]);

    // refuses, leaves the file alone
    const bytes = fs.readFileSync(out);
    const error = await buildProject(options).catch((e) => e);
    expect(error).toBeInstanceOf(DesignChangesError);
    expect(error.message).toContain('width');
    expect(fs.readFileSync(out).equals(bytes)).toBe(true);

    // keeps the edit and reports it
    const result = await buildProject({ ...options, keepDesignChanges: true });
    expect(result.designChanges.kept.map((c) => [c.property, c.newValue])).toEqual([['width', width]]);
    expect(result.designChanges.dropped).toEqual([]);
    const after = nodesOf();
    expect(byKey(after, 'viewer/CardComponent')?.['width']).toBe(width);
    expect(detectChanges({ nodes: after }).map((c) => [c.nodeId, c.property])).toEqual([[byKey(after, 'viewer/CardComponent')?.id, 'width']]);
    const hand = Object.values(after).find((n) => n.name === 'by hand');
    expect(hand?.plugin_data?.['fcGenerated']).toBeUndefined();
    expect(Object.values(after).find((n) => n.type === 'page' && n.name === 'Third-party')?.children).toContain(hand?.id);
  }, 180000);

  it('detects a deleted generated layer and a layer drawn into a generated container, refuses the rebuild, and with keepDesignChanges re-applies both', async () => {
    const cli = createFigcraftCli({ scriptsDir: path.join(dir, 'struct-scripts') });
    // a clean base: the previous test may have left an edit
    await buildProject({ ...options, keepDesignChanges: true });
    const before = nodesOf();
    expect(detectChanges({ nodes: before }).filter(isStructural)).toEqual([]);
    const isMarked = (n?: DocNodes[string]) => n?.plugin_data?.['fcGenerated'] !== undefined;
    const parentOf = (n: DocNodes[string]) => before[String(n.parent)];
    // a generated text in a generated frame that has other children, and another generated frame to draw into
    const victim = Object.values(before).find((n) => n.type === 'text' && isMarked(n) && parentOf(n)?.type === 'frame' && isMarked(parentOf(n)) && (parentOf(n)?.children?.length ?? 0) > 1);
    expect(victim).toBeDefined();
    const container = parentOf(victim as DocNodes[string]);
    const target = Object.values(before).find((n) => n.type === 'frame' && isMarked(n) && n.id !== container.id && Array.isArray(n.children));
    expect(target).toBeDefined();
    await cli.run(
      [
        { command: 'edit.delete', params: { ids: [Number(victim?.id)] } },
        { command: 'node.create', params: { type: 'frame', parent: Number(target?.id), x: 1, y: 1, width: 7, height: 7, name: 'hand note', select: false } },
      ],
      { in: out, out, label: 'structural-edit' },
    );

    const edited = detectChanges({ nodes: nodesOf() }).filter(isStructural);
    expect(edited.map((c) => [c.property, c.name]).sort()).toEqual([['added', 'hand note'], ['deleted', victim?.name]].sort());

    // refuses, leaves the file alone
    const bytes = fs.readFileSync(out);
    const error = await buildProject(options).catch((e) => e);
    expect(error).toBeInstanceOf(DesignChangesError);
    expect(error.message).toContain('deleted');
    expect(error.message).toContain('added');
    expect(fs.readFileSync(out).equals(bytes)).toBe(true);

    // keeps both: the note is back in the rebuilt container, the label stays deleted
    const result = await buildProject({ ...options, keepDesignChanges: true });
    // (deleting a layer of an auto layout also re-flows its siblings: those property changes are kept as well)
    expect(result.designChanges.kept.filter(isStructural).map((c) => c.property).sort()).toEqual(['added', 'deleted']);
    expect(result.designChanges.dropped).toEqual([]);
    const after = nodesOf();
    const note = Object.values(after).find((n) => n.name === 'hand note');
    expect(note?.parent).toBe(target?.id);
    expect(note?.plugin_data?.['fcGenerated']).toBeUndefined();
    expect(after[String(container.id)]?.children?.map((c) => after[String(c)]?.name)).not.toContain(victim?.name);
    expect(detectChanges({ nodes: after }).filter(isStructural).map((c) => [c.property, c.name]).sort()).toEqual([['added', 'hand note'], ['deleted', victim?.name]].sort());
  }, 240000);

  it('keeps a frame drawn directly on a generated page through a plain rebuild, below the generated content', async () => {
    const cli = createFigcraftCli({ scriptsDir: path.join(dir, 'frame-scripts') });
    await buildProject({ ...options, keepDesignChanges: true });
    const before = readFigcraftDoc<{ pages: string[]; nodes: DocNodes }>(out);
    const page = Object.values(before.nodes).find((n) => n.type === 'page' && n.name === 'Components');
    expect(page).toBeDefined();
    const pageIndex = before.pages.map(String).indexOf(String(page?.id));
    await cli.run(
      [
        { command: 'page.select', params: { index: pageIndex } },
        { command: 'node.create', params: { type: 'frame', x: 0, y: 0, width: 120, height: 60, name: 'page sketch', select: false } },
      ],
      { in: out, out, label: 'page-frame' },
    );
    // a frame on a generated page is no design change: nothing to refuse, nothing to keep
    expect(detectChanges({ nodes: nodesOf() }).filter((c) => c.name === 'page sketch')).toEqual([]);

    const rebuilt = await buildProject({ ...options, keepDesignChanges: true });
    expect(rebuilt.report.handPages?.frames).toEqual(['Components / page sketch']);
    const after = nodesOf();
    const sketch = Object.values(after).find((n) => n.name === 'page sketch');
    const pageAfter = Object.values(after).find((n) => n.type === 'page' && n.name === 'Components');
    expect(sketch?.parent).toBe(pageAfter?.id);
    expect(pageAfter?.children).toContain(sketch?.id);
    const generated = (pageAfter?.children ?? []).map((c) => after[String(c)]).filter((n) => n && n.name !== 'page sketch');
    const bottom = Math.max(...generated.map((n) => ((n['transform'] as number[] | undefined)?.[5] ?? 0) + ((n['height'] as number | undefined) ?? 0)));
    expect((sketch?.['transform'] as number[])[5]).toBeGreaterThanOrEqual(bottom);
    // still no design change, and a third build leaves it where it is
    expect(detectChanges({ nodes: after }).filter((c) => c.name === 'page sketch')).toEqual([]);
    const y = (sketch?.['transform'] as number[])[5];
    await buildProject({ ...options, keepDesignChanges: true });
    expect((Object.values(nodesOf()).find((n) => n.name === 'page sketch')?.['transform'] as number[])[5]).toBe(y);
  }, 240000);
});
