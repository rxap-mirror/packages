import * as fs from 'node:fs';
import * as path from 'node:path';
import type { OverridesCatalog } from '../catalog/catalog';
import { DEFAULT_THRESHOLDS, Thresholds } from '../config/config';
import type { CaptureIndex } from '../capture/cache-types';
import { checkInstances } from './instances';
import { assertFigcraftCliVersion, createFigcraftCli, FigcraftCli, ScriptStep } from '../io/figcraft-cli';
import { readFigcraftDoc } from '../io/zip';
import { readJson, writeJson } from '../util/fs';
import { overlayPanels } from './accept';
import { checkCoverage, CoverageProject, VisualItem } from './coverage';
import { diffRasters, Rgb } from './diff';
import type { VerifyDoc } from './doc';
import { checkLayout } from './layout';
import { decodePng, encodePng } from './png';
import { checkPrototype } from './prototype';
import { checkReferences, ReferencesIndex } from './references';
import { writeReports } from './report';
import { checkTiers, TierDoc } from './tiers';
import { emptyResult, exitCode, Finding, VERIFY_CHECKS, VerifyCheck, VerifyMode, VerifyResult } from './types';
import { evaluateVisual, resolveThresholds } from './visual';

export interface RunVerifyOptions {
  /** the .figcraft file to verify */
  file: string;
  /** where the exports, diff images and `report.{json,md}` go (the viewer: `<cacheDir>/verify`) */
  outDir: string;
  /** the capture cache: `<project>/index.json`, `<project>/<Class>/<key>.<mode>.png`, `tokens.<project>.json`, `build-report.json` */
  cacheDir: string;
  /** the projects with a styleguide; a project without `index` is read from `<cacheDir>/<name>/index.json` */
  projects: CoverageProject[];
  overrides: OverridesCatalog;
  /** the checks to run; default all */
  checks?: VerifyCheck[];
  /** the colour schemes the visual check renders; default both */
  modes?: VerifyMode[];
  /** the base thresholds (figcraft.json); `overrides.defaults` win over it */
  thresholds?: Thresholds;
  /** the name of the kit library whose `mat-sys` mode is switched while exporting */
  kitName: string;
  /** the variable collection holding Light/Dark; default `mat-sys` */
  modeCollection?: string;
  /** default: `figcraft-cli` from the PATH */
  cli?: FigcraftCli;
  /** the parsed `document.json`; default: read from `file` (needs `unzip`) */
  doc?: VerifyDoc;
  /** the pages of the tiers; default: `tiers` of `<cacheDir>/build-report.json` */
  tiers?: Record<string, string>;
  /** the design files of the workspace for the `tiers` check */
  designDocs?: TierDoc[];
  /** console messages the `references` check treats as noise */
  ignoreConsole?: (string | RegExp)[];
  /** the surface colour of each scheme; default: `<cacheDir>/tokens.<first project>.json` */
  surface?: Record<VerifyMode, Rgb>;
  /** the report shows `file` and diff images relative to this folder; default the current directory */
  workspaceRoot?: string;
  /** progress and timing messages (default: none) */
  log?: (message: string) => void;
}

export interface RunVerifyOutput {
  result: VerifyResult;
  /** 0 clean, 2 findings */
  exitCode: 0 | 2;
  reports: { json: string; md: string };
  /** how long the phases took (ms): checks on the document, the figcraft-cli export, the image comparison, all together */
  durations: { checksMs: number; exportMs: number; visualMs: number; totalMs: number };
}

const keyFile = (key: string) => `${key.replace(/\//g, '__')}.png`;

/** The commands that render every compared variant to a PNG in the given mode (`figcraft-cli run`). */
export function exportScript(doc: VerifyDoc, items: VisualItem[], dir: string, mode: VerifyMode, kitName: string, collection = 'mat-sys'): ScriptStep[] {
  const steps: ScriptStep[] = [];
  for (const pageId of doc.pages) {
    if (doc.nodes[pageId].name.startsWith('-')) continue;
    steps.push({ command: 'page.select', params: { id: pageId } });
    steps.push({ command: 'library.setVariableMode', params: { library: kitName, collection, mode: mode === 'dark' ? 'Dark' : 'Light' } });
  }
  steps.push({
    command: 'command.batch',
    params: {
      onError: 'continue',
      commands: items.map((it) => ({
        command: 'file.export',
        params: { ids: [it.id], format: 'png', includeBoundingBox: true, path: path.join(dir, keyFile(it.key)) },
      })),
    },
  });
  return steps;
}

const readIfExists = <T>(file: string): T | undefined => (fs.existsSync(file) ? readJson<T>(file) : undefined);

/**
 * Verifies a generated design file against the code and the capture: the enabled checks (coverage, visual,
 * layout, prototype, tiers, references), the light and dark export of every variant through `figcraft-cli`,
 * and the report. Nothing here exits the process: the caller exits with `exitCode`.
 */
