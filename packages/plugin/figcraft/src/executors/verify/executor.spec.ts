import { ExecutorContext } from '@nx/devkit';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

jest.mock('@rxap/figcraft', () => ({ ...jest.requireActual('@rxap/figcraft'), runVerify: jest.fn(), selectorClasses: jest.fn(() => []) }));
import { runVerify } from '@rxap/figcraft';
import verifyExecutor from './executor';

describe('verify executor', () => {
  let root: string;
  let context: ExecutorContext;
  const write = (f: string, v: object) => {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), JSON.stringify(v));
  };
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-verify-'));
    write('apps/a/figcraft/figcraft.json', { mode: 'application', docName: 'a', designFile: 'apps/a/a.figcraft', libraries: [{ name: 'kit', source: 'x' }] });
    write('apps/a/figcraft/overrides.json', { classes: {}, accept: [] });
    write('libs/l/figcraft/figcraft.json', { mode: 'library', docName: 'l', designFile: 'libs/l/l.figcraft' });
    context = {
      root,
      cwd: root,
      isVerbose: false,
      projectName: 'a',
      projectsConfigurations: { version: 2, projects: { a: { root: 'apps/a' }, l: { root: 'libs/l' } } },
      projectGraph: { nodes: {}, dependencies: { a: [{ source: 'a', target: 'l', type: 'static' }], l: [] } },
    } as unknown as ExecutorContext;
    (runVerify as jest.Mock).mockReset().mockResolvedValue({ exitCode: 0, result: { findings: [], counts: {} }, reports: { json: 'j', md: 'm' } });
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'error').mockImplementation();
  });
  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('verifies the design file of the project against the capture cache', async () => {
    expect(await verifyExecutor({}, context)).toEqual({ success: true });
    const call = (runVerify as jest.Mock).mock.calls[0][0];
    expect(call.file).toBe(path.join(root, 'apps/a/a.figcraft'));
    expect(call.cacheDir).toBe(path.join(root, 'tmp/figcraft-cache'));
    expect(call.outDir).toBe(path.join(root, 'tmp/figcraft-cache/verify'));
    expect(call.projects[0]).toMatchObject({ name: 'a' });
    expect(call.kitName).toBe('kit');
  });

  it('covers every library that shares the design file, not only the project itself', async () => {
    write('libs/m/figcraft/figcraft.json', { mode: 'library', docName: 'shared', designFile: 'libs/shared.figcraft' });
    write('libs/n/figcraft/figcraft.json', { mode: 'library', docName: 'shared', designFile: 'libs/shared.figcraft' });
    (context.projectsConfigurations.projects as any).m = { root: 'libs/m' };
    (context.projectsConfigurations.projects as any).n = { root: 'libs/n' };
    context = { ...context, projectName: 'm' } as ExecutorContext;
    await verifyExecutor({}, context);
    expect((runVerify as jest.Mock).mock.calls[0][0].projects.map((p: any) => p.name)).toEqual(['m', 'n']);
  });

  it('describes all design files of the workspace for the tiers check', async () => {
    await verifyExecutor({}, context);
    const docs = (runVerify as jest.Mock).mock.calls[0][0].designDocs;
    expect(docs).toEqual(expect.arrayContaining([
      { name: 'a', mode: 'application', links: expect.arrayContaining(['l', 'kit']) },
      { name: 'l', mode: 'library', links: [] },
    ]));
  });

  it('passes checks, modes and report options', async () => {
    await verifyExecutor({ checks: ['layout'], modes: ['light'], report: 'tmp/r' }, context);
    expect((runVerify as jest.Mock).mock.calls[0][0]).toMatchObject({ checks: ['layout'], modes: ['light'], outDir: path.join(root, 'tmp/r') });
  });

  it('fails with exit 2 findings and prints the report location', async () => {
    (runVerify as jest.Mock).mockResolvedValue({ exitCode: 2, result: { findings: [{ check: 'layout', item: 'x', message: 'overlap' }], counts: {} }, reports: { json: '/r/report.json', md: '/r/report.md' } });
    expect(await verifyExecutor({}, context)).toEqual({ success: false });
    expect((console.log as jest.Mock).mock.calls.flat().join('\n')).toContain('/r/report.md');
  });

  it('fails with the reason when verify throws', async () => {
    (runVerify as jest.Mock).mockRejectedValue(new Error('no design file'));
    expect(await verifyExecutor({}, context)).toEqual({ success: false });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('no design file'));
  });
});
