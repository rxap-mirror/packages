// The BuildContext: everything the old build.mjs kept in module globals (the kit, the token model, the report, the
// imported variables, the variant references, the captures, the fonts, the forge), created once per build.
import { installDerivedVariants } from './own-derived';
import { execFileSync } from 'node:child_process';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { resolveAdapter, type KitInfo } from '../adapters/adapter';
import type { CacheEntry, CaptureFile, CaptureIndex, CaptureRecord } from '../capture/cache-types';
import { cachePaths, type ComposeSets } from '../capture/jobs';
import { selectorClasses as scanSelectorClasses, type SelectorClass } from '../capture/selector-classes';
import { assertFigcraftCliVersion, createFigcraftCli, probeFonts, type FigcraftCli } from '../io/figcraft-cli';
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
  /** compose.json `sets` */
  compose?: ComposeSets;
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

/** A set that has everything: in the kit itself every variable the captures bind to is created by the build. */
class Everything extends Set<string> {
  override has(): boolean {
    return true;
  }
}

/** The kit being built: all variables, the styles the foundations create (text styles `<sys>-<role>`, effects `<sys>-level<n>`). */
function localKitInfo(theme: Theme, sys: string): KitInfo {
  const styles = new Set<string>();
  for (const k of Object.keys(theme.light.raw)) {
    const role = new RegExp(`^--${sys}-((?:display|headline|title|body|label)-(?:large|medium|small))-size$`).exec(k)?.[1];
    if (role) styles.add(`${sys}-${role}`);
    if (new RegExp(`^--${sys}-level\\d$`).test(k)) styles.add(k.slice(2));
  }
  return { variables: new Everything(), styles, nodes: {} };
}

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
  assertFigcraftCliVersion();
  const cacheRoot = path.resolve(options.workspaceRoot, options.config.cacheDir);
  return createFigcraftCli({
    scriptsDir: path.join(cacheRoot, 'scripts'),
    keepScripts: options.keepScripts,
    onRun: ({ label, ms, steps }) => options.log?.(`build: ${label}: ${steps} step(s) in ${ms} ms`),
  });
}

const gitIn = (cwd: string) => (args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

export function createBuildContext(options: BuildOptions, seams: ContextSeams = {}): BuildContext {
  const { workspaceRoot, config } = options;
  const adapter = resolveAdapter(config.adapter);
  const localKit = config.mode === 'kit';
  const kitFile = config.kit && !localKit ? path.resolve(workspaceRoot, config.kit) : '';
  if (!seams.kit && !kitFile && !localKit) throw new BuildError('figcraft.json#kit is required to build: the design links the kit for its variables and styles');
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

  const theme = seams.theme ?? readJson<Theme>(cachePaths(workspaceRoot, config.cacheDir, projects[0].name).tokensFile);
  const kit = localKit ? localKitInfo(theme, adapter.collections.sys) : (seams.kit ?? readKit(kitFile));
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
  const kitName = localKit ? config.docName : path.basename(kitFile || 'kit', '.figcraft');
  // The kit writes its composition contract: the file of the previous build says nothing about this one.
  const compositionFiles = localKit ? [] : [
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

  const bc: BuildContext = {
    workspaceRoot,
    config,
    options,
    projects,
    adapter,
    kitName,
    localKit,
    kitFile,
    linked,
    kit,
    composeSets: seams.composeSets ?? loadComposeSets(compositionFiles),
    composeSpec: seams.compose ?? options.compose ?? readComposeSpec(workspaceRoot, config.compose),
    composed: new Map(),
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
  // The bridge of decision 6: states and widths of an embedded component that no showcase variant shows get a derived variant.
  if (config.ownInstances && config.mode !== 'kit') {
    const derived = installDerivedVariants(bc);
    if (derived.length) {
      report.ownInstances = {
        instances: 0,
        mismatches: [],
        layerCopies: [],
        textsUnpaired: [],
        derived: derived.map((d) => `${d.target.entry.className}/${d.key} (${d.origin}, ${d.uses} use(s))`),
        // why each one was derived: the variant it was compared with and every criterion that failed, with the layer and both values
        derivedDetails: derived.map((d) => ({ component: d.target.entry.className, key: d.key, origin: d.origin, uses: d.uses, nearest: d.nearest, reasons: d.reasons })),
      };
      log(`[figcraft-build] ${derived.length} derived variant(s) for states no showcase variant shows`);
    }
  }
  return bc;
}

/** `sets` of the compose.json of a kit; none for another mode. */
function readComposeSpec(workspaceRoot: string, file: string | undefined): ComposeSets {
  const abs = file ? path.resolve(workspaceRoot, file) : '';
  return abs && fs.existsSync(abs) ? (readJson<{ sets?: ComposeSets }>(abs).sets ?? {}) : {};
}

function readCaptureIndex(workspaceRoot: string, cacheDir: string, project: string): CaptureIndex | undefined {
  const file = cachePaths(workspaceRoot, cacheDir, project).indexFile;
  return fs.existsSync(file) ? readJson<CaptureIndex>(file) : undefined;
}
