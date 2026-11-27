import { ExecutorContext } from '@nx/devkit';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

jest.mock('@rxap/figcraft', () => ({ ...jest.requireActual('@rxap/figcraft'), readFigcraftDoc: jest.fn(), detectChanges: jest.fn() }));
import { detectChanges, readFigcraftDoc } from '@rxap/figcraft';
import changesExecutor from './executor';

describe('changes executor', () => {
  let root: string;
  let context: ExecutorContext;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-changes-'));
    fs.mkdirSync(path.join(root, 'apps/a/figcraft'), { recursive: true });
    fs.writeFileSync(path.join(root, 'apps/a/figcraft/figcraft.json'), JSON.stringify({ mode: 'application', docName: 'a', designFile: 'apps/a/a.figcraft' }));
    fs.writeFileSync(path.join(root, 'apps/a/a.figcraft'), 'x');
    context = { root, cwd: root, isVerbose: false, projectName: 'a', projectsConfigurations: { version: 2, projects: { a: { root: 'apps/a' } } } } as unknown as ExecutorContext;
    (readFigcraftDoc as jest.Mock).mockReset().mockReturnValue({ nodes: {} });
    (detectChanges as jest.Mock).mockReset().mockReturnValue([]);
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'error').mockImplementation();
  });
  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('succeeds when the designer changed nothing', async () => {
    expect(await changesExecutor({}, context)).toEqual({ success: true });
    expect(readFigcraftDoc).toHaveBeenCalledWith(path.join(root, 'apps/a/a.figcraft'));
  });

  it('lists the changes and fails while some are open', async () => {
    (detectChanges as jest.Mock).mockReturnValue([{ nodeId: '5', name: 'button', page: 'Components', property: 'fill', oldValue: '#fff', newValue: '#000' }]);
    expect(await changesExecutor({}, context)).toEqual({ success: false });
    const printed = (console.log as jest.Mock).mock.calls.flat().join('\n');
    expect(printed).toContain('button');
    expect(printed).toContain('#000');
  });

  it('reads another file with the output option', async () => {
    fs.mkdirSync(path.join(root, 'tmp'), { recursive: true });
    fs.writeFileSync(path.join(root, 'tmp/other.figcraft'), 'x');
    await changesExecutor({ output: 'tmp/other.figcraft' }, context);
    expect(readFigcraftDoc).toHaveBeenCalledWith(path.join(root, 'tmp/other.figcraft'));
  });

  it('fails when the design file does not exist yet', async () => {
    fs.rmSync(path.join(root, 'apps/a/a.figcraft'));
    expect(await changesExecutor({}, context)).toEqual({ success: false });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('a.figcraft'));
  });
});
