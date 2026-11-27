// The BuildContext: everything the old build.mjs kept in module globals (the kit, the token model, the report, the
// imported variables, the variant references, the captures, the fonts, the forge), created once per build.
import { execFileSync } from 'node:child_process';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { resolveAdapter, type KitInfo } from '../adapters/adapter';
import type { CacheEntry, CaptureFile, CaptureIndex, CaptureRecord } from '../capture/cache-types';
import { cachePaths } from '../capture/jobs';
import { selectorClasses as scanSelectorClasses, type SelectorClass } from '../capture/selector-classes';
import { createFigcraftCli, probeFonts, type FigcraftCli } from '../io/figcraft-cli';
import { readFigcraftDoc } from '../io/zip';
import type { Theme } from '../model/types';
import { readJson } from '../util/fs';
import { detectForge } from './forge';
import { BuildError, type BuildContext, type BuildOptions, type BuildProject, type ComposeSetInfo, type KitLayer, type LinkedLibrary, type ReportState } from './types';
import type { BuildScript } from './script';

/** Everything the context would otherwise read from disk or ask a program: injected by tests and by the plugin. */
export interface ContextSeams {
  kit?: KitInfo;
  theme?: Theme;
  fonts?: Set<string>;
  fontMatch?: (family: string) => string | null;
  /** `null` for no dev resources */
  forge?: string | null;
  composeSets?: Record<string, ComposeSetInfo>;
  /** the capture index per project name; projects without one are not built */
  captures?: Record<string, CaptureIndex>;
  readCapture?: BuildContext['readCapture'];
  /** the layers of linked libraries by library name */
  libraryNodes?: Record<string, KitInfo['nodes']>;
  selectorClasses?: (project: BuildProject) => SelectorClass[];
}

export const newReport = (): ReportState => ({
  rawColors: {},
  svgs: 0,
  images: 0,
  gradients: 0,
  layers: 0,
  skipped: [],
  fontFallbacks: {},
  missingFonts: {},
  notInKit: {},
  kitSets: {},
  tiers: {},
});

/** The variables, styles and layers of the kit file. */
export function readKit(kitFile: string): KitInfo {
  const doc = readFigcraftDoc<{ variables: { variables: Record<string, { name: string }> }; styles: { name: string }[]; nodes: KitInfo['nodes'] }>(kitFile);
  return {
    variables: new Set(Object.values(doc.variables.variables).map((v) => v.name)),
    styles: new Set(doc.styles.map((s) => s.name)),
    nodes: doc.nodes,
  };
}

/** The composable sets of the composition contracts (`sets`): the kit's, then the linked libraries'. */
export function loadComposeSets(files: { file: string; library: string }[]): Record<string, ComposeSetInfo> {
  const out: Record<string, ComposeSetInfo> = {};
  for (const { file, library } of files) {
    if (!fs.existsSync(file)) continue;
    for (const [selector, set] of Object.entries(readJson<{ sets?: Record<string, ComposeSetInfo> }>(file).sets ?? {})) out[selector] = { ...set, library: set.library ?? library };
  }
  return out;
}

const fontconfig = (family: string): string | null => {
  try {
    return execFileSync('fc-match', ['-f', '%{family[0]}', family], { encoding: 'utf8' }).trim() || null;
  } catch {
    // fontconfig not available: keep the declared family.
    return null;
  }
};

/** The cli of the build: the one in the options, else the real one writing its scripts below the cache. */
export function resolveCli(options: BuildOptions): FigcraftCli {
  if (options.cli) return options.cli;
  const cacheRoot = path.resolve(options.workspaceRoot, options.config.cacheDir);
  return createFigcraftCli({ scriptsDir: path.join(cacheRoot, 'scripts'), keepScripts: options.keepScripts });
}

