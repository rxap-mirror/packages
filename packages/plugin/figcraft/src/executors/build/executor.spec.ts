import { ExecutorContext } from '@nx/devkit';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

jest.mock('@rxap/figcraft', () => ({ ...jest.requireActual('@rxap/figcraft'), runBuild: jest.fn() }));
import { runBuild } from '@rxap/figcraft';
import buildExecutor from './executor';

describe('build executor', () => {
  let root: string;
  let context: ExecutorContext;
  const write = (f: string, v: object) => {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), JSON.stringify(v));
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-build-'));
    write('libs/a/figcraft/figcraft.json', { mode: 'library', docName: 'a', designFile: 'libs/shared.figcraft', pageName: '@s/a', group: '- Material', kit: 'design/kit.figcraft' });
    write('libs/b/figcraft/figcraft.json', { mode: 'library', docName: 'b', designFile: 'libs/shared.figcraft', pageName: '@s/b' });
    write('apps/app/figcraft/figcraft.json', { mode: 'application', docName: 'app', designFile: 'apps/app/app.figcraft', libraries: [{ name: 'kit', source: 'x' }] });
    write('apps/app/figcraft/overrides.json', { classes: {}, accept: [] });
    context = {
      root,
      cwd: root,
      isVerbose: false,
      projectName: 'a',
      projectsConfigurations: { version: 2, projects: { a: { root: 'libs/a' }, b: { root: 'libs/b' }, app: { root: 'apps/app' } } },
      projectGraph: { nodes: {}, dependencies: { a: [], b: [], app: [{ source: 'app', target: 'a', type: 'static' }] } },
    } as unknown as ExecutorContext;
    (runBuild as jest.Mock).mockReset().mockResolvedValue({ exitCode: 0, errors: [], warnings: [] });
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'error').mockImplementation();
    jest.spyOn(console, 'warn').mockImplementation();
  });
  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('builds the library with every library that shares its design file, each with its own page', async () => {
    expect(await buildExecutor({}, context)).toEqual({ success: true });
    const call = (runBuild as jest.Mock).mock.calls[0][0];
    expect(call.workspaceRoot).toBe(root);
    expect(call.projects).toEqual([
      expect.objectContaining({ name: 'a', root: 'libs/a', pageName: '@s/a', group: '- Material' }),
      expect.objectContaining({ name: 'b', root: 'libs/b', pageName: '@s/b' }),
    ]);
  });

  it('links the libraries of the project graph and the external ones of an application', async () => {
    context = { ...context, projectName: 'app' } as ExecutorContext;
    await buildExecutor({}, context);
    const call = (runBuild as jest.Mock).mock.calls[0][0];
    expect(call.linkedLibraries.map((l: any) => l.name)).toEqual(['a', 'kit']);
  });

  it('passes the options through and the overrides of the project', async () => {
    context = { ...context, projectName: 'app' } as ExecutorContext;
    await buildExecutor({ only: ['X'], output: 'tmp/out.figcraft', keepDesignChanges: true, annotations: false, keepScripts: true }, context);
    expect((runBuild as jest.Mock).mock.calls[0][0]).toMatchObject({
      only: ['X'],
      output: 'tmp/out.figcraft',
      keepDesignChanges: true,
      annotations: false,
      keepScripts: true,
      overrides: { classes: {}, accept: [] },
    });
  });

  it('fails and prints errors when the build reports them', async () => {
    (runBuild as jest.Mock).mockResolvedValue({ exitCode: 2, errors: ['page X failed'], warnings: ['w'] });
    expect(await buildExecutor({}, context)).toEqual({ success: false });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('page X failed'));
  });

  it('fails with the reason when the build throws (e.g. open design changes)', async () => {
    (runBuild as jest.Mock).mockRejectedValue(new Error('3 design changes would be overwritten'));
    expect(await buildExecutor({}, context)).toEqual({ success: false });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('design changes'));
  });

  it('fails without a project or a config', async () => {
    expect(await buildExecutor({}, { ...context, projectName: undefined } as ExecutorContext)).toEqual({ success: false });
    expect(await buildExecutor({}, { ...context, projectName: 'plain' } as ExecutorContext)).toEqual({ success: false });
  });
});
