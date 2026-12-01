import { ExecutorContext } from '@nx/devkit';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { loadProject, type LoadedProject } from './load-project';

export interface FigcraftProject {
  name: string;
  root: string;
  loaded: LoadedProject;
}

/** Every project of the workspace that has a figcraft/figcraft.json. */
export function figcraftProjects(context: ExecutorContext): FigcraftProject[] {
  const out: FigcraftProject[] = [];
  for (const [name, project] of Object.entries(context.projectsConfigurations.projects)) {
    const file = `${project.root}/figcraft/figcraft.json`;
    if (fs.existsSync(path.join(context.root, file))) out.push({ name, root: project.root, loaded: loadProject(context.root, file) });
  }
  return out;
}

/** The library projects that write into the same design file as `name` (it comes first). */
export function projectsSharingFile(context: ExecutorContext, name: string): FigcraftProject[] {
  const all = figcraftProjects(context);
  const self = all.find((p) => p.name === name);
  if (!self) return [];
  const siblings = all.filter((p) => p.name !== name && p.loaded.config.mode === 'library' && p.loaded.config.designFile === self.loaded.config.designFile);
  return self.loaded.config.mode === 'library' ? [self, ...siblings] : [self];
}

const sibling = (file: string, ext: string) => file.replace(/\.figcraft$/, ext);

/**
 * The libraries a project's design links: the workspace libraries it depends on (from the Nx project graph,
 * so a changed library builds first) plus `figcraft.json` → `libraries` (kit, packages from outside).
 */
export function linkedLibraries(context: ExecutorContext, name: string, designDir: string) {
  const self = figcraftProjects(context).find((p) => p.name === name);
  if (!self) return [];
  const byName = new Map(figcraftProjects(context).map((p) => [p.name, p]));
  const out: { name: string; file: string; composition?: string }[] = [];
  const seen = new Set<string>();
  const add = (libName: string, file: string, composition?: string) => {
    if (seen.has(libName)) return;
    seen.add(libName);
    out.push({ name: libName, file, composition });
  };

  for (const dep of context.projectGraph?.dependencies?.[name] ?? []) {
    const target = byName.get(dep.target);
    if (!target || !['library', 'kit'].includes(target.loaded.config.mode)) continue;
    const designFile = path.resolve(context.root, target.loaded.config.designFile);
    add(target.loaded.config.docName === target.name ? target.name : target.loaded.config.docName, designFile, sibling(designFile, '.composition.json'));
  }
  for (const lib of self.loaded.config.libraries) {
    const file = path.resolve(context.root, designDir, `${lib.name}.figcraft`);
    add(lib.name, file, path.resolve(context.root, designDir, `${lib.name}.composition.json`));
  }
  return out;
}
