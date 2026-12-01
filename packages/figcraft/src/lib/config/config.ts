// figcraft.json: the configuration of one project with a design (`<projectRoot>/figcraft/figcraft.json`).
// It replaces the constants the three copies of the pipeline kept in `lib.mjs`.

export const CONFIG_VERSION = 1;

export type FigcraftMode = 'kit' | 'library' | 'application';

/**
 * A pattern that finds the classes a source file opens as a dialog, sheet or other overlay. Group 1 of
 * the expression is the class name. Flags are always `g`.
 */
export interface OverlayOpener {
  name: string;
  pattern: string;
}

/** A library file linked from outside the workspace (the kit, an npm package, a release asset). */
export interface ExternalLibrary {
  name: string;
  /** a path, an npm package or a release URL */
  source: string;
  version?: string;
}

export interface Thresholds {
  /** share of differing pixels the whole image may have */
  maxDiff: number;
  /** edge of a hot-spot tile in pixels */
  tile: number;
  /** share of differing pixels in a tile that makes it a hot spot */
  tileShare: number;
  /** pixel distance (YIQ) above which two pixels differ */
  edge: number;
  /** hot-spot tiles that must touch to be reported */
  minTiles: number;
  /** differing pixels below which a variant is not reported */
  minPixels: number;
}

