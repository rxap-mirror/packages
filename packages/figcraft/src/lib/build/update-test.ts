// `figcraft update-test`: checks that files linking the kit keep working when it is rebuilt.
//
// 1. Builds a small kit (a few classes) and a consumer file linking it: an instance of every variant, half of them in a
//    frame switched to `mat-sys` Dark, a text override per component set, a rectangle bound to `color/mat-sys-primary` and
//    a text with the style `mat-sys-title-large`. On the composable sets: text properties set, a button instance inserted
//    into the card's `actions` slot.
// 2. Rebuilds the kit in full over the same file (every component moves, hundreds are added), then edits it the way an
//    upstream change would (primary colour, the label of one variant) and publishes.
// 3. Accepts the update in the consumer and checks: same library, instances still linked to the same components, overrides
//    kept, the edits arrived, variables, modes and styles still resolve, the property overrides and the slot content are
//    still there.
//
// Works in `<cacheDir>/update-test/`; the kit of the project is not touched. Exit code 2 on a failed check.
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { CaptureIndex } from '../capture/cache-types';
import type { FigcraftConfig } from '../config/config';
import { defaultFigcraftCli, type FigcraftCli, type ScriptStep, type StepResult } from '../io/figcraft-cli';
import { buildProject } from './build';
import type { BuildOptions, BuildProject, BuildResult } from './types';

/** The composable sets the check puts properties and slot content on (prism keys of their component sets). */
export interface ComposableSample {
  card: string;
  button: string;
  title: string;
  label: string;
}

export interface UpdateTestOptions {
  workspaceRoot: string;
  config: FigcraftConfig;
  /** the libraries of the kit; default: the projects that have a capture in the cache */
  projects?: BuildProject[];
  /** the classes of the small kit */
  sample?: string[];
  /** the variant whose first text the upstream-like change edits, and the new text */
  changed?: { variant: string; text: string };
  /** the sets to put properties and slot content on; `null` skips those checks */
  composable?: ComposableSample | null;
  /** the new primary colour */
  primary?: { hex: string; r: number; g: number; b: number };
  /** the cli (default: the real figcraft-cli); the component spec checks need it */
  cli?: FigcraftCli;
  /** builds the kit (default `buildProject`) */
  build?: (options: BuildOptions) => Promise<BuildResult>;
  /** more build options (linked libraries, overrides, compose ...) */
  buildOptions?: Partial<BuildOptions>;
  log?: (message: string) => void;
}

export interface UpdateTestResult {
  /** 0 when every check passed, 2 otherwise */
  exitCode: 0 | 2;
  failures: string[];
  /** where the library, the consumer and the scripts are */
  dir: string;
}

type Doc = { nodes: Record<string, any>; libraries?: any; variables: any; styles: any };

const DEFAULT_SAMPLE = ['MatButton', 'MatCheckbox', 'MatSlideToggle', 'MatCard'];
const DEFAULT_CHANGED = { variant: 'material/MatButton/2', text: 'Filled (changed)' };
const DEFAULT_COMPOSABLE: ComposableSample = {
  card: 'material/compose/mat-card',
  button: 'material/compose/button[matButton]',
  title: 'Card title (property)',
  label: 'Button label (property)',
};
const DEFAULT_PRIMARY = { hex: '#C00000', r: 192 / 255, g: 0, b: 0 };

const zipJson = <T>(file: string, entry: string): T => JSON.parse(execFileSync('unzip', ['-p', file, entry], { encoding: 'utf8', maxBuffer: 1 << 30 }));

/** The projects with a capture in the cache. */
function projectsOf(workspaceRoot: string, cacheDir: string): BuildProject[] {
  const root = path.resolve(workspaceRoot, cacheDir);
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(root, e.name, 'index.json')))
    .map((e) => {
      const index = JSON.parse(fs.readFileSync(path.join(root, e.name, 'index.json'), 'utf8')) as CaptureIndex;
      return { name: e.name, root: index.root, packageName: index.packageName };
    });
}

function firstText(doc: Doc, id: string): any {
  const n = doc.nodes[id];
  if (!n) return undefined;
  if (n.type === 'text') return n;
  for (const c of n.children ?? []) {
    const t = firstText(doc, c);
    if (t) return t;
  }
  return undefined;
}

