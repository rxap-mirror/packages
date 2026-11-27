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

/** A workspace with the two libraries (ui-forms uses ui-core), set up with init-library and linked to the kit. */
export async function createLibraryWorkspace(name: string): Promise<Workspace> {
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
