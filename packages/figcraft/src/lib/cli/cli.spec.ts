import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { runCli, type CliDeps } from './cli';

describe('figcraft cli', () => {
  let root: string;
  let out: string[];
  let err: string[];
  let deps: jest.Mocked<CliDeps>;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-cli-'));
    fs.mkdirSync(path.join(root, 'figcraft'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'figcraft/figcraft.json'),
      JSON.stringify({ mode: 'library', docName: 'lib', designFile: 'lib.figcraft', prismOutputPath: 'dist/prism', libraries: [{ name: 'kit', source: 'x' }] }),
    );
    out = [];
    err = [];
    deps = {
      capture: jest.fn().mockResolvedValue({ exitCode: 0, errors: [] }),
      build: jest.fn().mockResolvedValue({ exitCode: 0, errors: [], warnings: [] }),
      verify: jest.fn().mockResolvedValue({ exitCode: 0, reports: { md: 'r.md' }, result: { findings: [] } }),
      changes: jest.fn().mockReturnValue([]),
      updateTest: jest.fn().mockResolvedValue({ exitCode: 0 }),
      stdout: (m: string) => out.push(m),
      stderr: (m: string) => err.push(m),
    } as unknown as jest.Mocked<CliDeps>;
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  const run = (...argv: string[]) => runCli([...argv, '--root', root], deps);

  it('prints usage and exits 1 without a command or with an unknown one', async () => {
    expect(await runCli([], deps)).toBe(1);
    expect(err.join('\n')).toMatch(/usage/i);
    expect(await run('frobnicate')).toBe(1);
    expect(err.join('\n')).toContain('frobnicate');
  });

  it('capture runs the capture of the project and returns its exit code', async () => {
    expect(await run('capture')).toBe(0);
    expect(deps.capture).toHaveBeenCalledWith(expect.objectContaining({ workspaceRoot: root }));
    deps.capture.mockResolvedValue({ exitCode: 2, errors: ['x'] } as never);
    expect(await run('capture')).toBe(2);
  });

  it('capture passes the whole overrides.json to the capture', async () => {
    fs.writeFileSync(path.join(root, 'figcraft/overrides.json'), JSON.stringify({ classes: { X: { skip: 'r' } }, accept: [] }));
    await run('capture');
    expect((deps.capture.mock.calls[0][0] as any).overrides).toEqual({ classes: { X: { skip: 'r' } }, accept: [] });
  });

  it('capture names the package after pageName', async () => {
    fs.writeFileSync(path.join(root, 'figcraft/figcraft.json'), JSON.stringify({ mode: 'library', docName: 'lib', designFile: 'lib.figcraft', prismOutputPath: 'dist/prism', pageName: '@s/lib' }));
    await run('capture');
    expect((deps.capture.mock.calls[0][0] as any).projects[0].packageName).toBe('@s/lib');
  });

  it('--project names the project (cache folder and prism keys); default: the name of the root folder', async () => {
    await run('capture');
    expect((deps.capture.mock.calls[0][0] as any).projects[0].name).toBe(path.basename(root));
    await run('build', '--project', 'viewer');
    expect((deps.build.mock.calls[0][0] as any).projects[0].name).toBe('viewer');
  });

  it('capture passes only, viewports and hinting', async () => {
    await run('capture', '--only', 'A,B', '--viewports', '800,400', '--hinting', 'default');
    const call = deps.capture.mock.calls[0][0] as any;
    expect(call.only).toEqual(['A', 'B']);
    expect(call.config).toMatchObject({ viewports: [800, 400], hinting: 'default' });
  });

  it('build runs with the external libraries of the config and the build options', async () => {
    expect(await run('build', '--keep-design-changes', '--only', 'A', '--no-annotations')).toBe(0);
    const call = deps.build.mock.calls[0][0] as any;
    expect(call).toMatchObject({ keepDesignChanges: true, annotations: false, only: ['A'] });
    expect(call.linkedLibraries.map((l: any) => l.name)).toEqual(['kit']);
  });

  it('verify hands the components of the project sources to the coverage and visual checks (without them nothing is compared)', async () => {
    fs.mkdirSync(path.join(root, 'src/lib'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src/lib/btn.component.ts'), "@Component({ selector: 'x-btn', template: '' })\nexport class BtnComponent {}\n");
    await run('verify');
    const project = deps.verify.mock.calls[0][0].projects[0] as { classes: { className: string }[] };
    expect(project.classes.map((c) => c.className)).toEqual(['BtnComponent']);
  });

  it('verify returns 2 on findings and names the report', async () => {
    deps.verify.mockResolvedValue({ exitCode: 2, reports: { md: '/r/report.md' }, result: { findings: [1] } } as never);
    expect(await run('verify', '--checks', 'layout,coverage', '--modes', 'light')).toBe(2);
    expect(out.join('\n')).toContain('/r/report.md');
    expect(deps.verify.mock.calls[0][0]).toMatchObject({ checks: ['layout', 'coverage'], modes: ['light'] });
  });

  it('changes returns 2 while changes are open', async () => {
    deps.changes.mockReturnValue([{ nodeId: '1', name: 'n', page: 'p', property: 'fill' }] as never);
    expect(await run('changes')).toBe(2);
    deps.changes.mockReturnValue([]);
    expect(await run('changes')).toBe(0);
  });

  it('update-test runs the update test', async () => {
    expect(await run('update-test')).toBe(0);
    expect(deps.updateTest).toHaveBeenCalled();
  });

  it('exits 1 with the reason for an invalid config or a thrown error', async () => {
    fs.writeFileSync(path.join(root, 'figcraft/figcraft.json'), '{"mode":"nope"}');
    expect(await run('build')).toBe(1);
    expect(err.join('\n')).toContain('mode');
    fs.writeFileSync(path.join(root, 'figcraft/figcraft.json'), JSON.stringify({ mode: 'library', docName: 'l', designFile: 'l.figcraft' }));
    deps.build.mockRejectedValue(new Error('boom'));
    expect(await run('build')).toBe(1);
    expect(err.join('\n')).toContain('boom');
  });

  it('--config selects another figcraft.json and --help prints usage', async () => {
    fs.mkdirSync(path.join(root, 'other'));
    fs.writeFileSync(path.join(root, 'other/f.json'), JSON.stringify({ mode: 'library', docName: 'o', designFile: 'o.figcraft' }));
    await run('build', '--config', 'other/f.json');
    expect((deps.build.mock.calls[0][0] as any).config.docName).toBe('o');
    expect(await runCli(['--help'], deps)).toBe(0);
    expect(out.join('\n')).toMatch(/capture\|build\|verify\|changes/);
  });
});
