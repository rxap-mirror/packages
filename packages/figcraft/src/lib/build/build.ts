// The build: reads the capture cache, replays it page by page through figcraft-cli into a temporary design file, runs
// the post processors, carries the ids of the previous file over, optionally publishes the file as a library and
// replaces the design file. What differs between kits, libraries and applications is the `BuildMode`.
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assertNoConflicts, detectChanges, formatChanges, isStructural, type DesignChange } from '../changes/detect';
import { keepIds, type KeepIdsResult } from '../ids/keep-ids';
import { probeFontsAsync } from '../io/figcraft-cli';
import { readFigcraftDoc } from '../io/zip';
import { writeJson } from '../util/fs';
import { createBuildContext, resolveCli } from './context';
import { applyDesignChanges, markGeneratedLayers } from './design-changes';
import { arrangeLibraryPage, BUILTIN_POST_PROCESSORS } from './post-process';
import { BuildScript } from './script';
import { modeFor } from './modes';
import { BuildError, type BuildContext, type BuildOptions, type BuildReport, type BuildResult, type PageResult, type PageSpec, type PostProcessContext, type SvgJob } from './types';

/** Builds the design file of `options.projects`; throws on anything that stops the build. */
export async function buildProject(options: BuildOptions): Promise<BuildResult> {
  const { config } = options;
  const cli = resolveCli(options);
  const mode = options.mode ?? modeFor(config.mode);
  const bc = createBuildContext({ ...options, cli }, { fonts: await probeFontsAsync(cli) });
  mode.validate(bc);
  const out = path.resolve(options.workspaceRoot, options.output ?? config.designFile);
  const tmp = `${out}.tmp.figcraft`;

  // Design changes made in the design tool since the last build: the rebuild refuses to overwrite them, or (with
  // `keepDesignChanges`) carries them over once the new file has the ids of the old one.
  let pendingChanges: DesignChange[] = [];
  if (fs.existsSync(out) && fs.statSync(out).size > 4096) {
    const previous = readFigcraftDoc(out);
    assertNoConflicts(previous, { keepDesignChanges: options.keepDesignChanges });
    if (options.keepDesignChanges) pendingChanges = detectChanges(previous);
  }

  const pages = mode.pages(bc);
  for (const page of pages) page.count = mode.count(bc, page);

  fs.mkdirSync(path.dirname(tmp), { recursive: true });
  fs.rmSync(tmp, { force: true });
  const results: PageResult[] = [];
  const svgs: PostProcessContext['svgs'] = [];
  const variantIds = bc.variantIds;
  const scripts: BuildScript[] = [];
  // Normally a page is emitted when the pages before it ran (the Screens page instances their variants by node id). A mode
  // with an `emitOrder` emits them all first, in that order (the kit's foundations list what the other pages register).
  const emitted = new Map<number, BuildScript>();
  for (const i of mode.emitOrder?.(pages) ?? []) emitted.set(i, buildScript(bc, mode, pages, pages[i], i));
  for (const [i, page] of pages.entries()) {
    const s = emitted.get(i) ?? buildScript(bc, mode, pages, page, i);
    scripts.push(s);
    const stepResults = await cli.run(s.steps, { in: i ? tmp : undefined, out: tmp, label: s.label });
    const ids = new Map<string, string | number | undefined>();
    for (const r of stepResults) if (r.as) ids.set(r.as, r.id);
    for (const [key, v] of bc.variantRefs) if (v.script === s) variantIds.set(key, ids.get(v.ref));
    for (const j of s.svgs) {
      const id = ids.get(j.ref);
      if (id !== undefined) svgs.push({ ...j, id });
    }
    results.push({ page: s.page as PageSpec, script: s, results: stepResults, ids });
    bc.log(`[figcraft-build] ${s.page?.name}: ${s.page?.count ?? 0} classes, ${s.steps.length} steps`);
  }

  const context: PostProcessContext = { bc, file: tmp, cli, pages: results, svgs, variantIds };
  for (const p of [...BUILTIN_POST_PROCESSORS, ...(mode.postProcessors?.(bc) ?? []), ...(options.postProcessors ?? []), markGeneratedLayers]) await p.run(context);

  const warnings: string[] = [];
  const designChanges: BuildResult['designChanges'] = { kept: [], dropped: [] };
  if (fs.existsSync(out) && fs.statSync(out).size > 4096) {
    // Deleted and hand-added layers are carried by `keepIds` (it has both files), changed properties are set afterwards.
    const kept = keepIds(out, tmp, { handPages: mode.handPages(pages), designChanges: pendingChanges.filter(isStructural) });
    reportKept(bc, kept, out, warnings);
    const carried = applyDesignChanges(tmp, pendingChanges.filter((c) => !isStructural(c)));
    designChanges.kept = [...kept.design.kept, ...carried.applied];
    designChanges.dropped = [...kept.design.dropped, ...carried.dropped];
    if (pendingChanges.length) bc.report.designChanges = { kept: designChanges.kept.length, dropped: designChanges.dropped.length };
    if (designChanges.kept.length) bc.log(`[figcraft-build] design changes kept:\n${formatChanges(designChanges.kept)}`);
    for (const c of designChanges.dropped) {
      const message = `design change dropped (the layer is gone, or the change is not one property, or the deleted layer is still in use): ${formatChanges([c])}`;
      warnings.push(message);
      bc.warn(`[figcraft-build] WARNING ${message}`);
    }
  }
  // tidying only: newer FigCraft versions refuse to move library copies, which is not a problem of the build
  await arrangeLibraryPage(cli, tmp, (m) => bc.log(`[figcraft-build] ${m}`));
  const published = config.publish ? await publish(bc, cli, tmp) : 'no';
  fs.renameSync(tmp, out);
  await mode.finish?.(bc, out);

  const emptyCaptures = emptyCaptureKeys(bc);
  if (emptyCaptures.length) bc.report.emptyCaptures = emptyCaptures;
  const report = finishReport(bc);
  writeJson(path.join(bc.cacheRoot, 'build-report.json'), report);
  const { tokens: stats } = report;
  bc.log(
    `[figcraft-build] wrote ${path.relative(options.workspaceRoot, out)}: ${report.layers} layers, ${report.svgs} svgs; ` +
      `colours: ${stats.bound} by declaration, ${stats.heuristic} by value, ${stats.raw} literal; ${stats.numeric} size/type bindings`,
  );
  return {
    output: out,
    pages: pages.map((p, i) => ({ name: p.name, classes: p.count ?? 0, steps: scripts[i].steps.length })),
    published,
    report,
    warnings,
    errors: [],
    designChanges,
  };
}

