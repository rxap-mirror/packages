// rxap-no-index-export: test doubles of the build, not part of the public API
//
// FakeFigcraftCli records the scripts it is given and fabricates node ids, so the orchestration can be tested without
// figcraft-cli. `testContext` builds a BuildContext from tiny hand-written pieces, without disk or processes.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { KitNode } from '../adapters/adapter';
import type { CaptureIndex } from '../capture/cache-types';
import { parseConfig, type FigcraftConfig } from '../config/config';
import type { FigcraftCli, JsonValue, RunOptions, ScriptStep, StepResult } from '../io/figcraft-cli';
import { hasZipTools, pack } from '../io/zip';
import type { Theme } from '../model/types';
import { createBuildContext, type ContextSeams } from './context';
import type { BuildContext, BuildOptions, BuildProject } from './types';

export interface FakeRun {
  script: ScriptStep[];
  opts: RunOptions;
}

export interface FakeFigcraftCliOptions {
  /** the answer to `text.fonts` (default `['Roboto']`) */
  fonts?: string[];
  /** the result of a step, by command; `undefined` for the default (`{ id }` for named steps, `{ ok: true }` else) */
  respond?: (step: ScriptStep, index: number, run: FakeRun) => JsonValue | undefined;
  /** throw this error for a run whose script contains the command */
  failOn?: Record<string, string>;
}

/** A minimal valid .figcraft (a zip with a `document.json`), as the real cli would leave it. */
function writeDocument(file: string): void {
  if (!hasZipTools()) {
    fs.writeFileSync(file, 'fake figcraft');
    return;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-fake-'));
  try {
    fs.writeFileSync(path.join(dir, 'document.json'), JSON.stringify({ nodes: {}, pages: [], next_id: 1, variables: { collections: [], variables: [] }, styles: [] }));
    pack(dir, file);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export class FakeFigcraftCli implements FigcraftCli {
  readonly runs: FakeRun[] = [];
  private nextId = 1;

  constructor(private readonly options: FakeFigcraftCliOptions = {}) {}

  /** every step of every script, in order */
  get steps(): ScriptStep[] {
    return this.runs.flatMap((r) => r.script);
  }

  run(script: ScriptStep[], opts: RunOptions = {}): StepResult[] {
    const run: FakeRun = { script, opts };
    this.runs.push(run);
    for (const [command, message] of Object.entries(this.options.failOn ?? {})) {
      if (script.some((s) => s.command === command)) throw new Error(`figcraft-cli run ${opts.label ?? ''} failed:\n${message}`);
    }
    if (opts.out && !fs.existsSync(opts.out)) writeDocument(opts.out);
    return script.map((step, index): StepResult => {
      let result: JsonValue | undefined = this.options.respond?.(step, index, run);
      if (result === undefined && step.command === 'text.fonts') result = this.options.fonts ?? ['Roboto'];
      if (result === undefined && step.command === 'selection.colors') result = { colors: [] };
      const id = step.as ? this.nextId++ : undefined;
      if (result === undefined) result = id !== undefined ? { id } : { ok: true };
      const body = result && typeof result === 'object' && !Array.isArray(result) ? (result['id'] as number | undefined) : undefined;
      return { step: index, command: step.command, ok: true, ...(step.as && { as: step.as }), ...((id ?? body) !== undefined && { id: id ?? body }), result };
    });
  }
}

export interface TestContextOptions {
  /** what the kit publishes (the page chrome variables are always there) */
  kit?: { variables?: string[]; styles?: string[]; nodes?: Record<string, KitNode> };
  fonts?: string[];
  fontMatch?: ContextSeams['fontMatch'];
  /** raw custom properties of the captured theme */
  raw?: Record<string, string>;
  theme?: Theme;
  composeSets?: ContextSeams['composeSets'];
  cacheRoot?: string;
  captures?: Record<string, CaptureIndex>;
  readCapture?: ContextSeams['readCapture'];
  selectorClasses?: ContextSeams['selectorClasses'];
  forge?: string | null;
  projects?: BuildProject[];
  config?: Partial<FigcraftConfig>;
  options?: Partial<BuildOptions>;
}

export const TEST_PROJECT: BuildProject = { name: 'ui', root: 'libs/ui', packageName: '@x/ui' };

const rgb = (r: number, g: number, b: number) => ({ r, g, b, a: 1 });
const CHROME = ['surface', 'surface-container-low', 'surface-container', 'on-surface', 'on-surface-variant'];

/** A tiny theme: black on white, with the roles the page chrome needs. */
export function tinyTheme(raw: Record<string, string> = {}): Theme {
  const light = { surface: rgb(255, 255, 255), 'surface-container-low': rgb(250, 250, 250), 'surface-container': rgb(245, 245, 245), 'on-surface': rgb(0, 0, 0), 'on-surface-variant': rgb(60, 60, 60) };
  const dark = { surface: rgb(0, 0, 0), 'surface-container-low': rgb(10, 10, 10), 'surface-container': rgb(20, 20, 20), 'on-surface': rgb(255, 255, 255), 'on-surface-variant': rgb(200, 200, 200) };
  return { light: { colors: light, raw }, dark: { colors: dark, raw } };
}

/** A BuildContext without disk, processes or captures: kit `kit.figcraft`, library `@x/ui`, fonts `Roboto`. */
export function testContext(o: TestContextOptions = {}): BuildContext {
  const config = parseConfig({ mode: 'library', docName: 'lib', designFile: 'lib.figcraft', kit: 'kit.figcraft', ...o.config });
  const project = o.projects ?? [TEST_PROJECT];
  const options: BuildOptions = { workspaceRoot: '/ws', config, projects: project, cli: new FakeFigcraftCli(), ...o.options };
  const bc = createBuildContext(options, {
    kit: {
      variables: new Set([...CHROME.map((n) => `color/mat-sys-${n}`), ...(o.kit?.variables ?? [])]),
      styles: new Set(o.kit?.styles ?? []),
      nodes: o.kit?.nodes ?? {},
    },
    theme: o.theme ?? tinyTheme(o.raw),
    fonts: new Set(o.fonts ?? ['Roboto']),
    fontMatch: o.fontMatch ?? (() => null),
    forge: o.forge === undefined ? null : o.forge,
    composeSets: o.composeSets ?? {},
    captures: o.captures ?? Object.fromEntries(project.map((p) => [p.name, { project: p.name, packageName: p.packageName, root: p.root, capturedAt: '', entries: [] }])),
    readCapture: o.readCapture,
    selectorClasses: o.selectorClasses ?? (() => []),
  });
  return o.cacheRoot ? Object.assign(bc, { cacheRoot: o.cacheRoot, imagesDir: path.join(o.cacheRoot, 'images') }) : bc;
}
