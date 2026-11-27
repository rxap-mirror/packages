import { joinPathFragments, ProjectConfiguration, readProjectConfiguration, Tree, updateProjectConfiguration } from '@nx/devkit';
import type { FigcraftConfig } from '@rxap/figcraft';

export const CONFIG_FILE = 'figcraft.json';
export const EXECUTORS = ['capture', 'build', 'verify', 'changes'] as const;

/** The explicit targets every project with a design gets (no inferred targets). */
export function figcraftTargets(): NonNullable<ProjectConfiguration['targets']> {
  return Object.fromEntries(
    EXECUTORS.map((e) => [
      `figcraft-${e}`,
      { executor: `@rxap/plugin-figcraft:${e}`, options: { config: `{projectRoot}/figcraft/${CONFIG_FILE}` } },
    ]),
  );
}

/** Adds the figcraft targets and tag; existing targets are kept, so a re-run changes nothing. */
export function applyTargets(tree: Tree, projectName: string, extra: Record<string, Record<string, unknown>> = {}): void {
  const project = readProjectConfiguration(tree, projectName);
  project.targets ??= {};
  for (const [name, target] of Object.entries(figcraftTargets())) {
    project.targets[name] ??= target;
    Object.assign(project.targets[name], { ...extra[name], ...project.targets[name] });
  }
  project.tags ??= [];
  if (!project.tags.includes('figcraft')) project.tags.push('figcraft');
  updateProjectConfiguration(tree, projectName, project);
}

/** The folder of the static styleguide build: the declared output of `prism-build`, else the default. */
export function prismOutputPath(project: ProjectConfiguration, name: string): string {
  const out: string | undefined = project.targets?.['prism-build']?.outputs?.[0] ?? project.targets?.['prism-build']?.options?.outputPath;
  return out ? out.replace('{workspaceRoot}/', '').replace('{projectName}', name) : `dist/prism/${name}`;
}

/** Writes figcraft.json unless one exists (then only with `overwrite`). Returns whether it wrote. */
export function writeConfig(tree: Tree, projectName: string, config: Partial<FigcraftConfig>, overwrite = false): boolean {
  const path = joinPathFragments(readProjectConfiguration(tree, projectName).root, 'figcraft', CONFIG_FILE);
  if (tree.exists(path) && !overwrite) return false;
  const clean = Object.fromEntries(Object.entries(config).filter(([, v]) => v !== undefined));
  tree.write(path, JSON.stringify({ version: 1, ...clean }, null, 2) + '\n');
  return true;
}

export function writeIfMissing(tree: Tree, path: string, content: string): void {
  if (!tree.exists(path)) tree.write(path, content);
}