/** The first layer under `id` (itself included) that passes `pred`. */
function find(doc: Doc, id: string, pred: (n: any) => boolean): any {
  const n = doc.nodes[id];
  if (!n) return undefined;
  if (pred(n)) return n;
  for (const c of n.children ?? []) {
    const r = find(doc, c, pred);
    if (r) return r;
  }
  return undefined;
}

const close = (c: { r: number; g: number; b: number } | undefined, e: { r: number; g: number; b: number }) => !!c && Math.abs(c.r - e.r) < 0.01 && Math.abs(c.g - e.g) < 0.01 && Math.abs(c.b - e.b) < 0.01;

/** Runs the check; throws when it cannot run (no capture, no figcraft-cli), returns the failed checks otherwise. */
export async function runUpdateTest(options: UpdateTestOptions): Promise<UpdateTestResult> {
  const { workspaceRoot, config } = options;
  const log = options.log ?? (() => undefined);
  const cli = options.cli ?? defaultFigcraftCli;
  const build = options.build ?? buildProject;
  const sample = options.sample ?? DEFAULT_SAMPLE;
  const changedSpec = options.changed ?? DEFAULT_CHANGED;
  const composable = options.composable === undefined ? DEFAULT_COMPOSABLE : options.composable;
  const primary = options.primary ?? DEFAULT_PRIMARY;
  const projects = options.projects ?? projectsOf(workspaceRoot, config.cacheDir);
  if (!projects.length) throw new Error(`update-test needs the capture of the kit in ${config.cacheDir}; run the capture first (figcraft capture)`);

  const dir = path.resolve(workspaceRoot, config.cacheDir, 'update-test');
  const lib = path.join(dir, `${config.docName}.figcraft`);
  const consumer = path.join(dir, 'consumer.figcraft');
  const name = config.docName;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const failures: string[] = [];
  const check = (ok: boolean, what: string) => {
    log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
    if (!ok) failures.push(what);
  };
  const run = async (label: string, steps: ScriptStep[], io: { in?: string; out?: string } = {}): Promise<StepResult[]> => cli.run(steps, { ...io, label });
  // The kit being tested is a copy: its composition contract and library go to the work folder, and it is always published.
  const buildKit = (extra: Partial<BuildOptions>) =>
    build({
      ...options.buildOptions,
      workspaceRoot,
      config: { ...config, publish: true, composition: path.relative(workspaceRoot, path.join(dir, 'composition.json')) },
      projects,
      output: lib,
      cli,
      log: (m) => /ids kept|unchanged|wrote/.test(m) && log(`     ${m}`),
      ...extra,
    });

  // 1. Small kit and a consumer.
  log(`[update-test] library v1: ${sample.join(', ')}`);
  await buildKit({ only: sample });
  const v1 = zipJson<{ id: string; version: number }>(lib, 'library/manifest.json');
  const libDoc = zipJson<Doc>(lib, 'document.json');
  const variants = Object.values(libDoc.nodes).filter((n) => n.type === 'component' && libDoc.nodes[n.parent]?.type === 'componentSet');

  const imports = await run('consumer-import', [{ command: 'library.add', params: { path: lib } }, ...variants.map((v): ScriptStep => ({ command: 'library.import', params: { library: name, component: v.id } }))], { out: consumer });
  const local = imports.slice(1).map((r) => (r.result as { component: unknown }).component);
  const steps: ScriptStep[] = [
    { command: 'frame.create', params: { name: 'Light', x: 0, y: 0, width: 900, height: 2400 }, as: 'light' },
    { command: 'frame.create', params: { name: 'Dark', x: 1000, y: 0, width: 900, height: 2400 }, as: 'dark' },
    { command: 'library.setVariableMode', params: { library: name, collection: 'mat-sys', mode: 'Dark', ids: [{ $ref: 'dark' }] } },
    { command: 'library.bindVariable', params: { library: name, variable: 'color/mat-sys-surface', field: 'fills', ids: [{ $ref: 'light' }, { $ref: 'dark' }] } },
    { command: 'shape.rectangle', params: { x: 700, y: 20, width: 40, height: 40, parent: { $ref: 'light' }, name: 'primary' }, as: 'rect' },
    { command: 'library.bindVariable', params: { library: name, variable: 'color/mat-sys-primary', field: 'fills', ids: [{ $ref: 'rect' }] } },
    { command: 'node.create', params: { type: 'text', x: 700, y: 80, parent: { $ref: 'light' }, characters: 'Styled', name: 'styled' }, as: 'styled' },
    { command: 'library.applyStyle', params: { library: name, style: 'mat-sys-title-large', ids: [{ $ref: 'styled' }] } },
  ];
  variants.forEach((_, i) => steps.push({ command: 'instance.create', params: { component: local[i] as never, parent: { $ref: i % 2 ? 'dark' : 'light' }, x: 20, y: 20 + Math.floor(i / 2) * 120 }, as: `i${i}` }));
  const results = await run('consumer-layers', steps, { in: consumer, out: consumer });
  const byAs = new Map<string, unknown>();
  steps.forEach((s, k) => s.as && byAs.set(s.as, results[k]?.id));

  let doc = zipJson<Doc>(consumer, 'document.json');
  const instances = variants.map((v, i) => {
    const id = byAs.get(`i${i}`) as string;
    return { id, key: v.plugin_data?.prismKey as string, set: v.parent as string, text: firstText(doc, id) };
  });
  // One text override per component set (its first variant).
  const overridden = new Map<string, (typeof instances)[number]>();
  for (const inst of instances) if (inst.text && !overridden.has(inst.set)) overridden.set(inst.set, inst);
  await run('consumer-override', [...overridden.values()].map((o): ScriptStep => ({ command: 'text.set', params: { id: o.text.id, characters: `Override ${o.key}` } })), { in: consumer, out: consumer });
  log(`[update-test] consumer: ${instances.length} instances, ${overridden.size} text overrides`);

  // Composable sets: text properties set on an instance, a button put into the card's `actions` slot.
  const setKey = (v: any) => libDoc.nodes[v.parent]?.plugin_data?.prismKey;
  const firstOf = (key: string) => instances.find((_, i) => setKey(variants[i]) === key);
  let card: (typeof instances)[number] | undefined;
  let button: (typeof instances)[number] | undefined;
  let insertedId: unknown;
  let insertedKey: string | undefined;
  if (composable) {
    card = firstOf(composable.card);
    button = firstOf(composable.button);
    const slotted = local[variants.findIndex((v) => setKey(v) === composable.button)];
    if (!card || !button || slotted === undefined) throw new Error(`the sample has no ${composable.card} or ${composable.button}`);
    const composed = await run(
      'consumer-compose',
      [
        { command: 'instance.setProperties', params: { ids: [card.id], properties: { title: composable.title } } },
        { command: 'instance.setProperties', params: { ids: [button.id], properties: { label: composable.label } } },
        { command: 'instance.slotInsert', params: { id: card.id, slot: 'actions', component: slotted as never } },
      ],
      { in: consumer, out: consumer },
    );
    insertedId = (composed[2].result as { id: unknown }).id;
    insertedKey = variants[local.indexOf(slotted)].plugin_data?.prismKey;
    log(`[update-test] consumer: properties title, label set; ${insertedKey} in the card's actions slot`);
  }

  // 2. Full rebuild over the same file, then an upstream-like change.
  log('[update-test] library v2: full rebuild');
  await buildKit({ only: undefined });
  const v2doc = zipJson<Doc>(lib, 'document.json');
  const changed = Object.values(v2doc.nodes).find((n) => n.plugin_data?.prismKey === changedSpec.variant);
  if (!changed) throw new Error(`the rebuilt kit has no variant ${changedSpec.variant}`);
  await run(
    'library-change',
    [
      { command: 'variable.set', params: { variable: 'color/mat-sys-primary', mode: 'Light', value: primary.hex } },
      { command: 'text.set', params: { id: firstText(v2doc, changed.id).id, characters: changedSpec.text } },
      { command: 'library.publish', params: {} },
    ],
    { in: lib, out: lib },
  );
  const v3 = zipJson<{ id: string; version: number }>(lib, 'library/manifest.json');
  log(`[update-test] library v${v3.version}: primary ${primary.hex}, "${changedSpec.text}"`);

  // 3. Accept in the consumer.
  const [list, updates, accepted] = (await run('consumer-accept', [{ command: 'library.list', params: {} }, { command: 'library.updates', params: {} }, { command: 'library.acceptUpdates', params: {} }], { in: consumer, out: consumer })).map((r) => r.result as any);
  const linked = list.libraries[0];
  check(!linked.error, `consumer still finds the library (${linked.error ?? 'no error'})`);
  check(v3.id === v1.id, `library id kept across the rebuild (${v1.id} -> ${v3.id})`);
  check(updates.count > 0 && !updates.errors?.length, `updates offered: ${updates.count}`);
  check(accepted.components > 0 && accepted.variables > 0 && !accepted.skipped?.length, `updates accepted: ${accepted.components} components, ${accepted.variables} variables`);

  doc = zipJson<Doc>(consumer, 'document.json');
  check(doc.libraries.enabled[0]?.version === v3.version, `consumer is on version ${v3.version}`);
  const lost = instances.filter((i) => {
    const n = doc.nodes[i.id];
    const main = n && doc.nodes[n.component];
    return n?.type !== 'instance' || main?.plugin_data?.prismKey !== i.key;
  });
  check(!lost.length, `all ${instances.length} instances linked to their variant${lost.length ? `; lost: ${lost.map((i) => i.key).join(', ')}` : ''}`);
  const keys = new Set((zipJson<{ components: { id: string }[] }>(lib, 'library/manifest.json').components ?? []).map((c) => c.id));
  const records = (doc.libraries.components as { library: string; key: string }[]).filter((r) => r.library === v1.id);
  check(records.every((r) => keys.has(r.key)), `component records point at published components (${records.length})`);
  const kept = [...overridden.values()].filter((o) => doc.nodes[o.text.id]?.characters === `Override ${o.key}`);
  check(kept.length === overridden.size, `text overrides kept: ${kept.length}/${overridden.size}`);
  const changedInst = instances.find((i) => i.key === changedSpec.variant);
  const shown = changedInst && doc.nodes[changedInst.text.id]?.characters;
  check(shown === changedSpec.text, `library text change arrived ("${shown}")`);
  // Composable sets: property overrides and slot content. (An instance keeps the value of every text property, defaults
  // included, so a changed default reaches new instances only: not checked here.)
  if (composable && card && button) {
    const textIn = (id: string, n: string) => find(doc, id, (x) => x.type === 'text' && x.name === n)?.characters;
    check(textIn(card.id, 'title') === composable.title, `text property override kept (title "${textIn(card.id, 'title')}")`);
    check(textIn(button.id, 'label') === composable.label, `text property override kept (label "${textIn(button.id, 'label')}")`);
    const slotChild = doc.nodes[insertedId as string];
    const slotMain = slotChild && doc.nodes[slotChild.component];
    let inCard = false;
    for (let n = slotChild; n; n = doc.nodes[n.parent]) if (n.id === card.id) inCard = true;
    check(slotChild?.type === 'instance' && inCard && slotMain?.plugin_data?.prismKey === insertedKey, `slot content kept: ${insertedKey} in the card's actions slot (${slotChild?.type ?? 'gone'}${inCard ? '' : ', not in the card'})`);
  }
  const rect = Object.values(doc.nodes).find((n) => n.name === 'primary');
  const varId = rect?.bound?.fills;
  check(doc.variables.variables.some((v: { id: string }) => v.id === varId), `rectangle still bound to ${varId}`);
  check(close(rect?.fills?.[0]?.color, primary), `primary colour change arrived (${JSON.stringify(rect?.fills?.[0]?.color)})`);
  const dark = Object.values(doc.nodes).find((n) => n.name === 'Dark' && n.type === 'frame');
  const [[coll, mode] = []] = Object.entries(dark?.var_modes ?? {}) as [string, string][];
  const collection = doc.variables.collections.find((c: { id: string }) => c.id === coll);
  check(!!collection?.modes.some((m: { id: string; name: string }) => m.id === mode && m.name === 'Dark'), `Dark mode on the frame resolves (${coll} ${mode})`);
  const styled = Object.values(doc.nodes).find((n) => n.name === 'styled');
  const style = doc.styles.find((s: { id: string }) => s.id === styled?.styles?.text);
  check(style?.name === 'mat-sys-title-large', `text style still applied (${style?.name})`);

  try {
    execFileSync('figcraft-cli', ['render', consumer, '--out', path.join(dir, 'consumer.png')], { stdio: 'ignore' });
  } catch {
    // the picture is a convenience for a reader; the checks above are the result
  }
  log(`[update-test] ${failures.length ? `${failures.length} failed` : 'all checks passed'}; consumer in ${path.relative(workspaceRoot, dir)}`);
  return { exitCode: failures.length ? 2 : 0, failures, dir };
}
