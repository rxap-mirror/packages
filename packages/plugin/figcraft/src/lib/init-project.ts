import { joinPathFragments, ProjectConfiguration, readJson, readProjectConfiguration, Tree, updateProjectConfiguration, writeJson } from '@nx/devkit';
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

/**
 * Adds the figcraft targets and tag. Existing targets are kept and only get what they lack, appended after
 * their own keys, so a re-run changes nothing (not even the key order). `extra` holds target-level additions
 * (e.g. `syncGenerators`); `outputs` maps a target to the design file it writes, declared as `options.output`
 * so Nx can store and restore it.
 */
export function applyTargets(
  tree: Tree,
  projectName: string,
  extra: Record<string, Record<string, unknown>> = {},
  designFile?: string,
): void {
  editProject(tree, projectName, (project) => {
    project.targets ??= {};
    for (const [name, target] of Object.entries(figcraftTargets())) {
      const existing = (project.targets[name] ??= target) as Record<string, any>;
      for (const [key, value] of Object.entries(extra[name] ?? {})) existing[key] ??= value;
      if (designFile && name === 'figcraft-build') (existing['options'] ??= {})['output'] ??= designFile;
    }
    project.tags ??= [];
    if (!project.tags.includes('figcraft')) project.tags.push('figcraft');
  });
}

/**
 * Changes a project's configuration. A project with a `project.json` is edited in place, so nothing but what `change`
 * touches is rewritten: Nx's own read and write turns the string "comment" keys some projects keep next to their
 * configurations (`"// dev": "..."`) into objects and reorders keys. A project defined in a `package.json` goes through Nx.
 */
export function editProject(tree: Tree, projectName: string, change: (project: ProjectConfiguration) => void): void {
  const config = readProjectConfiguration(tree, projectName);
  const file = joinPathFragments(config.root, 'project.json');
  if (tree.exists(file)) {
    const json = readJson<ProjectConfiguration>(tree, file);
    change(json);
    writeJson(tree, file, json);
    return;
  }
  change(config);
  updateProjectConfiguration(tree, projectName, config);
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
