import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { JsonValue } from '../io/figcraft-cli';
import { hasZipTools, pack } from '../io/zip';
import { arrangeLibraryPage, bindSvgColors } from './post-process';
import { FakeFigcraftCli, testContext } from './testing';
import type { PostProcessContext, SvgJob } from './types';

const job = (extra: Partial<SvgJob> & { id: number } & Record<string, unknown>): SvgJob & { id: number } => ({
  ref: 'r1',
  owner: 'Icon',
  markup: '<svg><path style="fill:#000000"/></svg>',
  dark: ['rgb(255, 255, 255)'],
  decl: ['var(--mat-sys-on-surface)'],
  current: undefined,
  ...extra,
});

const contextOf = (cli: FakeFigcraftCli, svgs: (SvgJob & { id: number })[], bc = testContext()): PostProcessContext => ({ bc, file: '/tmp/x.figcraft', cli, pages: [], svgs, variantIds: new Map() });

describe('bindSvgColors', () => {
  const colors = (color: string, targets: string[] = ['a', 'b']) => ({ colors: [{ paint: { type: 'solid', color }, targets }] });

  it('does nothing without svg layers', async () => {
    const cli = new FakeFigcraftCli();
    await bindSvgColors.run(contextOf(cli, []));
    expect(cli.runs).toEqual([]);
  });

  it('reads the colours back and binds the ones a token renders to the variable', async () => {
    const cli = new FakeFigcraftCli({ respond: (step) => (step.command === 'selection.colors' ? colors('#000000') : undefined) });
    await bindSvgColors.run(contextOf(cli, [job({ id: 7 })]));
    expect(cli.runs).toHaveLength(2);
    expect(cli.runs[0]).toEqual({ script: [{ command: 'selection.colors', params: { ids: [7] } }], opts: { in: '/tmp/x.figcraft', label: 'svg-colors' } });
    expect(cli.runs[1].script).toEqual([
      { command: 'library.importVariable', params: { library: 'kit', variable: 'color/mat-sys-on-surface' } },
      { command: 'selection.bindColorVariable', params: { targets: ['a', 'b'], variable: 'color/mat-sys-on-surface' } },
    ]);
    expect(cli.runs[1].opts).toEqual({ in: '/tmp/x.figcraft', out: '/tmp/x.figcraft', label: 'svg-bind' });
  });

  it('reads colours given as channels, and a colour that matches nothing stays literal and is reported', async () => {
    const cli = new FakeFigcraftCli({
      respond: (step) => (step.command === 'selection.colors' ? { colors: [{ paint: { type: 'solid', color: { r: 18 / 255, g: 52 / 255, b: 86 / 255, a: 1 } }, targets: ['t'] }] } : undefined),
    });
    const bc = testContext();
    await bindSvgColors.run(contextOf(cli, [job({ id: 1, markup: '<svg><path style="fill:#123456"/></svg>', dark: [null], decl: [null] })], bc));
    expect(cli.runs).toHaveLength(1);
    expect([...bc.report.rawColors['Icon']]).toEqual(['#123456']);
  });

  it('ignores gradients and paints without a solid colour', async () => {
    const cli = new FakeFigcraftCli({ respond: (step) => (step.command === 'selection.colors' ? ({ colors: [{ paint: { type: 'gradient' }, targets: ['t'] }, {}] } as JsonValue) : undefined) });
    await bindSvgColors.run(contextOf(cli, [job({ id: 1 })]));
    expect(cli.runs).toHaveLength(1);
  });

  it('uses the colour of the element for currentColor', async () => {
    const cli = new FakeFigcraftCli({ respond: (step) => (step.command === 'selection.colors' ? colors('#000000') : undefined) });
    await bindSvgColors.run(contextOf(cli, [job({ id: 1, decl: ['currentColor'], current: 'var(--mat-sys-on-surface)' })]));
    expect(cli.runs[1].script[1].params).toEqual({ targets: ['a', 'b'], variable: 'color/mat-sys-on-surface' });
  });
});

const describeIfZip = hasZipTools() ? describe : describe.skip;
describeIfZip('arrangeLibraryPage', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-arrange-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const fileWith = (nodes: Record<string, unknown>): string => {
    const src = path.join(dir, 'src');
    fs.mkdirSync(src, { recursive: true });
    fs.writeFileSync(path.join(src, 'document.json'), JSON.stringify({ nodes }));
    const file = path.join(dir, 'x.figcraft');
    pack(src, file);
    return file;
  };

  it('lays the imported kit components out in rows by name, 80px apart, wrapping at 2400', async () => {
    const file = fileWith({
      p: { id: 'p', type: 'page', name: 'Library components', children: ['c', 'a', 'b'] },
      a: { id: 'a', name: 'a', width: 1000, height: 50 },
      b: { id: 'b', name: 'b', width: 1000, height: 70 },
      c: { id: 'c', name: 'c', width: 600, height: 20 },
    });
    const cli = new FakeFigcraftCli();
    await arrangeLibraryPage(cli, file);
    expect(cli.runs).toHaveLength(1);
    expect(cli.runs[0].script).toEqual([
      { command: 'node.set', params: { ids: ['a'], props: { x: 0, y: 0 } } },
      { command: 'node.set', params: { ids: ['b'], props: { x: 1080, y: 0 } } },
      { command: 'node.set', params: { ids: ['c'], props: { x: 0, y: 150 } } },
    ]);
    expect(cli.runs[0].opts).toEqual({ in: file, out: file, label: 'library-arrange' });
  });

  it('warns instead of failing when this FigCraft refuses to move library copies', async () => {
    const file = fileWith({
      p: { id: 'p', type: 'page', name: 'Library components', children: ['a'] },
      a: { id: 'a', name: 'a', width: 10, height: 10 },
    });
    const cli = new FakeFigcraftCli({ failOn: { 'node.set': "library components can't be edited in this file" } });
    const warnings: string[] = [];
    await expect(arrangeLibraryPage(cli, file, (m) => warnings.push(m))).resolves.toBeUndefined();
    expect(warnings).toEqual([expect.stringContaining("Library components page was not arranged")]);
  });

  it('does nothing without the page', async () => {
    const cli = new FakeFigcraftCli();
    await arrangeLibraryPage(cli, fileWith({ p: { id: 'p', type: 'page', name: 'Other', children: [] } }));
    expect(cli.runs).toEqual([]);
  });
});
