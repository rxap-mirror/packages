import * as path from 'node:path';
import type { CacheEntry, CaptureIndex } from './cache-types';
import type { PwViewport } from './playwright-types';
import type { SourceInfo } from './source-index';
import { usage } from './usage';

// ---------------------------------------------------------------------------------------------------------------
// Configuration the capture reads next to figcraft.json

/** What a showcase shows only after an interaction (a menu, a select panel, a dialog). */
export interface OpenSpec {
  /** default `click` */
  action?: 'click' | 'hover' | 'contextmenu' | 'focus';
  /** looked up inside `.demo-wrap` */
  selector: string;
  /** draw the opened overlay alone, without the trigger */
  overlayOnly?: boolean;
  /** variant indexes it applies to (default: all) */
  variants?: number[];
}

export interface ClassOverride {
  /** nothing is captured for the class */
  skip?: boolean;
  open?: OpenSpec;
  /** a full-screen layout is drawn at this fixed window size */
  viewport?: PwViewport;
}

/** The `classes` map of overrides.json that the capture reads. */
export interface CaptureOverrides {
  classes: Record<string, ClassOverride>;
}

/** One composable kit set (a key of the kit's compose.json `sets`): the selectors that mark its parts. */
export interface ComposeSpec {
  root?: string;
  /** a surface (dialog, menu) opened before the variant is marked */
  open?: boolean;
  text?: Record<string, string>;
  placeholder?: Record<string, string>;
  boolean?: Record<string, string>;
  slots?: Record<string, string>;
  layout?: Record<string, unknown>;
  variants?: Record<string, { default?: string; values: Record<string, string> }>;
  [k: string]: unknown;
}

export type ComposeSets = Record<string, ComposeSpec>;

export interface ComposeJob {
  set: string;
  spec: ComposeSpec;
  props: Record<string, string>;
}

/**
 * A showcase variant named `compose <set>: <property>=<value>, …` is a variant of the composable set `<set>`
 * (a key of compose.json), not of the showcase's own set.
 */
export function composeVariant(name: string | null | undefined): { set: string; name: string; props: Record<string, string> } | null {
  const m = /^compose (.+?):\s*(.*)$/.exec(name ?? '');
  if (!m) return null;
  const props = Object.fromEntries(
    m[2]
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => p.split('=').map((x) => x.trim()) as [string, string]),
  );
  return { set: m[1].trim(), name: m[2].trim(), props };
}

// ---------------------------------------------------------------------------------------------------------------
// URLs, markers, keys, paths

/** `<variant>`, `<variant>-s<state>`, or `<variant>-open` for the opened surface (an extra state after the showcase's own). */
export const captureKey = (variant: number, state: number | undefined, open: boolean): string =>
  `${variant}${state === undefined ? '' : open ? '-open' : `-s${state}`}`;

/** The ng-prism URL that renders one variant (and state) without its shell; `extra` is appended after `capture=1`. */
export function captureUrl(base: string, className: string, variant: number, state?: number, extra: Record<string, string> = {}): string {
  const extras = Object.entries(extra)
    .map(([k, v]) => `&${k}=${encodeURIComponent(v)}`)
    .join('');
  return `${base}?component=${className}&variant=${variant}${state === undefined ? '' : `&state=${state}`}&capture=1${extras}`;
}

/** The element ng-prism sets when the variant (and state) is rendered. */
export const captureMarker = (className: string, variant: number, state?: number): string =>
  `.demo-wrap[data-prism-rendered="${className}:${variant}${state === undefined ? '' : `:${state}`}"]`;

export interface CachePaths {
  /** `<workspace>/<cacheDir>` */
  cacheRoot: string;
  /** `<cacheRoot>/<project>` */
  outDir: string;
  indexFile: string;
  screensFile: string;
  /** `<cacheRoot>/<project>/references.json`: what the page requested and logged per capture (the references check) */
  referencesFile: string;
  /** `<cacheRoot>/tokens.<project>.json` */
  tokensFile: string;
  /** shared by all projects: `<cacheRoot>/images/<sha1>.<ext>` */
  imagesDir: string;
}

export function cachePaths(workspaceRoot: string, cacheDir: string, project: string): CachePaths {
  const cacheRoot = path.resolve(workspaceRoot, cacheDir);
  const outDir = path.join(cacheRoot, project);
  return {
    cacheRoot,
    outDir,
    indexFile: path.join(outDir, 'index.json'),
    screensFile: path.join(outDir, 'screens.json'),
    referencesFile: path.join(outDir, 'references.json'),
    tokensFile: path.join(cacheRoot, `tokens.${project}.json`),
    imagesDir: path.join(cacheRoot, 'images'),
  };
}