/** The captures that rendered nothing (`empty: true`), `<project>/<Class>/<key>`: the build draws no frame for them, so they are listed. */
function emptyCaptureKeys(bc: BuildContext): string[] {
  return bc.projects.flatMap((p) =>
    (bc.captures[p.name]?.entries ?? [])
      .filter((e) => !bc.only || bc.only.has(e.className))
      .flatMap((e) => e.captures.filter((c) => c.empty).map((c) => `${p.name}/${e.className}/${c.key}`)),
  );
}

/** `buildProject` that never throws: a failure is the one entry of `errors` and the exit code is 2. */
export async function runBuild(options: BuildOptions): Promise<BuildResult & { exitCode: 0 | 2 }> {
  try {
    const result = await buildProject(options);
    return { ...result, exitCode: result.errors.length ? 2 : 0 };
  } catch (e) {
    if (!(e instanceof Error)) throw e;
    const output = path.resolve(options.workspaceRoot, options.output ?? options.config.designFile);
    return { output, pages: [], published: 'no', report: finishReport(undefined), warnings: [], designChanges: { kept: [], dropped: [] }, errors: [e instanceof BuildError || e.message ? e.message : String(e)], exitCode: 2 };
  }
}

/** The commands of one page: the first one also names the file, links the kit and the other libraries, and draws the overview. */
function buildScript(bc: BuildContext, mode: ReturnType<typeof modeFor>, pages: PageSpec[], page: PageSpec, index: number): BuildScript {
  const s = new BuildScript(`page-${index}`);
  s.page = page;
  if (index === 0) {
    s.add('file.rename', { name: bc.config.docName });
    if (!bc.localKit) s.add('library.add', { path: bc.kitFile });
    for (const l of bc.linked) s.add('library.add', { path: l.file });
    s.add('page.rename', { name: page.name });
    mode.emitOverview(bc, s, pages);
  } else {
    s.add('page.add', { name: page.name });
  }
  if (page.select) {
    s.add('page.select', { index });
    if (bc.localKit) s.add('variable.setMode', { collection: bc.adapter.collections.sys, mode: bc.adapter.baseMode });
    else s.add('library.setVariableMode', { library: bc.kitName, collection: bc.adapter.collections.sys, mode: bc.adapter.baseMode });
  }
  if (page.kind !== 'overview' && page.kind !== 'divider' && page.kind !== 'hand') page.count = mode.emitPage(bc, s, page);
  return s;
}

