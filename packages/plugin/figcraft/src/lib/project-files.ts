import { joinPathFragments, readProjectConfiguration, Tree } from '@nx/devkit';

/** The folder with the figcraft files of a project: `<projectRoot>/figcraft`. */
export function figcraftDir(tree: Tree, project: string): string {
  return joinPathFragments(readProjectConfiguration(tree, project).root, 'figcraft');
}

/** Reads a JSON file of the project's figcraft folder, or `fallback()` when it does not exist yet. */
export function readCatalog<T>(tree: Tree, project: string, file: string, fallback: () => T): T {
  const path = joinPathFragments(figcraftDir(tree, project), file);
  if (!tree.exists(path)) return fallback();
  try {
    return JSON.parse(tree.read(path, 'utf-8') as string) as T;
  } catch (e) {
    throw new Error(`${path} is not valid JSON: ${(e as Error).message}`);
  }
}

export function writeCatalog(tree: Tree, project: string, file: string, value: unknown): void {
  tree.write(joinPathFragments(figcraftDir(tree, project), file), JSON.stringify(value, null, 2) + '\n');
}

/**
 * The markdown file that lists the project's overrides of the design system: `figcraft.json#overridesDoc` (relative to
 * the workspace root), else `<projectRoot>/figcraft/material-overrides.md`.
 */
export function overridesDocPath(tree: Tree, project: string): string {
  const config = readCatalog<{ overridesDoc?: unknown }>(tree, project, 'figcraft.json', () => ({}));
  if (config.overridesDoc === undefined) return joinPathFragments(figcraftDir(tree, project), 'material-overrides.md');
  if (typeof config.overridesDoc !== 'string' || !config.overridesDoc) {
    throw new Error(`${joinPathFragments(figcraftDir(tree, project), 'figcraft.json')}: overridesDoc must be a non-empty string`);
  }
  return config.overridesDoc;
}

/** Appends `block` to a markdown file unless `marker` is already in it; creates the file with `heading`. */
export function appendOnce(tree: Tree, path: string, heading: string, marker: string, block: string): void {
  const current = tree.exists(path) ? (tree.read(path, 'utf-8') as string) : `${heading}\n`;
  if (current.includes(marker)) return;
  tree.write(path, `${current.replace(/\n*$/, '\n')}\n${block}\n`);
}

export function requireProject(options: { project?: string }): string {
  if (!options.project) throw new Error('the project option is required');
  return options.project;
}
