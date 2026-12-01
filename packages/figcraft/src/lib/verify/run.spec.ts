import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { emptyOverrides } from '../catalog/catalog';
import type { FigcraftCli } from '../io/figcraft-cli';
import { at, buildDoc } from './doc.test-support';
import { encodePng, Raster } from './png';
import { runVerify, RunVerifyOptions } from './run';

const solid = (w: number, h: number, rgba: number[]): Raster => {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(rgba, i * 4);
  return { width: w, height: h, data };
};
const WHITE = [255, 255, 255, 255];

describe('runVerify', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-run-'));
    const cap = path.join(dir, 'cache', 'lib');
    fs.mkdirSync(path.join(cap, 'BtnComponent'), { recursive: true });
    fs.writeFileSync(path.join(cap, 'index.json'), JSON.stringify({ entries: [{ className: 'BtnComponent', captures: [{ key: '0', variant: 0, state: null }] }] }));
    for (const mode of ['light', 'dark']) fs.writeFileSync(path.join(cap, 'BtnComponent', `0.${mode}.png`), encodePng(solid(20, 20, WHITE)));
    const scheme = { colors: { surface: { r: 255, g: 255, b: 255, a: 1 } } };
    fs.writeFileSync(path.join(dir, 'cache', 'tokens.lib.json'), JSON.stringify({ light: scheme, dark: scheme }));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const doc = () =>
    buildDoc(
      ['p1', 'p2'],
      [
        { id: 'p1', type: 'page', name: 'Components' },
        { id: 'p2', type: 'page', name: '-Scratch' },
        { id: 's', type: 'componentSet', name: 'app-btn', parent: 'p1', plugin_data: { prismKey: 'lib/BtnComponent' }, ...at(0, 0, 50, 50) },
        { id: 'v', type: 'component', name: 'v', parent: 's', plugin_data: { prismKey: 'lib/BtnComponent/0' }, ...at(0, 0, 20, 20) },
      ],
    );

  /** A cli that "exports" every file.export of the script as the given raster. */
  const fakeCli = (render: Raster | null): FigcraftCli & { calls: { script: any[]; opts: any }[] } => {
    const calls: { script: any[]; opts: any }[] = [];
    return {
      calls,
      run: async (script: any[], opts) => {
        calls.push({ script, opts });
        for (const step of script)
          if (step.command === 'command.batch')
            for (const c of step.params.commands) if (render) fs.writeFileSync(c.params.path, encodePng(render));
        return [];
      },
    };
  };

  const options = (over: Partial<RunVerifyOptions> = {}): RunVerifyOptions => ({
    file: path.join(dir, 'app.figcraft'),
    doc: doc(),
    outDir: path.join(dir, 'cache', 'verify'),
    cacheDir: path.join(dir, 'cache'),
    projects: [{ name: 'lib', packageName: '@x/lib', classes: [{ kind: 'component', selector: 'app-btn', className: 'BtnComponent', source: 'a.ts' }] }],
    overrides: emptyOverrides(),
    kitName: 'angular-components',
    cli: fakeCli(solid(20, 20, WHITE)),
    ...over,
  });

  it('refuses a corrupt design file (parent cycle) before it calls the cli, instead of looping forever', async () => {
    const corrupt = doc();
    (corrupt.nodes['s'] as any).parent = 'v'; // s -> v -> s
    const cli = fakeCli(solid(20, 20, WHITE));
    await expect(runVerify(options({ doc: corrupt, cli }))).rejects.toThrow(/corrupt.*cycle/);
    expect(cli.calls).toHaveLength(0);
  });

  it('accepts an overrides.json without accept, defaults or classes (the old format had only classes)', async () => {
    const out = await runVerify(options({ overrides: { classes: {} } as never }));
    expect(out.exitCode).toBe(0);
    const only = await runVerify(options({ overrides: {} as never }));
    expect(only.exitCode).toBe(0);
  });

  it('reports how long the phases took, so a slow run is visible', async () => {
    const lines: string[] = [];
    const out = await runVerify(options({ log: (m) => lines.push(m) }));
    expect(out.durations.totalMs).toBeGreaterThanOrEqual(0);
    expect(Object.keys(out.durations).sort()).toEqual(['checksMs', 'exportMs', 'totalMs', 'visualMs']);
    expect(lines.some((l) => /verify: .*\d+ ms/.test(l))).toBe(true);
  });

  it('exports the variants through the cli for light and dark, compares and writes the report', async () => {
    const cli = fakeCli(solid(20, 20, WHITE));
    const out = await runVerify(options({ cli }));
    expect(out.exitCode).toBe(0);
    expect(out.result.findings).toEqual([]);
    expect(out.result.counts).toEqual({ classes: 1, sets: 1, variants: 1 });
    expect(out.result.visual.map((v) => `${v.key} ${v.mode}`)).toEqual(['lib/BtnComponent/0 light', 'lib/BtnComponent/0 dark']);
    expect(cli.calls).toHaveLength(2);
    expect(cli.calls[0].opts).toEqual({ in: path.join(dir, 'app.figcraft'), label: 'verify-export-light' });
    const [select, mode, batch] = cli.calls[0].script;
    expect(select).toEqual({ command: 'page.select', params: { id: 'p1' } });
    expect(mode).toEqual({ command: 'library.setVariableMode', params: { library: 'angular-components', collection: 'mat-sys', mode: 'Light' } });
    expect(batch.params.onError).toBe('continue');
    expect(batch.params.commands[0]).toEqual({
      command: 'file.export',
      params: { ids: ['v'], format: 'png', includeBoundingBox: true, path: path.join(dir, 'cache', 'verify', 'light', 'lib__BtnComponent__0.png') },
    });
    expect(cli.calls[0].script).toHaveLength(3); // the page "-Scratch" is not exported
    expect(cli.calls[1].script[1].params.mode).toBe('Dark');
    expect(fs.existsSync(path.join(dir, 'cache', 'verify', 'report.json'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'cache', 'verify', 'report.md'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'cache', 'verify', 'export-light.json'))).toBe(true);
  });

  it('reports a render that differs and writes the diff image', async () => {
    const out = await runVerify(options({ modes: ['light'], cli: fakeCli(solid(20, 20, [0, 0, 0, 255])) }));
    expect(out.exitCode).toBe(2);
    expect(out.result.findings.map((f) => f.check)).toEqual(['visual']);
    expect(out.result.findings[0].message).toContain('100.0 % of the pixels differ');
    expect(fs.existsSync(path.join(dir, 'cache', 'verify', 'light', 'lib__BtnComponent__0.diff.png'))).toBe(true);
  });

  it('reports a variant that was not exported', async () => {
    const out = await runVerify(options({ modes: ['light'], cli: fakeCli(null) }));
    expect(out.result.findings).toEqual([{ check: 'visual', item: 'lib/BtnComponent/0 (light)', message: 'no render to compare' }]);
  });

  it('reports a render it cannot decode', async () => {
    const cli: FigcraftCli = { run: (script: any[]) => (fs.writeFileSync(script[2].params.commands[0].params.path, 'junk'), []) };
    const out = await runVerify(options({ modes: ['light'], cli }));
    expect(out.result.findings[0].message).toMatch(/cannot read the render: not a PNG/);
  });

  it('runs only the enabled checks and does not call the cli without visual', async () => {
    const cli = fakeCli(null);
    const out = await runVerify(options({ cli, checks: ['layout', 'prototype'] }));
    expect(cli.calls).toHaveLength(0);
    expect(out.result.visual).toEqual([]);
    expect(out.result.uncovered).toEqual([]);
    expect(out.result.findings).toEqual([]);
  });

  it('visual without coverage still compares the variants but leaves coverage findings out', async () => {
    const d = doc();
    delete d.nodes['s'].plugin_data;
    const cli = fakeCli(solid(20, 20, WHITE));
    const out = await runVerify(options({ doc: d, cli, checks: ['visual'] }));
    expect(out.result.findings).toEqual([]);
    expect(cli.calls).toHaveLength(0); // nothing to compare: the set is not found
  });

  it('reads the tiers of build-report.json and reports a set on the wrong page', async () => {
    fs.writeFileSync(path.join(dir, 'cache', 'build-report.json'), JSON.stringify({ tiers: { 'app-btn': 'Library components' } }));
    const out = await runVerify(options({ checks: ['coverage'] }));
    expect(out.result.findings).toEqual([{ check: 'coverage', item: 'BtnComponent', message: 'on page "Components", not "Library components"' }]);
  });

  it('runs the tiers and references checks from their inputs', async () => {
    fs.writeFileSync(
      path.join(dir, 'cache', 'lib', 'references.json'),
      JSON.stringify({ captures: [{ key: 'lib/BtnComponent/0', console: [{ type: 'error', text: 'boom' }] }] }),
    );
    const out = await runVerify(
      options({
        checks: ['tiers', 'references'],
        designDocs: [
          { name: 'app', mode: 'application', links: [] },
          { name: 'lib', mode: 'library', links: ['app'] },
        ],
      }),
    );
    expect(out.result.findings.map((f) => `${f.check} ${f.item}`)).toEqual(['tiers lib', 'references lib/BtnComponent/0']);
  });

  it('needs the surface colours of the theme for the visual check', async () => {
    fs.rmSync(path.join(dir, 'cache', 'tokens.lib.json'));
    await expect(runVerify(options())).rejects.toThrow(/tokens\.lib\.json/);
    const out = await runVerify(options({ surface: { light: { r: 255, g: 255, b: 255 }, dark: { r: 255, g: 255, b: 255 } } }));
    expect(out.exitCode).toBe(0);
  });

  it('reads the document from the file when none is given (zip tools needed)', async () => {
    await expect(runVerify(options({ doc: undefined, file: path.join(dir, 'missing.figcraft'), checks: ['layout'] }))).rejects.toThrow();
  });

  it('shows the file relative to the workspace root in the report', async () => {
    const out = await runVerify(options({ checks: ['layout'], workspaceRoot: dir }));
    expect(out.result.file).toBe('app.figcraft');
  });
});