function reportKept(bc: BuildContext, kept: KeepIdsResult, out: string, warnings: string[]): void {
  if (kept.pages.frames.length) {
    bc.report.handPages = kept.pages;
    bc.log(`[figcraft-build] hand-drawn frames kept on generated pages: ${kept.pages.frames.join(', ')}`);
  }
  if (kept.pages.pages.length) {
    bc.report.handPages = kept.pages;
    bc.log(`[figcraft-build] hand-drawn pages kept: ${kept.pages.pages.join(', ')} (${kept.pages.layers} layers)`);
  }
  for (const d of kept.pages.dangling) {
    const message = `instance without its main component: ${d}`;
    warnings.push(message);
    bc.warn(`[figcraft-build] WARNING ${message}`);
  }
  bc.log(
    `[figcraft-build] ids kept from ${path.relative(bc.workspaceRoot, out)}: ${kept.nodes.kept} layers (${kept.nodes.new} new, ${kept.nodes.removed} removed), ` +
      `${kept.assets.kept} variables/styles (${kept.assets.new} new)`,
  );
}

const shortSha = (cwd: string): string => {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};

/** Publishes the file as a FigCraft library; a library without changes is not an error. */
async function publish(bc: BuildContext, cli: ReturnType<typeof resolveCli>, file: string): Promise<'yes' | 'unchanged'> {
  const sha = shortSha(bc.workspaceRoot);
  const s = new BuildScript('publish');
  s.add('page.select', { index: 0 });
  s.add('library.publish', { description: `${bc.config.docName} Angular components and directives from ng-prism${sha ? ` (${sha})` : ''}` });
  try {
    await cli.run(s.steps, { in: file, out: file, label: 'publish' });
    return 'yes';
  } catch (e) {
    if (!/no changes to publish/.test((e as Error).message)) throw e;
    bc.log('[figcraft-build] library unchanged: no new version published');
    return 'unchanged';
  }
}

function finishReport(bc: BuildContext | undefined): BuildReport {
  if (!bc) return { rawColors: {}, svgs: 0, images: 0, gradients: 0, layers: 0, skipped: [], fontFallbacks: {}, missingFonts: {}, notInKit: {}, kitSets: {}, tiers: {}, tokens: { bound: 0, heuristic: 0, raw: 0, numeric: 0, conflicts: [] } };
  const { rawColors, ...rest } = bc.report;
  return { ...rest, rawColors: Object.fromEntries(Object.entries(rawColors).map(([k, v]) => [k, [...v]])), tokens: bc.tokens.stats };
}

export type { SvgJob };
