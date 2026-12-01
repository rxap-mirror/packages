import { ExecutorContext } from '@nx/devkit';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

jest.mock('@rxap/figcraft', () => ({
  ...jest.requireActual('@rxap/figcraft'),
  runCapture: jest.fn(),
}));
import { runCapture } from '@rxap/figcraft';
import captureExecutor from './executor';

describe('capture executor', () => {
  let root: string;
  let context: ExecutorContext;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-exec-'));
    fs.mkdirSync(path.join(root, 'apps/a/figcraft'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'apps/a/figcraft/figcraft.json'),
      JSON.stringify({ mode: 'application', docName: 'a', designFile: 'apps/a/a.figcraft', prismOutputPath: 'dist/prism/a' }),
    );
    fs.writeFileSync(path.join(root, 'apps/a/figcraft/screens.json'), JSON.stringify({ viewports: [], screens: [] }));
    context = {
      root,
      cwd: root,
      isVerbose: false,
      projectName: 'a',
      projectsConfigurations: { version: 2, projects: { a: { root: 'apps/a' } } },
    } as unknown as ExecutorContext;
    (runCapture as jest.Mock).mockReset();
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'error').mockImplementation();
    (runCapture as jest.Mock).mockResolvedValue({ projects: [], errors: [], exitCode: 0 });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('runs the capture for the project with its styleguide build and succeeds', async () => {
    const result = await captureExecutor({ config: 'apps/a/figcraft/figcraft.json' }, context);
    expect(result).toEqual({ success: true });
    const call = (runCapture as jest.Mock).mock.calls[0][0];
    expect(call.workspaceRoot).toBe(root);
    expect(call.projects).toEqual([{ name: 'a', root: 'apps/a', packageName: 'a', dist: path.join(root, 'dist/prism/a') }]);
    expect(call.config.cacheDir).toBe('tmp/figcraft-cache');
    expect(call.screens).toEqual({ viewports: [], screens: [] });
  });

  it('passes the whole overrides.json (with its classes map) to the capture', async () => {
    fs.writeFileSync(path.join(root, 'apps/a/figcraft/overrides.json'), JSON.stringify({ classes: { X: { skip: 'r' } }, accept: [] }));
    await captureExecutor({ config: 'apps/a/figcraft/figcraft.json' }, context);
    expect((runCapture as jest.Mock).mock.calls[0][0].overrides).toEqual({ classes: { X: { skip: 'r' } }, accept: [] });
  });

  it('names the package after the page name (the npm name), not the Nx project', async () => {
    fs.writeFileSync(path.join(root, 'apps/a/figcraft/figcraft.json'), JSON.stringify({ mode: 'library', docName: 'a', designFile: 'apps/a/a.figcraft', prismOutputPath: 'dist/prism/a', pageName: '@scope/a' }));
    await captureExecutor({ config: 'apps/a/figcraft/figcraft.json' }, context);
    expect((runCapture as jest.Mock).mock.calls[0][0].projects[0]).toMatchObject({ name: 'a', packageName: '@scope/a' });
  });

  it('passes only, viewports, hinting and cacheDir through', async () => {
    await captureExecutor(
      { config: 'apps/a/figcraft/figcraft.json', only: ['ButtonComponent'], viewports: [800], hinting: 'default', cacheDir: 'tmp/x' },
      context,
    );
    const call = (runCapture as jest.Mock).mock.calls[0][0];
    expect(call.only).toEqual(['ButtonComponent']);
    expect(call.config).toMatchObject({ viewports: [800], hinting: 'default', cacheDir: 'tmp/x' });
  });

  it('lets prismOutputPath override the config', async () => {
    await captureExecutor({ config: 'apps/a/figcraft/figcraft.json', prismOutputPath: 'dist/other' }, context);
    expect((runCapture as jest.Mock).mock.calls[0][0].projects[0].dist).toBe(path.join(root, 'dist/other'));
  });

  it('fails when the capture reports errors', async () => {
    (runCapture as jest.Mock).mockResolvedValue({ projects: [], errors: ['X: timeout'], exitCode: 2 });
    expect(await captureExecutor({ config: 'apps/a/figcraft/figcraft.json' }, context)).toEqual({ success: false });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('X: timeout'));
  });

  it('fails with the reason for an invalid config or a failing run', async () => {
    fs.writeFileSync(path.join(root, 'apps/a/figcraft/figcraft.json'), '{"mode":"nope"}');
    expect(await captureExecutor({ config: 'apps/a/figcraft/figcraft.json' }, context)).toEqual({ success: false });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('mode'));
  });

  it('requires a project in the context', async () => {
    expect(await captureExecutor({ config: 'apps/a/figcraft/figcraft.json' }, { ...context, projectName: undefined })).toEqual({ success: false });
  });
});