export async function runVerify(options: RunVerifyOptions): Promise<RunVerifyOutput> {
  const startedAt = Date.now();
  let exportMs = 0;
  const checks = new Set(options.checks ?? VERIFY_CHECKS);
  const modes = options.modes ?? (['light', 'dark'] as VerifyMode[]);
  const workspaceRoot = options.workspaceRoot ?? process.cwd();
  const rel = (p: string) => path.relative(workspaceRoot, p);
  const doc = options.doc ?? readFigcraftDoc<VerifyDoc>(options.file);
  // the old overrides.json had only `classes`: a missing part is empty
  const given: Partial<OverridesCatalog> = options.overrides ?? {};
  const overrides: OverridesCatalog = { defaults: given.defaults ?? {}, classes: given.classes ?? {}, accept: given.accept ?? [] };
  const thresholds = resolveThresholds(overrides, options.thresholds ?? DEFAULT_THRESHOLDS);
  const result: VerifyResult = { ...emptyResult(), file: rel(options.file) };
  const add = (findings: Finding[]) => result.findings.push(...findings);

  // 1. coverage (also the list of variants the visual check compares)
  let visualItems: VisualItem[] = [];
  if (checks.has('coverage') || checks.has('visual')) {
    const projects = options.projects.map((p) => ({ ...p, index: p.index ?? readIfExists<CoverageProject['index']>(path.join(options.cacheDir, p.name, 'index.json')) }));
    const tiers = options.tiers ?? readIfExists<{ tiers?: Record<string, string> }>(path.join(options.cacheDir, 'build-report.json'))?.tiers ?? {};
    const coverage = checkCoverage({ doc, projects, overrides, tiers });
    result.counts = coverage.counts;
    visualItems = coverage.visualItems;
    if (checks.has('coverage')) {
      add(coverage.findings);
      result.uncovered = coverage.uncovered;
      result.empty = coverage.empty;
    }
  }
  if (checks.has('layout')) add(checkLayout(doc));
  if (checks.has('prototype')) add(checkPrototype(doc));
  if (checks.has('tiers')) add(checkTiers(options.designDocs ?? []));
  if (checks.has('instances')) {
    const report = readIfExists<{ ownInstances?: { layerCopies?: string[]; mismatches?: string[] } }>(path.join(options.cacheDir, 'build-report.json'))?.ownInstances;
    const entries = options.projects.flatMap((p) => readIfExists<CaptureIndex>(path.join(options.cacheDir, p.name, 'index.json'))?.entries ?? []).filter((e) => e.kind === 'component' && e.selector);
    const selectorOf = Object.fromEntries(entries.map((e) => [e.className, (e.selector as string).split(',')[0].trim()]));
    add(checkInstances(doc, { selectors: Object.values(selectorOf), selectorOf, layerCopies: report?.layerCopies, mismatches: report?.mismatches }));
  }
  if (checks.has('references')) {
    for (const p of options.projects) {
      const index = readIfExists<ReferencesIndex>(path.join(options.cacheDir, p.name, 'references.json'));
      if (index) add(checkReferences(index, { ignoreConsole: options.ignoreConsole }));
    }
  }

  const checksMs = Date.now() - startedAt;

  // 2. visual comparison
  if (checks.has('visual') && visualItems.length) {
    const project = options.projects[0].name;
    const surface = options.surface ?? loadSurface(path.join(options.cacheDir, `tokens.${project}.json`));
    if (!options.cli) assertFigcraftCliVersion();
    const cli = options.cli ?? createFigcraftCli();
    for (const mode of modes) {
      const dir = path.join(options.outDir, mode);
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const script = exportScript(doc, visualItems, dir, mode, options.kitName, options.modeCollection);
      writeJson(path.join(options.outDir, `export-${mode}.json`), script);
      const exportStarted = Date.now();
      await cli.run(script, { in: options.file, label: `verify-export-${mode}` });
      exportMs += Date.now() - exportStarted;
      options.log?.(`verify: exported ${script.length} step(s) for ${mode} in ${Date.now() - exportStarted} ms`);
      for (const it of visualItems) {
        const item = `${it.key} (${mode})`;
        const got = path.join(dir, keyFile(it.key));
        const want = path.join(options.cacheDir, it.project, it.className, `${it.capKey}.${mode}.png`);
        if (!fs.existsSync(got) || !fs.existsSync(want)) {
          add([{ check: 'visual', item, message: 'no render to compare' }]);
          continue;
        }
        let diff;
        try {
          diff = diffRasters(decodePng(fs.readFileSync(got)), decodePng(fs.readFileSync(want)), { ...thresholds, bg: surface[mode] });
        } catch (e) {
          add([{ check: 'visual', item, message: `cannot read the render: ${(e as Error).message}` }]);
          continue;
        }
        const diffFile = got.replace(/\.png$/, '.diff.png');
        fs.writeFileSync(diffFile, encodePng(diff.diff));
        // An overlay's own variant draws the backdrop and the panel; its reference image shows the page the overlay
        // opened on under the backdrop. Only the panel is compared.
        const json = want.replace(/\.(light|dark)\.png$/, '.json');
        const panels = it.overlay && fs.existsSync(json) ? overlayPanels(readJson(json).tree) : null;
        const { entry, findings } = evaluateVisual({
          key: it.key,
          mode,
          className: it.className,
          overlay: it.overlay,
          diff,
          panels,
          overrides,
          thresholds,
          diffImage: rel(diffFile),
        });
        result.visual.push(entry);
        add(findings);
      }
    }
  }

  const reports = writeReports(options.outDir, result);
  const totalMs = Date.now() - startedAt;
  const durations = { checksMs, exportMs, visualMs: Math.max(0, totalMs - checksMs - exportMs), totalMs };
  options.log?.(`verify: ${result.findings.length} finding(s) in ${totalMs} ms (checks ${checksMs} ms, export ${exportMs} ms, comparison ${durations.visualMs} ms)`);
  return { result, exitCode: exitCode(result), reports, durations };
}

function loadSurface(file: string): Record<VerifyMode, Rgb> {
  if (!fs.existsSync(file)) throw new Error(`${file} is missing: the visual check flattens renders on the theme's surface colour (run the capture, or pass \`surface\`)`);
  const theme = readJson(file);
  const rgb = (c: Rgb): Rgb => ({ r: c.r, g: c.g, b: c.b });
  return { light: rgb(theme.light.colors.surface), dark: rgb(theme.dark.colors.surface) };
}