export interface FigcraftConfig {
  version: number;
  mode: FigcraftMode;
  /** design-system adapter: token bindings, override audit, kit contract */
  adapter: string;
  /** name of the FigCraft document */
  docName: string;
  /** the design file, relative to the workspace root */
  designFile: string;
  /** the cache of captures, relative to the workspace root */
  cacheDir: string;
  /** folder of the static ng-prism build, relative to the workspace root */
  prismOutputPath?: string;
  /** the markdown file that lists the application's overrides of the design system, relative to the workspace root; default `<projectRoot>/figcraft/material-overrides.md` */
  overridesDoc?: string;
  /** Angular source folder of the project (`apps/viewer/src/app`), relative to the workspace root, for tiers and sections */
  sourceRoot?: string;
  /** selector of the bootstrapped root component */
  rootSelector?: string;
  /** the router file, relative to the workspace root */
  routes?: string;
  overlayOpeners: OverlayOpener[];
  viewports: number[];
  fixedTime: string;
  hinting: 'none' | 'default';
  thresholds: Thresholds;
  /** the kit file linked by libraries and applications, relative to the workspace root */
  kit?: string;
  /** the kit contract next to it */
  composition?: string;
  /** kit mode: compose.json, relative to the project root */
  compose?: string;
  libraries: ExternalLibrary[];
  /** library mode: libraries sharing one file name their group, e.g. `- Material` */
  group?: string;
  /** page name of a library in its file; default: the npm name */
  pageName?: string;
  /** the build also publishes the file as a FigCraft library (kit, library) */
  publish?: boolean;
  /** write a migration annotation for every accepted override (default true) */
  annotations: boolean;
  /** an embedded component of the project itself is an instance of its set (default true); false draws its layers (the behaviour of the old pipeline) */
  ownInstances: boolean;
}

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid figcraft.json:\n- ${problems.join('\n- ')}`);
    this.name = 'ConfigError';
  }
}

/** rxap and Angular Material patterns the generators pre-fill; group 1 is the class. */
export const DEFAULT_OVERLAY_OPENERS: OverlayOpener[] = [
  { name: 'open-call', pattern: String.raw`\.open\s*(?:<[^()]*?>)?\(\s*([A-Z]\w+)` },
  {
    name: 'open-dialog-directive-token',
    pattern: String.raw`OPEN_DIALOG_DIRECTIVE_COMPONENT_TOKEN[\s\S]{0,120}?useValue:\s*([A-Z]\w+)`,
  },
  {
    name: 'open-dialog-directive-super',
    pattern: String.raw`extends\s+OpenDialogDirective\b[\s\S]*?super\(\s*([A-Z]\w+)`,
  },
];

export const DEFAULT_THRESHOLDS: Thresholds = { maxDiff: 0.1, tile: 16, tileShare: 0.12, edge: 40, minTiles: 4, minPixels: 0 };

const KEYS = new Set<string>([
  '$schema',
  'version',
  'mode',
  'adapter',
  'docName',
  'designFile',
  'cacheDir',
  'prismOutputPath',
  'overridesDoc',
  'sourceRoot',
  'rootSelector',
  'routes',
  'overlayOpeners',
  'viewports',
  'fixedTime',
  'hinting',
  'thresholds',
  'kit',
  'composition',
  'compose',
  'libraries',
  'group',
  'pageName',
  'publish',
  'annotations',
  'ownInstances',
]);

const MODES: FigcraftMode[] = ['kit', 'library', 'application'];

/** Validates a parsed figcraft.json and fills in the defaults; throws a `ConfigError` listing every problem. */
export function parseConfig(raw: unknown): FigcraftConfig {
  const problems: string[] = [];
  const r = (raw ?? {}) as Record<string, any>;
  const str = (key: string, required = false): string | undefined => {
    const v = r[key];
    if (v === undefined) {
      if (required) problems.push(`${key} is required`);
      return undefined;
    }
    if (typeof v !== 'string' || !v) {
      problems.push(`${key} must be a non-empty string`);
      return undefined;
    }
    return v;
  };

  for (const k of Object.keys(r)) if (!KEYS.has(k)) problems.push(`unknown key ${k}`);

  const mode = r['mode'];
  if (!MODES.includes(mode)) problems.push(`mode must be one of ${MODES.join(', ')}`);
  const docName = str('docName', true);
  const designFile = str('designFile', true);

  let viewports = [1440, 390];
  if (r['viewports'] !== undefined) {
    if (Array.isArray(r['viewports']) && r['viewports'].length && r['viewports'].every((v: unknown) => Number.isInteger(v) && (v as number) > 0)) {
      viewports = r['viewports'];
    } else problems.push('viewports must be a non-empty array of positive integers');
  }

  const hinting = r['hinting'] ?? 'none';
  if (hinting !== 'none' && hinting !== 'default') problems.push('hinting must be "none" or "default"');

  const overlayOpeners: OverlayOpener[] = r['overlayOpeners'] ?? DEFAULT_OVERLAY_OPENERS;
  if (!Array.isArray(overlayOpeners)) problems.push('overlayOpeners must be an array');
  else {
    for (const o of overlayOpeners) {
      try {
        new RegExp(o.pattern, 'g');
        if (!o.name) problems.push('overlayOpeners: every opener needs a name');
      } catch {
        problems.push(`overlayOpeners: "${o?.name}" is not a valid regular expression`);
      }
    }
  }

  const libraries = r['libraries'] ?? [];
  if (!Array.isArray(libraries) || libraries.some((l: any) => !l?.name || !l?.source)) {
    problems.push('libraries must be a list of { name, source, version? }');
  }

  const compose = str('compose');
  if (mode === 'kit' && !compose) problems.push('compose (the compose.json) is required in kit mode');

  if (problems.length) throw new ConfigError(problems);

  return {
    version: r['version'] ?? CONFIG_VERSION,
    mode,
    adapter: str('adapter') ?? 'material',
    docName: docName as string,
    designFile: designFile as string,
    cacheDir: str('cacheDir') ?? 'tmp/figcraft-cache',
    prismOutputPath: str('prismOutputPath'),
    overridesDoc: str('overridesDoc'),
    sourceRoot: str('sourceRoot'),
    rootSelector: str('rootSelector'),
    routes: str('routes'),
    overlayOpeners,
    viewports,
    fixedTime: str('fixedTime') ?? '2026-01-15T10:00:00Z',
    hinting,
    thresholds: { ...DEFAULT_THRESHOLDS, ...(r['thresholds'] ?? {}) },
    kit: str('kit'),
    composition: str('composition'),
    compose,
    libraries,
    group: str('group'),
    pageName: str('pageName'),
    publish: r['publish'] ?? undefined,
    annotations: r['annotations'] ?? true,
    ownInstances: r['ownInstances'] ?? true,
  };
}
