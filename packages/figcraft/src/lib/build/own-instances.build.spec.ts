import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { CaptureIndex } from '../capture/cache-types';
import { parseConfig } from '../config/config';
import { hasZipTools, pack } from '../io/zip';
import { buildProject } from './build';
import { FakeFigcraftCli, tinyTheme } from './testing';
import type { BuildOptions } from './types';

const describeIfZip = hasZipTools() ? describe : describe.skip;
const project = { name: 'ui', root: 'libs/ui', packageName: '@x/ui' };

const entry = (className: string, selector: string) => ({
  className,
  title: className,
  kind: 'component' as const,
  selector,
  source: `libs/ui/src/lib/${className}.ts`,
  sections: [],
  description: '',
  parts: [],
  states: [],
  variants: [{ index: 0, name: 'Default', description: null, template: `<${selector}></${selector}>`, inputs: null }],
  captures: [{ key: '0', variant: 0, state: null, width: 120, height: 40 }],
});
const txt = (id: string, characters: string) => ({ type: 'text', fcId: id, name: 'span', x: 0, y: 0, width: 40, height: 16, characters, color: { r: 0, g: 0, b: 0, a: 1 }, fontFamily: 'Roboto', fontSize: 14, fontWeight: 400, lineHeight: 20 });
const tree = (children: unknown[]) => ({ tree: { width: 120, height: 40, children }, dark: {}, decl: {} });
// Inner draws a row with one text; its capture is rooted at its own host
const inner = (characters: string) => [{ type: 'frame', fcId: 'h', host: 'x-inner', name: 'x-inner', x: 0, y: 0, width: 120, height: 40, children: [{ type: 'frame', fcId: 'r', name: 'div.row', x: 0, y: 0, width: 120, height: 40, children: [txt('t', characters)] }] }];

