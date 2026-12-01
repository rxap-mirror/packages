// The types of the build: its options, the context every emit function works in, the report, the extension points.
import type { DesignSystemAdapter, KitInfo, TokenBinder } from '../adapters/adapter';
import type { CacheEntry, CaptureFile, CaptureIndex, CaptureRecord, ScreensOutput } from '../capture/cache-types';
import type { OverridesCatalog, PrototypeCatalog, ScreensCatalog } from '../catalog/catalog';
import type { ComposeSets } from '../capture/jobs';
import type { SelectorClass } from '../capture/selector-classes';
import type { FigcraftConfig, FigcraftMode } from '../config/config';
import type { DesignChange } from '../changes/detect';
import type { CarryStats } from '../ids/keep-ids-core';
import type { FigcraftCli, StepRef, StepResult } from '../io/figcraft-cli';
import type { Rgba } from '../model/types';
import type { ForgeOptions } from './forge';
import type { BuildScript } from './script';

/** One layer of a captured tree (serialize-dom.js): the fields the emit layer reads, loosely typed like the capture. */
export interface BuildLayer {
  type: string;
  fcId?: string;
  name?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  children?: BuildLayer[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [k: string]: any;
}

/** The colours of one element in the dark scheme (`__fcColors`). */
export interface DarkColors {
  fill?: Rgba;
  text?: Rgba;
  placeholder?: Rgba;
  border?: (Rgba | undefined)[];
  svg?: (string | null)[];
}

/** A library project of the workspace with a captured styleguide. */
export interface BuildProject {
  /** the Nx project name; the capture cache folder */
  name: string;
  /** relative to the workspace root */
  root: string;
  /** the npm package name; default page name */
  packageName: string;
  /** library mode: the divider page this library's page follows (`- Material`); default: `config.group` */
  group?: string;
  /** library mode: the page name; default: `config.pageName`, else the npm name */
  pageName?: string;
}

/** A library file the design links, besides the kit: another design of the workspace or a published asset. */
export interface LinkedLibrary {
  /** the library name FigCraft knows it by */
  name: string;
  /** absolute path of the .figcraft file */
  file: string;
  /** absolute path of its composition contract (`sets`: the composable sets its instances come from) */
  composition?: string;
}

/** Per class: what the build leaves out (`overrides.json` `classes`; a string is the reason). */
export interface BuildOverrides {
  classes: Record<string, { skip?: boolean | string }>;
}

/** The text of the overview page, where the defaults need a hint. */
export interface OverviewOptions {
  /** "Generated from the ng-prism styleguides of <generatedFrom> by <tool>"; default: the folder holding the library roots */
  generatedFrom?: string;
  /** default `@rxap/figcraft` */
  tool?: string;
}

/** A step that runs on the finished pages, before the ids of the previous file are carried over. */
export interface PostProcessor {
  name: string;
  run(context: PostProcessContext): void | Promise<void>;
}

/** Where a script's step results ended up: node ids by the `as` of the step that created them. */
export interface PageResult {
  page: PageSpec;
  script: BuildScript;
  results: StepResult[];
  ids: Map<string, string | number | undefined>;
}

export interface PostProcessContext {
  bc: BuildContext;
  /** the document built so far (the temporary file; processors rewrite it in place) */
  file: string;
  cli: FigcraftCli;
  /** every page script that ran, in order */
  pages: PageResult[];
  /** the imported svg layers by node id (see the `bindSvgColors` processor) */
  svgs: (SvgJob & { id: string | number })[];
  /** the node id of a variant component by `<className>/<capture key>` (once the page holding it is built) */
  variantIds: Map<string, string | number | undefined>;
}

export interface BuildOptions {
  workspaceRoot: string;
  config: FigcraftConfig;
  /** the libraries to draw, each on its own page (library mode); the project of an application or kit */
  projects: BuildProject[];
  /** build only these classes */
  only?: Iterable<string>;
  /** the design file to write; default `config.designFile` */
  output?: string;
  /** keep the script files of every page in `<cacheDir>/scripts` (to replay a failing page) */
  keepScripts?: boolean;
  /** default: the real `figcraft-cli` */
  cli?: FigcraftCli;
  /** other libraries the design links, computed by the plugin from the project graph and `config.libraries` */
  linkedLibraries?: LinkedLibrary[];
  /** (kit mode) compose.json `sets`; default: `config.compose` */
  compose?: ComposeSets;
  /** (application mode) the catalogues of the project; default: `<project root>/figcraft/{screens,prototype,overrides}.json` */
  catalogs?: BuildCatalogs;
  /** carry the design changes made in the file (see the `fcGenerated` marker) over a rebuild instead of refusing it */
  keepDesignChanges?: boolean;
  /** (application mode) write a migration annotation for every accepted override; default `config.annotations` */
  annotations?: boolean;
  overrides?: BuildOverrides;
  forge?: ForgeOptions;
  overview?: OverviewOptions;
  /** run after the page scripts, before `keepIds`; after the built-in `bindSvgColors` */
  postProcessors?: PostProcessor[];
  /** override the mode `config.mode` picks */
  mode?: BuildMode;
  /** progress messages (default: none) */
  log?: (message: string) => void;
  /** warnings (default: `log`) */
  warn?: (message: string) => void;
}

/** The catalogues the application build reads; what is missing is read from `<project root>/figcraft/`. */
export interface BuildCatalogs {
  screens?: ScreensCatalog;
  prototype?: PrototypeCatalog;
  overrides?: OverridesCatalog;
  /** what the capture recorded per screen (`<cacheDir>/<project>/screens.json`) */
  captured?: ScreensOutput;
}

/** What `build-report.json` holds. */
export interface BuildReport {
  /** colours of our own CSS without a token, per class */
  rawColors: Record<string, string[]>;
  svgs: number;
  images: number;
  gradients: number;
  layers: number;
  skipped: string[];
  fontFallbacks: Record<string, number>;
  missingFonts: Record<string, number>;
  /** kit variables the capture binds to that the kit does not publish */
  notInKit: Record<string, number>;
  /** instances per kit set */
  kitSets: Record<string, number>;
  /** component -> tier (application mode) */
  tiers: Record<string, string>;
  instances?: number;
  /** instances of the app's own components (decision 6) */
  /** frames of own components whose flex layout could not be mapped to auto layout exactly, with the reason (decision 6: they keep absolute children) */
  unmappedLayout?: Record<string, string>;
  ownInstances?: { instances: number; mismatches: string[]; layerCopies: string[]; textsUnpaired: string[]; derived: string[]; derivedDetails?: { component: string; key: string; origin: string; uses: number; nearest?: { key: string; score: number }; reasons: unknown[] }[] };
  missingSlots?: Record<string, number>;
  screens?: { drawn: string[]; missing: string[] };
  prototype?: Record<string, unknown>;
  /** Migration annotations written (application mode) */
  annotations?: number;
  /** composable sets drawn (kit mode) */
  composed?: number;
  /** captures that rendered nothing (`empty: true` in index.json), as `<project>/<Class>/<key>`: no frame is drawn for them */
  emptyCaptures?: string[];
  /** with `keepDesignChanges`: how many design changes were carried over and dropped */
  designChanges?: { kept: number; dropped: number };
  handPages?: CarryStats;
  tokens: TokenBinder['stats'];
}

/** The report while it is built: the raw colours are collected as sets. */
export type ReportState = Omit<BuildReport, 'rawColors' | 'tokens'> & { rawColors: Record<string, Set<string>> };

export interface ComposeSetInfo {
  component: string;
  /** the library the set lives in: the kit (default) or a linked library */
  library?: string;
  /** the id of the set (or of the single component) in the kit */
  id: string;
  type?: string;
  variants?: Record<string, { default: string; [k: string]: unknown }>;
  [k: string]: unknown;
}

/** One layer of the kit variant an instance shows. */
export interface KitLayer {
  id: string;
  name: string;
  type: string;
  parent: string | null;
  layout: boolean;
  mode?: string;
  absolute: boolean;
  fillH: boolean;
  fillV: boolean;
  x: number;
  y: number;
  toggle?: string;
  refs: string[];
}

/** A composable set that was drawn (kit mode), for the composition contract. */
export interface ComposedSet {
  /** the project (library) the set was captured in */
  project: BuildProject;
  className: string;
  /** `Compose/<key>` */
  name: string;
  prismKey: string;
  /** the step name of the set (or of the single component) */
  mainRef: string;
  /** the values drawn per variant property */
  variants: Record<string, string[]>;
  text: string[];
  boolean: string[];
  slot: string[];
  /** the entry of the class, for the import path */
  entrySections: string[];
}

export interface BuildContext {
  readonly workspaceRoot: string;
  readonly config: FigcraftConfig;
  readonly options: BuildOptions;
  readonly projects: BuildProject[];
  readonly adapter: DesignSystemAdapter;
  /** the kit's library name (its file name without the extension) */
  readonly kitName: string;
  /** kit mode: the file is the kit, so its variables and styles are local (no `library.*` commands for them) */
  readonly localKit: boolean;
  /** absolute */
  readonly kitFile: string;
  readonly linked: LinkedLibrary[];
  readonly kit: KitInfo;
  readonly composeSets: Record<string, ComposeSetInfo>;
  /** (kit mode) compose.json `sets`, by key */
  readonly composeSpec: ComposeSets;
  /** (kit mode) the composable sets drawn so far, by compose.json key */
  readonly composed: Map<string, ComposedSet>;
  readonly tokens: TokenBinder;
  readonly report: ReportState;
  readonly overrides: BuildOverrides;
  readonly only: Set<string> | null;
  readonly captures: Record<string, CaptureIndex>;
  /** absolute `<cacheDir>` */
  readonly cacheRoot: string;
  /** absolute `<cacheDir>/images` */
  readonly imagesDir: string;
  /** font families FigCraft can lay text out with */
  readonly fonts: Set<string>;
  /** the installed family fontconfig substitutes for a missing one (cached per family) */
  fontMatch(family: string): string | null;
  /** the url below which the repository's files are browsable, or null for no dev resources */
  readonly forge: string | null;
  /** the kit variables already imported into the file */
  readonly imported: Set<string>;
  /** the variant component of every set, by `<className>/<capture key>` */
  readonly variantRefs: Map<string, { script: BuildScript; ref: string }>;
  /** the node id of every variant component by `<className>/<capture key>`, filled while the pages run */
  readonly variantIds: Map<string, string | number | undefined>;
  /** the layers of a linked library (cache); undefined for an unknown library */
  libraryNodes(library: string): KitInfo['nodes'] | undefined;
  /** the layers of the kit variant of an instance (cache) */
  readonly kitVariantLayers: Map<string, KitLayer[] | null>;
  readCapture(project: BuildProject, entry: CacheEntry, cap: CaptureRecord): CaptureFile;
  selectorClasses(project: BuildProject): SelectorClass[];
  log(message: string): void;
  warn(message: string): void;
}

/** The nodes (by step name) a composable variant offers for each text property, boolean and slot. */
export interface ComposeRegistry {
  text: Record<string, string[]>;
  bool: Record<string, string[]>;
  slot: Record<string, string[]>;
}

/** Where slot content of Material containers goes: one section below a page's sections. */
export interface HelperArea {
  parent(): StepRef;
  next(width: number, height: number): { x: number; y: number };
  finish(): void;
}

/** What the layers below a frame share. */
export interface LayerCtx {
  /** the class the layers belong to (report keys) */
  owner: string;
  /** the name of its component set (helper components are named after it) */
  ownerName: string;
  dark?: Record<string, unknown>;
  decl?: CaptureFile['decl'];
  /** what is behind the layer: a frame with a shadow but no fill is filled with it */
  backdrop?: unknown;
  helpers?: HelperArea;
  /** `<router-outlet>` slot frames of a layout, collected for the set */
  outlets?: { ref: StepRef; scroll?: boolean }[];
  /** the children are placed by auto layout */
  flow?: boolean;
  /** the frames are drawn responsive (own components as instances): children that grow fill, constraints follow a resized parent */
  responsive?: boolean;
  /** (kit mode) the properties of the composable set being drawn: the nodes that hold each text, optional part and slot */
  compose?: ComposeRegistry;
}

/** An imported svg layer whose colours are bound once the node ids are known. */
export interface SvgJob {
  ref: string;
  owner: string;
  markup: string;
  dark: (string | null)[];
  decl: (string | null)[];
  current: string | undefined;
}

/** One page of the design file. */
export interface PageSpec {
  name: string;
  /** what draws it; the mode decides */
  kind: 'overview' | 'library' | 'divider' | 'hand' | 'tier' | 'screens';
  project?: BuildProject;
  /** application mode: the tier the page holds */
  tier?: string;
  /** the page is selected and the base mode set before its content (library: only pages with a project) */
  select: boolean;
  /** classes drawn (set by the mode while it emits) */
  count?: number;
}

/**
 * What differs between the kinds of design file: which pages there are and what goes on them. The orchestration
 * (`buildProject`) is the same for every mode.
 */
export interface BuildMode {
  readonly name: FigcraftMode;
  /** throws a `BuildError` when the options cannot build this kind of file */
  validate(bc: BuildContext): void;
  /** the pages of the file in order; the first one is the overview */
  pages(bc: BuildContext): PageSpec[];
  /** how many classes a page will draw (the overview lists them before the pages are emitted) */
  count(bc: BuildContext, page: PageSpec): number;
  /** the first page's content (after `library.add` and the rename) */
  emitOverview(bc: BuildContext, s: BuildScript, pages: PageSpec[]): void;
  /** the content of one page; returns the number of classes drawn */
  emitPage(bc: BuildContext, s: BuildScript, page: PageSpec): number;
  /** the order the pages are emitted in (indexes into `pages`); default: as listed. Kit mode emits Foundations last. */
  emitOrder?(pages: PageSpec[]): number[];
  /** after the design file was written (and published): e.g. the composition contract of a kit */
  finish?(bc: BuildContext, file: string): void | Promise<void>;
  /** post processors of the mode, run after the built-in ones and before the ones of the options */
  postProcessors?(bc: BuildContext): PostProcessor[];
  /** pages the build does not generate: `keepIds` carries their content over from the previous file */
  handPages(pages: PageSpec[]): string[];
}

/** An unusable configuration or an environment without what the build needs. */
export class BuildError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BuildError';
  }
}

/** What one build did. */
export interface BuildResult {
  /** the design file written (absolute) */
  output: string;
  pages: { name: string; classes: number; steps: number }[];
  /** `yes`: published as a library; `unchanged`: nothing new to publish; `no`: `config.publish` is off */
  published: 'yes' | 'unchanged' | 'no';
  report: BuildReport;
  /** problems that did not stop the build (an instance without its main component, ...) */
  warnings: string[];
  /** with `keepDesignChanges`: the edits of the previous file carried over, and the ones that could not be */
  designChanges: { kept: DesignChange[]; dropped: DesignChange[] };
  /** problems that make the build fail: `runBuild` turns them into exit code 2 */
  errors: string[];
}
