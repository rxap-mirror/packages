import { formatFiles, getProjects, joinPathFragments, Tree } from '@nx/devkit';
import { dirname } from 'node:path/posix';
import {
  emptyScreens,
  parseRoutes,
  syncScreens,
  type FigcraftConfig,
  type RouteInfo,
  type ScreensCatalog,
} from '@rxap/figcraft';
import { figcraftDir, readCatalog, writeCatalog } from '../../lib/project-files';
import { SyncScreensGeneratorSchema } from './schema';

export interface SyncGeneratorResult {
  outOfSyncMessage?: string;
}

/** `loadComponent: () => import('./x')` without `.then`: the class is the default export of that file. */
function resolveLazy(tree: Tree, routesFile: string, route: RouteInfo): string[] {
  if (!route.lazyDefault) return route.classes;
  const base = joinPathFragments(dirname(routesFile), route.lazyDefault);
  const file = [`${base}.ts`, joinPathFragments(base, 'index.ts')].find((f) => tree.exists(f));
  const text = file ? (tree.read(file, 'utf-8') as string) : '';
  const cls = /export\s+default\s+class\s+(\w+)/.exec(text)?.[1] ?? /export\s+class\s+(\w+Component)\b/.exec(text)?.[1];
  return cls ? [...route.classes, cls] : route.classes;
}

/**
 * Keeps `screens.json` in step with the router (an Nx sync generator for `figcraft-build`): new routes get a
 * screen, vanished routes are marked `removed`. Returns `outOfSyncMessage` when it changed something.
 */
export async function syncScreensGenerator(tree: Tree, options: SyncScreensGeneratorSchema = {}): Promise<SyncGeneratorResult | undefined> {
  const changed: string[] = [];

  for (const [name, project] of getProjects(tree)) {
    if (options.project && options.project !== name) continue;
    const configFile = joinPathFragments(figcraftDir(tree, name), 'figcraft.json');
    if (!tree.exists(configFile)) continue;
    const config = JSON.parse(tree.read(configFile, 'utf-8') as string) as Partial<FigcraftConfig>;
    if (config.mode !== 'application' || !config.routes || !tree.exists(config.routes)) continue;

    const routes = parseRoutes(tree.read(config.routes, 'utf-8') as string).map((r) => ({
      route: r.route,
      classes: resolveLazy(tree, config.routes as string, r),
    }));
    const catalog = readCatalog<ScreensCatalog>(tree, name, 'screens.json', emptyScreens);
    const rootClass = options.rootClass ?? catalog.screens[0]?.chain[0]?.class ?? 'AppComponent';
    const before = JSON.stringify(catalog);
    const result = syncScreens(catalog, routes, rootClass);
    if (JSON.stringify(catalog) !== before || !tree.exists(joinPathFragments(figcraftDir(tree, name), 'screens.json'))) {
      writeCatalog(tree, name, 'screens.json', catalog);
      changed.push(`${name} (+${result.added.length} -${result.removed.length})`);
    }
    void project;
  }

  if (!options.skipFormat) await formatFiles(tree);
  if (changed.length) {
    return { outOfSyncMessage: `screens.json is out of sync with the routes of: ${changed.join(', ')}. Run \`nx sync\`.` };
  }
  return undefined;
}

export default syncScreensGenerator;
