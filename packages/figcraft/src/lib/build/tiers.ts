// Application mode: the tier of every component (figcraft-design tiers.md, rule 2). A router outlet in the template or
// the bootstrapped root makes a Layout, a route target a View, a class opened as dialog or sheet an Overlay; what only
// arranges our own components is a Pattern, everything else a Component.
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { CacheEntry } from '../capture/cache-types';
import { overlayTargets, routeTargets } from '../capture/targets';
import { componentName } from './naming';
import { hasHost, ownLook } from './roles';
import { ok } from './geometry';
import type { BuildContext, BuildProject } from './types';

export type Tier = 'Components' | 'Patterns' | 'Layouts' | 'Views' | 'Overlays';

/** The files the tiers are read from; tests inject theirs. */
export interface AppIo {
  /** the text of an absolute path, undefined when there is no such file */
  readFile(file: string): string | undefined;
  /** the `.ts` sources (no specs, no showcases) below an absolute folder */
  sourceFiles(dir: string): string[];
}

function* walk(dir: string): Generator<string> {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

export const diskIo: AppIo = {
  readFile: (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined),
  sourceFiles: (dir) => (fs.existsSync(dir) ? [...walk(dir)].filter((f) => f.endsWith('.ts') && !/\.(spec|showcase)\.ts$/.test(f)) : []),
};

/** The template of a component: its `templateUrl` file or its inline template. */
export function templateOf(entry: Pick<CacheEntry, 'source'>, workspaceRoot: string, io: AppIo): string {
  const file = path.join(workspaceRoot, entry.source);
  const text = io.readFile(file) ?? '';
  const url = /templateUrl:\s*['"`]([^'"`]+)['"`]/.exec(text)?.[1];
  if (url) return io.readFile(path.join(path.dirname(file), url)) ?? '';
  return /template:\s*`([\s\S]*?)`/.exec(text)?.[1] ?? '';
}

/**
 * The tier function of an application: classes of the router file and of the sources below `sourceRoot` are read once.
 * The decision is recorded per selector in `bc.report.tiers`.
 */
export function resolveTiers(bc: BuildContext, project: BuildProject, io: AppIo = diskIo): (entry: CacheEntry) => Tier {
  // like designFile and kit, `routes` and `sourceRoot` are relative to the workspace root
  const routesFile = bc.config.routes ? path.join(bc.workspaceRoot, bc.config.routes) : undefined;
  const routed = routesFile ? routeTargets(routesFile, io.readFile(routesFile) ?? '', io.readFile) : new Set<string>();
  const sources = io.sourceFiles(path.join(bc.workspaceRoot, bc.config.sourceRoot ?? path.join(project.root, 'src/app'))).map((f) => io.readFile(f) ?? '');
  const overlays = overlayTargets(sources, bc.config.overlayOpeners);
  const cache = new Map<string, Tier>();

  return (entry) => {
    const hit = cache.get(entry.className);
    if (hit) return hit;
    let tier: Tier;
    const template = templateOf(entry, bc.workspaceRoot, io).replace(/<!--[\s\S]*?-->/g, '');
    if (/<router-outlet\b/.test(template) || (!!bc.config.rootSelector && entry.selector === bc.config.rootSelector)) tier = 'Layouts';
    else if (routed.has(entry.className)) tier = 'Views';
    else if (overlays.has(entry.className)) tier = 'Overlays';
    else {
      // The capture's roots are the component's own host: its paint counts, its children are what it holds.
      const trees = entry.captures.filter(ok).map((c) => bc.readCapture(project, entry, c).tree.children.map((l) => (l['host'] === entry.selector ? { ...l, host: undefined } : l)));
      tier = trees.some(hasHost) && !trees.some(ownLook) ? 'Patterns' : 'Components';
    }
    cache.set(entry.className, tier);
    bc.report.tiers[componentName(entry)] = tier;
    return tier;
  };
}