describeIfZip('own components as instances (decision 6)', () => {
  let dir: string;
  const write = (index: CaptureIndex, captures: Record<string, unknown>) => {
    const cache = path.join(dir, 'tmp/figcraft-cache');
    fs.mkdirSync(path.join(cache, 'ui'), { recursive: true });
    fs.writeFileSync(path.join(cache, 'ui/index.json'), JSON.stringify(index));
    for (const [cls, data] of Object.entries(captures)) {
      fs.mkdirSync(path.join(cache, 'ui', cls), { recursive: true });
      fs.writeFileSync(path.join(cache, 'ui', cls, '0.json'), JSON.stringify(data));
    }
    fs.writeFileSync(path.join(cache, 'tokens.ui.json'), JSON.stringify(tinyTheme()));
  };
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-own-'));
    const kit = path.join(dir, 'kit-src');
    fs.mkdirSync(kit);
    const variables = ['surface', 'on-surface', 'surface-container', 'surface-container-low', 'on-surface-variant'].map((n) => ({ name: `color/mat-sys-${n}` }));
    fs.writeFileSync(path.join(kit, 'document.json'), JSON.stringify({ variables: { variables }, styles: [], nodes: {} }));
    fs.mkdirSync(path.join(dir, 'design'));
    pack(kit, path.join(dir, 'design/kit.figcraft'));
    fs.mkdirSync(path.join(dir, 'libs/ui'), { recursive: true });
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const run = async (config: Record<string, unknown> = {}) => {
    const cli = new FakeFigcraftCli({});
    const options = { workspaceRoot: dir, config: parseConfig({ mode: 'library', docName: 'lib', designFile: 'out/lib.figcraft', kit: 'design/kit.figcraft', ...config }), projects: [project], cli, forge: { kind: 'none' } } as BuildOptions;
    const result = await buildProject(options);
    return { result, cliRuns: cli.runs, steps: cli.runs[cli.runs.length - 2].script.length ? cli.runs.find((r) => r.opts.label === 'page-1')!.script : [] };
  };

  // Outer's capture contains a host of Inner (with another text); the class name sorts Outer before Inner on purpose
  const index = (): CaptureIndex => ({ project: 'ui', packageName: '@x/ui', root: 'libs/ui', capturedAt: '2026-01-01T00:00:00.000Z', entries: [entry('AOuter', 'x-outer'), entry('BInner', 'x-inner')] });
  const outerCapture = tree([{ type: 'frame', fcId: 'o', host: 'x-outer', name: 'x-outer', x: 0, y: 0, width: 120, height: 40, children: inner('Changed') }]);
  const innerCapture = tree(inner('Original'));

  it('draws the embedded component as an instance of its set (built first, size of the capture, differing text as override)', async () => {
    write(index(), { AOuter: outerCapture, BInner: innerCapture });
    const { result, steps, cliRuns } = await run();
    const names = steps.filter((s) => s.command === 'node.set' && s.params?.['props'] && (s.params['props'] as { name?: string }).name?.startsWith('x-')).map((s) => (s.params!['props'] as { name: string }).name);
    expect(steps.filter((s) => s.command === 'component.combineVariants')).toHaveLength(2);
    const instance = steps.find((s) => s.command === 'instance.create');
    expect(instance).toBeDefined();
    expect(instance!.params!['component']).toEqual({ $ref: expect.any(String) });
    // Inner is combined into a set before Outer's variant is drawn: the instance refers to a variant drawn earlier
    const firstCombine = steps.findIndex((s) => s.command === 'component.combineVariants');
    expect(steps.findIndex((s) => s.command === 'instance.create')).toBeGreaterThan(firstCombine - 1);
    expect(steps.some((s) => s.command === 'node.set' && (s.params as { props?: { width?: number; name?: string } }).props?.name === 'x-inner')).toBe(true);
    // the text is changed after the pages, by the text the variant shows
    expect(cliRuns.some((r) => r.opts.label === 'own-texts-find' && JSON.stringify(r.script).includes('"text":"Original"'))).toBe(true);
    expect(names.length).toBeGreaterThan(0);
    expect(result.report.ownInstances).toMatchObject({ instances: 1, mismatches: [], layerCopies: [] });
  });

  it('draws layers when ownInstances is off (the old pipeline)', async () => {
    write(index(), { AOuter: outerCapture, BInner: innerCapture });
    const { steps, result } = await run({ ownInstances: false });
    expect(steps.some((s) => s.command === 'instance.create')).toBe(false);
    expect(result.report.ownInstances).toBeUndefined();
  });

  it('reports components that embed each other as an error', async () => {
    const cyc = tree([{ type: 'frame', fcId: 'o', host: 'x-outer', name: 'x-outer', x: 0, y: 0, width: 120, height: 40, children: [{ type: 'frame', fcId: 'i', host: 'x-inner', name: 'x-inner', x: 0, y: 0, width: 10, height: 10, children: [] }] }]);
    const cyc2 = tree([{ type: 'frame', fcId: 'o', host: 'x-inner', name: 'x-inner', x: 0, y: 0, width: 120, height: 40, children: [{ type: 'frame', fcId: 'i', host: 'x-outer', name: 'x-outer', x: 0, y: 0, width: 10, height: 10, children: [] }] }]);
    write(index(), { AOuter: cyc, BInner: cyc2 });
    await expect(run()).rejects.toThrow(/embed each other/);
  });

  it('adds a derived variant to the set of the embedded component when no showcase variant fits the usage, and instances it', async () => {
    // Outer shows Inner at another width and with another structure than Inner's only showcase variant
    const wide = tree([{ type: 'frame', fcId: 'o', host: 'x-outer', name: 'x-outer', x: 0, y: 0, width: 400, height: 40, children: [{ type: 'frame', fcId: 'h', host: 'x-inner', name: 'x-inner', x: 0, y: 0, width: 300, height: 40, children: [{ type: 'frame', fcId: 'a', name: 'div.stack', x: 0, y: 0, width: 300, height: 20, children: [txt('t1', 'One'), txt('t2', 'Two')] }, { type: 'frame', fcId: 'b', name: 'div.more', x: 0, y: 20, width: 300, height: 20, children: [txt('t3', 'Three')] }] }] }]);
    write(index(), { AOuter: wide, BInner: innerCapture });
    const { result, steps } = await run();
    expect(result.report.ownInstances?.derived).toHaveLength(1);
    expect(result.report.ownInstances?.derived[0]).toMatch(/BInner\/derived-[0-9a-f]{8} \(AOuter 0, 1 use/);
    // the set of Inner holds two variants (the showcase one and the derived one), and the instance targets the derived one
    expect(steps.filter((s) => s.command === 'node.set' && JSON.stringify(s.params).includes('"derived"')).length).toBeGreaterThan(0);
    expect(steps.filter((s) => s.command === 'instance.create')).toHaveLength(1);
    expect(result.report.ownInstances).toMatchObject({ mismatches: [], layerCopies: [] });
  });

  it('adds no derived variant when a showcase variant fits (same structure, same width)', async () => {
    write(index(), { AOuter: outerCapture, BInner: innerCapture });
    const { result } = await run();
    expect(result.report.ownInstances?.derived ?? []).toEqual([]);
  });
});