/** Base path of one capture: `<base>.json`, `<base>.light.png`, `<base>.dark.png`. */
export const captureBase = (outDir: string, className: string, key: string): string => path.join(outDir, className, key);

// ---------------------------------------------------------------------------------------------------------------
// Jobs

export interface ManifestComponent {
  className: string;
  title: string;
  parts?: { className: string; selector: string }[];
  states?: { name: string; index: number }[];
  variants: { index: number; name: string }[];
}

/** `window.__PRISM_MANIFEST__` of the ng-prism styleguide. */
export interface PrismManifest {
  components: ManifestComponent[];
}

export interface CaptureJob {
  entry: CacheEntry;
  variant: number;
  /** the showcase state index (for the opened surface: the index of the appended `open` state) */
  state: number | undefined;
  open: OpenSpec | null;
  compose?: ComposeJob;
}

/**
 * The index entries (every class of the manifest that the project's source declares) and the capture jobs: per
 * variant the plain render and one per showcase state, plus the opened surface when configured. Classes of
 * another library (merged into the shared prism host) have no source and are left out. A variant named
 * `compose <set>: …` is one job of the composable set, only when `composeSets` is given.
 */
export function buildJobs(
  manifest: PrismManifest,
  sources: Record<string, SourceInfo>,
  overrides: CaptureOverrides,
  only: ReadonlySet<string> | null = null,
  composeSets: ComposeSets | null = null,
): { entries: CacheEntry[]; jobs: CaptureJob[] } {
  const entries: CacheEntry[] = [];
  const jobs: CaptureJob[] = [];
  for (const c of manifest.components) {
    const info = sources[c.className];
    if (!info) continue;
    const entry: CacheEntry = {
      className: c.className,
      title: c.title,
      kind: info.kind ?? 'component',
      selector: info.selector ?? null,
      source: info.source,
      sections: info.sections,
      description: info.description ?? '',
      parts: (c.parts ?? []).map((p) => ({ className: p.className, selector: p.selector })),
      states: (c.states ?? []).map((s) => s.name),
      variants: c.variants.map((v) => ({
        index: v.index,
        name: v.name,
        description: info.variants?.[v.index]?.description ?? null,
        template: usage(info.selector, info.variants?.[v.index]),
        inputs: info.variants?.[v.index]?.inputs ?? null,
        ...(info.variants?.[v.index]?.edgeCase && { edgeCase: true as const }),
      })),
      captures: [],
    };
    entries.push(entry);
    const override = overrides.classes[c.className];
    const open = override?.open ?? null;
    if (open) entry.states.push('open');
    if (only && !only.has(c.className)) continue;
    if (override?.skip) continue;
    for (const v of c.variants) {
      const cv = composeSets ? composeVariant(v.name) : null;
      if (cv) {
        const spec = composeSets?.[cv.set];
        if (!spec) throw new Error(`${c.className}: variant "${v.name}" names no set of compose.json`);
        jobs.push({ entry, variant: v.index, state: undefined, open: spec.open ? open : null, compose: { set: cv.set, spec, props: cv.props } });
        continue;
      }
      for (const s of [undefined, ...(c.states ?? []).map((x) => x.index)]) jobs.push({ entry, variant: v.index, state: s, open: null });
      if (open && (!open.variants || open.variants.includes(v.index))) {
        jobs.push({ entry, variant: v.index, state: entry.states.length - 1, open });
      }
    }
  }
  return { entries, jobs };
}

/** For a run limited with `only`: the classes it did not capture keep their captures from the previous index. */
export function mergePreviousIndex(
  entries: CacheEntry[],
  previous: Pick<CaptureIndex, 'entries'> | undefined,
  only: ReadonlySet<string> | null,
): void {
  if (!only || !previous) return;
  const prev = new Map(previous.entries.map((e) => [e.className, e]));
  for (const e of entries) {
    const before = prev.get(e.className);
    if (!only.has(e.className) && before) e.captures = before.captures;
  }
}

export function sortCaptures(entries: CacheEntry[]): void {
  for (const e of entries) e.captures.sort((a, b) => a.variant - b.variant || (a.state ?? -1) - (b.state ?? -1));
}
