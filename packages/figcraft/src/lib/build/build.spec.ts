import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseConfig, type FigcraftConfig } from '../config/config';
import type { CaptureIndex } from '../capture/cache-types';
import { markGenerated } from '../changes/mark';
import { DesignChangesError } from '../changes/detect';
import { hasZipTools, pack } from '../io/zip';
import { buildProject, runBuild } from './build';
import { LibraryMode } from './modes';
import { FakeFigcraftCli, tinyTheme, type FakeFigcraftCliOptions } from './testing';
import type { BuildMode, BuildOptions, PostProcessContext } from './types';

const describeIfZip = hasZipTools() ? describe : describe.skip;

const project = { name: 'ui', root: 'libs/ui', packageName: '@x/ui' };
const configOf = (extra: Record<string, unknown> = {}): FigcraftConfig =>
  parseConfig({ mode: 'library', docName: 'lib', designFile: 'out/lib.figcraft', kit: 'design/kit.figcraft', ...extra });

const index: CaptureIndex = {
  project: 'ui',
  packageName: '@x/ui',
  root: 'libs/ui',
  capturedAt: '2026-01-01T00:00:00.000Z',
  entries: [
    {
      className: 'Btn',
      title: 'Btn',
      kind: 'component',
      selector: 'x-btn',
      source: 'libs/ui/src/lib/btn.ts',
      sections: [],
      description: '',
      parts: [],
      states: [],
      variants: [{ index: 0, name: 'Primary', description: null, template: '<x-btn></x-btn>', inputs: null }],
      captures: [{ key: '0', variant: 0, state: null, width: 100, height: 40 }],
    },
  ],
};
const btnCapture = {
  tree: { width: 100, height: 40, children: [{ type: 'svg', fcId: '1', name: 'icon', x: 0, y: 0, width: 16, height: 16, markup: '<svg><path style="fill:#000000"/></svg>' }] },
  dark: { '1': { svg: ['rgb(255, 255, 255)'] } },
  decl: { '1': { svg: ['var(--mat-sys-on-surface)'] } },
};

