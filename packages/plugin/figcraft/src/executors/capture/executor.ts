import { ExecutorContext } from '@nx/devkit';
import { mergeCompositions, runCapture } from '@rxap/figcraft';
import * as path from 'node:path';
import { loadProject } from '../../lib/load-project';
import { linkedLibraries } from '../../lib/workspace-projects';
import { CaptureExecutorSchema } from './schema';

export default async function captureExecutor(options: CaptureExecutorSchema, context: ExecutorContext): Promise<{ success: boolean }> {
  try {
    const startedAt = Date.now();
    const name = context.projectName;
    if (!name) throw new Error('the capture executor runs for a project');
    const project = loadProject(context.root, options.config ?? `${context.projectsConfigurations.projects[name].root}/figcraft/figcraft.json`);
    const config = {
      ...project.config,
      ...(options.viewports && { viewports: options.viewports }),
      ...(options.hinting && { hinting: options.hinting }),
      ...(options.cacheDir && { cacheDir: options.cacheDir }),
    };
    const dist = options.prismOutputPath ? path.resolve(context.root, options.prismOutputPath) : project.prismDist;
    if (!dist) throw new Error('no styleguide build: set prismOutputPath in figcraft.json or the target options');

    const result = await runCapture({
      workspaceRoot: context.root,
      config,
      projects: [{ name, root: project.projectRoot, packageName: project.config.pageName ?? name, dist }],
      only: options.only,
      concurrency: options.concurrency,
      screens: project.screens,
      overrides: project.overrides,
      composition: mergeCompositions(project.composition?.sets, linkedLibraries(context, name, options.designDir ?? 'design').map((l) => l.composition)),
      compose: project.compose,
    });
    for (const error of result.errors) console.error(error);
    console.log(`figcraft-capture ${name}: ${Date.now() - startedAt} ms`);
    return { success: result.exitCode === 0 };
  } catch (e) {
    console.error((e as Error).message);
    return { success: false };
  }
}
