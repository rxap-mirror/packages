import { ExecutorContext } from '@nx/devkit';
import { runBuild } from '@rxap/figcraft';
import { loadProject } from '../../lib/load-project';
import { linkedLibraries, projectsSharingFile } from '../../lib/workspace-projects';
import { BuildExecutorSchema } from './schema';

export default async function buildExecutor(options: BuildExecutorSchema, context: ExecutorContext): Promise<{ success: boolean }> {
  try {
    const startedAt = Date.now();
    const name = context.projectName;
    if (!name) throw new Error('the build executor runs for a project');
    const root = context.projectsConfigurations.projects[name].root;
    const project = loadProject(context.root, options.config ?? `${root}/figcraft/figcraft.json`);
    const config = {
      ...project.config,
      ...(options.mode && { mode: options.mode }),
      ...(options.kit && { kit: options.kit }),
      ...(options.composition && { composition: options.composition }),
      ...(options.publish !== undefined && { publish: options.publish }),
    };

    // Libraries that share one design file are built into it together, each on its own page.
    const projects =
      config.mode === 'library'
        ? projectsSharingFile(context, name).map((p) => ({
            name: p.name,
            root: p.root,
            packageName: p.loaded.config.pageName ?? p.name,
            pageName: p.loaded.config.pageName,
            group: p.loaded.config.group,
          }))
        : [{ name, root, packageName: name }];

    const result = await runBuild({
      workspaceRoot: context.root,
      config,
      projects,
      only: options.only,
      output: options.output,
      keepScripts: options.keepScripts,
      keepDesignChanges: options.keepDesignChanges,
      annotations: options.annotations ?? config.annotations,
      overrides: project.overrides,
      linkedLibraries: linkedLibraries(context, name, options.designDir ?? 'design'),
      log: (m) => console.log(m),
      warn: (m) => console.warn(m),
    });
    for (const e of result.errors) console.error(e);
    console.log(`figcraft-build ${name}: ${Date.now() - startedAt} ms`);
    return { success: result.exitCode === 0 };
  } catch (e) {
    console.error((e as Error).message);
    return { success: false };
  }
}