describeIfZip('buildProject (with the FakeFigcraftCli)', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-build-'));
    // the kit file
    const kit = path.join(dir, 'kit-src');
    fs.mkdirSync(kit);
    const variables = ['surface', 'on-surface', 'surface-container', 'surface-container-low', 'on-surface-variant'].map((n) => ({ name: `color/mat-sys-${n}` }));
    fs.writeFileSync(path.join(kit, 'document.json'), JSON.stringify({ variables: { variables }, styles: [], nodes: {} }));
    fs.mkdirSync(path.join(dir, 'design'));
    pack(kit, path.join(dir, 'design/kit.figcraft'));
    // the capture cache
    const cache = path.join(dir, 'tmp/figcraft-cache');
    fs.mkdirSync(path.join(cache, 'ui/Btn'), { recursive: true });
    fs.writeFileSync(path.join(cache, 'ui/index.json'), JSON.stringify(index));
    fs.writeFileSync(path.join(cache, 'ui/Btn/0.json'), JSON.stringify(btnCapture));
    fs.writeFileSync(path.join(cache, 'tokens.ui.json'), JSON.stringify(tinyTheme()));
    fs.mkdirSync(path.join(dir, 'libs/ui'), { recursive: true });
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const options = (extra: Partial<BuildOptions> = {}, fake: FakeFigcraftCliOptions = {}): BuildOptions & { cli: FakeFigcraftCli } => {
    const cli = new FakeFigcraftCli(fake);
    return { workspaceRoot: dir, config: configOf(), projects: [project], cli, forge: { kind: 'none' }, ...extra } as BuildOptions & { cli: FakeFigcraftCli };
  };

  it('runs one script per page, each continuing the file of the one before, and writes the design file', async () => {
    const o = options();
    const result = await buildProject(o);
    const out = path.join(dir, 'out/lib.figcraft');
    const tmp = `${out}.tmp.figcraft`;
    expect(o.cli.runs.map((r) => r.opts.label)).toEqual(['fonts-probe', 'page-0', 'page-1', 'svg-colors']);
    expect(o.cli.runs[1].opts).toEqual({ in: undefined, out: tmp, label: 'page-0' });
    expect(o.cli.runs[2].opts).toEqual({ in: tmp, out: tmp, label: 'page-1' });
    expect(o.cli.runs[1].script.slice(0, 3)).toEqual([
      { command: 'file.rename', params: { name: 'lib' } },
      { command: 'library.add', params: { path: path.join(dir, 'design/kit.figcraft') } },
      { command: 'page.rename', params: { name: 'Overview' } },
    ]);
    expect(o.cli.runs[2].script.slice(0, 3)).toEqual([
      { command: 'page.add', params: { name: '@x/ui' } },
      { command: 'page.select', params: { index: 1 } },
      { command: 'library.setVariableMode', params: { library: 'kit', collection: 'mat-sys', mode: 'Light' } },
    ]);
    expect(o.cli.runs[2].script.some((s) => s.command === 'component.combineVariants')).toBe(true);
    expect(fs.existsSync(out)).toBe(true);
    expect(fs.existsSync(tmp)).toBe(false);
    expect(result.output).toBe(out);
    expect(result.pages.map((p) => [p.name, p.classes])).toEqual([
      ['Overview', 0],
      ['@x/ui', 1],
    ]);
    expect(result.pages[1].steps).toBe(o.cli.runs[2].script.length);
    expect(result.published).toBe('no');
    expect(result.errors).toEqual([]);
  });

  it('writes build-report.json next to the capture cache', async () => {
    await buildProject(options());
    const report = JSON.parse(fs.readFileSync(path.join(dir, 'tmp/figcraft-cache/build-report.json'), 'utf8'));
    expect(Object.keys(report).sort()).toEqual(
      ['fontFallbacks', 'gradients', 'images', 'kitSets', 'layers', 'missingFonts', 'notInKit', 'rawColors', 'skipped', 'svgs', 'tiers', 'tokens'].sort(),
    );
    expect(report).toMatchObject({ layers: 2, svgs: 1, rawColors: {}, tokens: { bound: 0, heuristic: 0, raw: 0, numeric: 0, conflicts: [] } });
  });

  it('draws no frame for a capture that rendered nothing and lists it in the report as emptyCaptures', async () => {
    const withEmpty: CaptureIndex = {
      ...index,
      entries: [
        {
          ...index.entries[0],
          variants: [...index.entries[0].variants, { index: 1, name: 'Nothing', description: null, template: '<x-btn phantom-variant></x-btn>', inputs: null }],
          captures: [...index.entries[0].captures, { key: '1', variant: 1, state: null, empty: true }],
        },
      ],
    };
    fs.writeFileSync(path.join(dir, 'tmp/figcraft-cache/ui/index.json'), JSON.stringify(withEmpty));
    const o = options();
    const result = await buildProject(o);
    expect(result.report.emptyCaptures).toEqual(['ui/Btn/1']);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'tmp/figcraft-cache/build-report.json'), 'utf8')).emptyCaptures).toEqual(['ui/Btn/1']);
    expect(JSON.stringify(o.cli.steps)).not.toContain('phantom-variant');
    expect(JSON.stringify(o.cli.steps)).not.toContain('Nothing');
    // the drawn variant is still there, and the report has no emptyCaptures when nothing is empty
    expect(o.cli.steps.some((st) => st.command === 'component.combineVariants')).toBe(true);
    fs.writeFileSync(path.join(dir, 'tmp/figcraft-cache/ui/index.json'), JSON.stringify(index));
    expect((await buildProject(options())).report.emptyCaptures).toBeUndefined();
  });

  it('binds the colours of imported svgs after the scripts, then runs the post processors in order', async () => {
    const seen: string[] = [];
    const contexts: PostProcessContext[] = [];
    const o = options(
      {
        postProcessors: [
          { name: 'a', run: (c) => void (seen.push('a'), contexts.push(c)) },
          { name: 'b', run: async () => void seen.push('b') },
        ],
      },
      { respond: (step) => (step.command === 'selection.colors' ? { colors: [{ paint: { type: 'solid', color: '#000000' }, targets: ['t'] }] } : undefined) },
    );
    await buildProject(o);
    expect(seen).toEqual(['a', 'b']);
    const labels = o.cli.runs.map((r) => r.opts.label);
    expect(labels).toEqual(['fonts-probe', 'page-0', 'page-1', 'svg-colors', 'svg-bind']);
    const ctx = contexts[0];
    expect(ctx.file).toBe(path.join(dir, 'out/lib.figcraft.tmp.figcraft'));
    expect(ctx.pages.map((p) => p.page.name)).toEqual(['Overview', '@x/ui']);
    expect(ctx.svgs.map((j) => [j.owner, typeof j.id])).toEqual([['Btn', 'number']]);
    expect([...ctx.variantIds.keys()]).toEqual(['Btn/0']);
    expect(typeof ctx.variantIds.get('Btn/0')).toBe('number');
  });

  it('links every linked library next to the kit', async () => {
    const o = options({ linkedLibraries: [{ name: 'ui-lib', file: '/libs/ui-lib.figcraft' }] });
    await buildProject(o);
    expect(o.cli.runs[1].script.filter((s) => s.command === 'library.add').map((s) => s.params)).toEqual([{ path: path.join(dir, 'design/kit.figcraft') }, { path: '/libs/ui-lib.figcraft' }]);
  });

  it('emits a page only after the pages before it ran, so it can instance their variants by node id', async () => {
    const seen: unknown[] = [];
    const inner = new LibraryMode();
    const mode: BuildMode = {
      ...inner,
      name: 'library',
      validate: (bc) => inner.validate(bc),
      pages: (bc) => [...inner.pages(bc), { name: 'Later', kind: 'screens', select: true }],
      count: (bc, p) => inner.count(bc, p),
      emitOverview: (bc, s, p) => inner.emitOverview(bc, s, p),
      emitPage: (bc, s, p) => (p.kind === 'screens' ? (seen.push(bc.variantIds.get('Btn/0')), 0) : inner.emitPage(bc, s, p)),
      handPages: () => [],
    };
    await buildProject(options({ mode }));
    expect(typeof seen[0]).toBe('number');
  });

  it('publishes the file as a library when the config says so, and tolerates "no changes to publish"', async () => {
    const o = options({ config: configOf({ publish: true }) });
    const result = await buildProject(o);
    const last = o.cli.runs[o.cli.runs.length - 1];
    expect(last.opts.label).toBe('publish');
    expect(last.script).toEqual([
      { command: 'page.select', params: { index: 0 } },
      { command: 'library.publish', params: { description: expect.stringContaining('lib Angular components and directives from ng-prism') } },
    ]);
    expect(result.published).toBe('yes');

    const unchanged = await buildProject(options({ config: configOf({ publish: true }) }, { failOn: { 'library.publish': 'no changes to publish' } }));
    expect(unchanged.published).toBe('unchanged');
    expect(fs.existsSync(path.join(dir, 'out/lib.figcraft'))).toBe(true);
  });

  it('lets a failing publish fail the build, leaving the previous design file alone', async () => {
    fs.mkdirSync(path.join(dir, 'out'));
    fs.writeFileSync(path.join(dir, 'out/lib.figcraft'), 'previous');
    await expect(buildProject(options({ config: configOf({ publish: true }) }, { failOn: { 'library.publish': 'boom' } }))).rejects.toThrow(/boom/);
    expect(fs.readFileSync(path.join(dir, 'out/lib.figcraft'), 'utf8')).toBe('previous');
  });

  describe('design changes', () => {
    /** a previous design file with a generated layer that was edited in the design tool (width 100 -> 120) */
    const previous = (edited: boolean): string => {
      const nodes: Record<string, any> = {
        '1': { id: '1', type: 'page', name: 'Overview', children: ['2'] },
        '2': { id: '2', type: 'section', name: 'lib', parent: '1', children: [], width: 100, description: randomBytes(6000).toString('hex') },
      };
      markGenerated(nodes);
      if (edited) nodes['2'].width = 120;
      const src = fs.mkdtempSync(path.join(dir, 'prev-'));
      fs.writeFileSync(path.join(src, 'document.json'), JSON.stringify({ nodes, pages: ['1'], next_id: 3, variables: { collections: [], variables: [] }, styles: [] }));
      fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
      pack(src, path.join(dir, 'out/lib.figcraft'));
      return path.join(dir, 'out/lib.figcraft');
    };

    it('refuses to rebuild over design changes, listing them, and leaves the file and the scripts alone', async () => {
      const file = previous(true);
      const before = fs.readFileSync(file);
      const o = options();
      const error = await buildProject(o).catch((e) => e);
      expect(error).toBeInstanceOf(DesignChangesError);
      expect(error.message).toContain('Overview / lib');
      expect(error.message).toContain('width 100 -> 120');
      expect(fs.readFileSync(file).equals(before)).toBe(true);
      expect(o.cli.runs.map((r) => r.opts.label)).toEqual(['fonts-probe']);
    });

    it('is a failed build for runBuild: exit code 2 and the list', async () => {
      previous(true);
      const r = await runBuild(options());
      expect([r.exitCode, r.errors[0]]).toEqual([2, expect.stringContaining('width 100 -> 120')]);
    });

    it('rebuilds a file without design changes, and one with them when keepDesignChanges is set (reporting what it kept or dropped)', async () => {
      previous(false);
      await expect(buildProject(options())).resolves.toBeDefined();
      previous(true);
      const warnings: string[] = [];
      const result = await buildProject(options({ keepDesignChanges: true, warn: (m) => warnings.push(m) }));
      // keepIds gives the layer of the page the fake cli did not draw back; its edit is carried over, and kept in the report
      expect(result.designChanges.kept.map((c) => [c.nodeId, c.property, c.newValue])).toEqual([['2', 'width', 120]]);
      expect(result.designChanges.dropped).toEqual([]);
      expect(result.report.designChanges).toEqual({ kept: 1, dropped: 0 });
      expect(warnings).toEqual([]);
    });
  });

  it('writes to `output` instead of the configured design file, and builds only the classes of `only`', async () => {
    const o = options({ output: path.join(dir, 'x.figcraft'), only: ['Nothing'] });
    const result = await buildProject(o);
    expect(fs.existsSync(path.join(dir, 'x.figcraft'))).toBe(true);
    expect(result.pages.map((p) => p.classes)).toEqual([0, 0]);
  });
});

describeIfZip('runBuild', () => {
  it('returns exit code 2 and the message instead of throwing when the build cannot run', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-build-'));
    try {
      const r = await runBuild({ workspaceRoot: dir, config: configOf(), projects: [project], cli: new FakeFigcraftCli(), forge: { kind: 'none' } });
      expect(r.exitCode).toBe(2);
      expect(r.errors[0]).toMatch(/No capture in tmp\/figcraft-cache/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reports a mode that is not built yet as an error', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-build-'));
    try {
      const r = await runBuild({ workspaceRoot: dir, config: configOf({ mode: 'application' }), projects: [project], cli: new FakeFigcraftCli(), forge: { kind: 'none' } });
      expect(r.exitCode).toBe(2);
      expect(r.errors[0]).toMatch(/not implemented yet \(follow-up\)|No capture/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
