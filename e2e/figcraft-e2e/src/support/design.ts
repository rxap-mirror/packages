import * as fs from 'node:fs';
import { expectExit } from './expect';
import { KIT_FILE } from './env';
import { writeApplication, writeLibrary, type ApplicationSpec, type LibrarySpec } from './fixtures';
import { createWorkspace, Workspace } from './workspace';

/** the kit every design links (the real one of this repository, 800 KB), relative to the workspace */
export const KIT = 'design/angular-components.figcraft';

export const CORE: LibrarySpec = { name: 'ui-core', components: [{ className: 'CoreButtonComponent', selector: 'core-button', label: 'Save' }] };
export const FORMS: LibrarySpec = {
  name: 'ui-forms',
  dependsOn: ['ui-core'],
  components: [{ className: 'FormCardComponent', selector: 'form-card', label: 'Card', look: 'card' }],
};
export const VIEWER: ApplicationSpec = {
  name: 'viewer',
  dependsOn: ['ui-forms'],
  routes: [
    { path: '', component: 'HomeComponent', selector: 'viewer-home', label: 'Home' },
    { path: 'settings', component: 'SettingsComponent', selector: 'viewer-settings', label: 'Settings' },
  ],
};

/** Merges `patch` into a project's figcraft.json (the kit is a hand-edit: no generator sets it). */
export function patchConfig(ws: Workspace, root: string, patch: Record<string, unknown>): void {
  const file = `${root}/figcraft/figcraft.json`;
  ws.writeJson(file, { ...ws.json<Record<string, unknown>>(file), ...patch });
}

/**
 * WORKAROUND for a bug of the published packages (TODO(bug-1), see library-chain.e2e-spec.ts): the capture executor and the CLI
 * pass `overrides.json#classes` where the capture expects `{ classes }`, so `figcraft-capture` crashes ("Cannot read
 * properties of undefined (reading '<Class>')") for every project that has an overrides.json - which init-library and
 * init-application always generate. The scenarios that are about something else run without the file; the bug has its
 * own `it.failing` test. Remove the workaround when the bug is fixed.
 */
export function withoutOverridesFile(ws: Workspace, roots: string[]): void {
  for (const root of roots) fs.rmSync(ws.path(`${root}/figcraft/overrides.json`), { force: true });
}

/**
 * WORKAROUND for TODO(bug-2, see library-chain.e2e-spec.ts): the design file is written into the library (`<root>/src/<name>.figcraft`)
 * and its bytes differ on every build, but the target defaults of `init` list the project's own files (`default`) as inputs of
 * figcraft-capture and figcraft-build: every run changes the input of the next one, so neither is ever a cache hit.
 * The consumer fix is to leave the design files out of the inputs.
 */
export function excludeDesignFilesFromInputs(ws: Workspace): void {
  const nx = ws.json('nx.json');
  for (const target of ['figcraft-capture', 'figcraft-build']) {
    nx.targetDefaults[target].inputs = [...nx.targetDefaults[target].inputs, '!{projectRoot}/**/*.figcraft'];
  }
  ws.writeJson('nx.json', nx);
}

/** A workspace with the two libraries (ui-forms uses ui-core), set up with init-library and linked to the kit. */
export async function createLibraryWorkspace(name: string, options: { keepOverrides?: boolean; keepDesignInputs?: boolean } = {}): Promise<Workspace> {
  const ws = await createWorkspace(name);
  writeLibrary(ws, CORE);
  writeLibrary(ws, FORMS);
  fs.mkdirSync(ws.path('design'), { recursive: true });
  fs.copyFileSync(KIT_FILE, ws.path(KIT));
  await ws.commit('fixtures');
  expectExit(await ws.nx('g', '@rxap/plugin-figcraft:init-library', '--no-interactive', '--projects=ui-core', '--projects=ui-forms'), 0, 'g init-library');
  // ui-core is published as a FigCraft library: ui-forms links it, and the file of a linked library must be published
  patchConfig(ws, 'libs/ui-core', { kit: KIT, publish: true });
  patchConfig(ws, 'libs/ui-forms', { kit: KIT });
  await ws.commit('init-library');
  if (!options.keepOverrides) withoutOverridesFile(ws, ['libs/ui-core', 'libs/ui-forms']);
  if (!options.keepDesignInputs) excludeDesignFilesFromInputs(ws);
  await ws.commit('workarounds for bug-1 (no overrides.json) and bug-2 (design files are no inputs)');
  return ws;
}

/** A workspace with one application (and its library) set up with init-application, linked to the kit. */
export async function createApplicationWorkspace(name: string): Promise<Workspace> {
  const ws = await createWorkspace(name);
  writeLibrary(ws, CORE);
  writeLibrary(ws, FORMS);
  writeApplication(ws, VIEWER);
  fs.mkdirSync(ws.path('design'), { recursive: true });
  fs.copyFileSync(KIT_FILE, ws.path(KIT));
  await ws.commit('fixtures');
  expectExit(await ws.nx('g', '@rxap/plugin-figcraft:init-library', '--no-interactive', '--projects=ui-core', '--projects=ui-forms'), 0, 'g init-library');
  expectExit(await ws.nx('g', '@rxap/plugin-figcraft:init-application', '--no-interactive', '--project=viewer'), 0, 'g init-application');
  patchConfig(ws, 'libs/ui-core', { kit: KIT, publish: true });
  patchConfig(ws, 'libs/ui-forms', { kit: KIT, publish: true });
  patchConfig(ws, 'apps/viewer', { kit: KIT });
  withoutOverridesFile(ws, ['libs/ui-core', 'libs/ui-forms', 'apps/viewer']);
  excludeDesignFilesFromInputs(ws);
  await ws.commit('init');
  return ws;
}

/** the tasks of an `nx ... --outputStyle=static` run: `{ 'ui-core:figcraft-build': 'cache' | 'ran' }`, in start order */
export function taskLog(raw: string): { task: string; cached: boolean }[] {
  // eslint-disable-next-line no-control-regex
  const output = raw.replace(/\x1b\[[0-9;]*m/g, '');
  const seen: { task: string; cached: boolean }[] = [];
  for (const m of output.matchAll(/^> nx run ([\w-]+:[\w-]+)(.*)$/gm)) {
    const entry = { task: m[1], cached: /\[(?:local cache|existing outputs match the cache[^\]]*)\]/.test(m[2]) };
    const prev = seen.find((s) => s.task === entry.task);
    if (prev) prev.cached ||= entry.cached;
    else seen.push(entry);
  }
  return seen;
}
