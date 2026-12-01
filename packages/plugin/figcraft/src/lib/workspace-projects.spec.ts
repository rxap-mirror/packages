import { ExecutorContext } from '@nx/devkit';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { figcraftProjects, linkedLibraries, projectsSharingFile } from './workspace-projects';

describe('workspace projects', () => {
  let root: string;
  let context: ExecutorContext;
  const cfg = (project: string, value: object) => {
    const dir = path.join(root, project, 'figcraft');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'figcraft.json'), JSON.stringify(value));
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-ws-'));
    cfg('apps/app', { mode: 'application', docName: 'app', designFile: 'apps/app/src/app.figcraft', libraries: [{ name: 'kit', source: 'x', version: '1' }] });
    cfg('libs/a', { mode: 'library', docName: 'a', designFile: 'libs/shared.figcraft', pageName: '@s/a' });
    cfg('libs/b', { mode: 'library', docName: 'b', designFile: 'libs/shared.figcraft', pageName: '@s/b' });
    cfg('libs/c', { mode: 'library', docName: 'c', designFile: 'libs/c/src/c.figcraft' });
    fs.mkdirSync(path.join(root, 'libs/plain'), { recursive: true });
    context = {
      root,
      cwd: root,
      isVerbose: false,
      projectName: 'app',
      projectsConfigurations: {
        version: 2,
        projects: {
          app: { root: 'apps/app' },
          a: { root: 'libs/a' },
          b: { root: 'libs/b' },
          c: { root: 'libs/c' },
          plain: { root: 'libs/plain' },
        },
      },
      projectGraph: {
        nodes: {},
        dependencies: { app: [{ source: 'app', target: 'a', type: 'static' }, { source: 'app', target: 'plain', type: 'static' }, { source: 'app', target: 'npm:x', type: 'static' }], a: [], b: [], c: [], plain: [] },
      },
    } as unknown as ExecutorContext;
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('finds every project with a figcraft.json', () => {
    expect(figcraftProjects(context).map((p) => p.name).sort()).toEqual(['a', 'app', 'b', 'c']);
  });

  it('finds the projects that share a design file, the project itself first', () => {
    expect(projectsSharingFile(context, 'b').map((p) => p.name)).toEqual(['b', 'a']);
    expect(projectsSharingFile(context, 'c').map((p) => p.name)).toEqual(['c']);
  });

  it('links the workspace libraries a project depends on and its external libraries', () => {
    const libs = linkedLibraries(context, 'app', 'design');
    expect(libs.map((l) => l.name)).toEqual(['a', 'kit']);
    expect(libs[0]).toEqual({ name: 'a', file: path.join(root, 'libs/shared.figcraft'), composition: path.join(root, 'libs/shared.composition.json') });
    expect(libs[1]).toEqual({ name: 'kit', file: path.join(root, 'design/kit.figcraft'), composition: path.join(root, 'design/kit.composition.json') });
  });

  it('does not link a library that is not a figcraft library or an application', () => {
    expect(linkedLibraries(context, 'a', 'design')).toEqual([]);
  });
});
