import { ExecutorContext } from '@nx/devkit';
import { runVerify, selectorClasses } from '@rxap/figcraft';
import * as path from 'node:path';
import { loadProject } from '../../lib/load-project';
import { figcraftProjects, linkedLibraries, projectsSharingFile } from '../../lib/workspace-projects';
import { VerifyExecutorSchema } from './schema';

export default async function verifyExecutor(options: VerifyExecutorSchema, context: ExecutorContext): Promise<{ success: boolean }> {
  try {
    const name = context.projectName;
    if (!name) throw new Error('the verify executor runs for a project');
    const root = context.projectsConfigurations.projects[name].root;
    const project = loadProject(context.root, options.config ?? `${root}/figcraft/figcraft.json`);
    const { config } = project;
    const cacheDir = path.resolve(context.root, config.cacheDir);

    const designDocs = figcraftProjects(context).map((p) => ({
      name: p.loaded.config.docName,
      mode: p.loaded.config.mode,
      links: [...linkedLibraries(context, p.name, 'design').map((l) => l.name)],
    }));

    const { exitCode, result, reports } = await runVerify({
      file: path.resolve(context.root, config.designFile),
      outDir: options.report ? path.resolve(context.root, options.report) : path.join(cacheDir, 'verify'),
      cacheDir,
      // libraries that share the design file are verified together: the file holds all their pages
      projects: projectsSharingFile(context, name).map((p) => ({
        name: p.name,
        packageName: p.loaded.config.pageName ?? p.name,
        classes: selectorClasses(context.root, { root: p.root }),
      })),
      overrides: project.overrides ?? { defaults: {}, classes: {}, accept: [] },
      thresholds: config.thresholds,
      kitName: options.kitName ?? config.libraries[0]?.name ?? 'angular-components',
      checks: options.checks,
      modes: options.modes,
      designDocs,
      workspaceRoot: context.root,
      log: (m) => console.log(m),
    });
    console.log(`${result.findings.length} finding(s); report: ${reports.md}`);
    return { success: exitCode === 0 };
  } catch (e) {
    console.error((e as Error).message);
    return { success: false };
  }
}