const gitIn = (cwd: string) => (args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

export function createBuildContext(options: BuildOptions, seams: ContextSeams = {}): BuildContext {
  const { workspaceRoot, config } = options;
  const adapter = resolveAdapter(config.adapter);
  const kitFile = config.kit ? path.resolve(workspaceRoot, config.kit) : '';
  if (!seams.kit && !kitFile) throw new BuildError('figcraft.json#kit is required to build: the design links the kit for its variables and styles');
  const cacheRoot = path.resolve(workspaceRoot, config.cacheDir);
  const log = options.log ?? (() => undefined);
  const warn = options.warn ?? log;

  const captures: Record<string, CaptureIndex> = {};
  const projects: BuildProject[] = [];
  for (const p of options.projects) {
    const c = seams.captures ? seams.captures[p.name] : readCaptureIndex(workspaceRoot, config.cacheDir, p.name);
    if (!c) continue;
    captures[p.name] = c;
    projects.push(p);
  }
  if (!projects.length) throw new BuildError(`No capture in ${config.cacheDir}; run the capture first (figcraft capture).`);

  const kit = seams.kit ?? readKit(kitFile);
  const theme = seams.theme ?? readJson<Theme>(cachePaths(workspaceRoot, config.cacheDir, projects[0].name).tokensFile);
  const report = newReport();
  const tokens = adapter.createTokens({
    theme,
    workspaceRoot,
    kit,
    onNotInKit: (name) => {
      report.notInKit[name] = (report.notInKit[name] ?? 0) + 1;
    },
  });
  const linked: LinkedLibrary[] = options.linkedLibraries ?? [];
  const kitName = path.basename(kitFile || 'kit', '.figcraft');
  const compositionFiles = [
    { file: config.composition ? path.resolve(workspaceRoot, config.composition) : '', library: kitName },
    ...linked.map((l) => ({ file: l.composition ?? '', library: l.name })),
  ].filter((c) => c.file);
  const libraryNodes = new Map<string, KitInfo['nodes'] | undefined>(Object.entries(seams.libraryNodes ?? {}));
  const fcCache = new Map<string, string | null>();
  const matcher = seams.fontMatch ?? fontconfig;
  const fontMatch = (family: string): string | null => {
    if (!fcCache.has(family)) fcCache.set(family, matcher(family));
    return fcCache.get(family) ?? null;
  };

  return {
    workspaceRoot,
    config,
    options,
    projects,
    adapter,
    kitName,
    kitFile,
    linked,
    kit,
    composeSets: seams.composeSets ?? loadComposeSets(compositionFiles),
    tokens,
    report,
    overrides: options.overrides ?? { classes: {} },
    only: options.only ? new Set(options.only) : null,
    captures,
    cacheRoot,
    imagesDir: path.join(cacheRoot, 'images'),
    fonts: seams.fonts ?? probeFonts(resolveCli(options)),
    fontMatch,
    forge: seams.forge !== undefined ? seams.forge : detectForge(options.forge, gitIn(workspaceRoot)),
    imported: new Set(),
    variantRefs: new Map<string, { script: BuildScript; ref: string }>(),
    variantIds: new Map(),
    libraryNodes(library: string) {
      if (!libraryNodes.has(library)) {
        const l = linked.find((x) => x.name === library);
        libraryNodes.set(library, l && fs.existsSync(l.file) ? readKit(l.file).nodes : undefined);
      }
      return libraryNodes.get(library);
    },
    kitVariantLayers: new Map<string, KitLayer[] | null>(),
    readCapture:
      seams.readCapture ??
      ((project: BuildProject, entry: CacheEntry, cap: CaptureRecord): CaptureFile =>
        readJson<CaptureFile>(path.join(cachePaths(workspaceRoot, config.cacheDir, project.name).outDir, entry.className, `${cap.key}.json`))),
    selectorClasses: seams.selectorClasses ?? ((project) => (fs.existsSync(path.join(workspaceRoot, project.root)) ? scanSelectorClasses(workspaceRoot, project) : [])),
    log,
    warn,
  };
}

function readCaptureIndex(workspaceRoot: string, cacheDir: string, project: string): CaptureIndex | undefined {
  const file = cachePaths(workspaceRoot, cacheDir, project).indexFile;
  return fs.existsSync(file) ? readJson<CaptureIndex>(file) : undefined;
}
